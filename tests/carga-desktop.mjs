// Opt-in. Repositórios locais isolados, sem checkout nem execução de código do projeto.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { criarConfigLimpa } from '../build-ts/src/config/settings.js';
import { gerarEquipePorPorte } from '../build-ts/src/config/project-presets.js';

const require = createRequire(import.meta.url);
const { _electron, expect } = require('@playwright/test');
const git = (...args) => execFileSync('git', ['-c','core.hooksPath=/dev/null', ...args], {encoding:'utf8'});

test('20 projetos abertos, 100 agentes cadastrados e saída intensiva no terminal', { timeout:150000 }, async t => {
  const raiz=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'ayllu-fluxo-desktop-')));
  t.after(() => fs.rmSync(raiz,{recursive:true,force:true,maxRetries:6}));
  const dataDir=path.join(raiz,'dados');
  const cfg=criarConfigLimpa();
  cfg.contas=[];
  cfg.projetos=Array.from({length:20}, (_, lote) => {
    const id='repo'+lote, pasta=path.join(raiz,id);
    git('clone','--quiet','--shared','--no-checkout','--template=','--',process.cwd(),pasta);
    git('-C',pasta,'remote','remove','origin');
    return {id,lote,pasta,nome:id,porte:'estudio',agentes:gerarEquipePorPorte('estudio',id,'','')};
  });
  const qt=cfg.projetos.reduce((n,p)=>n+p.agentes.length,0);
  assert.equal(qt,100);
  const db=abrirBancoAyllu({dataDir});
  try {
    db.salvarConfigCompleta(cfg);
    db.salvarOnboarding('pulado');
  } finally { db.fechar(); }
  const app=await _electron.launch({
    executablePath:process.env.AYLLU_TEST_BIN || require('electron'),
    args:['--user-data-dir='+path.join(raiz,'perfil'),...(process.env.AYLLU_TEST_BIN?[]:['.'])],
    env:{...process.env, AYLLU_DATA_DIR:dataDir}, timeout:40000
  });
  t.after(()=>app.close());
  const page=await app.firstWindow();
  const erros=[];
  page.on('pageerror', e=>erros.push(e.message));
  page.on('crash',()=>erros.push('renderer interrompido'));
  page.setDefaultTimeout(15000);
  await expect(page.locator('#abertura')).toBeHidden({timeout:20000});
  await expect(page.locator('[data-card-agente]')).toHaveCount(5,{timeout:15000});
  await page.locator('[data-cli-opcao="shell"] button.cli-new').click();
  const tela=page.locator('#cli-screen');
  await tela.getByRole('textbox',{name:'Terminal input'}).focus();
  const tamanho=Buffer.byteLength(git('ls-tree','-r','HEAD'));
  const hash=git('rev-parse','--short=12','HEAD').trim();
  const n=Math.ceil(3*1024*1024/tamanho);
  const cmd=process.platform==='win32'
    ? '$a=git ls-tree -r HEAD; 1..'+n+' | % { $a }; git rev-parse --short=12 HEAD'
    : 'a=$(git ls-tree -r HEAD); i=0; while [ "$i" -lt '+n+' ]; do echo "$a"; i=$((i+1)); done; git rev-parse --short=12 HEAD';
  await page.keyboard.type(cmd);
  await page.evaluate(()=>{
    const atrasos=[];
    let ultimo=performance.now();
    const timer=setInterval(()=>{
      const agora=performance.now();
      atrasos.push(agora-ultimo);
      ultimo=agora;
    },25);
    window.finalizarMedicao=()=>{ clearInterval(timer); return atrasos; };
  });
  const inicio=performance.now();
  await page.keyboard.press('Enter');
  await expect(tela.locator('.xterm-rows')).toContainText(hash,{timeout:70000});
  const duracao=Math.round(performance.now()-inicio);
  const amostras=await page.evaluate(()=>window.finalizarMedicao());
  amostras.sort((a,b)=>a-b);
  t.diagnostic(JSON.stringify({projetos:20,agentes:qt,bytesGit:n*tamanho,duracao,
    amostras:amostras.length,intervaloP95:Math.round(amostras[Math.ceil(amostras.length*.95)-1]),
    maiorIntervalo:Math.round(amostras.at(-1))}));
  await page.locator('#cli-close').click();
  await page.locator('#confirm-ok').click();
  await expect(page.locator('#cli-start')).toBeEnabled();
  await page.locator('#sel-projeto-hud').click();
  await page.locator('[data-abrir-projeto="repo19"]').click();
  await expect(page.locator('#sel-projeto-hud')).toContainText('repo19');
  assert.deepEqual(erros,[]);
});
