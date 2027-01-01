import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { criarAdaptadoresIa } from '../build-ts/src/services/ai-adapters.js';
import { criarServicoAutomacoes } from '../build-ts/src/services/automations.js';
import { criarUsoDiario } from '../build-ts/src/services/daily-usage.js';
import { criarOrquestradorProjetos } from '../build-ts/src/services/orchestrator.js';
import { criarRuntimeProjetos } from '../build-ts/src/services/project-runtime.js';

function prepararAutomacao(t, corpo) {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-auto-http-'));
  const dataDir = path.join(homeDir, 'app');
  const pasta = path.join(homeDir, 'demo');
  fs.mkdirSync(dataDir);
  fs.mkdirSync(pasta);
  const sqlite = new DatabaseSync(':memory:');
  const usoDiario = criarUsoDiario(sqlite, () => ({ tokensDia: 1000 }));
  const contas = [{ id: 'api', nome: 'QA', adapter: 'openai', url: 'https://ia.example.test', modelo: 'mock', apiKey: 'teste' }];
  const config = { contas, projetos: [] };
  const estatisticas = { tarefasConcluidas: 0, tokensTotais: 0, tempoTotalMs: 0 };
  const deps = {
    homeDir, dataDir, estatisticas, obterConfig: () => config, skillsLista: () => [], mcpsLista: () => [],
    db: {
      listarMensagensChat: () => [], salvarConfigCompleta() {},
      registrarExecucaoTarefa: () => true, registrarMensagemChat() {}
    },
    gerarSalasPorPorte: () => [{ id: 'core', nome: 'Core' }],
    portesValidos: new Set(['agencia']), motoresBloqueados: new Set()
  };
  const runtime = criarRuntimeProjetos(deps);
  runtime.sincronizarCidade();
  const { id } = runtime.criarProjetoLote({
    pasta, nome: 'Teste', equipeInicial: 'estrutura', porte: 'agencia', contaPadrao: 'api'
  });
  runtime.sincronizarCidade();
  const agente = Object.values(runtime.PROJETOS.get(id).A).find(a => a.papel === 'lider');
  const orquestrador = criarOrquestradorProjetos({
    ...deps, ...runtime, usoDiario, ad: criarAdaptadoresIa({}), contaEstaPronta: () => true,
    DIRETRIZES_SETOR: {}, orq: () => ({}), seg: () => ({}), flux: () => ({}), send() {}, snap() {}
  });
  const servico = criarServicoAutomacoes({
    dataDir, PROJETOS: runtime.PROJETOS, limiteDiario: () => usoDiario.resumo().bloqueado,
    executarAgente: orquestrador.executarDelegacaoAgente
  });
  t.after(() => {
    servico.encerrar();
    sqlite.close();
    fs.rmSync(homeDir, { force: true, recursive: true });
  });

  const rede = t.mock.method(globalThis, 'fetch', async () => Response.json(corpo));
  const rotina = servico.criar({
    titulo: 'Conferência', projetoId: id, agenteId: agente.id, cron: '0 7 * * *', tarefa: 'Verificar o projeto'
  });
  return {
    executar: () => servico.executarAgora(rotina.id), estatisticas, agente, conta: runtime.CONTAS.api,
    resumo: usoDiario.resumo, chamadas: rede.mock
  };
}

const entrega = texto => ({ choices: [{ message: { content: texto } }] });

test('automação não marca sucesso nem contabiliza entrega após erro HTTP 200 do modelo', async t => {
  const caso = prepararAutomacao(t, { error: { message: 'modelo indisponível' } });
  const rotina = await caso.executar();
  assert.equal(caso.chamadas.callCount(), 1);
  assert.equal(rotina.ultimoStatus, 'erro');
  assert.match(rotina.ultimoResumo, /modelo indisponível/);
  assert.equal(caso.estatisticas.tarefasConcluidas, 0);
  assert.equal(caso.resumo().tokens, 0);
  assert.equal(caso.resumo().chamadas, 1);
});

for (const [nome, uso] of [
  ['medição real', { total_tokens: 1301 }],
  ['consumo ausente', undefined],
  ['metadados inválidos', { total_tokens: '456' }]
]) {
  test('automação bloqueia a próxima execução e mantém os totais numéricos com ' + nome, async t => {
    const texto = 'abcd'.repeat(1100);
    const caso = prepararAutomacao(t, { ...entrega(texto), usage: uso });
    const rotina = await caso.executar();
    assert.equal(rotina.ultimoStatus, 'ok');
    assert.equal(caso.chamadas.callCount(), 1);
    const { messages } = JSON.parse(caso.chamadas.calls[0].arguments[1].body);
    const entrada = messages.reduce((n, mensagem) => n + mensagem.content.length, 0);
    const medido = typeof uso?.total_tokens === 'number';
    const total = medido ? uso.total_tokens : Math.ceil((entrada + texto.length) / 4);
    assert.equal(caso.estatisticas.tarefasConcluidas, 1);
    assert.equal(caso.estatisticas.tokensTotais, total);
    assert.equal(caso.agente.usados, total);
    assert.equal(caso.conta.tokensUsados, total);
    assert.equal(caso.agente.tokensEstimados ?? 0, medido ? 0 : total);
    assert.equal(caso.resumo().tokens, total);
    assert.equal(caso.resumo().bloqueado, true);
    assert.throws(caso.executar, /Limite diário/);
    assert.equal(caso.chamadas.callCount(), 1);
  });
}
