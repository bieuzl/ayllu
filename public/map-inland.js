import { marco } from './map-landmarks.js';

// A linha do bonde e o rio dividem as duas fileiras de terrenos. A mesma
// projeção orienta as travessias, os veículos e a vista em miniatura.
const eixo = cidade => cidade.altura / 2;
const rio = (cidade, x) => eixo(cidade) + 16 * Math.round(
  8 * Math.sin(x / 740 + cidade.regiao) + 4 * Math.cos(x / 350) + 2 * Math.sin(x / 120)
);
const urbano = 1;
const eixosPontes = terrenos => terrenos.filter(i => !i.linha).map(i =>
  Math.round((i.x + (terrenos.find(j => j.linha && j.col === i.col)?.x ?? i.x)) / 2)
);

export function pintarMiniInterior(ctx, cidade, terrenos, escala, tipo) {
  ctx.save();
  ctx.scale(escala, escala);
  ctx.fillStyle = tipo === urbano ? '#756047' : '#194841';
  ctx.fillRect(0, 0, cidade.largura, cidade.altura);
  ctx.fillStyle = tipo === urbano ? '#ce9e63' : '#59b8bd';
  if (tipo === urbano) ctx.fillRect(0, eixo(cidade) - 100, cidade.largura, 200);
  else for (let x = 0; x < cidade.largura; x += 100) ctx.fillRect(x, rio(cidade, x) - 175, 100, 350);
  const travessias = eixosPontes(terrenos);
  for (const i of terrenos) {
    const a = tipo === urbano ? i.x : travessias[i.col];
    const y = tipo === urbano ? eixo(cidade) : rio(cidade, a);
    ctx.fillStyle = '#cdaa77';
    ctx.fillRect(a - 50, Math.min(i.y, y), 100, Math.abs(i.y - y));
    ctx.fillStyle = tipo === urbano ? '#968769' : '#55835c';
    if (tipo === urbano) ctx.fillRect(i.x - i.rx * .83, i.y - 600, i.rx * 1.66, 1200);
    else {
      ctx.beginPath();
      ctx.ellipse(i.x, i.y, i.rx * .92, 750, 0, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
  ctx.restore();
}

export function pintarInterior(ctx, cidade, terrenos, vista, meta, tipo, pincel) {
  const { r, arvore, canteiro, luz, mancha, ruido, visivel, trilha, detalhado } = pincel;
  const meio = eixo(cidade);
  const { x, y, w, h } = vista;
  const seed = cidade.regiao;
  const perto = (a, b, dx, dy) => visivel(vista, a, b, dx, dy);
  const tinta = '#293938', cobre = '#a44931', mel = '#fac96e', osso = '#ffe9b0';

  function fonte(cx, cy) {
    for (const [cor, dy, sx, sy] of [
      ['#544e42', 32, 254, 136], ['#ad8261', 14, 254, 136], ['#f9dda3', 0, 242, 131],
      ['#396470', 0, 210, 105], ['#45aaac', 11, 202, 92], ['#90e6cd', 5, 88, 42]
    ]) mancha(cor, cx, cy + dy, sx, sy);
    r('#8d7557', cx - 28, cy - 172, 56, 180);
    r(osso, cx - 28, cy - 172, 26, 180);
    for (const d of [-1, 1]) {
      for (let j = 0; j < 12; j++) {
        const px = cx + d * (j * 10 + 26), py = cy - 175 + j * j * 1.4;
        r('#d8fff1', px - 7, py, 14, j * 3 + 7);
        r('#71dfd2', px, py + 8, 6, j * 3 + 5);
      }
      mancha('#c3f4e1', cx + d * 140, cy + 11, 39, 18);
      meta.reflexos.push({ x: cx + d * 140 - 34, y: cy + 15, w: 54 });
    }
    mancha('#977b57', cx, cy - 151, 87, 28);
    mancha(osso, cx, cy - 165, 87, 25);
    mancha('#55c6c3', cx, cy - 165, 67, 16);
    r('#c3f4e1', cx - 8, cy - 225, 16, 62);
    mancha('#f9fff0', cx, cy - 221, 18, 12);
  }

  // Mercado da vila. As coberturas e bandeiras seguem as cores das oficinas.
  function barraca(cx, cy, n) {
    if (!perto(cx, cy - 100, 190, 190)) return;
    const cor = ['#da5735', '#32857e', '#db872e'][n];
    r('#5e443962', cx - 100, cy - 34, 260, 66);
    r('#58382e', cx - 110, cy - 170, 220, 176);
    r('#362e2a', cx - 98, cy - 128, 196, 80);
    r('#bc7441', cx - 100, cy - 40, 200, 32);
    for (let j = 0; j < 8; j++) {
      const a = cx - 120 + j * 30;
      r(j % 2 ? cor : osso, a + 10, cy - 210, 30, 46);
      r(j % 2 ? cor : osso, a, cy - 164, 30, 53);
      r('#492f313d', a, cy - 126, 30, 19);
      if (j > 0 && j < 7) {
        r(n ? '#efac3a' : '#97bd48', a, cy - 76 - j % 2 * 8, 24, 26);
        r('#ffdd80', a, cy - 76 - j % 2 * 8, 12, 10);
      }
    }
  }

  function sobrado(cx, cy, n) {
    if (!perto(cx, cy - 204, 296, 280)) return;
    const [escuro, telha, brilho] = [
      ['#793b32', '#b25437', '#e68751'], ['#305053', '#487677', '#75a893'],
      ['#5a4c40', '#8d6853', '#c5966a']
    ][n];
    r('#47362e50', cx - 198, cy - 48, 468, 86);
    r(tinta, cx - 208, cy - 260, 416, 264);
    r('#dfb575', cx - 195, cy - 221, 388, 210);
    r('#b88055', cx + 113, cy - 221, 80, 210);
    r('#57372b', cx - 41, cy - 102, 82, 100);
    r('#956039', cx - 30, cy - 93, 44, 83);
    r(mel, cx + 8, cy - 51, 9, 9);
    for (const d of [-1, 1]) for (const dy of [-179, -91]) {
      const a = cx + d * 130, b = cy + dy;
      r('#5d493d', a - 42, b - 11, 84, 73);
      r(tinta, a - 30, b, 60, 56);
      r(n === 1 ? '#efb966' : '#609597', a - 24, b + 6, 46, 37);
      r(osso, a - 24, b + 6, 23, 11);
      r('#6d4c38', a - 6, b, 10, 56);
      r('#f0cb8b', a - 48, b + 55, 96, 10);
    }
    r('#693f2d', cx + 116, cy - 412, 42, 172);
    r('#cf8d5d', cx + 106, cy - 420, 62, 24);
    for (let k = 0; k < 8; k++) {
      const l = 166 + k * 10, b = cy - 376 + k * 21;
      r(escuro, cx - l, b, l * 2, 24);
      r(telha, cx - l + 8, b, l * 2 - 60, 16);
      r(brilho, cx - l + 8, b, 21, 16);
      if (detalhado) r(escuro, cx + 12 * (k % 2) - 80, b, 7, 16);
    }
    r(brilho, cx - 176, cy - 388, 352, 16);
    r(tinta, cx - 238, cy - 210, 476, 16);
    r(cobre, cx - 78, cy - 109, 156, 15);
    r(mel, cx - 72, cy - 117, 144, 11);
  }

  function relogio(cx, cy) {
    r('#4b372d61', cx - 134, cy - 113, 413, 164);
    for (const d of [-1, 1]) luz(cx + 212 * d, cy - 66);
    r(tinta, cx - 169, cy - 684, 338, 689);
    r('#e1a366', cx - 154, cy - 653, 308, 637);
    r('#ac6544', cx + 112, cy - 653, 42, 637);
    r('#693c2e', cx - 64, cy - 223, 128, 223);
    r('#55332c', cx - 48, cy - 244, 96, 223);
    for (let k = 0; k < 4; k++) r('#95512d', cx - 48 + k * 25, cy - 210, 18, 192);
    for (const b of [-320, -289, -101, -65]) r('#915035', cx - 154, cy + b, 308, 13);
    for (const d of [-1, 1]) r(osso, cx + d * 125 - 9, cy - 649, 18, 571);
    for (const [cor, a] of [[tinta, 130], [mel, 116], [cobre, 105], [osso, 96]]) {
      mancha(cor, cx, cy - 489, a, a);
    }
    r(tinta, cx - 8, cy - 562, 16, 84);
    r(tinta, cx, cy - 498, 55, 18);
    r(cobre, cx - 13, cy - 503, 26, 26);
    for (let j = 0; j < 14; j++) {
      const l = 201 - 13 * j, b = cy - 695 - j * 18;
      r(tinta, cx - l, b, l * 2, 21);
      r('#29726e', cx - l + 9, b, l * 1.37, 18);
      r('#55978a', cx - l + 9, b, l * .58, 14);
    }
    r(mel, cx - 205, cy - 680, 410, 15);
    r(tinta, cx - 8, cy - 1056, 16, 149);
    r(cobre, cx + 8, cy - 1048, 144, 70);
    r(mel, cx + 8, cy - 1048, 144, 16);
    meta.postes.push({ x: cx, y: cy - 621 });
  }

  function horta(a, b) {
    r('#9e7342', a - 223, b - 190, 453, 213);
    for (let j = 0; j < 4; j++) {
      const py = b - 201 + j * 57;
      r('#b58a51', a - 212, py, 426, 44);
      for (let k = 0; k < 11; k++) {
        const px = a - 198 + k * 38;
        const n = ruido(px, py, seed);
        r(n < .45 ? '#daa447' : '#eab24f', px, py + 8 * n, 31, 42);
        r('#ffdb6f', px, py + 8 * n, 16, 24);
      }
    }
    for (const py of [b - 227, b + 18]) {
      r('#754a35', a - 230, py, 468, 19);
      r('#df9e54', a - 230, py, 468, 9);
      for (let k = -220; k <= 230; k += 74) {
        r('#603e30', a + k, py - 20, 16, 55);
        r('#f2b55e', a + k, py - 20, 16, 13);
      }
    }
  }

  function vila() {
    // Grama salpicada de ilhas de flores e canteiros entre as praças.
    for (let py = Math.floor((y - 304) / 172) * 172; py < y + h + 176; py += 172) {
      for (let px = Math.floor((x - 354) / 216) * 216; px < x + w + 179; px += 216) {
        const n = ruido(px, py, seed);
        const a = px + n * 208, b = py + 168 * ruido(py, px, seed);
        if (b < 820) continue;
        if (n < .42) mancha(n < .2 ? '#768e4b4f' : '#d1ce6745', a, b, 94 + 205 * n, 72);
        r(n < .4 ? '#b9c567' : '#758b4d80', a, b, 38 + n * 42, 13);
        if (n > .945) canteiro(a, b, (Math.floor(n * 171) + seed) % 3);
        else if (detalhado || n < .26) {
          r('#6c894c', a + 29, b - 14, 11, 16);
          r('#ced077', a + 14, b - 19, 9, 16);
        }
      }
    }
    for (const py of [1138, cidade.altura - 978]) {
      r('#ad9257', x, py, w, 90);
      r('#e3c079', x, py + 11, w, 68);
    }
    for (const q of cidade.quadras) {
      if (q.linha !== 2 || q.col % 2) continue;
      const a = q.x + q.w / 2;
      r('#ad9257', a - 54, 1181, 108, cidade.altura - 2130);
      r('#eed189', a - 40, 1181, 80, cidade.altura - 2130);
    }
    // Calçamento em torno da linha férrea. Desenhe a via mesmo nas margens
    // visíveis em monitores panorâmicos, sem criar uma emenda entre tiles.
    r('#927153', x, meio - 324, w, 648);
    r('#e2bf83', x, meio - 307, w, 614);
    for (const d of [-1, 1]) {
      r('#fbe0a0', x, meio + d * 282, w, 12);
      for (let px = Math.floor(x / 160) * 160; px < x + w; px += 160) {
        r('#b99168', px, meio + d * 221 - 63, 8, 126);
      }
    }
    r('#685247', x, meio - 112, w, 224);
    for (let px = Math.floor((x - 24) / 60) * 60; px < x + w; px += 60) {
      r('#996641', px, meio - 88, 24, 176);
    }
    for (const d of [-1, 1]) {
      r('#333c3d', x, meio + 63 * d - 14, w, 27);
      r('#bcbd9e', x, meio + 63 * d - 8, w, 11);
    }
    // As casas menores nas bordas deixam os telhados dos projetos em destaque.
    for (let j = Math.floor((x - 350) / 505); j <= Math.ceil((x + w + 350) / 505); j++) {
      for (const base of [1044, cidade.altura - 434, cidade.altura + 86, cidade.altura + 506]) {
        const n = ruido(j, base, seed);
        const a = j * 505 + 172, b = base + n * 79;
        if (base > cidade.altura && n < .45) horta(a, b);
        else if (n < .38 || base > cidade.altura) {
          arvore(a - 114, b, 141, n > .33 ? 1 : 0, false);
          arvore(a + 64, b + 35, 152, n > .24 ? 2 : 3, false);
        } else sobrado(a, b, Math.floor(ruido(base, j, seed) * 3));
      }
    }
    // Percursos axiais de cada oficina até o passeio central.
    for (const i of terrenos) {
      const { x: a, y: b, p } = i;
      const l = (p ? p.w / 2 : 788) + 231, t = p ? 552 : 380;
      const fim = meio + (b < meio ? -284 : 284);
      if (!perto(a, (b + fim) / 2, l + 500, Math.abs(b - fim) / 2 + t + 420)) continue;
      const topo = Math.min(fim, b), alt = Math.abs(fim - b);
      r('#947b50', a - 133, topo, 266, alt);
      r('#f4d59c', a - 115, topo, 230, alt);
      for (let py = topo; py < topo + alt; py += 83) r('#c39965', a - 115, py, 230, 8);
      r('#637a44', a - l - 25, b - t - 20, l * 2 + 50, t * 2 + 55);
      r('#926044', a - l, b - t, l * 2, t * 2 + 16);
      r('#d6a677', a - l, b - t, l * 2, t * 2);
      r('#f0cf97', a - l + 18, b - t + 18, l * 2 - 36, t * 2 - 36);
      for (let j = -l + 90; j < l - 60; j += 125) {
        for (const k of [-1, 1]) r('#d7ae7d', a + j, b + k * (t - 75) - 41, 8, 82);
      }
      for (const d of [-1, 1]) {
        for (let py = b - t + 181; py < b + t; py += 270) {
          arvore(a + d * (l + 131), py, 119, (i.col + seed + (d > 0 ? 1 : 0)) % 4, false);
          canteiro(a + d * (l - 106), py, i.col % 3);
        }
        luz(a + d * 174, b + t - 48);
        luz(a + d * 174, b - t + 85);
        if (Math.abs(b - fim) > t + 358 && d === (i.col % 2 ? -1 : 1)) {
          for (let j = 0; j < 3; j++) barraca(a + d * (384 + 341 * j), b < meio ? fim - 37 : fim + 286, (j + seed + i.col) % 3);
        }
      }
      if (!p) {
        if (i.col === 1) fonte(a, b);
        else {
          sobrado(a - 304, b + 78, 2);
          sobrado(a + 257, b + 146, i.col);
        }
      }
    }
    // Um campanário marca a praça da estação.
    for (const [j, q] of cidade.quadras.filter(q => q.linha === 2 && !(q.col % 2)).entries()) {
      const a = q.x + q.w / 2;
      if (!perto(a, meio, 650, 3100)) continue;
      const torre = j === 1 + (seed % 2);
      for (let b = 1430; b < cidade.altura - 800; b += 567) {
        if (Math.abs(b - meio) < 1510) continue;
        const n = ruido(j, b, seed);
        if (n < .27 && j % 3 === 0) horta(a + (j ? 333 : -333), b);
        else if (n < .59 && j % 3) {
          arvore(a - 165, b, 132, n > .4 ? 0 : 3, true);
          canteiro(a + 133, b - 63, j);
        } else {
          arvore(a - 159, b - 76, 130, n > .69 ? 1 : 0, false);
          arvore(a + 157, b + 19, 125, n > .57 ? 2 : 3, false);
        }
      }
      for (const d of [-1,1]) {
        const b = meio + d * 707;
        mancha('#967757', a, b + 10, 408, 349);
        mancha('#edc994', a, b, 398, 338);
        if (torre && d < 0) relogio(a, b + 134);
        else if (j % 3) fonte(a, b + 40);
        else for (let k = -1; k <= 1; k++) barraca(a + k * 280, b + 69, k + 1);
      }
    }
    for (let a = Math.floor((x - 60) / 643) * 643; a <= x + w + 60; a += 643) {
      if (terrenos.some(i => Math.abs(i.x - a) < 161)) continue;
      for (const d of [-1, 1]) luz(a, meio + d * 229);
    }
  }

  function serra() {
    const travessias = eixosPontes(terrenos);
    // Um bosque com clareiras. A distribuição é contínua no mundo, inclusive
    // ao trocar a escala do cache. Árvores ao fundo usam silhuetas mais leves.
    for (let py = 771; py < y + h + 450; py += 148) {
      if (py < y - 127) continue;
      for (let px = Math.floor((x - 290) / 194) * 194; px < x + w + 180; px += 194) {
        const n = ruido(px, py, seed);
        const a = px + n * 152, b = py + ruido(py, px, seed) * 124;
        if (Math.abs(b - rio(cidade, a)) < 318) continue;
        const tam = n * 61 + 79;
        if (detalhado || n > .78) {
          arvore(a, b, tam, n < .58 ? 1 : n > .988 ? 3 : 0, true);
        } else {
          mancha('#133933', a, b - 72, tam, 70);
          mancha(n > .39 ? '#357358' : '#28594d', a, b - 143, tam * .8, 91);
          mancha(n > .39 ? '#609151' : '#357461', a, b - 204, tam * .54, 55);
        }
      }
    }
    for (const i of terrenos) {
      const { x: a, y: b, p, id } = i;
      const rx = (p ? p.w / 2 : 572) + 516;
      const ry = Math.min(806, Math.abs(meio - b) - 441);
      const travessia = travessias[i.col];
      const margem = rio(cidade, travessia);
      if (!perto(a, (b + margem) / 2, rx + 340, Math.abs(b - margem) / 2 + ry + 480)) continue;
      // Talude de pedra e musgo. O perfil quase retangular acomoda até as sedes.
      for (let dx = -rx; dx < rx; dx += 36) {
        const u = Math.abs((dx + 18) / rx);
        const forma = Math.sqrt(Math.max(0, 1 - u ** 5));
        const topo = b - Math.round(ry * forma / 24 + 1.4 * Math.sin(dx / 99 + id)) * 24;
        const fim = b + Math.round(ry * forma / 24 + Math.sin(dx / 131 + id)) * 24;
        if (fim <= topo) continue;
        const n = ruido(dx, id, seed);
        r('#274f44', a + dx, topo, 36, fim - topo + 98);
        r(n > .6 ? '#5e705a' : '#455e4f', a + dx, fim - 18, 36, 92);
        r(n < .41 ? '#838865' : '#b1a375', a + dx, fim - 26, 36, 53);
        r('#739d51', a + dx, topo, 36, fim - topo);
        if (fim - topo > 144) {
          r('#93b860', a + dx, topo + 18, 36, fim - topo - 60);
          r('#aec669', a + dx, topo + 62, 36, fim - topo - 133);
          r('#c2cf75', a + dx, topo + 62 + (fim - topo - 144) * n, 29, 10);
        }
      }
      for (let j = 0; j < 42; j++) {
        const d = j % 2 ? 1 : -1;
        const n = ruido(id, j, seed), px = a + (rx - n * 276) * d;
        const py = b + (ruido(j, id, seed) * 2 - 1) * ry * .8;
        if (!perto(px, py, 160, 440)) continue;
        if (n > .72) canteiro(px, py, j % 3);
        else arvore(px, py, 65 + n * 70, n < .54 ? 0 : 3, n < .56);
      }
      for (let j = 0; j < 12; j++) {
        const px = a + (ruido(j, seed, id) - .5) * rx * 1.53;
        const py = b + (j % 2 ? 1 : -1) * (ry - 38 - ruido(id, j, seed) * 116);
        if (Math.abs(px - a) < 262 || (p && Math.abs(b - py) < 510)) continue;
        if (j % 4 === 0) {
          mancha('#6e9546', px, py, 91, 37);
          mancha('#42534a', px, py - 16, 66, 41);
          mancha('#8e9071', px - 7, py - 37, 56, 34);
          mancha('#c3bd8a', px - 19, py - 51, 30, 14);
        } else if (j % 3 === 0) canteiro(px, py, 2);
        else {
          mancha('#7fa343', px, py, 59, 24);
          for (const d of [-1, 1]) {
            r('#fbefaf', px + d * 25, py - 22, 11, 29);
            mancha('#bf4a25', px + d * 25 + 6, py - 29, 21, 12);
            r('#ffb85c', px + d * 25 - 6, py - 39, 11, 8);
          }
        }
      }
      trilha([a, b], [travessia, b], [travessia, margem]);
      if (!p) {
        marco(ctx, i.col === 1 ? 'templo' : 'moinho', a, b + 93, 1.6);
      } else if (i.livre) {
        mancha('#709344', a, b + 17, 398, 204);
        mancha('#e4cd8b', a, b, 375, 186);
      }
      for (const d of [-1, 1]) {
        const lateral = a + d * (rx - 408);
        for (let j = 0; j < 4; j++) canteiro(lateral, b - 234 + j * 161, (seed + i.col + j) % 3);
        luz(a + d * 156, b + (i.livre ? 188 : 478));
      }
    }
    // Leito de degraus com reflexos fora das pontes.
    for (let px = Math.floor(x / 32) * 32; px < x + w; px += 32) {
      const b = rio(cidade, px);
      if (b - 422 > y + h || b + 422 < y) continue;
      const n = ruido(px, 15, seed);
      for (const [cor, larg] of [
        ['#516f4d', 350], ['#91a665', 315], ['#cfba80', 279],
        ['#99e0c4', 243], ['#48b2ab', 214], ['#268e9a', 172], ['#237b92', 103]
      ]) r(cor, px, b - larg - 16 * n, 32, 2 * larg + 32 * n);
      if (px + 32 > travessias[0] && px < travessias.at(-1)) {
        for (const lado of [-1, 1]) {
          const centro = b + lado * 363;
          r('#7a8f46', px, centro - 53, 32, 106);
          r('#c7a36a', px, centro - 39, 32, 78);
          r('#f1cd85', px, centro - 30, 32, 60);
          if (n > .62) r('#c3a46b', px + 4, centro + 8, 17, 7);
        }
      }
      if (n > .7 && travessias.every(a => Math.abs(a - px) > 260)) {
        meta.reflexos.push({ x: px, y: b + 193 * Math.sin(px), w: 65 + n * 52 });
      }
      if (n < .17) {
        const margem = b + (n < .09 ? -235 : 229);
        mancha('#b4e1bc', px, margem, 51, 22);
        mancha('#364e50', px, margem - 13, 45, 28);
        mancha('#8b9273', px - 10, margem - 34, 29, 14);
      }
    }
    for (const a of travessias) {
      const b = rio(cidade, a);
      if (!perto(a, b, 210, 512)) continue;
      r('#1d445ba8', a - 85, b - 325, 250, 689);
      r('#613931', a - 116, b - 391, 232, 782);
      for (let j = -383; j < 379; j += 32) {
        r('#c18148', a - 108, b + j, 216, 27);
        r('#f5ba6b', a - 108, b + j, 216, 7);
        r('#a3643f', a + 79, b + j + 7, 29, 19);
      }
      for (const d of [-1,1]) {
        const px = a + d * 119;
        r('#522f27', px - 13, b - 425, 26, 741);
        r('#dc8c4e', px - 9, b - 425, 18, 741);
        for (let j = -378; j < 384; j += 189) {
          r('#61382a', px - 18, b + j - 82, 36, 102);
          r('#f3c479', px - 18, b + j - 86, 36, 19);
          if (Math.abs(j) === 378) luz(px, b + j - 104);
        }
      }
    }
  }

  if (tipo === urbano) vila();
  else serra();
}

export function animarInterior(ctx, cidade, vista, t, tipo) {
  if (tipo !== urbano) {
    // Pequenas borboletas acompanhando a margem, longe dos rótulos das sedes.
    for (let j = Math.floor((vista.x - 618) / 1940); j <= (vista.x + vista.w + 618) / 1940; j++) {
      const fase = t / 2250 + j * 7;
      const px = 1940 * j + 397 + Math.cos(fase) * 178;
      const py = rio(cidade, px) + (j % 2 ? 259 : -259) + Math.sin(fase * 1.85) * 48;
      if (py < vista.y - 50 || py > vista.y + vista.h + 50) continue;
      const asa = 11 + 8 * Math.sin(t / 101 + j);
      ctx.fillStyle = '#553825';
      ctx.fillRect(px - 4, py - 12, 8, 24);
      for (const d of [-1, 1]) {
        ctx.fillStyle = '#ec9628';
        ctx.fillRect(px + d * 3, py - 14, asa * d, 17);
        ctx.fillStyle = '#fff6b1';
        ctx.fillRect(px + d * 3, py + 2, asa * d * .7, 8);
      }
    }
    return;
  }
  const cy = eixo(cidade);
  const periodo = cidade.larguraTotal + 850;
  const cx = ((t * .22) % periodo) - (periodo - cidade.largura) / 2;
  if (cx + 390 < vista.x || cx - 390 > vista.x + vista.w || cy + 145 < vista.y || cy - 163 > vista.y + vista.h) return;
  const b = (cor, x, y, w, h) => {
    ctx.fillStyle = cor;
    ctx.fillRect(cx + x, cy + y, w, h);
  };
  b('#302922', -200, -19, 380, 36);
  for (const a of [-375, 30]) {
    b('#37282180', a + 18, -28, 360, 144);
    b('#252d32', a, -125, 352, 190);
    b('#a63a20', a + 10, -100, 332, 150);
    b('#f8cf70', a + 10, -77, 332, 95);
    for (let j = 0; j < 6; j++) {
      const px = a + j * 54;
      b('#25424b', px + 22, -68, 46, 72);
      b('#579295', px + 24, -64, 37, 50);
      b('#a0cec3', px + 24, -64, 11, 48);
    }
    b('#ffebbc', a + 10, -144, 332, 62);
    b('#d3985d', a + 45, -159, 256, 48);
    b('#704939', a + 46, -111, 259, 13);
    b('#ffef96', a + 313, 26, 22, 19);
    for (const dx of [43, 264]) b('#292c2d', a + dx, 48, 51, 27);
  }
}
