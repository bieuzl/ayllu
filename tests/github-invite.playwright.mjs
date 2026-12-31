import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { criarConfigLimpa } from '../build-ts/src/config/settings.js';
import { gerarEquipePorPorte } from '../build-ts/src/config/project-presets.js';

const require = createRequire(import.meta.url);
const { _electron, expect } = require(process.env.AYLLU_PLAYWRIGHT_MODULE || '@playwright/test');
const internet = process.env.AYLLU_GITHUB_INTERNET==='1';
const privado = process.env.AYLLU_GITHUB_PRIVADO;
const demo = process.env.AYLLU_GITHUB_DEMO==='1', real = demo || !!privado || process.env.AYLLU_GITHUB_PUBLICO==='1';

test('Do convite à cópia local em dois perfis do Electron', {
  skip:!process.env.AYLLU_TEST_DESKTOP || (process.platform!=='darwin' && !real), timeout:demo?Infinity:150000
}, async t=>{
  const raiz=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'ayllu-git-sala-')));
  const apps=new Set(), erros=[];
  t.after(async()=>{
    try { await Promise.all([...apps].map(app=>app.close())); }
    finally { fs.rmSync(raiz,{recursive:true,force:true,maxRetries:6}); }
  });
  const destino=path.join(raiz,'destino'), origem=path.join(raiz,'host','loja'), bin=path.join(raiz,'bin');
  const repo = privado || 'octocat/hello-world';
  assert.match(repo,/^[a-zA-Z0-9-]+\/[a-zA-Z0-9_][a-zA-Z0-9._-]*$/);
  assert.ok(!privado || !demo, 'O ensaio privado exige encerramento e limpeza automáticos.');
  const nomeRepo=repo.split('/')[1], copia=path.join(destino,nomeRepo), url='https://github.com/'+repo+'.git';
  for (const dir of [destino,origem,bin]) fs.mkdirSync(dir,{recursive:true});
  const git=(cwd,...args)=>execFileSync('git',['-c','core.hooksPath=/dev/null',...args],{cwd,encoding:'utf8'}).trim();
  git(origem,'init','--quiet','--template=');
  git(origem,'remote','add','origin',url);
  if (!real) {
    fs.writeFileSync(path.join(origem,'README'),'Projeto local');
    git(origem,'add','README');
    git(origem,'-c','user.email=ana@example.invalid','-c','user.name=Ana','commit','-q','--no-gpg-sign','-m','Inicial');
    // Apenas a chamada de rede é substituída. A autorização e o cadastro passam pelo app.
    fs.writeFileSync(path.join(bin,'git'),`#!/bin/sh
case "$*" in
  *" clone "*" ${url} copia")
    test -n "$GIT_CONFIG_VALUE_0" || exit 45
    unset GIT_CONFIG_COUNT GIT_CONFIG_KEY_0 GIT_CONFIG_VALUE_0
    export GIT_ALLOW_PROTOCOL=file
    /usr/bin/git clone --quiet --template= --no-local "${origem}" copia || exit 42
    exec /usr/bin/git -C copia remote set-url origin "${url}" ;;
  *) exec /usr/bin/git "$@" ;;
esac
`,{mode:0o700});
    fs.writeFileSync(path.join(bin,'gh'),`#!/bin/sh
case "$*" in
  "auth login"*) echo "ABCD-1234" >&2; while test ! -e "${bin}/ok"; do sleep 0.1; done ;;
  "auth status"*) test -e "${bin}/ok" ;;
  "auth token"*) test -e "${bin}/ok" && echo fixture-somente-local ;;
  *) exit 1 ;;
esac
`,{mode:0o700});
  }
  async function iniciar(id) {
    const dir=path.join(raiz,id), dataDir=path.join(dir,'dados');
    const cfg=criarConfigLimpa();
    cfg.contas=[];
    if (!real) cfg.ambiente.extraPathCli=bin;
    const pasta=path.join(dir,'loja');
    fs.mkdirSync(pasta,{recursive:true});
    cfg.projetos=[{id:'loja',nome:id==='host'?'Hello World':'Oficina',lote:0,pasta,porte:'agencia',agentes:gerarEquipePorPorte('agencia','loja','','')}];
    if (internet && id==='visita') cfg.projetos=[];
    const banco=abrirBancoAyllu({dataDir});
    banco.salvarConfigCompleta(cfg);
    banco.salvarOnboarding('pulado');
    banco.fechar();
    const env={...process.env,AYLLU_DATA_DIR:dataDir,GH_CONFIG_DIR:path.join(dir,'gh')};
    delete env.AYLLU_GITHUB_PRIVADO;
    if (privado && id==='visita') {
      if (process.env.GH_CONFIG_DIR) env.GH_CONFIG_DIR=process.env.GH_CONFIG_DIR;
      else delete env.GH_CONFIG_DIR;
    }
    delete env.GH_TOKEN;
    delete env.GITHUB_TOKEN;
    const executavel=process.env.AYLLU_GITHUB_APP;
    const app=await _electron.launch({executablePath:executavel || require('electron'),env,
      args:['--lang=pt-BR','--user-data-dir='+path.join(dir,'perfil'),...(real?[]:['--use-mock-keychain']),...(executavel?[]:['.'])],timeout:24000});
    apps.add(app);
    app.on('close',()=>apps.delete(app));
    const page=await app.firstWindow();
    page.on('pageerror',e=>{erros.push(e.message); console.error(e.message);});
    page.setDefaultTimeout(9500);
    const l=s=>page.locator('#equipe-'+s);
    const shot=async nome=>{
      if (!privado && process.env.AYLLU_ATLAS_SHOTS) await page.screenshot({path:path.join(process.env.AYLLU_ATLAS_SHOTS,nome+'.png'),scale:'css'});
    };
    await expect(page.locator('#abertura')).toBeHidden({timeout:18000});
    if (cfg.projetos.length) await expect(page.locator('#cli-panel')).toBeVisible();
    await l('ativa').click();
    return {app,page,l,shot};
  }
  const h=await iniciar('host'), v=await iniciar('visita');
  await h.l('sala-nome').fill('Hello World');
  await h.l('apelido').fill('Gabriel');
  await expect(h.l('lan')).toBeHidden();
  if (internet) {
    await h.l('rede').selectOption('internet');
    await expect(h.l('permitir-lan')).not.toBeChecked();
    await expect(h.l('rede-info')).toContainText('No mesmo Wi-Fi');
    if (process.env.AYLLU_GITHUB_SEM_LAN!=='1') {
      await h.l('permitir-lan').check();
      await expect(h.l('rede-info')).toContainText('endereço de rede local');
    }
  }
  await expect(h.l('origem-permissao')).toBeHidden();
  await h.l('permissao').selectOption('colaborador');
  await h.l('origem-permissao').selectOption('loja');
  await expect(h.l('origem-permissao-info')).toHaveText('github.com/'+repo);
  await h.shot('01-convite');
  await h.l('gerar').click();
  await expect(h.l('convite')).toBeVisible({timeout:40000}).catch(async err=>{
    console.error(await h.l('erro').textContent());
    throw err;
  });
  const convite=await h.l('convite').inputValue();
  if (internet) assert.ok(convite.startsWith('ayllu://sala/1/internet/'));
  assert.ok(convite.startsWith('ayllu://') && !convite.includes(repo));
  await v.l('aba-entrar').click();
  await v.l('link').fill(convite);
  await v.l('visitante').fill('Ana');
  await v.l('participar button').click();
  await v.l('repo').waitFor({state:'visible',timeout:40000}).catch(async()=>{
    throw new Error(await v.l('erro').textContent() || 'Oferta indisponível');
  });
  await expect(v.l('repo')).toHaveText('github.com/'+repo);
  await expect(v.l('clonar')).toBeVisible();
  await expect(v.l('projeto')).toHaveValue('');
  assert.deepEqual(fs.readdirSync(destino),[]);
  await v.shot('02-colaborador');
  if (!demo) {
    await h.l('papel').selectOption('colaborador');
    await h.l('origem-papel').selectOption('loja');
    await expect(h.l('origem-papel-info')).toHaveText('github.com/'+repo);
    await h.l('convidar button').click();
    await expect(h.l('origem-papel')).toBeHidden();
    await expect(h.l('convite')).toBeVisible();
    assert.ok((await h.l('convite').inputValue())!==convite);
    await v.l('metodo').selectOption('token');
    await v.l('token-unico input').fill('valor-local-de-teste');
    await v.l('pausar').click();
    await expect(v.l('github')).toBeHidden();
    await expect(v.l('token-unico input')).toHaveValue('');
    await expect(v.l('pausar')).toHaveText('Retomar');
    await v.l('pausar').click();
    await expect(v.l('clonar')).toBeVisible();
    await expect(v.l('metodo')).toHaveValue('publico');
  }
  if (demo) {
    await v.app.evaluate(({BrowserWindow,app})=>{
      app.focus({steal:true});
      BrowserWindow.getAllWindows()[0].focus();
    });
    await Promise.race([...apps].map(app=>app.waitForEvent('close',{timeout:0})));
    return;
  }
  await v.app.evaluate(({dialog})=>{dialog.showOpenDialog=async()=>({canceled:true,filePaths:[]});});
  await v.l('clonar').click();
  await expect(v.l('git-status')).toContainText('cancelada');
  assert.deepEqual(fs.readdirSync(destino),[]);
  await v.app.evaluate(({dialog},dir)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[dir]});},destino);
  fs.mkdirSync(copia);
  await v.l('clonar').click();
  await expect(v.l('git-status')).toContainText('Já existe');
  fs.rmdirSync(copia);
  if (!real || privado) {
    await v.l('clonar').click();
    await expect(v.l('git-status')).toContainText('permissão');
    assert.deepEqual(fs.readdirSync(destino),[]);
  }
  if (privado) {
    await expect(v.l('metodo').locator('option[value=cli]')).toHaveCount(1);
    await v.l('metodo').selectOption('cli');
  } else if (!real) {
    await v.l('conectar-github').click();
    await expect(v.l('dispositivo code')).toHaveText('ABCD-1234');
    fs.writeFileSync(path.join(bin,'ok'),'');
    await expect(v.l('metodo')).toHaveValue('cli',{timeout:12000});
    await expect(v.l('dispositivo')).toBeHidden();
  }
  await v.l('clonar').click();
  await expect(v.l('clonado')).toBeVisible({timeout:30000}).catch(async err=>{
    console.error(await v.l('git-status').textContent());
    throw err;
  });
  if (!privado) await expect(v.l('projeto')).toHaveValue(/^hello-world-/);
  else await expect(v.l('projeto')).not.toHaveValue('');
  assert.equal(git(copia,'remote','get-url','origin'),url);
  if (privado) {
    assert.ok(fs.existsSync(path.join(copia,'.git','HEAD')));
    assert.ok(!/extraheader|authorization|credential/i.test(fs.readFileSync(path.join(copia,'.git','config'),'utf8')));
  } else assert.ok(fs.existsSync(path.join(copia,'README')));
  assert.ok(!fs.readFileSync(path.join(copia,'.git','config'),'utf8').includes('fixture-somente-local'));
  await expect(v.l('publicando')).toBeHidden();
  await expect(v.l('publicar')).toBeDisabled();
  await v.shot('03-clonado');
  if (privado) {
    assert.deepEqual(erros,[]);
    return; // Sem abrir terminal, iniciar agentes ou executar código clonado.
  }
  await v.l('clonado button').click();
  await expect(v.page.locator('#equipe')).toBeHidden();
  await expect(v.page.locator('#sel-projeto-hud')).toContainText('hello-world');
  if (real && !demo && process.env.AYLLU_GITHUB_TERMINAL === '1') {
    // Apenas o exemplo público. O caso privado termina antes de abrir o projeto.
    assert.equal(repo, 'octocat/hello-world');
    const head = git(copia, 'rev-parse', '--short=10', 'HEAD');
    await v.page.locator('[data-cli-opcao="shell"] button.cli-new').click({ timeout: 15000 });
    const terminal = v.page.locator('#cli-screen');
    await terminal.getByRole('textbox', { name: 'Terminal input' }).focus();
    await v.page.keyboard.type('git rev-parse --short=10 HEAD');
    await v.page.keyboard.press('Enter');
    await expect(terminal.locator('.xterm-rows')).toContainText(head, { timeout: 10000 });
    t.diagnostic('HEAD confirmado no terminal do projeto público ' + head);
    await v.page.locator('#cli-close').click();
    await v.page.locator('#confirm-ok').click();
    await expect(v.page.locator('#cli-start')).toBeEnabled();
  }
  assert.deepEqual(erros,[]);
});
