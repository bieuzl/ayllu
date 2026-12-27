import { calcularRotaNoPredio } from './world.js?v=2.0.0';

// Somente representação visual. Uma dupla por vez ocupa o mosaico do hall.
export function criarEncontros(agentes, geometria) {
  const ativos = new Map();
  const fila = new Map();
  function disponivel(a, id) {
    return a && a.projetoId === id && a.estado !== 'dormindo' && a.estado !== 'exausto';
  }
  function solicitar({ projetoId, de, para }, rever = false) {
    const a = agentes[de], b = agentes[para];
    if (a === b || !disponivel(a, projetoId) || !disponivel(b, projetoId)) return false;
    const geom = geometria(a.lote);
    if (!geom || a.lote !== b.lote) return false;
    const atual = ativos.get(projetoId);
    if (atual && atual.a === a && atual.b === b) {
      if (rever) {
        atual.rever = true;
        atual.ate = 0;
      }
      return atual;
    }
    const lista = fila.get(projetoId) || [];
    const anterior = lista.find(r => r.a === a && r.b === b);
    if (anterior) {
      if (rever) anterior.rever = true;
      return anterior;
    }
    const x = geom.predioBox.x + geom.predioBox.w / 2, y = geom.corredorY;
    const encontro = { a, b, x, y, geom, rever, ate: 0 };
    if (rever) lista.unshift(encontro);
    else lista.push(encontro);
    fila.set(projetoId, lista);
    return encontro;
  }
  function valido(r, id) {
    return r.geom === geometria(r.a.lote) && r.a.lote === r.b.lote &&
      [r.a, r.b].every(a => agentes[a.id] === a && disponivel(a, id));
  }
  function atualizar(t) {
    for (const [id, r] of ativos) {
      if (valido(r, id)) {
        if (r.a.q.length || r.b.q.length) continue;
        if (!r.ate) r.ate = t + (r.rever ? 5300 : 3000);
        if (t < r.ate) continue;
      }
      for (const a of [r.a, r.b]) {
        a.encontro = null;
        a.q = [];
      }
      ativos.delete(id);
    }
    for (const [id, lista] of fila) {
      if (ativos.has(id)) continue;
      while (lista.length && !valido(lista[0], id)) lista.shift();
      if (!lista.length) { fila.delete(id); continue; }
      const r = lista[0];
      if (r.a.carry || r.b.carry || r.a.wait || r.b.wait) continue;
      lista.shift();
      ativos.set(id, r);
      const lado = r.a.x <= r.b.x ? -1 : 1;
      for (const a of [r.a, r.b]) {
        a.encontro = r;
        a.q = calcularRotaNoPredio(a.x, a.y, r.x + (a === r.a ? lado : -lado) * 36, r.y + 8, r.geom);
      }
    }
  }
  return { solicitar, atualizar, ativos };
}

export function desenharEncontro(ctx, r, t, zoom, estilo) {
  const pronto = Boolean(r.ate);
  const fase = t ? Math.floor(t / 560) % 2 : 0;
  ctx.save();
  ctx.translate(r.x, r.y);
  ctx.strokeStyle = estilo.clara;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, 6, 62, 20, 0, 0, 2 * Math.PI);
  ctx.stroke();
  // Nome e dois turnos de fala em uma única placa, sem sobrepor as plaquetas.
  ctx.translate(0, -43);
  ctx.scale(Math.max(1, .84 / zoom), Math.max(1, .84 / zoom));
  ctx.font = '600 12px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  const titulo = (r.rever ? 'Reprodução · ' : '') + (pronto ? 'Em reunião' : 'A caminho');
  const dupla = r.a.nome + '  +  ' + r.b.nome;
  const w = Math.min(306, Math.max(164, ctx.measureText(dupla).width + 26, ctx.measureText(titulo).width + 50));
  ctx.fillStyle = '#13191ff5';
  ctx.beginPath();
  ctx.roundRect(-w / 2, -50, w, 48, 7);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = estilo.clara;
  ctx.fillText(titulo, 0, -32, w - 42);
  ctx.fillStyle = '#fff9eb';
  ctx.fillText(dupla, 0, -14, w - 16);
  if (pronto) {
    const x = fase ? 16 : -16;
    ctx.fillStyle = estilo.clara;
    ctx.fillRect(x - 11, 2, 22, 13);
    ctx.fillRect(x + (fase ? 5 : -9), 15, 4, 4);
    ctx.fillStyle = estilo.escura;
    for (let i = -1; i <= 1; i++) ctx.fillRect(x + i * 6 - 2, 7, 3, 3);
  }
  ctx.restore();
}
