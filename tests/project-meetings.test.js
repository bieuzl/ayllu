import test from 'node:test';
import assert from 'node:assert/strict';
import { criarEncontros } from '../public/project-meetings.js';
import { obterGeometriaPredio } from '../public/world.js';
import { escolherEstilo, estiloProjeto } from '../public/project-identity.js';

function cena() {
  const geom = obterGeometriaPredio(0, 'agencia');
  const agentes = {};
  for (const [id, sala] of Object.entries({ a: 'presidencia', b: 'frontend', c: 'core' })) {
    const r = geom.salasMundo[sala];
    agentes[id] = { id, projetoId: 'loja', lote: 0, x: r.x + 100, y: r.y + 100, q: [], estado: 'ocioso' };
  }
  return { ...criarEncontros(agentes, () => geom), ...agentes, geom };
}
const consulta = { projetoId: 'loja', de: 'a', para: 'b' };

test('dupla usa as portas, espera os dois e libera o hall para a próxima consulta', () => {
  const { solicitar, atualizar, a, b, c, geom } = cena();
  const r = solicitar(consulta);
  solicitar({ ...consulta, para: 'c' });
  atualizar(10);
  assert.equal(a.q[0][0], geom.salasMundo.presidencia.portaX);
  assert.equal(b.q[0][0], geom.salasMundo.frontend.portaX);
  assert.equal(b.q.at(-1)[0] - a.q.at(-1)[0], 72);
  a.q = [];
  atualizar(3000);
  assert.equal(r.ate, 0);
  b.q = [];
  atualizar(4000);
  assert.equal(r.ate, 7000);
  atualizar(7001);
  assert.equal(b.encontro, null);
  assert.equal(a.encontro.b, c);
});

test('reprodução preserva o bastão e cede à cota de descanso', () => {
  const { solicitar, atualizar, a, b, ativos } = cena();
  a.carry = 2;
  assert.equal(solicitar({ ...consulta, projetoId: 'outro' }), false);
  solicitar(consulta, true);
  atualizar(0);
  assert.equal(ativos.size, 0);
  a.carry = 0;
  atualizar(100);
  assert.ok(a.encontro.rever);
  b.estado = 'dormindo';
  atualizar(200);
  assert.equal(a.encontro, null);
  assert.equal(b.q.length, 0);
  assert.equal(solicitar(consulta), false);
});

test('preferência de arquitetura fica isolada por projeto', () => {
  const a = { id: 'loja', lote: 0 }, b = { id: 'app', lote: 1 };
  escolherEstilo(a, 2, { setItem(chave, valor) {
    assert.equal(chave, 'ayllu:predio:loja');
    assert.equal(valor, '2');
  } });
  assert.equal(estiloProjeto(a), 2);
  assert.equal(estiloProjeto(b), 1);
});
