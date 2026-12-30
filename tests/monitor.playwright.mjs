import { test } from 'node:test';
import { createRequire } from 'node:module';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { iniciarMonitor } from '../build-ts/src/server/monitor.js';
const { chromium, expect } = createRequire(import.meta.url)(process.env.AYLLU_PLAYWRIGHT_MODULE || '@playwright/test');

test('Monitor em tela de celular lê do socket, atualiza e oculta dados offline',
  {skip:process.platform==='win32',timeout:30000},async t=>{
  const dir=fs.mkdtempSync('/tmp/ayllu-cel-');
  let parar, browser;
  t.after(async()=>{
    await browser?.close();
    await parar?.();
    fs.rmSync(dir,{recursive:true,force:true});
  });
  const p={rodando:true,fila:[1,2],revisaoAtiva:null,A:{a:{estado:'trabalhando',usados:1250,tokensEstimados:64}}};
  parar=await iniciarMonitor(dir,()=>[p]);
  browser=await chromium.launch({channel:process.env.AYLLU_PLAYWRIGHT_CHANNEL || undefined});
  const page=await browser.newPage({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
  // Encaminha o tráfego do perfil de teste ao socket, sem abrir porta TCP.
  let online=true;
  await page.route('**/*',async route=>{
    if (!online) return route.abort();
    const url=new URL(route.request().url());
    const resposta=await new Promise((resolve,reject)=>{
      const req=http.get({socketPath:path.join(dir,'ayllu.sock'),path:url.pathname,headers:{host:url.host}},res=>{
        let body='';
        res.setEncoding('utf8');
        res.on('data',d=>body+=d);
        res.on('end',()=>resolve({status:res.statusCode,body,headers:{'content-type':res.headers['content-type'],
          'content-security-policy':res.headers['content-security-policy']}}));
      });
      req.on('error',reject);
    });
    return route.fulfill(resposta);
  });
  await page.goto('http://127.0.0.1:14761/');
  const main=page.locator('main');
  await expect(main).toContainText('2 na fila');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
  p.revisaoAtiva={};
  await page.getByRole('button').click();
  await expect(main).toContainText('Em revisão');
  if(process.env.AYLLU_MONITOR_FOTO) await page.screenshot({path:process.env.AYLLU_MONITOR_FOTO});
  online=false;
  await page.getByRole('button').click();
  await expect(page.getByRole('status')).toContainText('Sem conexão');
  await expect(main).toBeEmpty();
});
