import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { test } from 'node:test';
import { executarFerramentaMcp as chamar, listarFerramentasMcp as listar } from '../build-ts/src/services/mcp-client.js';

const eco = { name: 'eco', description: 'Retorna o texto', inputSchema: { type: 'object' } };
const inicio = { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'eco', version: '1' } };

function local(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-mcp-'));
  t.after(() => fs.rmSync(cwd, { force: true, recursive: true }));
  const ctx = { cwd, path: process.env.PATH, localizar: () => process.execPath, signal: AbortSignal.timeout(8000) };
  const m = { transporte: 'stdio', comando: 'node', args: ['servidor.cjs', 'texto; $(echo literal)'], env: { TEST_TOKEN: 'falso-segredo' } };
  fs.writeFileSync(path.join(cwd, 'servidor.cjs'), `
    const fs = require('node:fs');
    const ferramenta = ${JSON.stringify(eco)};
    require('node:readline').createInterface({ input: process.stdin }).on('line', linha => {
      const { id, method, params } = JSON.parse(linha);
      fs.appendFileSync('log', method + '\\n');
      const resposta = result => console.log(JSON.stringify({ jsonrpc: '2.0', id, result }));
      const caso = process.env.CASO;
      if (caso === 'travado') return;
      if (caso === 'erro') {
        console.error(process.env.TEST_TOKEN);
        console.log(JSON.stringify({jsonrpc:'2.0', id, error: {code: -32603, message:process.env.TEST_TOKEN}}));
        return;
      }
      if (method === 'initialize') {
        if (process.env.AYLLU_NAO_REPASSAR || process.argv[2] !== 'texto; $(echo literal)') process.exit(2);
        resposta(${JSON.stringify(inicio)});
      } else if (method === 'tools/list') {
        console.log(JSON.stringify({jsonrpc:'2.0', method:'notifications/message', params:{}}));
        if (caso === 'gigante') return console.log('a'.repeat(2100000));
        if (caso === 'duplicado') return resposta({tools:[ferramenta, ferramenta]});
        if (caso === 'cursor') return resposta({tools:[], nextCursor:'loop'});
        if (caso === 'id') return console.log(JSON.stringify({jsonrpc:'2.0', id:id+1, result:{tools:[]}}));
        if (params.cursor === 'pagina') resposta({tools:[{ ...ferramenta, name:'ler-texto' }]});
        else resposta({tools:[ferramenta], nextCursor:'pagina'});
      } else if (method === 'tools/call') {
        resposta({content:[{type:'text', text: params.arguments.texto + ' ' + process.env.TEST_TOKEN}, {type:'image', data:'dado'}]});
      }
    });`);
  return { m, ctx, log: () => fs.existsSync(path.join(cwd, 'log')) ? fs.readFileSync(path.join(cwd, 'log'), 'utf8') : '' };
}

test('MCP stdio com descoberta paginada, ambiente mínimo, argv literal e chamada autorizada', async t => {
  const { m, ctx, log } = local(t);
  process.env.AYLLU_NAO_REPASSAR = 'privado';
  t.after(() => { delete process.env.AYLLU_NAO_REPASSAR; });
  assert.deepEqual(await listar(m, ctx), [eco, { ...eco, name: 'ler-texto' }]);
  assert.equal(log(), 'initialize\nnotifications/initialized\ntools/list\ntools/list\n');
  const resultado = await chamar(m, 'eco', { texto: 'olá' }, {
    ...ctx, conferir: f => f.name === 'eco' && f.description === eco.description
  });
  assert.deepEqual(resultado, { content: [{ type: 'text', text: 'olá [REDACTED]' }], isError: false });
  assert.equal(log().match(/tools\/call/g).length, 1);
});

test('MCP não chama ferramenta ausente, alterada ou com argumentos excessivos', async t => {
  const { m, ctx, log } = local(t);
  await assert.rejects(chamar(m, 'ausente', {}, ctx), /indisponível/);
  await assert.rejects(chamar(m, 'eco', {}, { ...ctx, conferir: () => false }), /alterada/);
  await assert.rejects(chamar(m, 'eco', { texto: 'a'.repeat(66000) }, ctx), /argumentos/);
  assert.doesNotMatch(log(), /tools\/call/);
});

test('MCP recusa chave de ambiente reservada, ids errados, excesso, duplicatas e paginação circular', async t => {
  const { m, ctx, log } = local(t);
  await assert.rejects(listar({ ...m, env: { NODE_OPTIONS: 'teste' } }, ctx), /ambiente/);
  assert.equal(log(), '');
  for (const [CASO, motivo] of [['id', /inválida/], ['gigante', /grande/], ['duplicado', /duplicado/], ['cursor', /Paginação/]]) {
    await assert.rejects(listar({ ...m, env: { CASO } }, ctx), motivo);
  }
});

test('MCP cancela um processo travado e não inclui stderr nem texto RPC na exceção', async t => {
  const { m, ctx } = local(t);
  await assert.rejects(listar({ ...m, env: { ...m.env, CASO: 'erro' } }, ctx),
    e => /32603/.test(e.message) && !e.message.includes('falso-segredo'));
  await assert.rejects(listar({ ...m, env: { CASO: 'travado' } }, {
    ...ctx, signal: AbortSignal.timeout(180)
  }), /cancelada/);
  await assert.rejects(listar(m, { ...ctx, localizar: () => path.join(ctx.cwd, 'ausente') }), /MCP/);
});

async function remoto(t, tratar) {
  const servidor = createServer(async (req, res) => {
    let body = '';
    for await (const bloco of req) body += bloco;
    tratar(req, res, body && JSON.parse(body));
  });
  servidor.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  t.after(() => { servidor.closeAllConnections(); servidor.close(); });
  const url = 'http://127.0.0.1:' + servidor.address().port + '/mcp';
  return { url, transporte: 'http', env: { MCP_BEARER_TOKEN: 'bearer-teste', OUTRO_TOKEN: 'nao-repassar' } };
}

test('MCP Streamable HTTP trata JSON e SSE, fecha a sessão e limita a autenticação ao token explícito', async t => {
  const { ctx } = local(t);
  const recebidas = [];
  const m = await remoto(t, (req, res, msg) => {
    recebidas.push({ metodo: msg.method || req.method, headers: req.headers });
    if (req.method === 'DELETE') return res.writeHead(204).end();
    if (msg.method === 'notifications/initialized') return res.writeHead(202).end();
    const json = result => JSON.stringify({ jsonrpc: '2.0', id: msg.id, result });
    if (msg.method === 'initialize') {
      return res.writeHead(200, { 'Content-Type': 'application/json', 'Mcp-Session-Id': 'sessao' }).end(json(inicio));
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
    res.write(': comentario\r\n\r\ndata: {"jsonrpc":"2.0","method":"notifications/message"}\n\n');
    res.write('event: message\r\ndata: ' + json(msg.method === 'tools/list'
      ? { tools: [eco] } : { content: [], structuredContent: { resposta: 'ok' } }) + '\r\n\r\n');
  });
  assert.equal((await chamar(m, 'eco', {}, ctx)).content[0].text, '{"resposta":"ok"}');
  assert.deepEqual(recebidas.map(v => v.metodo), ['initialize', 'notifications/initialized', 'tools/list', 'tools/call', 'DELETE']);
  for (const { headers } of recebidas.slice(1)) {
    assert.equal(headers.authorization, 'Bearer bearer-teste');
    assert.equal(headers['mcp-session-id'], 'sessao');
    assert.equal(headers['mcp-protocol-version'], inicio.protocolVersion);
    assert.doesNotMatch(JSON.stringify(headers), /nao-repassar/);
  }
});

test('MCP rejeita redirecionamento HTTP, URL remota insegura e credenciais no endereço', async t => {
  const { ctx } = local(t);
  let acessos = 0;
  const m = await remoto(t, (_, res) => { acessos++; res.writeHead(302, { location: '/outro' }).end(); });
  await assert.rejects(listar(m, ctx), /MCP/);
  for (const url of ['http://exemplo.test/mcp', 'https://pessoa:senha@exemplo.test/', 'file:///tmp']) {
    await assert.rejects(listar({ ...m, url }, ctx), /HTTPS/);
  }
  assert.equal(acessos, 1);
});

test('MCP detecta servidor sem sessão após recusa de initialize e envia metadados 2026', async t => {
  const { ctx } = local(t);
  const recebidas = [];
  const m = await remoto(t, (req, res, msg) => {
    if (msg.method === 'initialize') return res.writeHead(400).end();
    recebidas.push({ msg, headers: req.headers });
    const result = msg.method === 'server/discover' ? { capabilities: { tools: {} }, supportedVersions: ['2026-07-28'] }
      : msg.method === 'tools/list' ? { tools: [eco] } : { content: [{ type: 'text', text: 'ok' }] };
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }));
  });
  assert.equal((await chamar(m, 'eco', {}, ctx)).content[0].text, 'ok');
  assert.equal(recebidas.length, 3);
  for (const { headers, msg } of recebidas) {
    assert.equal(headers['mcp-method'], msg.method);
    assert.equal(headers['mcp-protocol-version'], '2026-07-28');
    assert.equal(msg.params._meta['io.modelcontextprotocol/protocolVersion'], '2026-07-28');
  }
  assert.equal(recebidas.at(-1).headers['mcp-name'], 'eco');
});
