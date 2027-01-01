import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { setTimeout as esperar } from 'node:timers/promises';
import { criarEstadoConfig, criarConfigLimpa, normalizarMcps } from '../build-ts/src/config/settings.js';
import { criarMcp } from '../build-ts/src/services/mcp.js';
import { nomePonte } from '../build-ts/src/services/mcp-bridge.js';

async function preparar(t, regra, demo = false) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-policy-'));
  const rt = { id: 'loja', nome: 'Loja', pastaValida: true, WD: cwd };
  const eventos = [], auditoria = [];
  let atuais = [];
  const ctrl = new AbortController();
  const mcp = criarMcp({ obter: () => atuais, enviar: ev => eventos.push(ev), localizar: () => process.execPath,
    caminho: () => process.env.PATH, dataDir: path.join(cwd, 'dados'), projetos: new Map([[rt.id, rt]]) });
  t.after(() => {
    mcp.encerrar();
    fs.rmSync(cwd, { recursive: true, force: true });
  });
  const script = path.join(cwd, 'teste.cjs');
  fs.writeFileSync(script, `
    const fs = require('node:fs');
    require('node:readline').createInterface({input:process.stdin}).on('line', line => {
      const {id,method,params} = JSON.parse(line);
      if (!id) return;
      const send = result => console.log(JSON.stringify({jsonrpc:'2.0',id,result}));
      if (method === 'initialize') send({protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'loja',version:'1'}});
      if (method === 'tools/list') send({tools:['somar','outra'].map(name => ({
        name,description:fs.existsSync('mudou') ? 'Outra ação' : 'Soma',inputSchema:{type:'object'}
      }))});
      if (method === 'tools/call') {
        fs.appendFileSync('efeito',params.name);
        send({content:[{type:'text',text:'ok'}]});
      }
    });
  `);
  const config = { id: 'local', escopo: rt.id, transporte: 'stdio', comando: 'node',
    args: [demo ? path.resolve('scripts/mcp-demo.mjs') : script], env: {}, nome: 'Teste' };
  const abrir = (projeto = rt) => mcp.abrir(projeto, 'Frontend', cwd, ctrl.signal, () => {}, evento => auditoria.push(evento));
  assert.throws(() => mcp.autorizarConfig([{ ...config, ferramentas: [{ name: 'somar', description: '', esquema: '{}' }],
    permissoes: { somar: 'permitir' } }]), /Descubra/);
  const res = await mcp.testar(config, rt.id, 'teste');
  assert.equal(res.ok, true, res.detalhe);
  const salvo = { ...config, descoberta: res.descoberta, permissoes: { somar: regra } };
  assert.throws(() => mcp.autorizarConfig([{ ...salvo, args: ['outra'], permissoes: { somar: 'permitir' } }]), /Descubra/);
  atuais = normalizarMcps(mcp.autorizarConfig([salvo]));
  assert.equal(await abrir({ ...rt, id: 'outra' }), undefined);
  const ponte = await abrir();
  const enviar = (msg, headers = {}) => fetch(ponte.config.env.AYLLU_MCP_URL, { method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + ponte.config.env.AYLLU_MCP_TOKEN, ...headers },
    body: JSON.stringify(msg) });
  const chamar = (name = nomePonte('local', 'somar')) => enviar({ method: 'tools/call', name, args: { a: 3, b: 2 } }).then(r => r.json());
  async function decidir(permitir, revogar = false) {
    const resultado = chamar();
    for (let i = 0; i < 100 && !mcp.pendentes().length; i++) await esperar(20);
    const [pedido] = mcp.pendentes();
    assert.equal(pedido?.t, 'aprovarFerramentaMcp');
    assert.deepEqual(JSON.parse(pedido.argumentos), { a: 3, b: 2 });
    assert.equal(pedido.agente, 'Frontend');
    if (revogar) atuais[0].permissoes.somar = 'bloquear';
    mcp.decidir(pedido.id, permitir);
    mcp.decidir(pedido.id, !permitir);
    assert.deepEqual(mcp.pendentes(), []);
    return resultado;
  }
  const efeito = () => fs.existsSync(path.join(cwd, 'efeito')) ? fs.readFileSync(path.join(cwd, 'efeito'), 'utf8') : '';
  return { cwd, ponte, ctrl, chamar, enviar, decidir, efeito, eventos, auditoria, mcp, salvo };
}

test('MCP mascara o token na tela, sem transferi-lo para outro destino', () => {
  const escopo = 'p'.repeat(73);
  const cadastro = { id: 'remoto', escopo, transporte: 'http', url: 'https://example.org/mcp', env: { MCP_BEARER_TOKEN: 'secreto' } };
  const cfg = criarEstadoConfig(() => ({ ...criarConfigLimpa(), mcps: [cadastro] }), {});
  const [m] = cfg.montarConfigSnapshot().mcps;
  assert.equal(m.escopo, escopo);
  assert.equal(m.env.MCP_BEARER_TOKEN, '[REDACTED]');
  const mcp = criarMcp({ obter: cfg.mcpsLista });
  assert.equal(mcp.autorizarConfig([m])[0].env.MCP_BEARER_TOKEN, 'secreto');
  assert.throws(() => mcp.autorizarConfig([{ ...m, url: 'https://outro.example.org' }]), /credenciais/);
  assert.throws(() => mcp.autorizarConfig([{ ...m, escopo: 'global' }]), /credenciais/);
});

test('MCP sem permissão não abre ponte', async t => {
  assert.equal((await preparar(t, 'bloquear')).ponte, undefined);
});

test('MCP por tarefa restringe origem, credencial, ferramenta, autorização única e revogação durante a revisão', async t => {
  const { enviar, chamar, decidir, efeito, eventos, auditoria, ctrl } = await preparar(t, 'perguntar');
  const lista = { method: 'tools/list' };
  assert.equal((await enviar(lista, { authorization: 'Bearer invalido' })).status, 403);
  assert.equal((await enviar(lista, { origin: 'https://example.org' })).status, 403);
  assert.deepEqual((await (await enviar(lista)).json()).tools.map(f => f.name), [nomePonte('local','somar')]);
  assert.equal((await chamar(nomePonte('local', 'outra'))).isError, true);
  assert.equal((await decidir(false)).isError, true);
  assert.equal(efeito(), '');
  assert.equal((await decidir(true)).content[0].text, 'ok');
  assert.match((await decidir(true, true)).content[0].text, /revogada/);
  assert.deepEqual((await (await enviar(lista)).json()).tools, []);
  assert.equal(efeito(), 'somar');
  assert.equal(eventos.filter(e => e.t === 'fimAprovacaoMcp').length, 3);
  assert.deepEqual(auditoria.map(e => e.acao), [
    'negada', 'solicitada', 'negada', 'solicitada', 'aprovada', 'executada', 'solicitada', 'aprovada', 'revogada'
  ]);
  for (const evento of auditoria) assert.deepEqual(Object.keys(evento).sort(), ['acao', 'ferramenta', 'servidor']);
  ctrl.abort();
  await assert.rejects(enviar(lista));
});

test('MCP bloqueia ferramenta modificada no servidor antes de tools/call', async t => {
  const { chamar, cwd, efeito, mcp, salvo, auditoria } = await preparar(t, 'permitir');
  fs.writeFileSync(path.join(cwd, 'mudou'), 'sim');
  assert.match((await chamar()).content[0].text, /alterada/);
  assert.deepEqual(auditoria.map(e => e.acao), ['automatica', 'falhou']);
  const atualizada = await mcp.testar(salvo, 'loja', 'novo');
  assert.deepEqual(atualizada.inalteradas, []);
  const nova = { ...salvo, descoberta: atualizada.descoberta };
  assert.equal(mcp.autorizarConfig([nova])[0].permissoes.somar, 'bloquear');
  assert.equal(mcp.autorizarConfig([{ ...nova, revisadas: ['somar'] }])[0].permissoes.somar, 'permitir');
  assert.equal(efeito(), '');
});

test('MCP da CLI conversa por stdio com a ponte e o servidor de demonstração', { timeout: 15000 }, async t => {
  const { ponte: { config } } = await preparar(t, 'permitir', true);
  const filho = spawn(config.comando, config.args, { env: { ...process.env, ...config.env } });
  t.after(() => filho.kill());
  const linhas = createInterface({ input: filho.stdout })[Symbol.asyncIterator]();
  async function rpc(id, method, params) {
    filho.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    const msg = JSON.parse((await linhas.next()).value);
    assert.equal(msg.id, id);
    return msg.result;
  }
  assert.equal((await rpc(1, 'initialize', { protocolVersion: '2025-11-25' })).serverInfo.name, 'ayllu');
  filho.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  const { tools } = await rpc(2, 'tools/list', {});
  assert.equal(tools.length, 1);
  const soma = await rpc(3, 'tools/call', { name: tools[0].name, arguments: { a: 2, b: 5 } });
  assert.equal(soma.content[0].text, '7');
});
