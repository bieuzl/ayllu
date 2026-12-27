import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  correspondeCron,
  criarServicoAutomacoes,
  validarExpressaoCron
} from '../build-ts/src/services/automations.js';
import { criarDespachoEquipe } from '../build-ts/src/services/team-dispatch.js';

test('validação e correspondência de expressões cron de 5 campos', () => {
  assert.equal(validarExpressaoCron('0 9 * * 1-5'), true);
  assert.equal(validarExpressaoCron('*/15 * * * *'), true);
  assert.equal(validarExpressaoCron('30 8 1,15 * 0'), true);
  assert.equal(validarExpressaoCron('invalido'), false);
  assert.equal(validarExpressaoCron('61 9 * * *'), false);

  const segunda9h = new Date(2026, 11, 14, 9, 0, 0); // segunda-feira 09:00
  const domingo9h = new Date(2026, 11, 13, 9, 0, 0); // domingo 09:00
  assert.equal(correspondeCron('0 9 * * 1-5', segunda9h), true);
  assert.equal(correspondeCron('0 9 * * 1-5', domingo9h), false);
  assert.equal(correspondeCron('0 9 * * 7', domingo9h), true);
  assert.equal(correspondeCron('*/30 9 * * *', new Date(2026, 11, 14, 9, 30, 0)), true);
  assert.equal(correspondeCron('*/30 9 * * *', new Date(2026, 11, 14, 9, 15, 0)), false);
});

test('serviço de automações persiste em disco, dispara no minuto exato sem duplicar e executa sob demanda', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-auto-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const executadas = [];
  const PROJETOS = new Map([['p1', {
    id: 'p1', nome: 'Projeto Alpha', WD: dir, pastaValida: true,
    SALAS: { qa: { nome: 'Qualidade' } },
    A: { p1_qa: { id: 'p1_qa', nome: 'Analista QA', papel: 'revisor', sala: 'qa', estado: 'ocioso' } }
  }]]);

  const srv = criarServicoAutomacoes({
    dataDir: dir,
    PROJETOS,
    executarAgente: async (_rt, agente, tarefa, origem) => {
      executadas.push({ agente: agente.id, tarefa, origem });
      return { texto: 'Todos os 12 testes passaram.', motor: 'Claude Code' };
    }
  });
  t.after(() => srv.encerrar());

  const criada = srv.criar({
    titulo: 'Checagem matinal',
    projetoId: 'p1',
    agenteId: 'p1_qa',
    cron: '0 9 * * 1-5',
    tarefa: 'Rodar npm test'
  });
  assert.equal(srv.listar().length, 1);

  const segunda9h = new Date(2026, 11, 14, 9, 0, 0);
  assert.deepEqual(srv.verificarAgendamentos(segunda9h), [criada.id]);
  // Segundo tick no mesmo minuto não duplica disparo
  assert.deepEqual(srv.verificarAgendamentos(segunda9h), []);
  await new Promise(r => setTimeout(r, 30));
  assert.equal(executadas.length, 1);
  assert.equal(srv.listar()[0].ultimoStatus, 'ok');
  assert.match(srv.listar()[0].ultimoResumo, /12 testes passaram/);

  // Recarrega do disco preservando automações
  const srv2 = criarServicoAutomacoes({
    dataDir: dir,
    PROJETOS,
    executarAgente: async () => ({ texto: 'ok', motor: 'Codex' })
  });
  t.after(() => srv2.encerrar());
  assert.equal(srv2.listar().length, 1);
  assert.equal(srv2.listar()[0].titulo, 'Checagem matinal');
  srv2.alternar(criada.id, false);
  assert.equal(srv2.listar()[0].ativa, false);
  assert.equal(srv2.remover(criada.id), true);
  assert.equal(srv2.listar().length, 0);
});

test('ayllu-equipe HTTP suporta auto-aprendizado (aprender, skill, memoria) e agendar', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-learn-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const memorias = [];
  const skills = [];
  const automacoes = [];

  const PROJETOS = new Map([['p1', {
    id: 'p1', nome: 'Kimi', WD: dir, pastaValida: true,
    SALAS: { presidencia: { nome: 'Diretoria' }, qa: { nome: 'QA' } },
    A: {
      p1_lider: { id: 'p1_lider', nome: 'Diretor Executivo', papel: 'lider', sala: 'presidencia', estado: 'ocioso' },
      p1_qa: { id: 'p1_qa', nome: 'Analista QA', papel: 'revisor', sala: 'qa', estado: 'ocioso' }
    }
  }]]);

  const despacho = criarDespachoEquipe({
    PROJETOS,
    CONTAS: {},
    dataDir: dir,
    delegarParaAgente: async () => ({ texto: 'ok', motor: 'Codex' }),
    listarMemorias: () => memorias,
    salvarMemoria: (_pid, e) => { const m = { id: 'm1', ...e }; memorias.push(m); return m; },
    salvarSkillAprendida: ({ titulo, conteudo }) => {
      const idx = skills.findIndex(s => s.titulo === titulo);
      if (idx >= 0) { skills[idx].conteudo = conteudo; return { id: skills[idx].id, titulo, atualizada: true }; }
      const s = { id: 'sk_1', titulo, conteudo }; skills.push(s); return { id: s.id, titulo, atualizada: false };
    },
    listarAutomacoes: () => automacoes,
    criarAutomacao: d => { const a = { id: 'auto_1', ...d, ativa: true, criadaEm: Date.now(), ultimaExecucaoEm: null, ultimoStatus: null, ultimoResumo: '' }; automacoes.push(a); return a; }
  });
  t.after(() => despacho.encerrar());
  await new Promise(r => setTimeout(r, 30));
  const { url, token } = despacho.obterInfo();
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  const resMem = await fetch(url + '/aprender', {
    method: 'POST', headers,
    body: JSON.stringify({ projetoId: 'p1', titulo: 'Usar pnpm', conteudo: 'Sempre usar pnpm neste projeto.', categoria: 'rules' })
  }).then(r => r.json());
  assert.equal(resMem.ok, true);
  assert.equal(memorias.length, 1);

  const resSk1 = await fetch(url + '/skill', {
    method: 'POST', headers,
    body: JSON.stringify({ projetoId: 'p1', titulo: 'Deploy Seguro', conteudo: 'Passo 1: rodar testes.' })
  }).then(r => r.json());
  assert.equal(resSk1.skill.atualizada, false);

  const resSk2 = await fetch(url + '/skill', {
    method: 'POST', headers,
    body: JSON.stringify({ projetoId: 'p1', titulo: 'Deploy Seguro', conteudo: 'Passo 1: rodar testes. Passo 2: tag.' })
  }).then(r => r.json());
  assert.equal(resSk2.skill.atualizada, true);

  const resAg = await fetch(url + '/agendar', {
    method: 'POST', headers,
    body: JSON.stringify({ projetoId: 'p1', remetenteId: 'p1_lider', cron: '0 9 * * 1-5', alvo: 'Analista QA', tarefa: 'Rodar testes' })
  }).then(r => r.json());
  assert.equal(resAg.ok, true);
  assert.equal(resAg.agente, 'Analista QA');
  assert.equal(automacoes.length, 1);
});
