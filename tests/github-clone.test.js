import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
import { clonarGithub, ErroCloneGithub } from '../build-ts/src/services/github-clone.js';

function preparar(t) {
  const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-clone-')));
  t.after(() => fs.rmSync(raiz, {recursive:true, force:true}));
  const destino = path.join(raiz, 'destino local');
  fs.mkdirSync(destino);
  const localizar = nome => path.join(raiz, nome);
  const script = (nome, texto) => fs.writeFileSync(localizar(nome), '#!/usr/bin/env node\n'+texto, { mode:0o755 });
  const controller = new AbortController();
  const clonar = (opcoes = {}) => clonarGithub({
    repositorio:'equipe/loja', destino, localizar, signal:controller.signal, ...opcoes
  });
  return { raiz, destino, clonar, controller, script, listar:()=>fs.readdirSync(destino) };
}

test('clone exige identificador do GitHub e pasta selecionada pelo colaborador', async t => {
  const {clonar, destino, listar}=preparar(t);
  for (const repositorio of ['equipe/../pasta','https://github.com/equipe/loja','equipe/loja.git?x','equipe/..','org/.git','org/.ssh','org/NUL','org/CON.txt','org/loja.','--help','org/a\\b']) {
    await assert.rejects(clonar({repositorio}),/Identificador/);
  }
  await assert.rejects(clonar({destino:'./local'}),/pasta local/);
  await assert.rejects(clonar({bloqueadas:[destino]}),/protegidos/);
  await assert.rejects(clonar({localizar:()=>undefined}),/Instale o Git/);
  await assert.rejects(clonar({signal:AbortSignal.abort()}),/cancelada/);
  assert.deepEqual(listar(),[]);
});

test('clone preserva até diretórios vazios, arquivos e vínculos já existentes', async t => {
  const {clonar, destino, raiz}=preparar(t);
  const alvo=path.join(destino,'loja');
  fs.mkdirSync(alvo);
  await assert.rejects(clonar(),/Já existe/);
  assert.deepEqual(fs.readdirSync(alvo),[]);
  fs.rmdirSync(alvo);
  fs.writeFileSync(alvo,'original');
  await assert.rejects(clonar(),/Já existe/);
  assert.equal(fs.readFileSync(alvo,'utf8'),'original');
  fs.unlinkSync(alvo);
  fs.symlinkSync(raiz,alvo,process.platform === 'win32' ? 'junction':'dir');
  await assert.rejects(clonar(),/protegidos/);
  assert.ok(fs.lstatSync(alvo).isSymbolicLink());
});

const posix={ skip:process.platform==='win32' };
const token='simulado-123';
const autorizado='Authorization: Basic '+Buffer.from('x-access-token:'+token).toString('base64');
const github='https://github.com/equipe/loja.git';

for (const metodo of ['publico','token','cli']) {
  test('clone Git real com transporte local de teste e origem limpa · '+metodo, posix, async t=>{
    const {clonar, destino, raiz, script, listar}=preparar(t);
    const git = execFileSync('which',['git'],{encoding:'utf8'}).trim();
    const origem=path.join(raiz,'origem');
    fs.mkdirSync(origem);
    const executar=(cwd,...args)=>execFileSync(git,['-c','core.hooksPath='+os.devNull,...args],{
      cwd,encoding:'utf8',env:{PATH:process.env.PATH,GIT_CONFIG_GLOBAL:os.devNull,GIT_CONFIG_NOSYSTEM:'1'}
    }).trim();
    executar(origem,'init','-q','-b','main');
    fs.writeFileSync(path.join(origem,'README.md'),'Boas-vindas');
    executar(origem,'add','.');
    executar(origem,'-c','user.name=Teste','-c','user.email=exemplo@example.invalid','commit','-qm','Base');

    script('gh',`
      if (process.argv.slice(2).join(' ') !== 'auth token --hostname github.com') process.exit(1);
      console.log(${JSON.stringify(token)});
    `);
    // Somente o dublê troca o transporte HTTPS por file, mantendo o Git real.
    script('git', `
      const assert=require('node:assert/strict'), {execFileSync}=require('node:child_process');
      const args=process.argv.slice(2), env=process.env;
      assert.equal(env.GIT_ALLOW_PROTOCOL,'https');
      assert.equal(env.GIT_TERMINAL_PROMPT,'0');
      assert.equal(env.GIT_CONFIG_NOSYSTEM,'1');
      assert.equal(env.GH_TOKEN,undefined);
      assert.equal(env.GITHUB_TOKEN,undefined);
      assert.ok(!JSON.stringify(args).includes(${JSON.stringify(token)}));
      assert.ok(!JSON.stringify(args).includes(${JSON.stringify(autorizado)}));
      if(args.includes('clone')){
        assert.deepEqual(args.slice(-3), ['--',${JSON.stringify(github)},'copia']);
        for (const opt of ['--template=','--no-recurse-submodules','http.followRedirects=false','credential.helper=','core.hooksPath=/dev/null']) {
          assert.ok(args.includes(opt));
        }
        assert.equal(env.GIT_CONFIG_VALUE_0,${metodo==='publico'?'undefined':JSON.stringify(autorizado)});
        env.GIT_ALLOW_PROTOCOL='file';
        args.unshift('-c',${JSON.stringify('url.'+pathToFileURL(origem).href+'.insteadOf='+github)});
      } else {
        assert.equal(env.GIT_CONFIG_VALUE_0,undefined);
      }
      execFileSync(${JSON.stringify(git)},args,{env,stdio:'inherit'});
    `);
    const saida=await clonar({config:metodo==='publico'?undefined:{metodo,token:metodo==='cli'?'':token}});
    assert.equal(saida,path.join(destino,'loja'));
    assert.deepEqual(listar(),['loja']);
    assert.equal(fs.readFileSync(path.join(saida,'README.md'),'utf8'),'Boas-vindas');
    assert.equal(executar(saida,'remote','get-url','origin'),github);
    const cfg=fs.readFileSync(path.join(saida,'.git/config'),'utf8');
    assert.ok(!cfg.includes(token) && !cfg.includes(autorizado));
  });
}

test('falhas de login e transporte não devolvem diagnósticos privados nem deixam cópias parciais',posix,async t=>{
  const {clonar, script, listar}=preparar(t);
  script('gh',`console.error('${token}'); process.exit(1);`);
  script('git',`require('node:fs').mkdirSync('copia'); console.error('${token}', process.env.GIT_CONFIG_VALUE_0);process.exit(1);`);
  for (const config of [{metodo:'cli',token:''},{metodo:'token',token},{metodo:'token',token:'inválido\n'}]) {
    await assert.rejects(clonar({config}), erro=>erro instanceof ErroCloneGithub && !erro.message.includes(token) && !erro.message.includes(autorizado));
    assert.deepEqual(listar(),[]);
  }
});

test('clone interrompido encerra o Git e recolhe só a cópia temporária',posix,async t=>{
  const {clonar, script, controller, listar}=preparar(t);
  script('git',`require('node:fs').mkdirSync('copia');require('node:fs').writeFileSync('../pronto','1');setInterval(()=>{},1000);`);
  const resultado=assert.rejects(clonar(),/cancelada/);
  for (let n=0;n<120 && !listar().includes('pronto');n++) await esperar(25);
  controller.abort();
  await resultado;
  assert.deepEqual(listar(),['pronto']);
});

test('recusa origem diferente e preserva pasta criada por outra operação durante o download',posix,async t=>{
  const {clonar, script, listar, destino}=preparar(t);
  for (const criar of [false,true]) {
    script('git',`
      const fs = require('node:fs');
      if (process.argv.includes('clone')) {
        fs.mkdirSync('copia/.git',{recursive:true});
        if (${criar}) fs.mkdirSync('../loja');
      } else console.log(${JSON.stringify(criar ? github : 'https://github.com/outra/loja.git')});
    `);
    await assert.rejects(clonar(),criar?/Já existe/:/origem/);
    assert.deepEqual(listar(),criar?['loja']:[]);
  }
  assert.deepEqual(fs.readdirSync(path.join(destino,'loja')),[]);
});

test('a limpeza de falha não apaga outra pasta que substituiu o diretório temporário',posix,async t=>{
  const {clonar,script,listar,destino}=preparar(t);
  script('git', `
    const fs=require('node:fs'), path=require('node:path');
    const pasta=process.cwd();
    fs.renameSync(pasta,path.resolve(pasta,'../movida'));
    fs.mkdirSync(pasta);
    fs.writeFileSync(path.join(pasta,'preservar'),'original');
    process.exit(1);
  `);
  await assert.rejects(clonar(),ErroCloneGithub);
  const substituta=listar().find(nome=>nome.startsWith('.ayllu-clone-'));
  assert.ok(substituta);
  assert.equal(fs.readFileSync(path.join(destino,substituta,'preservar'),'utf8'),'original');
});
