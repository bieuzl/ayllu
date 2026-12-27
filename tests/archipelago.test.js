import test from 'node:test';
import assert from 'node:assert/strict';
import { obterLotesCidade } from '../public/world.js';
import { arquipelago } from '../public/archipelago.js';

test('o arquipélago mantém um terreno para cada projeto e um para expansão', () => {
  for (const n of [0, 1, 2, 6, 12, 30, 200]) {
    const ocupados = new Map(Array.from({ length:n }, (_, k) => [k, { porte:'sede' }]));
    const cidade = obterLotesCidade(n+1, ocupados);
    const mapa = arquipelago(cidade);
    assert.equal(arquipelago(cidade), mapa);
    assert.equal(mapa.ilhas.filter(i => i.sede).length, n);
    assert.equal(mapa.ilhas.filter(i => i.livre).length, 1);
    if (n >= 6) assert.ok(cidade.larguraTotal >= cidade.alturaTotal * 2, 'margem para a panorâmica em telas largas');
    for (const {a,b,vertical} of mapa.pontes) {
      assert.ok(a.p && b.p);
      assert.equal(Math.abs(a.col-b.col) + Math.abs(a.linha-b.linha), 1);
      if (vertical) assert.ok(b.y-b.ry > a.y+a.ry+a.z, 'O canal precisa separar as encostas');
      else assert.ok(b.x-b.rx > a.x+a.rx, 'A ponte precisa cruzar um vão');
    }
  }
});

test('lotes esparsos preservam as sedes, os tamanhos e os canais navegáveis', () => {
  const ocupados = new Map([[1, { porte:'agencia' }], [4, { porte:'sede' }], [9, { porte:'estudio' }]]);
  const cidade = obterLotesCidade(10, ocupados);
  const { ilhas, pontes, rotas } = arquipelago(cidade);
  const visitaveis = ilhas.filter(i => i.p);
  assert.deepEqual(visitaveis.map(i=>i.p.idx).sort((a,b)=>a-b), [0,1,4,9]);
  for(const i of visitaveis) {
    assert.equal(i.x, i.p.x + i.p.w/2);
    assert.equal(i.y, i.p.y + i.p.h/2);
    assert.ok(i.rx > i.p.w/2 && i.ry > i.p.h/2);
  }
  assert.ok(rotas.length);
  for (const rota of rotas) {
    const origem = ilhas.find(i => i.id===rota.id);
    assert.ok(rota.y > origem.y+origem.ry+origem.z);
    assert.ok(!pontes.some(p => p.vertical && p.a===origem));
  }
});
