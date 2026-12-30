import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { criarAdaptadoresIa } from '../build-ts/src/services/ai-adapters.js';
import { criarExecutorCli } from '../build-ts/src/services/cli-runner.js';
import { AGENT_PROFILES } from '../build-ts/src/config/agent-profiles.js';
import { configurarPonteMcp } from '../build-ts/src/services/mcp-cli.js';

const token = 'credencial-de-teste-mcp';
const ponte = {
  comando: process.execPath, args: ['C:\\App Ayllu\\ponte.js', 'acentuação e "aspas"'],
  env: { AYLLU_MCP_TOKEN: token, AYLLU_MCP_URL: 'http://127.0.0.1:12345/mcp', ELECTRON_RUN_AS_NODE: '1' }
};

function preparar(t, cliId, extraArgs = []) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-mcp-cli-'));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  const cwd = path.join(raiz, 'projeto');
  fs.mkdirSync(cwd);
  const executorCli = criarExecutorCli({ homeDir: raiz, obterExtraPath: () => '' });
  const spawn = executorCli.spawnSeguro;
  const eventos = [];
  const chamadas = [];
  const preferencias = { [cliId]: { extraArgs, modelo: 'modelo-teste', env: { AYLLU_MCPS_JSON: 'legado', AYLLU_MCP_TOKEN: 'anterior' } } };
  const ad = criarAdaptadoresIa({ executorCli, perfis: AGENT_PROFILES, obterConfigAgentes: () => ({ preferencias }),
    motoresBloqueados: new Set(), dataDir: path.join(raiz, 'dados'), verificarComandoDestrutivo: () => '' });
  t.mock.method(executorCli, 'spawnSeguro', (bin, args, opcoes) => {
    chamadas.push({ args, opcoes });
    const script = [
      'const segredo = process.env.AYLLU_MCP_TOKEN || "";',
      'process.stdin.resume();',
      'process.stderr.write(segredo.slice(0, 4));',
      'setTimeout(() => {',
      '  process.stderr.write(segredo.slice(4));',
      cliId === 'codex'
        ? '  console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "ok " + segredo } }));'
        : '  console.log("ok " + segredo);',
      '}, 20);'
    ].join(' ');
    return spawn(bin, ['-e', script], opcoes);
  });
  const executar = (ef = {}) => ad.cli('Pedido', undefined, {
    cliId, comando: process.execPath, ponteMcp: ponte, mcpsAtivos: [{ env: { PRIVADO: 'legado' } }],
    observar: e => eventos.push(e), ...ef
  }, cwd);
  return { executar, chamadas, eventos };
}

for (const id of ['claude', 'codex']) {
  test(id + ' registra a ponte por sessão sem gravar credenciais no comando, eventos ou resposta', async t => {
    const extra = id === 'claude' ? '--verbose' : '--strict-config';
    const { executar, chamadas, eventos } = preparar(t, id, [extra]);
    const resultado = await executar();
    const { args, opcoes } = chamadas[0];
    assert.ok(args.includes(extra) && args.includes('modelo-teste'));
    assert.equal(opcoes.env.AYLLU_MCPS_JSON, undefined);
    assert.equal(opcoes.env.AYLLU_MCP_TOKEN, token);
    assert.equal(opcoes.env.AYLLU_MCP_URL, ponte.env.AYLLU_MCP_URL);
    assert.doesNotMatch(JSON.stringify([args, eventos, resultado]), /credencial-de-teste-mcp|legado|127\.0\.0\.1/);
    assert.equal(eventos.filter(e => e.tipo === 'stderr').map(e => e.texto).join(''), '[REDACTED]');
    assert.match(resultado.texto, /ok \[REDACTED\]/);
    if (id === 'codex') {
      assert.equal(args.at(-1), '-');
      assert.equal(opcoes.entrada, 'Pedido');
      assert.ok(args.indexOf('--ignore-user-config') > args.indexOf('exec'));
      assert.ok(args.includes('plugins') && args.includes('apps'));
      assert.ok(args.includes('workspace-write'));
      const flags = args.filter(a => a.startsWith('mcp_servers='));
      assert.equal(flags.length, 1);
      assert.match(flags[0], /^mcp_servers=\{ayllu=\{/);
      assert.ok(flags[0].includes('args=' + JSON.stringify(ponte.args)));
      assert.ok(flags[0].includes('env_vars=["AYLLU_MCP_URL","AYLLU_MCP_TOKEN"]'));
    } else {
      assert.ok(args.includes('--strict-mcp-config'));
      assert.equal(args[args.indexOf('--allowedTools') + 1], 'mcp__ayllu');
      assert.deepEqual(args.slice(-3), ['-p', '--', 'Pedido']);
      assert.deepEqual(JSON.parse(args[args.indexOf('--mcp-config') + 1]), {
        mcpServers: { ayllu: { type: 'stdio', command: ponte.comando, args: ponte.args, env: { ELECTRON_RUN_AS_NODE: '1' } } }
      });
    }
  });

  test(id + ' não recebe a ponte em conversa, parecer ou tarefa sem MCP', async t => {
    const { executar, chamadas } = preparar(t, id);
    for (const ef of [{ conversa: true }, { parecer: true }, { ponteMcp: undefined }]) {
      await executar(ef);
      const { args, opcoes } = chamadas.at(-1);
      assert.equal(opcoes.env.AYLLU_MCPS_JSON, undefined);
      assert.equal(opcoes.env.AYLLU_MCP_TOKEN, undefined);
      assert.equal(opcoes.env.AYLLU_MCP_URL, undefined);
      assert.ok(!args.some(a => a.includes('mcp_servers') || a.includes('mcp-config')));
    }
  });
}

test('a ponte rejeita perfis e catálogos paralelos, preservando opções comuns sem ponte', () => {
  for (const [cli, flags] of [
    ['codex', ['-c', 'mcp_servers.x.enabled=true']],
    ['codex', ['--config="mcp_servers".x.enabled=true']],
    ['codex', ['-cmcp_servers.y.command="programa"']],
    ['codex', ['--profile', 'alternativo']],
    ['codex', ['--enable', 'plugins']],
    ['codex', ['--config', 'features.apps=true']],
    ['claude', ['--mcp-config=arquivo']],
    ['claude', ['--plugin-dir', 'outro']]
  ]) {
    assert.throws(() => configurarPonteMcp(cli, ponte, flags, {}), /opções extras/);
    assert.deepEqual(configurarPonteMcp(cli, undefined, flags, {}), []);
  }
  const env = {};
  assert.deepEqual(configurarPonteMcp('agy', ponte, [], env), []);
  assert.deepEqual(env, {});
  assert.doesNotThrow(() => configurarPonteMcp('codex', ponte, ['--enable', 'unified_exec'], {}));
});
