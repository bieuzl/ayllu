import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { on, once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import {
  HEADER_TOKEN_AYLLU,
  WS_SUBPROTOCOL_APP,
  WS_SUBPROTOCOL_TOKEN_PREFIX,
  gerarTokenSessao
} from '../build-ts/src/security/auth.js';
import {
  backupImportBodySchema,
  salvarContasIaPayloadSchema
} from '../build-ts/src/security/validators.js';

function encontrarPortaLivre() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const porta = s.address().port;
      s.close(() => resolve(porta));
    });
  });
}

function getJson({ port, reqPath, token }) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      method: 'GET',
      path: reqPath,
      headers: {
        Host: `127.0.0.1:${port}`,
        [HEADER_TOKEN_AYLLU]: token
      }
    }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(data) }));
    });
    req.once('error', reject);
    req.end();
  });
}

describe('Schemas Zod e regressões do servidor', () => {
  let tmpDir;
  let porta;
  let sessionToken;
  let serverMod;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-test-reg-'));
    porta = await encontrarPortaLivre();
    sessionToken = gerarTokenSessao();
    process.env.AYLLU_DATA_DIR = tmpDir;
    process.env.AYLLU_ELECTRON_IMPORT = '1';
    process.env.AYLLU_VAULT_KEY = crypto.randomBytes(32).toString('hex');
    process.env.AYLLU_HOST = '127.0.0.1';

    serverMod = await import('../server.js');
    await serverMod.iniciarServidorAyllu(porta, { sessionToken });
  });

  after(async () => {
    if (serverMod?.encerrarServidorAyllu) {
      await serverMod.encerrarServidorAyllu();
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('schemas Zod rejeitam payloads invalidos e aceitam payloads conformes', () => {
    assert.equal(backupImportBodySchema.safeParse({
      ok: true,
      versao: 'v2.0.0',
      segredosMascarados: true,
      config: { contas: [] }
    }).success, true);

    assert.equal(salvarContasIaPayloadSchema.safeParse({ contas: 'nao-e-array' }).success, false);
    assert.equal(salvarContasIaPayloadSchema.safeParse({ contas: [{ id: 'A', adapter: 'cli' }] }).success, true);
  });

  it('Regressao Hotfix P0: salvarContasIa rejeita git/motores de sistema e persiste CLI de IA sem corromper autoSalvarConfig', async () => {
    const ws = new WebSocket(
      `ws://127.0.0.1:${porta}`,
      [WS_SUBPROTOCOL_APP, `${WS_SUBPROTOCOL_TOKEN_PREFIX}${sessionToken}`],
      { headers: { Origin: `http://127.0.0.1:${porta}` } }
    );

    const resposta = await new Promise((resolve, reject) => {
      const tmr = setTimeout(() => reject(new Error('Timeout aguardando contasIaAtualizadas')), 5000);
      ws.once('error', err => { clearTimeout(tmr); reject(err); });
      ws.once('open', () => {
        ws.send(JSON.stringify({
          t: 'salvarContasIa',
          agentePadrao: 'claude',
          contas: [
            { id: 'G', cliId: 'git', nome: 'Git', adapter: 'cli', comando: 'git', args: [] },
            { id: 'N', cliId: 'node', nome: 'Node.js', adapter: 'cli', comando: 'node', args: [] },
            { id: 'A', cliId: 'claude', nome: 'Claude Code', adapter: 'cli', comando: 'claude', args: ['-p'] }
          ]
        }));
      });
      ws.on('message', raw => {
        const msg = JSON.parse(String(raw));
        if (msg.t === 'contasIaAtualizadas') {
          clearTimeout(tmr);
          resolve(msg);
        }
      });
    });
    ws.close();

    assert.equal(resposta.ok, true);
    assert.equal(resposta.total, 1, 'Apenas Claude Code deve ser salvo; git e node devem ser filtrados');

    const exp = await getJson({ port: porta, reqPath: '/api/backup/export', token: sessionToken });
    assert.equal(exp.status, 200);
    assert.equal(exp.json.config.contas.length, 1);
    assert.equal(exp.json.config.contas[0].cliId, 'claude');
    assert.equal(exp.json.config.ambiente.autoSalvarConfig, true, 'autoSalvarConfig deve permanecer true');
  });

  it('WebSocket persiste Modo Regex e rejeita expressões de roteamento inválidas', async t => {
    const ws = new WebSocket(
      `ws://127.0.0.1:${porta}`,
      [WS_SUBPROTOCOL_APP, `${WS_SUBPROTOCOL_TOKEN_PREFIX}${sessionToken}`],
      { headers: { Origin: `http://127.0.0.1:${porta}` } }
    );
    t.after(() => ws.terminate());
    await once(ws, 'open', { signal: AbortSignal.timeout(5000) });
    const backup = () => getJson({ port: porta, reqPath: '/api/backup/export', token: sessionToken });
    const configInicial = (await backup()).json.config;
    let proximaRequisicao = 0;
    const salvar = async orquestracao => {
      const requisicaoId = String(++proximaRequisicao);
      const mensagens = on(ws, 'message', { signal: AbortSignal.timeout(process.platform === 'win32' ? 20000 : 5000) });
      ws.send(JSON.stringify({ t: 'salvarConfigCompleta', requisicaoId, cfg: { ...configInicial, orquestracao } }));
      for await (const [raw] of mensagens) {
        const msg = JSON.parse(String(raw));
        if (msg.t !== 'configSalva') continue;
        assert.equal(msg.requisicaoId, requisicaoId);
        return msg;
      }
    };
    const regra = (modoRegex, palavras) => ({ modoRegex, regrasRoteamento: [{ sala: 'frontend', palavras }] });
    try {
      assert.equal((await salvar(regra(true, '^tela'))).ok, true);
      assert.equal((await backup()).json.config.orquestracao.modoRegex, true);
      assert.match((await salvar(regra(true, '['))).erro, /Expressão regular inválida/);
      assert.equal((await salvar(regra(false, '['))).ok, true);
      const { orquestracao } = (await backup()).json.config;
      assert.equal(orquestracao.modoRegex, false);
      assert.equal(orquestracao.regrasRoteamento[0].palavras, '[');
    } finally {
      await salvar(configInicial.orquestracao);
    }
  });

  it('WebSocket preserva a busca por artefatos e as barreiras de notas e terminal', async t => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-test-projeto-'));
    t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
    const ws = new WebSocket(
      `ws://127.0.0.1:${porta}`,
      [WS_SUBPROTOCOL_APP, `${WS_SUBPROTOCOL_TOKEN_PREFIX}${sessionToken}`],
      { headers: { Origin: `http://127.0.0.1:${porta}` } }
    );
    t.after(() => ws.terminate());
    await once(ws, 'open', { signal: AbortSignal.timeout(5000) });

    async function pedir(dados, aceita) {
      const mensagens = on(ws, 'message', { signal: AbortSignal.timeout(5000) });
      ws.send(JSON.stringify(dados));
      for await (const [raw] of mensagens) {
        const msg = JSON.parse(String(raw));
        if (aceita(msg)) return msg;
      }
    }

    const projeto = await pedir({ t: 'criarProjetoLote', nome: 'Projeto teste', pasta }, msg => msg.t === 'projetoCriado');
    assert.equal(projeto.ok, true);
    const { projetoId } = projeto;
    fs.writeFileSync(path.join(pasta, '.ayllu', 'artefatos', 'entrega.md'), 'Entrega pesquisável');
    const busca = await pedir({ t: 'buscarSessoes', termo: 'pesquisável' }, msg => msg.t === 'resultadoBuscaSessoes');
    assert.ok(busca.itens.some(item => item.projetoId === projetoId && item.titulo === 'entrega.md'));

    const acao = (t, extra = {}) => pedir({ t, projetoId, ...extra }, msg => msg.t === 'resultadoAcao' && msg.acao === t);
    const ler = (t, extra) => pedir({ t, projetoId, ...extra }, msg => msg.t === 'arquivo');
    assert.equal((await acao('criarAgentesMd', { projetoId: 'inexistente' })).ok, false);
    assert.equal(fs.existsSync(path.join(pasta, 'AGENTS.md')), false);
    assert.equal((await acao('criarAgentesMd')).ok, true);
    assert.match((await ler('lerArquivo', { caminho: 'AGENTS.md' })).conteudo, /Diretrizes de Agentes/);
    assert.equal((await ler('lerArtefato', { nome: 'entrega.md' })).conteudo, 'Entrega pesquisável');
    const ausente = await acao('lerArquivo', { caminho: 'ausente.md', requisicaoId: 'arquivo-ausente' });
    assert.equal(ausente.ok, false);
    assert.equal(ausente.requisicaoId, 'arquivo-ausente');
    assert.equal((await acao('lerArtefato', { nome: 'ausente.md' })).ok, false);

    const estado = path.join(pasta, '.ayllu', 'estado.md');
    fs.writeFileSync(estado, 'Objetivo: legado');
    assert.equal((await acao('limparEstadoProjeto')).ok, true);
    assert.equal(fs.existsSync(estado), false);

    const git = (t, extra = {}) => pedir({ t, projetoId, ...extra }, msg => msg.t === 'resultadoGit');
    assert.equal((await git('gitInit', { projetoId: 'inexistente' })).ok, false);
    assert.equal(fs.existsSync(path.join(pasta, '.git')), false);
    const gitDir = path.join(pasta, '.git');
    fs.writeFileSync(gitDir, 'gitdir: ausente');
    assert.equal((await git('gitInit')).ok, false);
    fs.unlinkSync(gitDir);
    assert.equal((await git('gitInit')).ok, true);
    assert.equal(fs.existsSync(path.join(gitDir, 'HEAD')), true);
    assert.equal((await git('atualizarGit')).ok, true);
    assert.equal((await git('reverterCheckpoint')).ok, false);

    const executarGit = (...args) => execFileSync('git', args, { cwd: pasta, encoding: 'utf8' });
    for (const conteudo of ['base', 'alterado']) {
      fs.writeFileSync(path.join(pasta, 'prova.txt'), conteudo);
      executarGit('add', 'prova.txt');
      executarGit('-c', 'user.name=Ayllu QA', '-c', 'user.email=qa@ayllu.local', '-c', 'commit.gpgsign=false', 'commit', '-qm', conteudo);
    }
    const commit = executarGit('rev-parse', '--short', 'HEAD').trim();
    assert.equal((await git('reverterCheckpoint')).ok, false);
    assert.equal((await git('reverterCheckpoint', { commit: '0000000' })).ok, false);
    const lock = path.join(gitDir, 'index.lock');
    fs.writeFileSync(lock, '');
    assert.equal((await git('reverterCheckpoint', { commit })).ok, false);
    assert.equal(fs.readFileSync(path.join(pasta, 'prova.txt'), 'utf8'), 'alterado');
    fs.unlinkSync(lock);
    assert.equal((await git('reverterCheckpoint', { commit })).ok, true);
    assert.equal(fs.readFileSync(path.join(pasta, 'prova.txt'), 'utf8'), 'base');

    for (const [t, resposta] of [['listarNotasMd', 'listaNotasMd'], ['lerNotaMd', 'notaMdConteudo'], ['salvarNotaMd', 'notaMdSalva']]) {
      const resultado = await pedir({
        t, projetoId: 'removido', caminho: 'AGENTS.md', conteudo: 'Não sobrescrever', tabId: 'aba-antiga'
      }, msg => msg.t === resposta);
      assert.equal(resultado.ok, false);
      assert.equal(resultado.tabId, 'aba-antiga');
    }
    assert.match(fs.readFileSync(path.join(pasta, 'AGENTS.md'), 'utf8'), /Diretrizes de Agentes/);

    const nota = await pedir({
      t: 'salvarNotaMd', projetoId, caminho: '../fora-do-projeto.md', conteudo: 'Bloqueado', tabId: 'aba-teste'
    }, msg => msg.t === 'notaMdSalva');
    assert.equal(nota.tabId, 'aba-teste');
    assert.equal(nota.ok, false);
    assert.match(nota.erro, /fora do diretorio autorizado/);

    const terminal = await pedir({
      t: 'executarTerminal', projetoId: 'inexistente', comando: 'echo teste', sessaoId: 'terminal-teste'
    }, msg => msg.t === 'terminalSaida' && msg.tipo === 'done');
    assert.deepEqual(terminal, { t: 'terminalSaida', sessaoId: 'terminal-teste', tipo: 'done', codigo: 1 });
  });

  async function abrirCliente(t) {
    const ws = new WebSocket(
      `ws://127.0.0.1:${porta}`,
      [WS_SUBPROTOCOL_APP, `${WS_SUBPROTOCOL_TOKEN_PREFIX}${sessionToken}`],
      { headers: { Origin: `http://127.0.0.1:${porta}` } }
    );
    t.after(() => ws.terminate());
    await once(ws, 'open', { signal: AbortSignal.timeout(5000) });
    const eventos = [];
    ws.on('message', raw => eventos.push(JSON.parse(String(raw))));
    async function pedir(dados, aceita) {
      const desde = eventos.length;
      const mensagens = on(ws, 'message', { signal: AbortSignal.timeout(5000) });
      ws.send(JSON.stringify(dados));
      try {
        for await (const [raw] of mensagens) {
          const msg = JSON.parse(String(raw));
          if (aceita(msg)) return msg;
        }
      } catch (erro) {
        const ultimos = eventos.slice(desde).filter(msg => msg.t !== 'snap').map(msg => [msg.t, msg.tipo, msg.agente, msg.msg]);
        throw new Error(`Resposta inesperada para ${dados.t} (${dados.modo || ''} ${dados.texto || ''}): ${JSON.stringify(ultimos)}`, { cause: erro });
      }
    }
    return { ws, eventos, pedir };
  }

  it('WebSocket separa Chat de Tarefa e transmite stdout, stderr e resposta antes do exit', { timeout: 12000 }, async t => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-chat-projeto-'));
    t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
    const continuar = path.join(tmpDir, 'continuar-chat');
    const script = path.join(tmpDir, 'cli-chat.cjs');
    fs.writeFileSync(script, `
      const fs = require('node:fs');
      process.stdin.resume();
      process.stdin.on('end', () => {
        if (process.argv.at(-1).endsWith('Falha de teste?')) {
          process.stderr.write('401 Unauthorized: autenticação expirada\\n');
          process.exitCode = 7;
          return;
        }
        process.stdout.write('Sou a ');
        process.stderr.write('CLI em execução\\n');
        const timer = setInterval(() => {
          if (!fs.existsSync(process.argv[2])) return;
          clearInterval(timer);
          process.stdout.write('IA do teste.');
        }, 20);
      });
    `);
    const { ws, eventos, pedir } = await abrirCliente(t);
    const conta = { id: 'A', adapter: 'cli', nome: 'CLI de teste', comando: process.execPath, args: [script, continuar, 'argumento-privado'] };
    assert.equal((await pedir({ t: 'salvarContasIa', contas: [conta] }, msg => msg.t === 'contasIaAtualizadas')).ok, true);
    assert.equal(eventos.findLast(msg => msg.t === 'snap').configCompleta.orquestracao.revisaoPadrao, false);
    const { ok, projetoId, erro } = await pedir({
      t: 'criarProjetoLote', lote: 2, porte: 'sede', equipeInicial: 'estrutura', nome: 'Chat', pasta
    }, msg => msg.t === 'projetoCriado');
    assert.equal(ok, true, erro);
    await pedir({ t: 'definirRevisaoPadrao', valor: true }, msg =>
      msg.t === 'snap' && msg.configCompleta.orquestracao.revisaoPadrao === true);

    const pedido = { t: 'comando', projetoId, modo: 'auto', revisarPrompt: true, texto: 'qual seu modelo ?' };
    const resposta = 'Sou a IA do teste.';
    const agentesChamados = turno => turno.filter(msg => msg.t === 'execucaoIa' && msg.tipo === 'inicio').map(msg => msg.agente);
    const verificarRespostaUnica = turno => {
      assert.deepEqual(turno.filter(msg => msg.t === 'log' && msg.tipo === 'chat-resposta').map(msg => msg.msg), [resposta]);
      assert.ok(!turno.some(msg => msg.t === 'log' && msg.tipo !== 'chat-resposta' && msg.msg.includes(resposta)));
    };
    const inicio = eventos.length;
    const parcial = await pedir(pedido, msg => msg.t === 'execucaoIa' && msg.tipo === 'resposta');
    assert.equal(parcial.texto, 'Sou a ');
    assert.equal(parcial.agente, 'Diretor Geral');
    const auditar = (id = projetoId) => pedir({ t: 'listarAuditoria', projetoId: id, requestId: 'auditoria-teste' },
      msg => msg.t === 'auditoriaAgentes' && msg.requestId === 'auditoria-teste');
    const ativa = await auditar();
    assert.equal(ativa.execucoes[0].execucaoId, parcial.execucaoId);
    assert.equal(ativa.execucoes[0].estado, 'executando');
    assert.equal(ativa.execucoes[0].tipo, 'conversa');
    assert.equal(ativa.execucoes[0].tokens, null);
    const ausenteAuditoria = await auditar('inexistente');
    assert.ok(ausenteAuditoria.erro);
    assert.deepEqual(ausenteAuditoria.execucoes, []);
    const execucao = msg => msg.t === 'execucaoIa' && msg.execucaoId === parcial.execucaoId;
    assert.equal(eventos.some(msg => execucao(msg) && msg.tipo === 'fim'), false);
    const fim = on(ws, 'message', { signal: AbortSignal.timeout(5000) });
    try {
      fs.writeFileSync(continuar, '');
      for await (const [raw] of fim) {
        const msg = JSON.parse(String(raw));
        if (execucao(msg) && msg.tipo === 'fim') { assert.equal(msg.codigo, 0); break; }
      }
    } finally {
      await fim.return();
    }
    const turno = eventos.slice(inicio);
    assert.deepEqual(agentesChamados(turno), ['Diretor Geral']);
    assert.deepEqual(turno.filter(msg => execucao(msg) && msg.tipo === 'stdout').map(msg => msg.texto), ['Sou a ', 'IA do teste.']);
    const diagnostico = turno.findIndex(msg => execucao(msg) && msg.tipo === 'stderr' && msg.texto.includes('CLI em execução'));
    assert.ok(diagnostico >= 0 && diagnostico < turno.findIndex(msg => execucao(msg) && msg.tipo === 'fim'));
    assert.doesNotMatch(turno.find(msg => execucao(msg) && msg.tipo === 'comando').texto, /argumento-privado|qual seu modelo/);
    verificarRespostaUnica(turno);
    assert.equal(turno.some(msg => msg.t === 'revisar' || msg.t === 'passagem'), false);

    for (const dados of [
      { texto: 'qual modelo é voce ?', salaAlvo: 'core' },
      { texto: 'corrija o bug no arquivo X', modo: 'chat', salaAlvo: 'core', agenteAlvo: `${projetoId}_dev1` },
      { texto: 'qual seu modelo ?', modo: 'revisar' }
    ]) {
      const desde = eventos.length;
      await pedir({ ...pedido, ...dados }, msg => msg.t === 'execucaoIa' && msg.tipo === 'fim' && msg.estado === 'ok');
      const conversa = eventos.slice(desde);
      assert.deepEqual(agentesChamados(conversa), ['Diretor Geral']);
      verificarRespostaUnica(conversa);
      assert.ok(!conversa.some(msg => msg.t === 'revisar' || msg.t === 'passagem'));
    }

    const entregue = msg => msg.t === 'log' && msg.tipo === 'ok' && msg.msg.startsWith('Entregue ao Diretor');
    for (const [dados, agenteExecucao] of [
      [{ modo: 'tarefa', texto: 'qual seu modelo ?', revisarPrompt: false }, 'Dev Alfa'],
      [{ modo: 'tarefa', texto: 'prepare a entrega', revisarPrompt: true }, 'Maestro de PRs'],
      [{ modo: 'auto', texto: 'corrija o bug no arquivo X', revisarPrompt: true, salaAlvo: 'core' }, 'Dev Alfa'],
      [{ modo: 'auto', texto: 'rode os testes', revisarPrompt: false }, 'Dev Alfa']
    ]) {
      const desde = eventos.length;
      const resultado = dados.revisarPrompt
        ? await pedir({ ...pedido, ...dados }, msg => msg.t === 'revisar')
        : await pedir({ ...pedido, ...dados }, entregue);
      if (dados.revisarPrompt) {
        assert.deepEqual(agentesChamados(eventos.slice(desde)), ['Arquiteto de Prompt']);
        await pedir({ t: 'aprovar', id: resultado.id, prompt: resultado.prompt }, entregue);
      } else {
        assert.ok(!eventos.slice(desde).some(msg => msg.t === 'revisar'));
      }
      const tarefa = eventos.slice(desde);
      assert.deepEqual(agentesChamados(tarefa), [
        ...(dados.revisarPrompt ? ['Arquiteto de Prompt'] : []), agenteExecucao, 'Verificador QA'
      ], dados.texto);
      const inicio = tarefa.find(m => m.t === 'execucaoIa' && m.tipo === 'inicio' && m.agente === agenteExecucao);
      assert.equal(inicio.delegado, true);
      assert.equal(inicio.tarefaDelegada, dados.texto);
      verificarRespostaUnica(tarefa);
      assert.match(tarefa.find(entregue).msg, /^Entregue ao Diretor · Concluído em \d+s$/);
    }

    const falha = await pedir({ ...pedido, texto: 'Falha de teste?' }, msg => msg.t === 'log' && msg.tipo === 'chat-erro');
    assert.match(falha.msg, /código 7.*\nstderr\n.*401 Unauthorized: autenticação expirada/);
    assert.equal(eventos.find(msg => msg.execucaoId === falha.execucaoId && msg.tipo === 'fim').texto, falha.msg);
    assert.ok(eventos.some(msg => msg.execucaoId === falha.execucaoId && msg.tipo === 'stderr'));
    assert.doesNotMatch(falha.msg, /indisponível/i);
    await pedir({ t: 'salvarContasIa', contas: [{ ...conta, comando: 'ayllu-cli-inexistente-teste' }] }, msg => msg.t === 'contasIaAtualizadas');
    const ausente = await pedir(pedido, msg => msg.t === 'log' && msg.tipo === 'chat-erro');
    assert.match(ausente.msg, /ayllu-cli-inexistente-teste.*ENOENT/);
    const auditoria = await auditar();
    assert.ok(auditoria.execucoes.some(e => e.motivo === 'revisao' && e.origem === 'Dev Alfa' && e.agente === 'Verificador QA'));
    assert.ok(auditoria.execucoes.some(e => e.motivo === 'refinamento' && e.agente === 'Arquiteto de Prompt'));
    assert.ok(auditoria.execucoes.some(e => e.motivo === 'transferencia' && e.origem === 'Maestro de PRs' && e.agente === 'Dev Alfa'));
    assert.ok(auditoria.execucoes.some(e => e.tipo === 'tarefa' && e.estado === 'ok' && e.estimado && e.tokens > 0));
    assert.ok(auditoria.execucoes.some(e => e.execucaoId === falha.execucaoId && e.estado === 'erro'));
    assert.ok(eventos.some(e => e.t === 'auditoriaAlterada' && e.projetoId === projetoId));
    assert.doesNotMatch(JSON.stringify(auditoria), /401 Unauthorized|argumento-privado|IA do teste|qual seu modelo|Falha de teste/);
    await pedir({ t: 'removerProjeto', projetoId }, m => m.t === 'resultadoAcao' && m.acao === 'removerProjeto' && m.ok);
    assert.deepEqual((await auditar()).execucoes, []);
  });

  it('WebSocket reordena e cancela apenas pedidos pendentes da fila e versão corretas', { timeout: 20000 }, async t => {
    const { ws, pedir, eventos } = await abrirCliente(t);
    const outraJanela = await abrirCliente(t);
    const continuar = path.join(tmpDir, 'liberar-fila');
    const script = path.join(tmpDir, 'cli-fila.cjs');
    fs.writeFileSync(script, `
      const fs = require('node:fs');
      const atual = process.argv.at(-1).split('\\n').at(-1);
      process.stdin.resume();
      process.stdin.on('end', () => {
        process.stdout.write(atual);
        if (atual !== 'Primeiro') return;
        const timer = setInterval(() => {
          if (fs.existsSync(process.argv[2])) clearInterval(timer);
        }, 20);
        setTimeout(() => process.exit(1), 15000).unref();
      });
    `);
    const conta = { id: 'A', adapter: 'cli', nome: 'CLI da fila', comando: process.execPath, args: [script, continuar] };
    assert.equal((await pedir({ t: 'salvarContasIa', contas: [conta] }, m => m.t === 'contasIaAtualizadas')).ok, true);
    async function criarProjeto(nome) {
      const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-fila-'));
      t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
      const resultado = await pedir({ t: 'criarProjetoLote', nome, pasta, porte: 'sede', equipeInicial: 'estrutura' },
        m => m.t === 'projetoCriado');
      assert.equal(resultado.ok, true, resultado.erro);
      return resultado.projetoId;
    }
    const projetoId = await criarProjeto('Fila');
    const outro = await criarProjeto('Outro');
    const comando = texto => ({ t: 'comando', projetoId, modo: 'chat', texto });
    const consultar = (id = projetoId, alteracao = {}, solicitar = pedir) => {
      const requestId = crypto.randomUUID();
      const t = alteracao.acao ? 'alterarFila' : 'listarFila';
      return solicitar({ t, projetoId: id, requestId, ...alteracao },
        m => m.t === 'filaProjeto' && m.requestId === requestId && m.projetoId === id);
    };
    await pedir(comando('Primeiro'), m => m.t === 'execucaoIa' && m.tipo === 'resposta');
    for (const texto of ['Segundo', 'Terceiro', 'Quarto']) ws.send(JSON.stringify(comando(texto)));
    const inicial = await consultar();
    assert.equal(inicial.rodando, true);
    assert.equal(inicial.atual.resumo, 'Primeiro');
    assert.deepEqual(inicial.pendentes.map(p => p.resumo), ['Segundo', 'Terceiro', 'Quarto']);
    const [segundo, terceiro, quarto] = inicial.pendentes;
    assert.equal(new Set([inicial.atual.id, segundo.id, terceiro.id, quarto.id]).size, 4);
    const cancelar = { acao: 'cancelar', pedidoId: quarto.id, versao: inicial.versao };
    const alheia = await consultar(outro, { ...cancelar, versao: (await consultar(outro)).versao });
    assert.ok(alheia.erro);
    assert.deepEqual(alheia.pendentes, []);
    assert.ok((await consultar(projetoId, { ...cancelar, pedidoId: inicial.atual.id })).erro);

    const movida = await consultar(projetoId, { acao: 'subir', pedidoId: terceiro.id, versao: inicial.versao });
    assert.ok(movida.versao > inicial.versao);
    assert.deepEqual(movida.pendentes.map(p => p.id), [terceiro.id, segundo.id, quarto.id]);
    const desatualizada = await consultar(projetoId, cancelar, outraJanela.pedir);
    assert.ok(desatualizada.erro);
    assert.deepEqual((await consultar()).pendentes, movida.pendentes);
    const atualizada = await consultar(projetoId, { ...cancelar, versao: movida.versao });
    assert.deepEqual(atualizada.pendentes.map(p => p.id), [terceiro.id, segundo.id]);
    assert.equal(atualizada.atual.id, inicial.atual.id);
    assert.equal(outraJanela.eventos.filter(m => m.t === 'filaProjeto').length, 1, 'A fila só deve chegar à janela solicitante');

    const respostas = () => eventos.filter(m => m.t === 'log' && m.tipo === 'chat-resposta').map(m => m.msg);
    const mensagens = on(ws, 'message', { signal: AbortSignal.timeout(10000) });
    fs.writeFileSync(continuar, '');
    let final;
    for await (const [raw] of mensagens) {
      if (JSON.parse(String(raw)).t !== 'snap' || respostas().length < 3) continue;
      final = await consultar();
      if (!final.rodando) break;
    }
    assert.deepEqual(respostas(), ['Primeiro', 'Terceiro', 'Segundo']);
    assert.equal(final.rodando, false);
    assert.equal(final.atual, null);
    assert.deepEqual(final.pendentes, []);
  });
});
