import test from 'node:test';
import assert from 'node:assert/strict';
import { obterGeometriaPredio } from '../public/world.js';
import { salasDaPlanta } from '../public/map-rooms.js';

for (const [porte, total] of [['estudio', 4], ['agencia', 6], ['sede', 10]]) {
  test('Planta do ' + porte + ' segue a posição real e isola os projetos', () => {
    const geom = obterGeometriaPredio(3, porte);
    const { x, y } = geom.salasMundo.copa;
    const agente = { x: x + 30, y: y + 30, sala: 'core', projetoId: 'a', estado: 'trabalhando' };
    const salas = salasDaPlanta({ id: 'a', salas: [{id: 'copa', nome: 'Cozinha'}] }, geom, {
      a: agente, b: { ...agente, projetoId: 'b' }, c: { ...agente, y: geom.corredorY }
    });
    assert.equal(salas.length, total);
    assert.equal(salas[0].nome, 'Cozinha');
    assert.equal(salas[0].ativos, 1);
    assert.equal(salas.reduce((s, r) => s + r.total, 0), 1);
    assert.equal(salas[total / 2].r.id, 'lounge');
  });
}
