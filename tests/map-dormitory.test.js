import assert from 'node:assert/strict';
import test from 'node:test';
import {
  agenteDeitado, atingeAgente, atribuirPosicoesAgentesCidade, calcularRotaNoPredio, obterGeometriaPredio
} from '../public/world.js';

function projeto(porte, total, lote) {
  const agentes = Array.from({ length: total }, (_, i) => ({
    id: lote + '_' + i, papel: i ? 'codador' : 'lider', sala: i ? 'core' : 'presidencia', estado: 'dormindo'
  }));
  return { id: 'p' + lote, agentes, porte, lote };
}

for (const [porte, total] of [['estudio',5], ['agencia',9], ['sede',14], ['agencia',25], ['sede',100]]) {
  test('Beliches de ' + porte + ' para ' + total + ' agentes, incluindo o diretor', () => {
    const p = projeto(porte, total, 3);
    const ag = {};
    atribuirPosicoesAgentesCidade(ag, [p]);
    const geom = obterGeometriaPredio(p.lote, porte);
    const sala = geom.salasMundo.lounge;
    const equipe = Object.values(ag);
    assert.equal(equipe.length, total);
    for (const a of equipe) {
      assert.equal(agenteDeitado(a), false);
      const [x, y] = a.cama;
      assert.ok(x > sala.x + 20 && x < sala.x + sala.w - 20);
      assert.ok(y > sala.y + 52 && y < sala.y + sala.h - 12);
      const rota = calcularRotaNoPredio(a.x, a.y, x, y, geom);
      assert.deepEqual(rota.at(-1), a.cama);
      assert.ok(rota.some(([px, py]) => px === sala.portaX && py === geom.corredorY));
      [a.x, a.y] = a.cama;
      assert.ok(agenteDeitado(a));
    }
    assert.equal(equipe[0].x, equipe[1].x);
    assert.ok(equipe[0].y < equipe[1].y);
    for (const a of equipe) {
      for (const [dx, dy] of [[0,0], [-17,-8], [17,5]]) {
        const alvos = equipe.filter(b => atingeAgente(b, a.x + dx * a.escalaCama, a.y + dy * a.escalaCama));
        assert.deepEqual(alvos.map(b => b.id), [a.id]);
      }
    }
  });
}

test('A cama permanece reservada ao acordar e não se confunde com a de outro prédio', () => {
  const [a, b] = [projeto('agencia', 9, 0), projeto('agencia', 9, 1)];
  const ag = {};
  atribuirPosicoesAgentesCidade(ag, [a, b]);
  const cama = ag['0_1'].cama;
  assert.notDeepEqual(cama, ag['1_1'].cama);
  [ag['0_1'].x, ag['0_1'].y] = cama;
  a.agentes[1].estado = 'ocioso';
  atribuirPosicoesAgentesCidade(ag, [a, b]);
  assert.deepEqual(ag['0_1'].cama, cama);
  assert.equal(agenteDeitado(ag['0_1']), false);
  assert.ok(atingeAgente(ag['0_1'], cama[0], cama[1] - 25));
  assert.ok(calcularRotaNoPredio(...cama, ...ag['0_1'].mesa, obterGeometriaPredio(0, 'agencia')).length > 1);
});
