import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { consultarCotasCodex, lerCotasCodex } from '../build-ts/src/services/codex-usage.js';
import { lerCotasKimi } from '../build-ts/src/services/kimi-usage.js';

const reset = 1797624180;
const codex = {
  limitId: 'codex', limitName: null,
  primary: { usedPercent: 43, windowDurationMins: 300, resetsAt: reset },
  secondary: { usedPercent: 85, windowDurationMins: 10080, resetsAt: null }
};

test('Codex consulta os limites via stdio sem iniciar uma conversa', async () => {
  const processo = new EventEmitter();
  processo.stdin = new PassThrough();
  processo.stdout = new PassThrough();
  processo.stderr = new PassThrough();
  const mensagens = [];
  processo.stdin.on('data', parte => {
    for (const linha of parte.toString().trim().split('\n')) {
      const mensagem = JSON.parse(linha);
      mensagens.push(mensagem.method);
      if (mensagem.id === 1) processo.stdout.write('{"id":1,"result":{}}\n');
      if (mensagem.id === 2) processo.stdout.write(JSON.stringify({ id: 2, result: { rateLimits: codex } }) + '\n');
    }
  });
  let parou = false;
  const cotas = await consultarCotasCodex({
    spawnSeguro(_bin, args) {
      assert.deepEqual(args, ['app-server', '--listen', 'stdio://']);
      return processo;
    },
    async pararProcesso() { parou = true; }
  }, 'codex', '.');
  assert.deepEqual(mensagens, ['initialize', 'initialized', 'account/rateLimits/read']);
  assert.equal(parou, true);
  assert.deepEqual(cotas.map(({ janela, fracao, renovaEm }) => ({ janela, fracao, renovaEm })), [
    { janela: '5h', fracao: 0.57, renovaEm: reset * 1000 },
    { janela: 'weekly', fracao: 0.15, renovaEm: null }
  ]);
});

test('Codex mantém cotas distintas por modelo sem duplicar o limite padrão', () => {
  const dados = { rateLimits: codex, rateLimitsByLimitId: {
    codex,
    spark: { limitId: 'spark', limitName: 'Spark', primary: { usedPercent: 100, windowDurationMins: 300 } }
  } };
  const cotas = lerCotasCodex(dados);
  assert.equal(cotas.length, 3);
  assert.equal(cotas[2].grupo, 'Spark');
  assert.equal(cotas[2].fracao, 0);
  assert.deepEqual(lerCotasCodex({ rateLimits: { primary: null, secondary: null } }), []);
});

test('Kimi distingue ausência de login de janelas verificadas, inclusive a cota mensal', () => {
  const resetAt = '2026-12-18T19:00:00Z';
  assert.deepEqual(lerCotasKimi({ data: { kind: 'error', message: 'Not logged in' } }), []);
  const cotas = lerCotasKimi({ data: { kind: 'ok', quota: { usages: {
    limit5h: { usedRatio: 0.25, resetAt },
    monthCode: { usedRatio: 1, resetAt: '2026-12-31T19:00:00Z' }
  } } } });
  assert.deepEqual(cotas.map(c => [c.id, c.fracao, c.renovaEm]), [
    ['limit5h', 0.75, Date.parse(resetAt)],
    ['monthCode', 0, Date.parse('2026-12-31T19:00:00Z')]
  ]);
});
