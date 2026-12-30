import assert from 'node:assert/strict';
import test from 'node:test';
import { criarOrquestradorProjetos } from '../build-ts/src/services/orchestrator.js';
import { bloqueioCotaProvedor } from '../build-ts/src/services/quota-rest.js';

const janela = (fracao, renovaEm = null, id = 'codex-primary', grupo = '') =>
  ({ fracao, renovaEm, id, grupo, nome: id, janela: '5h', restantes: null });
const disponivel = (...cotas) => ({ estado: 'disponivel', cotas });
const agente = (id, conta, papel = 'codador') =>
  ({ id, conta, papel, nome: id, estado: 'ocioso', usados: 37, tokensEstimados: 5, acordaEm: null });

function preparar() {
  const CONTAS = Object.fromEntries(['codex', 'agy', 'kimi'].map(id =>
    [id, { id, cliId: id, adapter: 'cli', tokensUsados: 0 }]));
  const diretor = agente('diretor', 'codex', 'lider');
  const dev = agente('dev', 'codex');
  const qa = agente('qa', 'kimi');
  const outro = agente('outro', 'codex');
  const montar = (id, A) => ({ id, nome: id, A, SALAS: {}, logs: [] });
  const p = montar('p', { diretor, dev, qa });
  const q = montar('q', { outro });
  const dados = { codex: disponivel(janela(0.2)), kimi: disponivel(janela(1, null, 'limit5h')) };
  let snapshots = 0;
  const orq = criarOrquestradorProjetos({
    PROJETOS: new Map([[p.id, p], [q.id, q]]), CONTAS, ad: {}, contaEstaPronta: () => true,
    orq: () => ({ descansoAutoRateLimit: true }), estatisticas: { tokensTotais: 0 },
    db: { registrarMensagemChat() {} }, snap: () => { snapshots++; }, send() {}, cotasProvedores: () => dados
  });
  return { orq, p, q, dados, diretor, dev, qa, outro, CONTAS, snapshots: () => snapshots };
}

test('a cota é compartilhada entre projetos e uma troca de IA só libera o agente transferido', async () => {
  const { orq, p, q, dados, diretor, dev, qa, outro, snapshots } = preparar();
  assert.equal(orq.atualizarDescansosPorCota(), false);
  const ate = Date.now() + 500000;
  dados.codex = disponivel(janela(0, ate), janela(0, ate + 500000, 'codex-secondary'));
  assert.equal(orq.atualizarDescansosPorCota(), true);
  assert.equal(orq.atualizarDescansosPorCota(), false);
  for (const a of [diretor, dev, outro]) {
    assert.equal(a.estado, 'dormindo');
    assert.equal(a.acordaEm, ate + 500000);
    assert.equal(a.descansoPorCota, true);
  }
  assert.equal(qa.estado, 'ocioso');
  assert.equal(snapshots(), 0);
  assert.equal(p.logs.length + q.logs.length, 3);
  await assert.rejects(orq.executarDelegacaoAgente(p, dev, 'revisar', 'diretor'), /Dormitório/);
  dev.conta = 'kimi';
  assert.equal(orq.atualizarDescansosPorCota(), true);
  assert.equal(dev.estado, 'ocioso');
  assert.equal(dev.usados, 37);
  assert.equal(dev.tokensEstimados, 5);
  assert.equal(diretor.estado, 'dormindo');
  dados.codex = disponivel(janela(1));
  orq.atualizarDescansosPorCota();
  assert.equal(diretor.estado, 'ocioso');
  assert.equal(outro.estado, 'ocioso');
});

test('não inventa uma renovação, não considera erro de leitura como saldo e descarta janela vencida', () => {
  const { orq, dados, diretor, qa } = preparar();
  dados.codex = disponivel(janela(0));
  dados.kimi = disponivel(janela(0, Date.now() - 500, 'monthTotal'));
  orq.atualizarDescansosPorCota();
  assert.equal(diretor.estado, 'dormindo');
  assert.equal(diretor.acordaEm, null);
  assert.equal(qa.estado, 'ocioso');
  dados.codex = { estado: 'indisponivel', cotas: [] };
  orq.atualizarDescansosPorCota();
  assert.equal(diretor.estado, 'dormindo');
  dados.codex = disponivel(janela(0.01));
  dados.kimi = disponivel(janela(0, null, 'monthTotal'), janela(1, null, 'limit5h'));
  orq.atualizarDescansosPorCota();
  assert.equal(diretor.estado, 'ocioso');
  assert.equal(qa.estado, 'dormindo');
  diretor.conta = 'kimi';
  orq.atualizarDescansosPorCota();
  assert.equal(diretor.estado, 'dormindo');
});

test('preserva pausa manual, tarefa em curso e preferência individual de pausa automática', () => {
  const { orq, p, dados, diretor, dev, outro } = preparar();
  orq.descansarAgente(p, dev);
  const fim = dev.acordaEm;
  diretor.ctrl = new AbortController();
  outro.modoLimite = 'personalizado';
  outro.descansoAutoRateLimit = false;
  dados.codex = disponivel(janela(0, fim + 100000));
  orq.atualizarDescansosPorCota();
  assert.equal(outro.estado, 'ocioso');
  assert.equal(dev.acordaEm, fim);
  assert.equal(dev.descansoPorCota, false);
  assert.equal(diretor.estado, 'ocioso');
  assert.equal(diretor.ctrl.signal.aborted, false);
  diretor.ctrl = null;
  orq.atualizarDescansosPorCota();
  assert.equal(diretor.estado, 'dormindo');
  dev.conta = 'kimi';
  dados.codex = disponivel(janela(1));
  orq.atualizarDescansosPorCota();
  assert.equal(dev.estado, 'dormindo');
  assert.equal(diretor.estado, 'ocioso');
});

test('limite local da conta alcança a equipe, inclusive IA única automática, até a troca ou reposição', () => {
  const { orq, dados, CONTAS, diretor, dev, outro, p } = preparar();
  delete CONTAS.agy;
  delete CONTAS.kimi;
  delete dados.kimi;
  delete p.A.qa;
  dev.conta = '';
  Object.assign(CONTAS.codex, { orcamentoTokens: 120, tokensUsados: 120 });
  orq.atualizarDescansosPorCota();
  assert.equal(diretor.estado, 'dormindo');
  assert.equal(dev.estado, 'dormindo');
  assert.equal(outro.estado, 'dormindo');
  CONTAS.local = { id: 'local', adapter: 'ollama', tokensUsados: 0 };
  diretor.conta = 'local';
  orq.atualizarDescansosPorCota();
  assert.equal(diretor.estado, 'ocioso');
  assert.equal(outro.estado, 'dormindo');
  CONTAS.codex.orcamentoTokens = 200;
  orq.atualizarDescansosPorCota();
  assert.equal(outro.estado, 'ocioso');
  assert.equal(CONTAS.codex.tokensUsados, 120);
});

test('Codex padrão e Spark têm limites independentes', () => {
  const { orq, dados, dev, diretor } = preparar();
  dev.modelo = 'gpt-codex-spark';
  dados.codex = disponivel(janela(1), janela(0, null, 'spark-primary', 'Spark'));
  orq.atualizarDescansosPorCota();
  assert.equal(dev.estado, 'dormindo');
  assert.equal(diretor.estado, 'ocioso');
  dados.codex = disponivel(janela(0), janela(0.2, null, 'spark-primary', 'Spark'));
  orq.atualizarDescansosPorCota();
  assert.equal(dev.estado, 'ocioso');
  assert.equal(diretor.estado, 'dormindo');
});

test('Antigravity sem modelo só descansa se todos os grupos esgotarem e acorda ao liberar um deles', () => {
  const gemini = { ...janela(null, 150, 'gemini-5h', 'Gemini'), restantes: 0 };
  const claude = janela(0, 200, '3p-5h', 'Claude');
  const cotas = [gemini, claude];
  assert.equal(bloqueioCotaProvedor('agy', cotas, '', 100)?.renovaEm, 150);
  assert.equal(bloqueioCotaProvedor('agy', cotas, '', 160), null);
  assert.equal(bloqueioCotaProvedor('agy', cotas, 'claude', 160)?.renovaEm, 200);
  assert.equal(bloqueioCotaProvedor('agy', cotas, 'gemini', 160), null);
});

test('encerrar o ciclo libera vários agentes de uma só vez preservando o gasto', () => {
  const { orq, dados, diretor, dev, snapshots } = preparar();
  dados.codex = disponivel(janela(0, Date.now() + 5000));
  orq.atualizarDescansosPorCota();
  diretor.acordaEm = dev.acordaEm = Date.now() - 1;
  orq.ciclarProjetos(0);
  assert.equal(diretor.estado, 'ocioso');
  assert.equal(dev.estado, 'ocioso');
  assert.equal(dev.usados, 37);
  assert.equal(snapshots(), 1);
});

test('troca do terminal deixa de aplicar o grupo antigo enquanto sua sessão ainda encerra', () => {
  const { orq, dados, dev } = preparar();
  dados.agy = disponivel(janela(0, null, 'gemini-5h', 'Gemini'), janela(1, null, '3p-5h', 'Claude'));
  dev.conta = 'agy';
  orq.iniciarUsoTerminal(dev.id, 'abc', false);
  const informar = (modelo, estado) => orq.registrarUsoTerminal('p', dev.id, 'abc', { modelo, estado });
  informar('gemini-3', 'working');
  assert.equal(dev.estado, 'ocioso');
  informar('gemini-3', 'idle');
  assert.equal(dev.estado, 'dormindo');
  informar('claude-sonnet', 'idle');
  assert.equal(dev.estado, 'ocioso');
  informar('gemini-3', 'idle');
  assert.equal(dev.estado, 'dormindo');
  dev.conta = 'codex';
  orq.atualizarDescansosPorCota();
  assert.equal(dev.estado, 'ocioso');
  informar('gemini-3', 'idle');
  assert.equal(dev.estado, 'ocioso');
});
