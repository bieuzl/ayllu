// Teste opcional com as CLIs instaladas e respostas locais. Não usa as contas de IA.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { abrirPonteMcp } from '../build-ts/src/services/mcp-bridge.js';
import { configurarPonteMcp } from '../build-ts/src/services/mcp-cli.js';

const nome = 'somar_0123456789';
const nomeClaude = 'mcp__ayllu__' + nome;

function respostasCodex(dados, primeira) {
  const ferramenta = dados.tools?.find(t => t.name?.includes(nome) || t.tools?.some(f => f.name === nome));
  const item = primeira && ferramenta
    ? { type: 'function_call', id: 'fc_1', call_id: 'call_1', arguments: '{}', status: 'completed',
      ...(ferramenta.tools ? { name: nome, namespace: ferramenta.name } : { name: ferramenta.name }) }
    : { type: 'message', role: 'assistant', id: 'msg_1', status: 'completed',
      content: [{ type: 'output_text', text: 'ok', annotations: [] }] };
  const response = { id: 'resp_1', object: 'response', created_at: Math.floor(Date.now() / 1000),
    model: dados.model, status: 'completed', output: [item] };
  return [
    { type: 'response.created', response: { ...response, status: 'in_progress', output: [] } },
    { type: 'response.output_item.done', output_index: 0, item },
    { type: 'response.completed', response }
  ];
}

function respostasClaude(dados, primeira, chamado) {
  // Claude pode adiar o carregamento do esquema até uma busca explícita.
  const existe = nome => dados.tools?.some(t => t.name === nome);
  const busca = primeira && !existe(nomeClaude) && existe('ToolSearch');
  const chamar = busca || (!chamado && existe(nomeClaude));
  const message = { id: 'msg_a', type: 'message', role: 'assistant', content: [], model: dados.model,
    stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 2 } };
  return [
    { type: 'message_start', message },
    { type: 'content_block_start', index: 0, content_block: chamar
      ? { type: 'tool_use', id: busca ? 'toolu_busca' : 'toolu_soma', name: busca ? 'ToolSearch' : nomeClaude, input: {} }
      : { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: chamar
      ? { type: 'input_json_delta', partial_json: JSON.stringify(busca ? { query: 'select:' + nomeClaude } : {}) }
      : { type: 'text_delta', text: 'ok' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: chamar ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 2 } },
    { type: 'message_stop' }
  ];
}

for (const cli of ['codex', 'claude']) test(cli + ' instalado chama o MCP da tarefa', { timeout: 35000 }, async t => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-cli-mcp-')));
  const chamadas = [];
  let requisicoes = 0;
  const ponte = await abrirPonteMcp(t.signal, () => [
    { name: nome, description: 'Soma', inputSchema: { type: 'object', properties: {} } }
  ], async name => {
    chamadas.push(name);
    return { content: [{ type: 'text', text: '42' }] };
  });
  const codex = cli === 'codex';
  const servidor = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url.split('?')[0] !== (codex ? '/v1/responses' : '/v1/messages') || ++requisicoes > 4) {
      res.writeHead(404).end();
      return;
    }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const dados = JSON.parse(raw);
    const eventos = codex ? respostasCodex(dados, requisicoes === 1) : respostasClaude(dados, requisicoes === 1, chamadas.length);
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (const evento of eventos) {
      if (!codex) res.write('event: ' + evento.type + '\n');
      res.write('data: ' + JSON.stringify(evento) + '\n\n');
    }
    res.end();
  });
  t.after(() => {
    ponte.encerrar();
    servidor.close();
    servidor.closeAllConnections();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  servidor.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  const url = 'http://127.0.0.1:' + servidor.address().port;
  const env = { HOME: dir, CODEX_HOME: dir, CLAUDE_CONFIG_DIR: dir, PATH: process.env.PATH, LANG: 'en_US.UTF-8',
    ANTHROPIC_BASE_URL: url, ANTHROPIC_API_KEY: 'teste-local', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' };
  const flags = configurarPonteMcp(cli, ponte.config, [], env);
  const args = codex ? ['exec', '--ephemeral', '--skip-git-repo-check', '-s', 'read-only', '-m', 'gpt-5',
    '-c', 'model_provider="localtest"', '-c', 'model_providers.localtest={name="localtest",base_url="' + url +
    '/v1",wire_api="responses",request_max_retries=0,stream_max_retries=0}', ...flags, '-']
    : ['--no-session-persistence', ...flags, '-p', '--', 'diga ok'];
  const proc = spawn(cli, args, { cwd: dir, env, timeout: 28000, stdio: ['pipe', 'ignore', 'ignore'] });
  proc.stdin.end(codex ? 'diga ok' : '');
  const [status] = await once(proc, 'exit');
  assert.equal(status, 0);
  assert.deepEqual(chamadas, [nome]);
});
