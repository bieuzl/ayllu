import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once, on } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import WebSocket from 'ws';
import { criarConfigLimpa } from '../build-ts/src/config/settings.js';
import { gerarEquipePorPorte } from '../build-ts/src/config/project-presets.js';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { gerarTokenSessao, WS_SUBPROTOCOL_APP, WS_SUBPROTOCOL_TOKEN_PREFIX } from '../build-ts/src/security/auth.js';
import { criarExecutorCli } from '../build-ts/src/services/cli-runner.js';
import { candidatosPython, criarServicoPrune, injetarSkillPrune, versaoPython } from '../build-ts/src/services/prune.js';

const bundle = path.resolve('vendor/prune');
const nodeEnv = { ...process.env };
delete nodeEnv.NODE_TEST_CONTEXT;

function pastaTemporaria(t, encerrar) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-prune-'));
  t.after(async () => {
    // No Windows o SQLite mantém o arquivo bloqueado até o servidor encerrar.
    await encerrar?.();
    fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 3 });
  });
  return raiz;
}

function criarPrune(t, { ativo = true, alvos = [], limitarPath, nivel, proxyHabilitado } = {}) {
  const dataDir = pastaTemporaria(t);
  const executor = criarExecutorCli({ homeDir: os.homedir(), obterExtraPath: () => '', dataDir });
  const prune = criarServicoPrune({
    pasta: bundle, dataDir, nivel, proxyHabilitado, habilitado: () => ativo, alvos: () => alvos, mudou() {},
    executor: limitarPath === undefined ? executor : { ...executor, montarEnvCli: () => ({ ...process.env, PATH: limitarPath }) }
  });
  t.after(async () => {
    await prune.encerrar();
    await executor.encerrarFilhos();
  });
  return { prune, executor, dataDir, ativar: valor => { ativo = valor; } };
}

async function escutar(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

test('a cópia offline preserva os blobs Git do release v0.6.1 e injeta a Skill oficial uma vez', () => {
  const manifesto = fs.readFileSync(path.join(bundle, 'UPSTREAM-TREE'), 'utf8').trim().split('\n');
  assert.equal(manifesto.length, 13);
  for (const linha of manifesto) {
    const [, digest, arquivo] = /^100644 blob ([a-f0-9]{40})\t(.+)$/.exec(linha);
    const dados = fs.readFileSync(path.join(bundle, arquivo));
    assert.equal(createHash('sha1').update(`blob ${dados.length}\0`).update(dados).digest('hex'), digest, arquivo);
  }
  const skill = fs.readFileSync(path.join(bundle, 'SKILL.md'), 'utf8');
  const prompt = injetarSkillPrune('Contexto do agente', skill);
  assert.ok(prompt.includes(skill.trim()));
  assert.equal(injetarSkillPrune(prompt, skill), prompt);
  assert.equal(prompt.match(/# PRUNE — Less Context/g).length, 1);
});

test('detecta Python ausente ou antigo, interpreta a versão exata e exclui aliases WindowsApps', async t => {
  assert.deepEqual(versaoPython('Python 3.10.0\n'), { exata: '3.10.0', suportada: true });
  assert.deepEqual(versaoPython('Python 3.9.25\n'), { exata: '3.9.25', suportada: false });
  assert.deepEqual(versaoPython('Python 3.15.0rc1\n'), { exata: '3.15.0rc1', suportada: true });
  assert.equal(versaoPython('Microsoft Store'), null);
  assert.deepEqual(candidatosPython({ PATH: 'C:\\User\\Microsoft\\WindowsApps;C:\\Python310' }, 'win32'), [
    { bin: 'C:\\Python310\\py.exe', args: ['-3'] }, { bin: 'C:\\Python310\\python.exe', args: [] }
  ]);
  const semPython = criarPrune(t, { limitarPath: '' }).prune;
  await semPython.verificar();
  assert.deepEqual(semPython.estado().python, { estado: 'ausente', versao: null });
  assert.ok(semPython.injetar('').includes('# PRUNE'));
  assert.equal(semPython.estado().engine, false);
  if (process.platform === 'darwin') {
    let antiga;
    try { antiga = versaoPython(execFileSync('/usr/bin/python3', ['--version'], { encoding: 'utf8' })); } catch {}
    if (antiga && !antiga.suportada) {
      const comPythonAntigo = criarPrune(t, { limitarPath: '/usr/bin' }).prune;
      await comPythonAntigo.verificar();
      assert.deepEqual(comPythonAntigo.estado().python, { estado: 'antigo', versao: antiga.exata });
    }
  }
});

test('diagnóstico do Prune compacta TAP real sem alterar métricas nem deixar arquivos', async t => {
  const { prune, dataDir } = criarPrune(t, { ativo: false });
  await prune.verificar();
  const arquivos = fs.readdirSync(dataDir);
  const { antes, depois } = await prune.testarCompactacao();
  assert.ok(antes > depois && depois > 0);
  assert.equal(prune.estado().ativo, false);
  assert.equal(await prune.stats(), null);
  assert.deepEqual(fs.readdirSync(dataDir), arquivos);
  const ausente = criarPrune(t, { limitarPath: '' }).prune;
  await ausente.verificar();
  await assert.rejects(ausente.testarCompactacao(), /Python/);
});

test('perfis compactam progressivamente sem perder diagnósticos em sessões abertas', async t => {
  let nivel = 'economico';
  const { prune } = criarPrune(t, { nivel: () => nivel });
  await prune.verificar();
  const env = prune.ambienteAgente();
  const tamanhos = [];
  for (nivel of ['economico', 'forte', 'maximo']) {
    await prune.sincronizar();
    const amostra = await prune.testarCompactacao();
    tamanhos.push(amostra.depois);
    const script = `for(let i=0;i<12;i++)console.log('INFO executando uma tarefa muito longa '+i);
      console.log('INFO aviso importante\\nINFO error: preservar\\n# fail 1');`;
    const saida = execFileSync(env.AYLLU_PRUNE_PYTHON, ['-I', '-B', env.AYLLU_PRUNE_CLI,
      'run', '--', process.execPath, '-e', script], { env, encoding: 'utf8' });
    assert.match(saida, /INFO aviso importante\nINFO error: preservar\n# fail 1/);
    assert.equal(saida.includes('lines omitted'), nivel !== 'economico');
    assert.equal(saida.includes('longa 0'), nivel !== 'maximo');
  }
  assert.ok(tamanhos[0] > tamanhos[1] && tamanhos[1] > tamanhos[2], tamanhos.join(', '));
});

test('o engine real mantém a falha do comando, reduz TAP e registra métricas locais', async t => {
  const { prune, executor, dataDir } = criarPrune(t);
  await prune.verificar();
  assert.equal(prune.estado().python.estado, 'pronto');
  assert.equal(await prune.stats(), null);
  const arquivo = path.join(dataDir, 'exemplo.test.cjs');
  fs.writeFileSync(arquivo, "const test = require('node:test');\nfor (let n=0;n<100;n++) test('teste repetido '+n,()=>{});");
  const args = ['--test', '--test-reporter=tap', arquivo];
  const comando = prune.prepararComando(process.execPath, args);
  const agente = { projetoId: 'projeto', agenteId: 'qa' };
  const ambiente = prune.ambienteAgente(agente);
  assert.equal(ambiente.AYLLU_PRUNE_PYTHON, comando.bin);
  assert.equal(ambiente.AYLLU_PRUNE_CLI, path.join(bundle, 'ayllu_prune.py'));
  assert.match(prune.injetar(''), /AYLLU_PRUNE_CLI/);
  assert.equal(prune.injetar(prune.injetar('')), prune.injetar(''));
  assert.ok(comando);
  const resultado = await new Promise(resolve => {
    executor.execFileSeguro(comando.bin, comando.args, { env: { ...nodeEnv, PRUNE_STATS: ambiente.PRUNE_STATS, PRUNE_STATS_PATH: ambiente.PRUNE_STATS_PATH }, cwd: dataDir }, (erro, out) => resolve({ erro, out }));
  });
  assert.equal(resultado.erro, null);
  assert.match(resultado.out, /passing tests omitted/);
  assert.match(resultado.out, /# tests 100/);
  fs.appendFileSync(arquivo, "\ntest('a falha precisa aparecer',()=>{ throw new Error('evidência da falha'); });\n");
  const falhou = await new Promise(resolve => {
    executor.execFileSeguro(comando.bin, comando.args, { env: { ...nodeEnv, PRUNE_STATS: comando.env.PRUNE_STATS, PRUNE_STATS_PATH: comando.env.PRUNE_STATS_PATH }, cwd: dataDir }, (erro, out, stderr) => resolve({ erro, out, stderr }));
  });
  assert.equal(falhou.erro.code, 1);
  assert.match(falhou.out, /evidência da falha/);
  const original = /Original failure log: (.+)/.exec(falhou.stderr)?.[1];
  if (original) fs.unlinkSync(original.trim());
  const stats = await prune.stats();
  assert.equal(stats.runs, 2);
  assert.ok(stats.saved_bytes > 0 && stats.estimated_tokens_saved > 0);
  const consulta = prune.stats(agente);
  assert.equal(prune.stats({ ...agente }), consulta);
  assert.notEqual(prune.stats({ ...agente, projetoId: 'outro-projeto' }), consulta);
  const statsAgente = await consulta;
  const proxima = prune.stats(agente);
  assert.notEqual(proxima, consulta);
  assert.deepEqual(await proxima, statsAgente);
  assert.equal(statsAgente.runs, 1);
  assert.equal(statsAgente.compacted_runs, 1);
  assert.equal(statsAgente.tools['node --test'].saved_bytes, statsAgente.saved_bytes);
  assert.equal(await prune.stats({ ...agente, projetoId: 'outro-projeto' }), null);
  assert.equal(prune.prepararComando('git', ['status', '--short'], true), null);
});

test('proxy Python real em loopback autentica, preserva prefixo cacheável e encerra ao desligar', { timeout: 20000 }, async t => {
  let recebido;
  const upstream = http.createServer(async (req, res) => {
    const buffers = [];
    for await (const chunk of req) buffers.push(chunk);
    recebido = { path: req.url, headers: req.headers, body: JSON.parse(Buffer.concat(buffers)) };
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
  });
  const porta = await escutar(upstream);
  t.after(() => { upstream.closeAllConnections(); return new Promise(resolve => upstream.close(resolve)); });
  const base = `http://127.0.0.1:${porta}/v1`;
  let nivel = 'economico', proxyLigado = true;
  const { prune, ativar, executor, dataDir } = criarPrune(t, { alvos: [base],
    nivel: () => nivel, proxyHabilitado: () => proxyLigado });
  await prune.verificar();
  const agente = { projetoId: 'proxy', agenteId: 'qa' };
  const rota = await prune.rotear(base, agente);
  assert.match(rota.base, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal((await fetch(`${rota.base}/messages`, { method: 'POST', body: '{}' })).status, 403);
  const arquivo = path.join(dataDir, 'proxy.test.cjs');
  fs.writeFileSync(arquivo, "const test = require('node:test');\nfor (let n=0;n<100;n++) test('teste repetido '+n,()=>{});");
  const log = execFileSync(process.execPath, ['--test', '--test-reporter=tap', arquivo], { env: nodeEnv, encoding: 'utf8' });
  const anterior = { role: 'user', content: [{ type: 'text', text: 'prefixo estável', cache_control: { type: 'ephemeral' } }] };
  const payload = { messages: [anterior, { role: 'assistant', content: [{ type: 'tool_use', id: 'tool-1', name: 'test', input: {} }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tool-1', content: log }] }] };
  const resposta = await fetch(`${rota.base}/messages`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': 'fixture-key', 'x-ayllu-prune-key': rota.chave,
      'x-ayllu-prune-scope': rota.escopo },
    body: JSON.stringify(payload)
  });
  assert.equal(resposta.status, 200);
  assert.equal(recebido.path, '/v1/messages');
  assert.equal(recebido.headers['x-ayllu-prune-key'], undefined);
  assert.equal(recebido.headers['x-ayllu-prune-scope'], undefined);
  assert.equal(recebido.headers['x-api-key'], 'fixture-key');
  assert.deepEqual(recebido.body.messages.slice(0, 2), payload.messages.slice(0, 2));
  assert.ok(recebido.body.messages[2].content[0].content.length < log.length);
  assert.equal((await prune.stats()).runs, 1);
  assert.equal((await prune.stats(agente)).tools.proxy.compacted_runs, 1);
  nivel = 'maximo';
  await prune.sincronizar();
  payload.messages[2].content[0].content = 'DEBUG teste de integração do proxy local\n'.repeat(20) + 'WARN preservar\n';
  const atualizado = await fetch(`${rota.base}/messages`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-ayllu-prune-key': rota.chave },
    body: JSON.stringify(payload)
  });
  assert.equal(atualizado.status, 200);
  assert.match(recebido.body.messages[2].content[0].content, /20 DEBUG lines omitted\nWARN preservar/);
  proxyLigado = false;
  await prune.sincronizar();
  assert.equal(await prune.rotear(base), undefined);
  assert.equal(prune.estado().engine, true);
  assert.equal(executor.contarFilhos(), 0);
  proxyLigado = true;
  ativar(false);
  await prune.sincronizar();
  assert.equal(executor.contarFilhos(), 0);
  assert.equal(prune.estado().proxy, false);
  await assert.rejects(fetch(rota.base));
  ativar(true);
  const reiniciado = await prune.rotear(base);
  assert.equal(executor.contarFilhos(), 1);
  await prune.encerrar();
  assert.equal(executor.contarFilhos(), 0);
  await assert.rejects(fetch(reiniciado.base));
});

test('hooks oficiais são aplicados e removidos sem sobrescrever personalizações', async t => {
  const projeto = pastaTemporaria(t);
  const { prune, executor } = criarPrune(t);
  await prune.verificar();
  assert.deepEqual(await prune.hooks('aplicar', projeto, 'all'), { instalados: 5, preservados: 0 });
  const caminho = path.join(projeto, '.claude', 'settings.json');
  const arquivo = JSON.parse(fs.readFileSync(caminho));
  assert.match(arquivo.hooks.PreToolUse[0].hooks[0].command, /ayllu_hooks.py/);
  const ambiente = prune.ambienteAgente();
  const py = candidatosPython(executor.montarEnvCli()).find(item => {
    try {
      return versaoPython(execFileSync(item.bin, [...item.args, '--version'], { encoding: 'utf8', windowsHide: true }))?.suportada;
    } catch { return false; }
  });
  const evento = { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git status --short' } };
  const saida = execFileSync(py.bin, [...py.args, '-I', '-B', path.join(bundle, 'ayllu_hooks.py'), 'hook'], {
    input: JSON.stringify(evento), env: ambiente, encoding: 'utf8'
  });
  assert.match(JSON.parse(saida).hookSpecificOutput.updatedInput.command, /prune.py/);
  arquivo.usuario = true;
  fs.writeFileSync(caminho, JSON.stringify(arquivo));
  assert.deepEqual(await prune.hooks('remover', projeto, 'all'), { instalados: 0, preservados: 1 });
  assert.equal(JSON.parse(fs.readFileSync(caminho)).usuario, true);
});

test('WebSocket persiste ON/OFF e aplica a Skill ao fluxo real de tarefa e chat', { timeout: process.platform === 'win32' ? 90000 : 25000 }, async t => {
  let server;
  let ws;
  const raiz = pastaTemporaria(t, async () => {
    ws?.terminate();
    await server?.encerrarServidorAyllu();
  });
  const dataDir = path.join(raiz, 'dados');
  const projeto = path.join(raiz, 'projeto');
  fs.mkdirSync(projeto);
  fs.writeFileSync(path.join(projeto, 'terminal.test.cjs'), "const test = require('node:test');\nfor (let n=0;n<60;n++) test('teste repetido '+n,()=>{});");
  const chamadas = [];
  const provider = http.createServer(async (req, res) => {
    const buffers = [];
    for await (const chunk of req) buffers.push(chunk);
    chamadas.push({ req, body: JSON.parse(Buffer.concat(buffers)) });
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content: 'Resposta do teste.' } }] }));
  });
  const portaApi = await escutar(provider);
  const cfg = criarConfigLimpa();
  cfg.orquestracao.usarQA = false;
  cfg.contas = [{ id: 'A', nome: 'OpenAI de integração', adapter: 'openai', url: `http://127.0.0.1:${portaApi}/v1` }];
  cfg.projetos = [{ id: 'prune-qa', lote: 0, nome: 'PRUNE QA', pasta: projeto, porte: 'estudio', agentes: gerarEquipePorPorte('estudio', 'prune-qa', 'A', 'A') }];
  const banco = abrirBancoAyllu({ dataDir });
  banco.salvarConfigCompleta(cfg);
  banco.fechar();
  const ambiente = { AYLLU_DATA_DIR: dataDir, AYLLU_ELECTRON_IMPORT: '1', AYLLU_HOST: '127.0.0.1', NO_COLOR: '1' };
  const antes = Object.fromEntries([...Object.keys(ambiente), 'NODE_TEST_CONTEXT'].map(key => [key, process.env[key]]));
  Object.assign(process.env, ambiente);
  delete process.env.NODE_TEST_CONTEXT;
  t.after(async () => {
    provider.closeAllConnections();
    await new Promise(resolve => provider.close(resolve));
    for (const [key, valor] of Object.entries(antes)) {
      if (valor === undefined) delete process.env[key];
      else process.env[key] = valor;
    }
  });
  const reserva = http.createServer();
  const porta = await escutar(reserva);
  await new Promise(resolve => reserva.close(resolve));
  const origin = `http://127.0.0.1:${porta}`;
  const token = gerarTokenSessao();
  server = await import('../server.js');
  await server.iniciarServidorAyllu(porta, { sessionToken: token });
  ws = new WebSocket(`ws://127.0.0.1:${porta}`, [WS_SUBPROTOCOL_APP, WS_SUBPROTOCOL_TOKEN_PREFIX + token], { origin });
  await once(ws, 'open', { signal: AbortSignal.timeout(6000) });
  let request = 0;
  async function pedir(dados, aceita) {
    const mensagens = on(ws, 'message', { signal: AbortSignal.timeout(11000) });
    try {
      ws.send(JSON.stringify(dados));
      for await (const [raw] of mensagens) {
        const msg = JSON.parse(String(raw));
        if (aceita(msg)) return msg;
      }
    } finally { await mensagens.return(); }
  }
  const prune = (acao, extra = {}) => {
    const requestId = String(++request);
    return pedir({ t: 'prune', acao, requestId, ...extra }, msg => msg.t === 'pruneResultado' && msg.requestId === requestId);
  };
  function persistida() {
    const db = abrirBancoAyllu({ dataDir });
    try { return db.carregarConfigCompleta().sistema?.pruneAtivo; } finally { db.fechar(); }
  }
  const off = await prune('status');
  assert.equal(off.estado.ativo, false);
  const ativado = await prune('ativar', { ativo: true });
  assert.equal(ativado.ok, true);
  assert.equal(ativado.estado.engine, true);
  assert.equal(ativado.estado.proxy, true);
  assert.equal(persistida(), true);
  assert.equal((await prune('nivel', { nivel: 'outro' })).ok, false);
  assert.equal((await prune('nivel', { nivel: 'forte' })).estado.nivel, 'forte');
  const semProxy = await prune('proxy', { ativo: false });
  assert.equal(semProxy.estado.proxy, false);
  assert.equal(semProxy.estado.engine, true);
  assert.equal((await prune('proxy', { ativo: true })).estado.proxy, true);
  for (const operacao of ['aplicar', 'remover']) {
    const resposta = await prune('hooks', { operacao, projetoId: '*', agente: 'claude' });
    assert.equal(resposta.hooks.instalados, operacao === 'aplicar' ? 1 : 0);
    assert.equal(resposta.hooks.falhas, 0);
  }
  let terminal = '';
  const eventoTerminal = await pedir({ t: 'executarTerminal', projetoId: 'prune-qa',
    sessaoId: 'prune-qa', comando: 'node --test --test-reporter=tap terminal.test.cjs' }, msg => {
    if (msg.t !== 'terminalSaida') return false;
    if (msg.tipo === 'done') return true;
    terminal += msg.texto;
    return false;
  });
  assert.equal(eventoTerminal.codigo, 0);
  assert.ok(terminal.includes('passing tests omitted'), terminal.slice(0, 400));
  assert.equal((await prune('status')).metricas.compacted_runs, 1);
  const executar = modo => pedir({ t: 'comando', projetoId: 'prune-qa', modo, texto: 'Verifique a documentação.' },
    msg => msg.t === 'execucaoIa' && msg.tipo === 'fim');
  assert.equal((await executar('tarefa')).estado, 'ok');
  assert.equal(chamadas[0].req.url, '/v1/chat/completions');
  assert.equal(chamadas[0].req.headers['x-ayllu-prune-key'], undefined);
  assert.equal(chamadas[0].body.messages[0].content.match(/# PRUNE — Less Context/g).length, 1);
  assert.equal((await executar('chat')).estado, 'ok');
  assert.match(chamadas[1].body.messages[0].content, /# PRUNE — Less Context/);
  assert.equal((await prune('ativar', { ativo: false })).estado.proxy, false);
  assert.equal(persistida(), false);
  assert.equal((await executar('chat')).estado, 'ok');
  assert.doesNotMatch(chamadas[2].body.messages[0].content, /# PRUNE — Less Context/);
});

test('Prune separa o mesmo agente entre projetos e troca o perfil de sessões existentes', async t => {
  let nivel = 'economico';
  const { prune, ativar, dataDir } = criarPrune(t, { nivel: () => nivel, proxyHabilitado: () => false });
  await prune.verificar();
  assert.equal(prune.estado().python.estado, 'pronto');
  const projetoA = { projetoId: 'A', agenteId: 'qa' };
  const projetoB = { projetoId: 'B', agenteId: 'qa' };
  const envA = prune.ambienteAgente(projetoA);
  const envB = prune.ambienteAgente(projetoB);
  const comando = `for (let i = 0; i < 120; i++) console.log('INFO rodada em andamento ' + i);
    console.log('INFO aviso: atenção');
    console.log('INFO falha: relatório não encontrado');
    console.log('INFO error: unavailable');`;
  function executar(env) {
    const saida = execFileSync(env.AYLLU_PRUNE_PYTHON, [
      '-I', '-B', env.AYLLU_PRUNE_CLI, 'run', '--', process.execPath, '-e', comando
    ], { cwd: dataDir, env: { ...env, PYTHONUTF8: '1' }, encoding: 'utf8' });
    assert.match(saida, /aviso: atenção\r?\nINFO falha: relatório não encontrado\r?\nINFO error: unavailable/);
    return Buffer.byteLength(saida);
  }
  const tamanhos = [];
  for (nivel of ['economico', 'forte', 'maximo']) {
    await prune.sincronizar();
    tamanhos.push(executar(envA));
  }
  assert.ok(tamanhos[0] > tamanhos[1] && tamanhos[1] > tamanhos[2]);
  assert.equal(executar(envB), tamanhos[2]);
  const [a, b, total] = await Promise.all([prune.stats(projetoA), prune.stats(projetoB), prune.stats()]);
  assert.deepEqual([a.runs, b.runs, total.runs], [3, 1, 4]);
  assert.equal(await prune.stats({ ...projetoA, agenteId: 'outro' }), null);
  assert.equal(total.saved_bytes, a.saved_bytes + b.saved_bytes);
  assert.equal(a.out_bytes, tamanhos.reduce((s, n) => s + n, 0));
  t.diagnostic(JSON.stringify({ tamanhos, antes: total.raw_bytes, depois: total.out_bytes }));
  ativar(false);
  await prune.sincronizar();
  assert.equal(prune.ambienteAgente(projetoA), undefined);
  assert.equal(executar(envA), tamanhos[0]);
  ativar(true);
  nivel = 'forte';
  await prune.sincronizar();
  assert.equal(executar(envB), tamanhos[1]);
});
