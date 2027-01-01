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

test('Barra do desktop · Conta, Equipes, teclado e tamanhos de janela',{skip:!process.env.AYLLU_TEST_DESKTOP, timeout:60000},async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ayllu-barra-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}));
  const dataDir=path.join(dir,'dados');
  const config=criarConfigLimpa();
  const pasta=path.join(dir,'projeto');
  fs.mkdirSync(pasta);
  config.projetos=[{id:'loja',pasta,lote:0,nome:'Catálogo de produtos e estoque',porte:'agencia',agentes:gerarEquipePorPorte('agencia','loja','A','A')}];
  const db=abrirBancoAyllu({dataDir});
  db.salvarConfigCompleta(config);
  db.salvarOnboarding('pulado');
  db.fechar();
  // A navegação parte do perfil de teste, mesmo quando a suíte também verifica o login real.
  const env = { ...process.env, AYLLU_DATA_DIR: dataDir };
  delete env.AYLLU_TEST_SUPABASE;
  const app=await _electron.launch({executablePath:require('electron'),
    args:['--user-data-dir='+path.join(dir,'perfil'),'--use-mock-keychain','.'],
    env,timeout:20000});
  t.after(()=>app.close());
  const page=await app.firstWindow();
  page.setDefaultTimeout(6000);
  const erros=[];
  page.on('pageerror',e=>erros.push(e.message));
  const l=id=>page.locator('#'+id);
  const foto=async(nome,topo=false)=>{
    if(shots)await page.screenshot({scale:'css',path:path.join(shots,nome+'.png'),
      ...topo?{clip:{x:0,y:0,width:await page.evaluate(()=>innerWidth),height:55}}:{}});
  };
  await expect(l('conta-abrir')).toHaveClass(/conectado/,{timeout:15000});
  await expect(l('abertura')).toBeHidden({timeout:15000});
  await expect(l('k-total')).toHaveText(String(config.projetos[0].agentes.length));
  await expect(l('k-trab')).toHaveText('0');
  await l('conta-abrir').press('ArrowDown');
  await expect(l('conta-preferencias')).toBeFocused();
  await expect(l('conta-id')).toContainText('@integrante.teste');
  await foto('barra-conta');
  await page.keyboard.press('Escape');
  await expect(l('conta-abrir')).toBeFocused();
  await l('conta-abrir').press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(l('pane-perfil')).toBeVisible();
  await expect(l('perfil-hero-handle')).toHaveText('@integrante.teste');
  await expect(l('perfil-desconectado')).toBeHidden();
  await expect(l('perfil-conectado')).toBeVisible();
  await foto('conta');
  if (process.platform === 'darwin') {
    await l('perfil-foto-arquivo').setInputFiles(path.resolve('public/ayllu-mark.png'));
    await expect(l('perfil-foto-salvar')).toBeEnabled();
    await expect(l('conta-avatar').locator('img')).toHaveCount(0);
    await l('perfil-foto-salvar').click();
    await expect(l('perfil-foto-remover')).toBeVisible();
    await expect(l('conta-avatar').locator('img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
    await foto('conta-foto');
    await l('perfil-foto-remover').click();
    await expect(l('conta-avatar').locator('img')).toHaveCount(0);
  }
  await l('btn-voltar-app').click();
  await expect(l('conta-abrir')).toBeFocused();
  await l('conta-abrir').press('ArrowDown');
  await expect(l('conta-preferencias')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(l('pane-perfil')).toBeVisible();
  await page.locator('[data-pane="pane-geral"]').click();
  await expect(l('pane-geral')).toBeVisible();
  await page.locator('[data-sub="sub-ger-aparencia"]').click();
  const ajustavel = await l('apr-terminal').isEnabled();
  if (ajustavel) {
    await l('apr-agentes').press('Home');
    await l('apr-terminal').press('End');
    await expect(l('apr-terminal-valor')).toHaveText('45%');
    await foto('aparencia');
  }
  await l('btn-voltar-app').click();
  await l('equipe-ativa').click();
  await expect(l('conta-menu')).toBeVisible();
  await expect(l('btn-salas-equipe')).toBeVisible();
  await foto('equipes');
  await l('conta-menu').click();
  await expect(l('conta-espacos')).toBeVisible();
  await l('espacos-fechar').click();
  if (process.platform === 'darwin' && ajustavel) {
    await page.locator('[data-cli-opcao="shell"] .cli-new').click();
    const viewport = page.locator('#cli-screen .xterm-viewport');
    await expect(viewport).toBeVisible();
    await expect(viewport).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await expect(l('painel-cmd')).toHaveCSS('background-color','rgba(19, 20, 23, 0.55)');
    await expect(l('painel-esq')).toHaveCSS('background-color','rgb(19, 20, 23)');
  }
  const problemas=[];
  for(const largura of [1380,1152,1024,900,820,740,650]){
    await app.evaluate(({BrowserWindow},w)=>{
      const janela=BrowserWindow.getAllWindows()[0];
      janela.setMinimumSize(560,500);
      janela.setContentSize(w,720);
    },largura);
    await page.waitForFunction(w=>Math.abs(innerWidth-w)<2,largura);
    await foto('barra-'+largura,true);
    await l('sel-projeto-hud').click();
    for (const ids of [['atlas-abrir','atlas-menu'], ['adicionar-pasta','projeto-adicionar']]) {
      const visiveis = await Promise.all(ids.map(id => l(id).isVisible()));
      assert.equal(visiveis.filter(Boolean).length,1,ids.join('/')+' em '+largura);
    }
    await page.keyboard.press('Escape');
    await expect(l('comandos-hud')).toBeVisible();
    await expect(l('btn-topbar-recursos')).toBeVisible();
    await expect(l('btn-notificacoes')).toBeVisible();
    await expect(l('conta-preferencias')).toBeHidden();
    await l('conta-abrir').click();
    await expect(l('conta-preferencias')).toBeVisible();
    await expect(l('btn-ajuda')).toBeVisible();
    await page.keyboard.press('Escape');
    const falhas=await page.evaluate(()=>{
      const itens=document.querySelectorAll('#topbar :is(button,.prune-switch,#box-trab):not([popover] *)');
      const visiveis=[...itens].filter(el=>el.getClientRects().length).map(el=>({id:el.id||el.className,r:el.getBoundingClientRect()})).sort((a,b)=>a.r.x-b.r.x);
      return visiveis.filter(({r},i)=>r.right>innerWidth||r.width<12||i>0&&r.left<visiveis[i-1].r.right-1).map(a=>a.id);
    });
    if(falhas.length)problemas.push({largura,falhas});
  }
  assert.deepEqual(problemas,[]);
  assert.deepEqual(erros,[]);
});
