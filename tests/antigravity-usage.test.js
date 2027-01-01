import assert from 'node:assert/strict';
import test from 'node:test';
import { bloqueioCotaAntigravity, lerCotaAntigravity } from '../build-ts/src/services/antigravity-usage.js';
import { extrairCooldownMinDeErro } from '../build-ts/src/services/ai-adapters.js';
import { criarOrquestradorProjetos, resolverDestinatarioPedido } from '../build-ts/src/services/orchestrator.js';

test('usa a janela que termina por último quando o mesmo grupo esgota duas cotas', () => {
  const agora = Date.parse('2026-12-18T10:00:00Z');
  const reset5h = '2026-12-18T15:00:00Z';
  const resetSemanal = '2026-12-20T12:00:00Z';
  const cotas = lerCotaAntigravity(JSON.stringify({ status: 'SUCCESS', command: { name: 'usage', data: {
    groups: [
      { name: 'Gemini Models', buckets: [
        { id: 'gemini-5h', name: 'Five Hour Limit Remaining', window: '5h', remaining_fraction: 0, reset_time: reset5h },
        { id: 'gemini-weekly', name: 'Weekly Limit Remaining', window: 'weekly', remaining_fraction: 0, reset_time: resetSemanal }
      ] },
      { name: 'Claude and GPT models', buckets: [
        { id: '3p-5h', name: 'Five Hour Limit Remaining', window: '5h', remaining_fraction: 0.4 }
      ] }
    ]
  } } }));
  assert.equal(bloqueioCotaAntigravity(cotas, 'gemini-4-neon-low', agora)?.renovaEm, Date.parse(resetSemanal));
  assert.equal(bloqueioCotaAntigravity(cotas, 'claude-sonnet-5-5', agora), null);
  assert.equal(bloqueioCotaAntigravity(cotas, '', agora), null);
  assert.equal(bloqueioCotaAntigravity(cotas, 'gemini-4-neon-low', Date.parse(resetSemanal)), null);
  assert.equal(extrairCooldownMinDeErro('Your quota resets in 4 hours, 30 minutes'), 270);
  assert.deepEqual(lerCotaAntigravity('{"status":"ERROR"}'), []);
});

test('reconhece delegação explícita ao Dev Alfa em português', () => {
  const agentes = [
    { id: 'alfa', nome: 'Dev Alfa', papel: 'codador' },
    { id: 'beta', nome: 'Dev Beta', papel: 'codador' }
  ];
  assert.equal(resolverDestinatarioPedido('Por favor, fale pro Dev Alpha testar o projeto', agentes), 'alfa');
  agentes.push({ id: 'ui', nome: 'Eng. Frontend', papel: 'codador' });
  for (const nome of ['front', 'front-end', 'front end', 'frontend']) {
    assert.equal(resolverDestinatarioPedido('Peça pro ' + nome + ' revisar o site', agentes), 'ui');
  }
  assert.equal(resolverDestinatarioPedido('Peça pro front revisar', [...agentes, { ...agentes[2], id: 'ui2' }]), undefined);
  assert.equal(resolverDestinatarioPedido('Como funciona o Dev Alfa?', agentes), undefined);
  assert.equal(resolverDestinatarioPedido('Peça ao Dev Betamax revisar o projeto', agentes), undefined);
});

test('acumula somente o delta do terminal e mantém o agente no dormitório até a cota renovar', async () => {
  const conta = { id: 'agy', adapter: 'cli', cliId: 'agy', tokensUsados: 0 };
  const alfa = { id: 'alfa', nome: 'Dev Alfa', conta: 'agy', estado: 'ocioso', usados: 0 };
  const rt = { id: 'p', nome: 'Teste', A: { alfa }, SALAS: {}, logs: [] };
  const eventos = [];
  let renovaEm;
  const orq = criarOrquestradorProjetos({
    PROJETOS: new Map([[rt.id, rt]]), CONTAS: { agy: conta }, ad: {},
    orq: () => ({ descansoAutoRateLimit: true }), estatisticas: { tokensTotais: 0 },
    db: { registrarMensagemChat() {} }, snap() {}, send: evento => eventos.push(evento),
    antigravity: { atualizar: async () => {}, bloqueio: modelo => modelo && renovaEm ? { renovaEm } : null }
  });
  orq.iniciarUsoTerminal('alfa', 'sessao', true);
  const registrar = (entrada, estado) => orq.registrarUsoTerminal('p', 'alfa', 'sessao', {
    conversa: 'retomada', entrada, saida: 20, modelo: 'gemini-4-neon-low', estado
  });
  registrar(100, 'idle');
  assert.equal(conta.tokensUsados, 0);
  renovaEm = Date.now() + 5 * 3600000;
  registrar(150, 'working');
  assert.equal(alfa.estado, 'ocioso');
  registrar(150, 'idle');
  assert.equal(conta.tokensUsados, 50);
  assert.equal(alfa.usados, 50);
  assert.equal(alfa.estado, 'dormindo');
  assert.equal(alfa.acordaEm, renovaEm);
  await assert.rejects(orq.executarDelegacaoAgente(rt, alfa, 'Revisar', 'Diretor'), /Dormitório/);
  assert.equal(eventos.some(e => e.t === 'passagem'), false);
  alfa.acordaEm = Date.now() - 1;
  orq.ciclarProjetos(0);
  assert.equal(alfa.estado, 'ocioso');
  assert.equal(alfa.usados, 50);
});
