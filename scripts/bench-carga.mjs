// Ensaio isolado do orquestrador. Veja docs/ensaio-de-carga.md.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { setTimeout as esperar } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { DIRETRIZES_SETOR, PORTES_VALIDOS, gerarEquipePorPorte, gerarSalasPorPorte } from '../build-ts/src/config/project-presets.js';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { criarAdaptadoresIa } from '../build-ts/src/services/ai-adapters.js';
import { criarAuditoriaAgentes } from '../build-ts/src/services/agent-audit.js';
import { criarHistoricoUso } from '../build-ts/src/services/usage-history.js';
import { criarUsoDiario } from '../build-ts/src/services/daily-usage.js';
import { criarOrquestradorProjetos } from '../build-ts/src/services/orchestrator.js';
import { criarComunicacaoProjeto } from '../build-ts/src/services/project-comms.js';
import { criarServicoMemoriaProjeto } from '../build-ts/src/services/project-memory.js';
import { criarRuntimeProjetos } from '../build-ts/src/services/project-runtime.js';

const { values } = parseArgs({ options: {
  '8h': { type: 'boolean' }, rodadas: { type: 'string', default: '1' }
} });
const prolongado = values['8h'];
const rodadas = Number(values.rodadas);
assert.ok(Number.isSafeInteger(rodadas) && rodadas > 0 && (!prolongado || rodadas === 1),
  'Use --rodadas=N (inteiro positivo) ou --8h.');
const provedores = ['openai', 'anthropic', 'gemini', 'ollama', 'deepseek'];
const contas = provedores.map(id => ({
  id, nome: id, modelo: 'modelo-' + id, adapter: id === 'deepseek' ? 'openai' : id,
  apiKey: 'simulada', url: 'https://' + id + '.invalid'
}));
const arquivo = 'src/modulo199.ts';

function criarProjeto(homeDir, lote) {
  const id = 'p' + String(lote).padStart(2, '0');
  const pasta = path.join(homeDir, id);
  fs.mkdirSync(path.join(pasta, 'src'), { recursive: true });
  // 200 módulos de 500 linhas em p00, um módulo de mesmo nome nos demais.
  const linhas = Array.from({ length: 499 }, (_, i) => 'export const n' + i + ' = ' + i + ';\n').join('');
  for (let i = lote === 0 ? 0 : 199; i < 200; i++) {
    fs.writeFileSync(path.join(pasta, 'src/modulo' + i + '.ts'),
      'export const origem = "escopo-' + id + '-' + i + '";\n' + linhas);
  }
  const agentes = gerarEquipePorPorte('estudio', id).map((a, i) => ({
    ...a, conta: contas[i].id, modoLimite: 'herdar'
  }));
  assert.equal(agentes.length, 5);
  return { id, pasta, nome: id, lote, porte: 'estudio', agentes };
}

function resposta(id, texto) {
  switch (id) {
    case 'anthropic': return { content: [{ text: texto }], usage: { input_tokens: 10, output_tokens: 2 } };
    case 'gemini': return { candidates: [{ content: { parts: [{ text: texto }] } }], usageMetadata: { totalTokenCount: 12 } };
    case 'ollama': return { response: texto, prompt_eval_count: 10, eval_count: 2 };
    default: return { choices: [{ message: { content: texto } }], usage: { total_tokens: 12 } };
  }
}

// A fronteira simulada é o próprio fetch. Nenhum pedido sai do processo.
function simular(pendentes) {
  return async (url, opcoes) => {
    const conta = contas.find(c => new URL(url).origin === c.url);
    assert.ok(conta, 'Destino inesperado');
    const dados = JSON.parse(opcoes.body);
    if (conta.id === 'gemini') assert.ok(url.endsWith('/models/' + conta.modelo + ':generateContent'));
    else assert.equal(dados.model, conta.modelo);
    const prompt = dados.messages?.at(-1)?.content ?? dados.prompt ?? dados.contents?.[0]?.parts[0].text;
    const pedido = prompt.match(/pedido-\d+-\d+/)?.[0];
    const esperado = pendentes.get(pedido);
    assert.ok(esperado, 'Pedido ausente ou duplicado');
    assert.equal(conta.id, esperado.provedor);
    const escopos = prompt.match(/escopo-p\d+-\d+/g) ?? [];
    assert.ok(escopos.includes('escopo-' + esperado.projeto + '-199'), 'Módulo solicitado ausente em ' + esperado.projeto);
    assert.ok(escopos.every(e => e.startsWith('escopo-' + esperado.projeto + '-')), 'Contexto de outro projeto');
    pendentes.delete(pedido);
    await esperar(10, undefined, { signal: opcoes.signal });
    return Response.json(resposta(conta.id, 'OK ' + pedido));
  };
}

const arred = n => Math.round(n * 100) / 100;
const mib = bytes => arred(bytes / 1024 ** 2);
const relatar = dados => console.log(JSON.stringify(dados));

async function executar(homeDir, dataDir, db, sinal) {
  const config = { projetos: Array.from({ length: 20 }, (_, i) => criarProjeto(homeDir, i)), contas };
  const estatisticas = { tarefasConcluidas: 0, tokensTotais: 0, tempoTotalMs: 0, passagensBastao: 0 };
  const deps = {
    homeDir, dataDir, db, estatisticas, obterConfig: () => config,
    skillsLista: () => [], mcpsLista: () => [], motoresBloqueados: new Set(),
    gerarSalasPorPorte, portesValidos: PORTES_VALIDOS
  };
  const runtime = criarRuntimeProjetos(deps);
  runtime.sincronizarCidade();
  assert.equal(runtime.PROJETOS.size, 20);
  const auditoria = criarAuditoriaAgentes(db.db, () => {});
  const historicoUso = criarHistoricoUso(db.db, dataDir);
  const usoDiario = criarUsoDiario(db.db, () => ({}));
  const memoria = criarServicoMemoriaProjeto({ db: db.db, dataDir });
  const comunicacao = criarComunicacaoProjeto(db.db, () => {});
  const ativos = new Set();
  const concluidos = new Set();
  let pico = 0;
  const orq = criarOrquestradorProjetos({
    ...deps, ...runtime, auditoria, usoDiario, historicoUso, memoria, comunicacao, DIRETRIZES_SETOR,
    ad: criarAdaptadoresIa({}), contaEstaPronta: () => true,
    orq: () => ({ incluirArquivosContexto: true, limiteContextoKb: 32 }),
    seg: () => ({}), flux: () => ({ injetarAgentesMd: false }), snap() {},
    send(m) {
      if (m.t !== 'execucaoIa') return;
      if (m.tipo === 'inicio') ativos.add(m.execucaoId);
      if (m.tipo === 'fim' && ativos.delete(m.execucaoId)) concluidos.add(m.execucaoId);
      pico = Math.max(pico, ativos.size);
    }
  });
  const equipe = [...runtime.PROJETOS.values()].flatMap(rt => {
    const agentes = Object.values(rt.A);
    return agentes.map((a, i) => ({ rt, a, de: agentes[(i + 1) % agentes.length] }));
  });
  assert.equal(equipe.length, 100);
  const pendentes = new Map();
  globalThis.fetch = simular(pendentes);
  const atraso = monitorEventLoopDelay({ resolution: 10 });
  const inicio = performance.now();
  const fim = inicio + 8 * 3600_000;
  let rodada = 0, picoRss = 0;
  relatar({ modo: prolongado ? '8h' : 'curto', node: process.version, plataforma: process.platform,
    projetos: config.projetos.length, agentes: equipe.length, provedoresSimulados: provedores, linhasP00: 100000 });
  while (!sinal.aborted && (prolongado ? performance.now() < fim : rodada < rodadas)) {
    rodada++;
    pico = 0;
    concluidos.clear();
    atraso.reset();
    atraso.enable();
    await esperar(15);
    const t0 = performance.now();
    const tempos = [];
    const resultados = await Promise.allSettled(equipe.map(async ({ rt, a, de }, i) => {
      const pedido = 'pedido-' + rodada + '-' + i;
      pendentes.set(pedido, { projeto: rt.id, provedor: provedores[i % 5] });
      const tarefa = 'Leia ' + arquivo + ' e confirme ' + pedido;
      const { texto } = await orq.executarDelegacaoAgente(rt, a, tarefa, de.nome, de.id);
      assert.equal(texto, 'OK ' + pedido);
      assert.ok(!a.ctrl, 'Agente ficou ocupado');
      tempos.push(performance.now() - t0);
    }));
    const ms = performance.now() - t0;
    await esperar(15);
    atraso.disable();
    const erros = resultados.filter(r => r.status === 'rejected');
    if (erros.length) throw new Error(erros.length + ' falha(s) na rodada ' + rodada, { cause: erros[0].reason });
    assert.equal(ativos.size, 0);
    assert.equal(concluidos.size, equipe.length);
    assert.equal(pendentes.size, 0);
    assert.equal(pico, 100);
    for (const rt of runtime.PROJETOS.values()) {
      const historico = auditoria.listar(rt.id);
      assert.equal(historico.length, Math.min(rodada * 5, 100));
      const registros = historico.filter(r => concluidos.has(r.execucaoId));
      assert.deepEqual(registros.map(r => r.agenteId).sort(), Object.keys(rt.A).sort());
      assert.ok(registros.every(r => r.estado === 'ok' && r.tokens === 12 && r.projetoId === rt.id &&
        r.motivo === 'delegacao' && r.simultanea));
    }
    const total = rodada * 100;
    assert.equal(estatisticas.passagensBastao, total);
    assert.equal(estatisticas.tarefasConcluidas, total);
    assert.equal(estatisticas.tokensTotais, total * 12);
    const uso = db.db.prepare('SELECT SUM(chamadas) chamadas, SUM(tokens) tokens FROM uso_diario').get();
    assert.equal(uso.chamadas, total);
    assert.equal(uso.tokens, total * 12);
    const {registros} = await historicoUso.listar(7,[]);
    assert.equal(new Set(registros.map(r=>r.projeto)).size,20);
    assert.equal(new Set(registros.map(r=>r.conta)).size,5);
    assert.equal(registros.reduce((n,r)=>n+r.informados+r.estimados,0),uso.tokens);
    tempos.sort((a, b) => a - b);
    const mem = process.memoryUsage();
    picoRss = Math.max(picoRss, mem.rss);
    relatar({ rodada, ms: arred(ms), pico, tarefasPorSegundo: arred(100000 / ms),
      p50Ms: arred(tempos[49]), p95Ms: arred(tempos[94]), maxMs: arred(tempos.at(-1)),
      loopP95Ms: arred(atraso.percentile(95) / 1e6), loopMaxMs: arred(atraso.max / 1e6),
      rssMiB: mib(mem.rss), heapMiB: mib(mem.heapUsed),
      chamadasAcumuladas: uso.chamadas, tokensSimuladosAcumulados: uso.tokens });
    if (prolongado) {
      const pausa = Math.min(t0 + 60_000, fim) - performance.now();
      if (pausa > 0) await esperar(pausa, undefined, { signal: sinal }).catch(e => { if (!sinal.aborted) throw e; });
    }
  }
  relatar({ concluido: !sinal.aborted, rodadas: rodada, segundos: arred((performance.now() - inicio) / 1000),
    tarefas: estatisticas.tarefasConcluidas, picoRssMiB: Math.max(mib(picoRss),arred(process.resourceUsage().maxRSS / 1024)) });
}

const ctrl = new AbortController();
process.once('SIGINT', () => { ctrl.abort(); process.exitCode = 130; });
process.once('SIGTERM', () => { ctrl.abort(); process.exitCode = 143; });
const fetchOriginal = globalThis.fetch;
const homeDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-carga-')));
let db;
try {
  const dataDir = path.join(homeDir, 'dados');
  fs.mkdirSync(dataDir);
  db = abrirBancoAyllu({ dataDir });
  await executar(homeDir, dataDir, db, ctrl.signal);
} finally {
  globalThis.fetch = fetchOriginal;
  db?.fechar();
  fs.rmSync(homeDir, { recursive: true, force: true });
}
