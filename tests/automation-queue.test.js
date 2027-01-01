import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { setImmediate as proximoCiclo } from 'node:timers/promises';
import { criarServicoAutomacoes } from '../build-ts/src/services/automations.js';
import { criarUsoDiario } from '../build-ts/src/services/daily-usage.js';
import {
  criarFilaProjeto, adicionarPedido, alterarFila, cancelarFilaProjeto
} from '../build-ts/src/services/project-queue.js';

function projeto(id = 'p1') {
  return {
    id, A: { qa: { id: 'qa', estado: 'ocioso' } }, rodando: false, fila: [],
    pedidoAtual: null, filaVersao: 0, abortAtual: null
  };
}

test('fila de 100 itens respeita o limite diário e a ordem com 40 partidas simultâneas', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const hoje = new Date(2026, 1, 20, 10);
  const uso = criarUsoDiario(db, () => ({ chamadasDia: 10 }), () => hoje);
  const rt = projeto();
  const executados = [];
  const pedidos = Array.from({ length: 100 }, (_, i) => String(i));
  for (const texto of pedidos) adicionarPedido(rt, { texto });
  const processar = criarFilaProjeto({
    executar: async (_, p) => { uso.reservar()(3); executados.push(p.texto); },
    aoAtualizar() {}, aoFalhar: (_, erro) => assert.fail(erro), podeIniciar: () => !uso.resumo().bloqueado
  });
  for (let dia = 0; dia < 10; dia++) {
    await Promise.all(Array.from({ length: 40 }, () => processar(rt)));
    assert.equal(uso.resumo().tokens, 30);
    assert.equal(uso.resumo().chamadas, 10);
    assert.equal(rt.fila.length, 90 - dia * 10);
    hoje.setDate(hoje.getDate() + 1);
  }
  assert.deepEqual(executados, pedidos);
});

test('reordenar durante a execução invalida a versão da outra janela e cancelar para o pedido atual', async () => {
  const rt = projeto();
  const executados = [];
  const espera = Promise.withResolvers();
  for (let i = 0; i < 4; i++) adicionarPedido(rt, { texto: String(i) });
  const processar = criarFilaProjeto({
    executar: async (_, p, sinal) => {
      executados.push(p.texto);
      await espera.promise;
      assert.ok(sinal.aborted);
    },
    aoAtualizar() {}, aoFalhar: (_, erro) => assert.fail(erro)
  });
  const execucao = processar(rt);
  const versao = rt.filaVersao;
  assert.equal(alterarFila(rt, rt.fila.at(-1).id, versao, 'subir'), '');
  assert.match(alterarFila(rt, rt.fila.at(-1).id, versao, 'cancelar'), /mudou/);
  cancelarFilaProjeto(rt);
  espera.resolve();
  await execucao;
  assert.deepEqual(executados, ['0']);
  assert.equal(rt.fila.length, 0);
  assert.equal(rt.rodando, false);
});

test('falha ao gravar a retirada conserva a identidade do pedido e impede execução', async () => {
  const rt = projeto();
  adicionarPedido(rt, { texto: 'teste' });
  const id = rt.fila[0].id;
  rt.gravarFila = () => { throw new Error('falha'); };
  let chamadas = 0, erros = 0;
  const processar = criarFilaProjeto({
    executar: async () => { chamadas++; }, aoAtualizar() {}, aoFalhar: () => erros++
  });
  await processar(rt);
  assert.deepEqual([chamadas, erros, rt.fila[0].id], [0, 1, id]);
});

function prepararVirada(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-virada-'));
  const projetos = new Map(Array.from({ length: 5 }, (_, i) => ['p' + i, projeto('p' + i)]));
  const eventos = [];
  let agora = new Date(2026, 11, 13, 23, 59, 30), bloqueado = false;
  const abrir = () => criarServicoAutomacoes({
    PROJETOS: projetos, dataDir, agora: () => agora, limiteDiario: () => bloqueado,
    executarAgente: async (rt, _, tarefa) => {
      eventos.push([rt.id, tarefa]);
      return { texto: 'ok', motor: 'mock' };
    }
  });
  let servico = abrir();
  t.after(() => {
    servico.encerrar();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  return {
    get servico() { return servico; },
    eventos, projetos,
    criar: (i, j) => servico.criar({
      projetoId: 'p' + i, agenteId: 'qa', titulo: 'Caso ' + j, tarefa: 'Rotina ' + j, cron: '0 0 * * 1'
    }),
    bloquear: valor => { bloqueado = valor; },
    reabrir() { servico.encerrar(); servico = abrir(); },
    meiaNoite(minutos = 0, segundos = 0) { agora = new Date(2026, 11, 14, 0, minutos, segundos); }
  };
}

test('15 automações em 5 projetos preservam o limite global e não duplicam após reabrir', async t => {
  const c = prepararVirada(t);
  for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) c.criar(i, j);
  c.meiaNoite();
  c.bloquear(true);
  assert.deepEqual(c.servico.verificarAgendamentos(), []);
  c.bloquear(false);
  for (let minuto = 0; minuto < 8; minuto++) {
    c.meiaNoite(minuto);
    const inicio = c.eventos.length;
    c.servico.verificarAgendamentos();
    c.servico.verificarAgendamentos();
    const lote = c.eventos.slice(inicio);
    assert.ok(lote.length <= 3);
    assert.equal(new Set(lote.map(([id]) => id)).size, lote.length);
    await proximoCiclo();
    c.reabrir();
  }
  assert.equal(c.eventos.length, 15);
  assert.equal(new Set(c.eventos.map(e => JSON.stringify(e))).size, 15);
});

test('janela de 10 minutos inclui o instante exato mesmo com agente dormindo ou fila ocupada', async t => {
  const c = prepararVirada(t);
  c.criar(0, 1);
  c.criar(1, 2);
  c.meiaNoite();
  c.projetos.get('p0').A.qa.estado = 'dormindo';
  c.projetos.get('p1').fila.push('ocupado');
  c.servico.verificarAgendamentos();
  assert.deepEqual(c.eventos, []);
  c.projetos.get('p0').A.qa.estado = 'ocioso';
  c.meiaNoite(10);
  c.servico.verificarAgendamentos();
  await proximoCiclo();
  c.projetos.get('p1').fila = [];
  c.meiaNoite(10, 1);
  c.servico.verificarAgendamentos();
  await proximoCiclo();
  assert.deepEqual(c.eventos, [['p0', 'Rotina 1']]);
});

test('disparo manual simultâneo ao horário agendado não duplica a rotina', async t => {
  const c = prepararVirada(t);
  const item = c.criar(2, 1);
  c.meiaNoite();
  const manual = c.servico.executarAgora(item.id);
  c.servico.verificarAgendamentos();
  await manual;
  c.reabrir();
  c.servico.verificarAgendamentos();
  await proximoCiclo();
  assert.equal(c.eventos.length, 1);
});
