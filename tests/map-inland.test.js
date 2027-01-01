import test from 'node:test';
import assert from 'node:assert/strict';
import { obterLotesCidade } from '../public/world.js';
import { animarArquipelago, arquipelago, pintarArquipelago, pintarMiniArquipelago } from '../public/archipelago.js';

const mundo = (regiao, n) => ({
  ...obterLotesCidade(6, new Map(Array.from({ length: n }, (_, i) => [i, { porte: ['agencia','sede','estudio'][i % 3] }]))),
  regiao
});

function tela() {
  return {
    formas: [], save() {}, restore() {}, scale() {}, translate() {}, rotate() {},
    beginPath() {}, fill() {}, stroke() {},
    ellipse(...args) { this.fillRect(...args); },
    fillRect(...args) {
      if (!args.every(Number.isFinite) || !this.fillStyle) assert.fail('Geometria ou tinta inválida');
      this.formas.push([this.fillStyle, ...args]);
    }
  };
}

test('Vila e serra mantêm os endereços e desenham cada terreno na miniatura', () => {
  for (const regiao of [1, 2, 4, 5, 16]) for (const n of [0, 1, 5, 6]) {
    const cidade = mundo(regiao, n);
    const { ilhas } = arquipelago(cidade);
    const ctx = tela();
    pintarMiniArquipelago(ctx, cidade, .01);
    assert.equal(ilhas.filter(i => i.sede).length, n);
    assert.equal(ilhas.filter(i => i.livre).length, n < 6 ? 1 : 0);
    for (const i of ilhas) {
      assert.ok(ctx.formas.some(([, x, y, w, h]) =>
        (x === i.x && y === i.y) || (Math.abs(x + w / 2 - i.x) < 1e-8 && Math.abs(y + h / 2 - i.y) < 1e-8)
      ));
    }
  }
});

test('A animação dos cenários acompanha o relógio e respeita a opção de pausar veículos', () => {
  for (const regiao of [1, 2]) {
    const cidade = mundo(regiao, 6);
    const vista = { x: 0, y: 0, w: cidade.largura, h: cidade.altura };
    const quadro = (t, ativo) => {
      const ctx = tela();
      animarArquipelago(ctx, cidade, vista, { meta: { quedas: [] } }, t, ativo);
      return ctx.formas;
    };
    assert.deepEqual(quadro(23000, false), []);
    assert.ok(quadro(23000, true).length);
    assert.notDeepEqual(quadro(23000, true), quadro(25000, true));
  }
});

test('O terreno das regiões interiores é estável e tem pontos de luz sem cachoeiras marítimas', t => {
  // O Node não implementa Path2D. Somente as trilhas usam esse objeto no teste.
  const anterior = Object.getOwnPropertyDescriptor(globalThis, 'Path2D');
  t.after(() => {
    if (anterior) Object.defineProperty(globalThis, 'Path2D', anterior);
    else delete globalThis.Path2D;
  });
  globalThis.Path2D = class { moveTo() {} quadraticCurveTo() {} };
  const pintar = regiao => {
    const cidade = mundo(regiao, 1);
    const ctx = tela();
    const meta = { postes: [], quedas: [], reflexos: [] };
    pintarArquipelago(ctx, cidade, { x: 3300, y: 2000, w: 2700, h: 2550, escala: .25 }, meta, true, false);
    assert.ok(meta.postes.length);
    assert.deepEqual(meta.quedas, []);
    return ctx.formas;
  };
  const vila = pintar(1), serra = pintar(2);
  assert.notDeepEqual(vila, serra);
  assert.deepEqual(vila, pintar(1));
  assert.deepEqual(serra, pintar(2));
});
