import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { criarConfigLimpa } from '../build-ts/src/config/settings.js';
import { gerarEquipePorPorte } from '../build-ts/src/config/project-presets.js';

const require = createRequire(import.meta.url);
const { _electron, expect } = require(process.env.AYLLU_PLAYWRIGHT_MODULE || '@playwright/test');
const shots = process.env.AYLLU_ATLAS_SHOTS;

for (const n of [6,30,100]) test('Atlas local com '+n+' pastas e equipes', {
  skip: !process.env.AYLLU_TEST_DESKTOP,timeout:90000
}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'ayllu-atlas-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const dataDir=path.join(dir,'data');
  const db=abrirBancoAyllu({dataDir});
  const cfg=criarConfigLimpa();
  cfg.projetos=Array.from({length:n},(_,lote)=>{
    const id='projeto-'+String(lote+1).padStart(3,'0');
    const pasta=path.join(dir,id);
    fs.mkdirSync(pasta);
    return {id,lote,pasta,nome:['Oficina','Catálogo','Pedidos','Painel','Portal','Estoque','Loja','Pagamentos','Relatórios','Produtos','Clientes','Operações'][lote]||id,
      porte:'agencia',agentes:gerarEquipePorPorte('agencia',id,'A','A')};
  });
  db.salvarConfigCompleta(cfg);
  db.salvarOnboarding('pulado');
  db.fechar();
  const inicio=performance.now();
  const iniciar=()=>_electron.launch({executablePath:require('electron'),
    args:['--user-data-dir='+path.join(dir,'perfil'),'--use-mock-keychain','.'],
    env:{...process.env,AYLLU_DATA_DIR:dataDir},timeout:20000});
  let app=await iniciar();
  let page=await app.firstWindow();
  const loc=s=>page.locator(s);
  const erros=[];
  function observar(){
    page.setDefaultTimeout(6000);
    page.on('pageerror',e=>{erros.push(e.message);console.error(e.message);});
  }
  observar();
  const snap=async nome=>{
    if (!shots) return;
    await page.waitForTimeout(650);
    await page.screenshot({path:path.join(shots,n+'-'+nome+'.png'),scale:'css'});
  };
  try {
    await expect(loc('#projeto-hud-nome')).toHaveText('Oficina',{timeout:22000});
    await expect(loc('#abertura')).toBeHidden({timeout:10000});
    const abertura=Math.round(performance.now()-inicio);
    const mb=await app.evaluate(({app})=>Math.round(app.getAppMetrics().reduce((total,m)=>total+m.memory.workingSetSize,0)/1024));
    await loc('#atlas-abrir').click();
    await expect(loc('.atlas-linha')).toHaveCount(n);
    await expect(loc('[data-cidade]')).toHaveCount(Math.ceil(n/6));
    const p95=await page.evaluate(()=>{
      const tempos=[];
      const input=document.querySelector('#atlas-busca');
      for(let i=0;i<40;i++){
        input.value=['','projeto-0','oficina','projeto-099'][i%4];
        const a=performance.now();
        input.dispatchEvent(new Event('input'));
        document.querySelector('#atlas-lista').getBoundingClientRect();
        tempos.push(performance.now()-a);
      }
      return tempos.sort((a,b)=>a-b)[37];
    });
    console.log({n,abertura,mb,p95});
    assert.ok(p95<200);
    await loc('#atlas-busca').fill('oficina');
    await loc('[data-acao=favorito]').click();
    await loc('[data-filtro=todos]').click();
    if(n===30){
      const cdp=await page.context().newCDPSession(page);
      for(const width of [1024,1366,1920]) {
        await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false});
        assert.ok(await page.evaluate(()=>['#atlas','#topbar','#atlas-lista'].every(id=>{
          const e=document.querySelector(id);return e.scrollWidth<=e.clientWidth+1;
        })), 'overflow em '+width);
        await snap('atlas-'+width);
      }
      await cdp.send('Emulation.clearDeviceMetricsOverride');
    }
    await loc('#atlas-fechar').click();
    await loc('#btn-visao-cidade').click();
    await snap('baia');
    if(n===6){
      await loc('#adicionar-pasta').click();
      await expect(loc('#lote-cidade')).toHaveValue('1');
      const pasta=path.join(dir,'Setimo');fs.mkdirSync(pasta);
      await loc('#lote-pasta').fill(pasta);
      await loc('#btn-confirmar-lote').click();
      await expect(loc('#projeto-hud-nome')).toHaveText('Setimo');
      await loc('#btn-visao-cidade').click();
    } else await loc('#regiao-proxima').click();
    await expect(loc('#regiao-numero')).toContainText('2 /');
    await snap('vila');
    if(n>6){
      await loc('#regiao-proxima').click();
      await expect(loc('#regiao-numero')).toContainText('3 /');
      await snap('serra');
    }
    await loc('#regiao-atual').click();
    await loc('[data-filtro=favoritos]').click();
    await expect(loc('.atlas-linha')).toHaveCount(1);
    await loc('[data-acao=editar]').click();
    await loc('[data-acao=arquivo]').click();
    await loc('[data-acao=arquivar]').click();
    await expect(loc('.atlas-linha')).toHaveCount(0);
    await loc('[data-filtro=arquivos]').click();
    await loc('[data-acao=restaurar]').click();
    await expect(loc('.atlas-linha')).toHaveCount(0);
    await loc('[data-filtro=favoritos]').click();
    await loc('[data-acao=editar]').click();
    const destino=String(Math.ceil((n===6?7:n)/6));
    await loc('.atlas-editar select').selectOption(destino);
    await loc('[data-acao=abrir]').click();
    await expect(loc('#projeto-hud-nome')).toHaveText('Oficina');
    if (n===6) {
      await app.close();
      app=await iniciar();page=await app.firstWindow();observar();
      await expect(loc('#abertura')).toBeHidden({timeout:15000});
      await expect(loc('#projeto-hud-nome')).toHaveText('Oficina');
      await loc('#btn-visao-cidade').click();
      await expect(loc('#regiao-numero')).toHaveText('3 / 3');
    }
    assert.deepEqual(erros,[]);
  } catch(e) {await snap('erro').catch(()=>{});throw e;}
  finally {await app.close();}
});
