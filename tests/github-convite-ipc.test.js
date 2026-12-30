import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registrarGithubConvite } from '../electron/github-convite.js';

const posix = { skip:process.platform === 'win32' };
const cancelado = { ok:false, cancelado:true };
const repositorio = 'equipe/loja';

function preparar(t) {
  const pasta = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'ayllu-ipc-convite-')));
  t.after(() => rmSync(pasta, { recursive:true, force:true }));
  const salaId = randomUUID();
  const permissao = new AbortController();
  const oferta = t.mock.fn((sala, repo) => sala === salaId && repo === repositorio ? permissao.signal : null);
  const frame = { url:'http://127.0.0.1:5410/' };
  const mensagens = [];
  const sender = { mainFrame:frame, send:(...args) => mensagens.push(args), isDestroyed:() => false };
  const evento = { sender, senderFrame:frame };
  const validar = e => {
    if (e.senderFrame.url !== frame.url) throw new Error('origem recusada');
  };
  const servico = {
    localizar:nome => path.join(pasta, nome),
    status:() => ({ cliAutenticada:true }),
    github:() => ({ metodo:'token', token:'segredo-simulado' }),
    atualizar:t.mock.fn(), adicionar:t.mock.fn(() => 'id-local'), pasta:t.mock.fn()
  };
  const selecionar = { canceled:false, filePaths:[pasta] };
  const escolher = t.mock.fn(() => selecionar);
  let atender;
  const ipcMain = {
    removeHandler() {},
    handle(canal, fn) {
      assert.equal(canal, 'ayllu:github-convite');
      atender = fn;
    }
  };
  registrarGithubConvite({ ipcMain, validar, oferta, servico, escolher });
  const enviar = (acao, dados = {}, origem = evento) => atender(origem, { acao, salaId, repositorio, ...dados });
  const script = (nome, texto) => writeFileSync(path.join(pasta,nome), '#!/usr/bin/env node\n'+texto, { mode:0o755 });
  return { enviar, evento, mensagens, servico, oferta, permissao, escolher, selecionar, script, pasta };
}

test('IPC recusa outra origem, subframe, pasta injetada e oferta de outra sala ou outro repositório', async t => {
  const { enviar, evento, escolher, oferta } = preparar(t);
  const remoto = { url:'https://example.invalid/' };
  const pedido = { metodo:'publico' };
  for (const e of [
    { sender:{ mainFrame:remoto }, senderFrame:remoto },
    { ...evento, senderFrame:{ ...evento.senderFrame } }
  ]) assert.equal((await enviar('clonar', pedido, e)).ok, false);
  for (const invalido of [{ destino:'/tmp' }, { pasta:'/tmp' }, { repositorio:'../app' }, { salaId:'invalido' }]) {
    assert.equal((await enviar('clonar', { ...pedido, ...invalido })).ok, false);
  }
  assert.equal(oferta.mock.callCount(), 0);
  for (const invalido of [{ salaId:randomUUID() }, { repositorio:'equipe/outro' }]) {
    assert.equal((await enviar('clonar', { ...pedido, ...invalido })).ok, false);
  }
  assert.equal(escolher.mock.callCount(), 0);
});

test('IPC expõe apenas disponibilidade de credenciais e recusa métodos indisponíveis', async t => {
  const { enviar, servico, escolher } = preparar(t);
  assert.deepEqual(await enviar('estado'), { ok:true, cli:true, autenticado:true, salvo:true });
  servico.github = () => undefined;
  servico.localizar = () => undefined;
  servico.status = () => null;
  assert.deepEqual(await enviar('estado'), { ok:true, cli:false, autenticado:false, salvo:false });
  assert.equal((await enviar('conectar')).ok, false);
  for (const metodo of ['salvo','token']) assert.equal((await enviar('clonar', { metodo })).ok, false);
  assert.equal(escolher.mock.callCount(), 0);
});

test('IPC respeita o cancelamento do seletor e a revogação da sala durante a escolha da pasta', async t => {
  const { enviar, escolher, permissao, servico, selecionar } = preparar(t);
  escolher.mock.mockImplementationOnce(() => ({ canceled:true, filePaths:[] }));
  const clonar = () => enviar('clonar', { metodo:'publico' });
  assert.deepEqual(await clonar(), cancelado);
  const dialogo = Promise.withResolvers();
  escolher.mock.mockImplementationOnce(() => dialogo.promise);
  const emCurso = clonar();
  permissao.abort();
  dialogo.resolve(selecionar);
  assert.deepEqual(await emCurso, cancelado);
  assert.equal((await enviar('estado')).ok, false);
  assert.equal((await clonar()).ok, false);
  assert.equal(escolher.mock.callCount(), 2);
  assert.equal(servico.adicionar.mock.callCount(), 0);
});

test('IPC cancela operação pendente, rejeita concorrência e libera nova tentativa', async t => {
  const { enviar, escolher, servico, selecionar } = preparar(t);
  const dialogo = Promise.withResolvers();
  escolher.mock.mockImplementationOnce(() => dialogo.promise);
  const pendente = enviar('clonar', { metodo:'publico' });
  const segunda = await enviar('clonar', { metodo:'publico' });
  assert.equal(segunda.ok, false);
  assert.equal(escolher.mock.callCount(), 1);
  assert.deepEqual(await enviar('cancelar'), cancelado);
  dialogo.resolve(selecionar);
  assert.deepEqual(await pendente, cancelado);
  escolher.mock.mockImplementationOnce(() => ({ canceled:true, filePaths:[] }));
  assert.deepEqual(await enviar('clonar', { metodo:'publico' }), cancelado);
  assert.equal(escolher.mock.callCount(), 2);
  assert.equal(servico.adicionar.mock.callCount(), 0);
});

const login = [
  "const args = process.argv.slice(2);",
  "if (args.slice(0,2).join(' ') !== 'auth login' || !args.includes('github.com') || !args.includes('--web') || !args.includes('--skip-ssh-key')) process.exit(1);",
  "console.error('segredo-simulado\\n! First copy your one-time code: \\x1b[1mABCD-1234\\x1b[0m');",
  "console.error('ABCD-1234\\nhttps://github.com/login/device');"
].join('\n');

test('IPC envia só o código de uso único uma vez, sem saídas brutas ou credenciais', posix, async t => {
  const { enviar, mensagens, script, servico } = preparar(t);
  script('gh', login);
  assert.deepEqual(await enviar('conectar'), { ok:true });
  assert.deepEqual(mensagens, [['ayllu:github-codigo','ABCD-1234']]);
  assert.equal(servico.atualizar.mock.callCount(), 1);
  script('gh', "console.error('segredo-simulado'); process.exit(1);");
  const erro = await enviar('conectar');
  assert.equal(erro.ok, false);
  assert.doesNotMatch(JSON.stringify(erro), /segredo-simulado/);
  assert.equal(mensagens.length, 1);
  assert.equal(servico.atualizar.mock.callCount(), 1);
});

test('IPC não envia código a uma janela que navegou durante o login', posix, async t => {
  const { enviar, evento, mensagens, script } = preparar(t);
  script('gh', login);
  const pendente = enviar('conectar');
  evento.sender.mainFrame = { url:'https://example.invalid/' };
  await pendente;
  assert.deepEqual(mensagens, []);
});

test('IPC interrompe a autenticação em curso após revogação da oferta', posix, async t => {
  const { enviar, evento, servico, permissao, script } = preparar(t);
  script('gh', login + '\nsetTimeout(() => process.exit(1), 5000);');
  evento.sender.send = t.mock.fn(() => permissao.abort());
  assert.deepEqual(await enviar('conectar'), cancelado);
  assert.equal(evento.sender.send.mock.callCount(), 1);
  assert.equal(servico.atualizar.mock.callCount(), 0);
  assert.equal((await enviar('conectar')).ok, false);
});

for (const metodo of ['publico','cli','salvo','token']) {
  test('IPC abre só a cópia escolhida e devolve apenas o ID do projeto · '+metodo, posix, async t => {
    const { enviar, script, servico, escolher, pasta } = preparar(t);
    const credencial = { cli:'cli-simulado', salvo:'segredo-simulado', token:'manual-simulado' }[metodo];
    const cabecalho = credencial && 'Authorization: Basic '+Buffer.from('x-access-token:'+credencial).toString('base64');
    script('gh', "console.log('cli-simulado');");
    script('git', [
      "if (process.argv.includes('clone')) {",
      "  require('node:assert/strict').equal(process.env.GIT_CONFIG_VALUE_0, "+JSON.stringify(cabecalho)+");",
      "  require('node:fs').mkdirSync('copia/.git', {recursive:true});",
      "} else console.log('https://github.com/equipe/loja.git');"
    ].join('\n'));
    const pedido = metodo === 'token' ? { metodo, token:credencial } : { metodo };
    assert.deepEqual(await enviar('clonar', pedido), { ok:true, projetoId:'id-local' });
    assert.deepEqual(escolher.mock.calls[0].arguments, [repositorio]);
    assert.equal(servico.adicionar.mock.callCount(), 1);
    assert.deepEqual(servico.adicionar.mock.calls[0].arguments, [path.join(pasta,'loja'),'loja']);
  });
}
