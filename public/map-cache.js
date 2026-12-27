import { pintarArquipelago } from './archipelago.js';
// Camadas estáticas do mapa urbano e alocação dos canvases auxiliares.
export function criarCanvasAuxiliar(largura, altura) {
  if (typeof OffscreenCanvas === 'function') {
    try {
      const canvas = new OffscreenCanvas(largura, altura);
      if (canvas.getContext('2d')) return canvas;
    } catch {}
  }
  const canvas = document.createElement('canvas');
  canvas.width = largura;
  canvas.height = altura;
  return canvas;
}

function R(ctx, cor, x, y, w, h) {
  ctx.fillStyle = cor;
  ctx.fillRect(x | 0, y | 0, w | 0, h | 0);
}

export const TAMANHO_TILE_MAPA = 1024;
const LIMITE_TILES = 20;
const RAIO_POSTE = 152;


function intersecta(a, b, margem = 0) {
  return a.x + a.w + margem > b.x && a.x - margem < b.x + b.w &&
    a.y + a.h + margem > b.y && a.y - margem < b.y + b.h;
}

function criarTelaTile(limites, escala) {
  const canvas = criarCanvasAuxiliar(Math.ceil(limites.w * escala), Math.ceil(limites.h * escala));
  const ctx = canvas.getContext('2d');
  ctx.setTransform(escala, 0, 0, escala, -limites.x * escala, -limites.y * escala);
  return { ...limites, canvas, ctx, escala };
}

export function desenharCamadaMapa(ctx, camada, vista) {
  if (!intersecta(camada, vista)) return;
  const { canvas, x, y, w, h, escala } = camada;
  ctx.drawImage(canvas, 0, 0, w * escala, h * escala, x, y, w, h);
}

function criarLuzesTile(tile) {
  const { x, y, w, h, escala, meta } = tile;
  const luzes = criarTelaTile({ x, y, w, h }, Math.min(0.5, escala));
  const { ctx } = luzes;
  for (const ps of meta.postes) {
    if (!intersecta({ ...ps, w: 0, h: 0 }, tile, RAIO_POSTE)) continue;
    const g = ctx.createRadialGradient(ps.x, ps.y, 3, ps.x, ps.y, RAIO_POSTE);
    g.addColorStop(0, 'rgba(255, 223, 163, 0.43)');
    g.addColorStop(0.35, 'rgba(251, 185, 113, 0.19)');
    g.addColorStop(1, 'rgba(251, 185, 113, 0)');
    R(ctx, '#fff2c6', ps.x - 12, ps.y - 10, 24, 20);
    ctx.fillStyle = g;
    ctx.fillRect(ps.x - RAIO_POSTE, ps.y - RAIO_POSTE, RAIO_POSTE * 2, RAIO_POSTE * 2);
  }
  return luzes;
}

export function criarCacheMapa() {
  let cidadeAtual, temaAtual, limites, selecaoAtual, camadas;
  const tiles = new Map();


  function obterCamadas(cidade, vista, densidade, comLuzes, tema, noite = false) {
    if (cidade !== cidadeAtual || tema !== temaAtual) {
      tiles.clear();
      selecaoAtual = null;
      limites = {
        x: (cidade.largura - cidade.larguraTotal) / 2,
        y: (cidade.altura - cidade.alturaTotal) / 2,
        w: cidade.larguraTotal,
        h: cidade.alturaTotal
      };
      cidadeAtual = cidade;
      temaAtual = tema;
    }

    // A visão panorâmica usa tiles de menor resolução e cobre um pedaço maior do mundo.
    const escala = Math.min(1, 2 ** Math.ceil(Math.log2(densidade)),
      2 ** Math.floor(Math.log2(3 * TAMANHO_TILE_MAPA / Math.max(vista.w, vista.h))));
    const passo = TAMANHO_TILE_MAPA / escala;
    const inicioX = Math.max(0, Math.floor((vista.x - limites.x) / passo));
    const inicioY = Math.max(0, Math.floor((vista.y - limites.y) / passo));
    const fimX = Math.ceil((Math.min(vista.x + vista.w, limites.x + limites.w) - limites.x) / passo);
    const fimY = Math.ceil((Math.min(vista.y + vista.h, limites.y + limites.h) - limites.y) / passo);
    const selecao = `${escala}:${inicioX}:${inicioY}:${fimX}:${fimY}:${comLuzes}:${noite}`;
    if (selecao === selecaoAtual) return camadas;

    const base = [], luzes = [];
    const quedas = new Map(), reflexos = new Map();
    for (let linha = inicioY; linha < fimY; linha++) {
      for (let col = inicioX; col < fimX; col++) {
        const chave = `${escala}:${linha}:${col}:${noite && linha === 0}`;
        let tile = tiles.get(chave);
        if (tile) {
          tiles.delete(chave);
        } else {
          const x = limites.x + col * passo, y = limites.y + linha * passo;
          const w = Math.min(passo, limites.x + limites.w - x), h = Math.min(passo, limites.y + limites.h - y);
          tile = criarTelaTile({ x, y, w, h }, escala);
          tile.meta = { postes: [], quedas: [], reflexos: [] };
          const detalhado = escala >= 0.25;
          pintarArquipelago(tile.ctx, cidade, tile, tile.meta, detalhado, noite);
        }
        tiles.set(chave, tile);
        base.push(tile);
        if (comLuzes) luzes.push(tile.luzes ??= criarLuzesTile(tile));
        for (const q of tile.meta.quedas) quedas.set(`${q.x}:${q.y}`, q);
        for (const r of tile.meta.reflexos) reflexos.set(`${r.x}:${r.y}`, r);
      }
    }
    while (tiles.size > LIMITE_TILES) tiles.delete(tiles.keys().next().value);
    selecaoAtual = selecao;
    camadas = { base, luzes, meta: { quedas: [...quedas.values()], reflexos: [...reflexos.values()] } };
    return camadas;
  }

  function desenharTerrenoDisponivel(ctx, lote, focado, zoom) {
    const cx = lote.x + lote.w / 2, cy = lote.y + lote.h / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1 / zoom, 1 / zoom);
    ctx.fillStyle = '#503629';
    ctx.fillRect(-23, 4, 5, 17);
    ctx.fillRect(18, 4, 5, 17);
    ctx.beginPath();
    ctx.roundRect(-38, -14, 76, 29, 5);
    ctx.fillStyle = focado ? '#ffdb94' : '#ffecb9';
    ctx.fill();
    ctx.strokeStyle = '#69402b';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#593323';
    ctx.font = 'bold 12px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText('+ Projeto', 0, 4);
    ctx.restore();
  }

  return { obterCamadas, desenharTerrenoDisponivel };
}
