// Silhuetas em uma grade de 40 × 52 pixels. A origem do mundo fica no pé da construção.
const tinta = '#1d3438', noite = '#162933', petroleo = '#27505a', cobre = '#b96137';
const telha = '#a53f30', barro = '#72382b', cedro = '#643e2d', sombra = '#423831';
const ouro = '#e6a442', mel = '#ffcc62', sol = '#fff2a1', marfim = '#fff1c9';
const linho = '#dfc99b', pedra = '#a19578', ardosia = '#58665e', musgo = '#637444';

export function marco(ctx, tipo, x, y, s = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(8 * s, 8 * s);
  ctx.translate(-20, -52);

  function bloco(cor, a, b, largura = 1, altura = 1) {
    ctx.fillStyle = cor;
    ctx.fillRect(a, b, largura, altura);
  }

  // Preenchimento por fileiras, para que diagonais e telhados mantenham o mesmo pixel.
  function faixa(cor, topo, base, esq, dir, peEsq, peDir) {
    for (let i = topo; i < base; i++) {
      const t = (i - topo) / Math.max(1, base - topo - 1);
      const a = Math.round(esq + (peEsq - esq) * t);
      const b = Math.round(dir + (peDir - dir) * t);
      bloco(cor, a, i, b - a);
    }
  }

  function chao(largura) {
    const a = 20 - largura / 2;
    bloco('#172e3266', a + 2, 49, largura - 1, 2);
    bloco('#172e3255', a + 5, 51, largura - 6);
    bloco(tinta, a, 47, largura, 2);
    bloco(tinta, a + 2, 49, largura - 4);
    bloco(musgo, a, 46, 4, 2);
    bloco('#9fa950', a + 1, 45, 2, 2);
    bloco(musgo, 37 - a, 47, 3);
  }

  function farol() {
    chao(30);
    // Embasamento e torre de alvenaria, com a face leste na sombra.
    faixa(tinta, 40, 49, 10, 30, 6, 34);
    faixa(ardosia, 41, 48, 11, 29, 8, 32);
    faixa(pedra, 42, 47, 11, 22, 8, 22);
    bloco(tinta, 28, 45, 3);
    bloco(linho, 9, 46, 3);
    faixa(tinta, 17, 44, 13, 27, 9, 31);
    for (let i = 18; i < 43; i++) {
      const a = 14 - Math.floor((i - 18) / 6);
      const vermelho = i < 24 || (i >= 30 && i < 36);
      bloco(vermelho ? barro : pedra, a, i, 40 - a * 2);
      bloco(vermelho ? telha : linho, a, i, 24 - a);
      bloco(vermelho ? '#dc5534' : marfim, a, i, 20 - a);
      bloco(vermelho ? '#f38b4b' : '#fffae0', a + 1, i, 2);
    }
    for (const [a, b] of [[18, 25], [23, 31], [14, 36]]) {
      bloco(cedro, a - 1, b + 3, 4);
      bloco(noite, a, b, 2, 3);
      bloco('#84bfaa', a, b);
    }
    bloco(tinta, 18, 38, 4);
    bloco(tinta, 17, 39, 6, 6);
    bloco(cedro, 18, 40, 4, 5);
    bloco(cobre, 18, 40, 2, 5);
    bloco(mel, 20, 42);
    for (let i = 0; i < 3; i++) {
      bloco(tinta, 16 - i, 45 + i * 2, 8 + i * 2, 2);
      bloco(linho, 16 - i, 45 + i * 2, 7 + i * 2);
    }
    // Console, guarda-corpo e lanterna.
    faixa(tinta, 16, 20, 9, 31, 14, 26);
    bloco(petroleo, 12, 17, 15);
    bloco(noite, 8, 15, 24, 2);
    bloco(cobre, 9, 15, 21);
    bloco(mel, 9, 15, 9);
    bloco(tinta, 8, 11, 24);
    for (let i = 8; i < 32; i += 3) bloco(tinta, i, 12, 1, 3);
    bloco(tinta, 31, 12, 1, 3);
    bloco(noite, 13, 7, 14, 8);
    bloco(ouro, 14, 8, 12, 6);
    bloco(mel, 15, 9, 9, 5);
    bloco(sol, 18, 8, 4, 6);
    bloco('#ffffdf', 19, 9, 2, 4);
    bloco(cedro, 16, 8, 1, 6);
    bloco(cedro, 23, 8, 1, 6);
    faixa(tinta, 3, 8, 18, 22, 10, 30);
    faixa(petroleo, 4, 7, 18, 22, 13, 26);
    faixa('#4e857f', 4, 7, 18, 20, 13, 18);
    bloco(tinta, 19, 0, 2, 4);
    bloco(ouro, 19, 0);
    bloco(telha, 21, 0, 5, 2);
    bloco('#e36539', 21, 0, 3);
  }

  function templo() {
    chao(38);
    // Terraços escalonadas; juntas deslocadas para quebrar a repetição da pedra.
    for (let nivel = 0; nivel < 4; nivel++) {
      const a = 1 + nivel * 3, b = 40 - nivel * 6, w = 40 - 2 * a;
      bloco(sombra, a, b, w, 9);
      bloco(cedro, a + 1, b + 2, w - 2, 6);
      for (let j = 0; j < 2; j++) {
        for (let i = a + 1; i < 39 - a; i += 5) {
          const cor = i >= 21 ? '#93532d' : (i + j) % 2 ? '#bc7538' : '#ca8c48';
          bloco(cor, i, b + 2 + j * 3, Math.min(4, 39 - a - i), 2);
        }
      }
      bloco(ouro, a, b, w - 1, 2);
      bloco(mel, a, b, w - 3);
      bloco(sol, a, b, 5);
      bloco(cobre, 34 - a, b + 1, 5);
      bloco(musgo, a + 1, b + 1, 3, 2);
      bloco(musgo, 36 - a, b + 1, 2, 3);
    }
    // Escadaria com corrimãos maciços e degraus iluminados.
    faixa(sombra, 23, 51, 16, 24, 8, 32);
    faixa(ouro, 23, 50, 16, 24, 9, 31);
    faixa(cedro, 23, 51, 17, 23, 11, 29);
    for (let j = 0; j < 13; j++) {
      const a = 17 - Math.floor(j / 2);
      bloco(j % 2 ? ouro : mel, a, 25 + 2 * j, 40 - 2 * a);
    }
    // Santuário, vão trapezoidal e friso solar.
    bloco(sombra, 10, 12, 20, 13);
    bloco('#c58040', 11, 13, 17, 11);
    bloco(mel, 11, 15, 3, 9);
    bloco(ouro, 25, 15, 3, 9);
    for (const a of [11, 25]) {
      bloco(cedro, a, 19, 3);
      bloco(cobre, a, 23, 3);
    }
    faixa(mel, 14, 25, 16, 24, 14, 26);
    faixa(cedro, 15, 25, 17, 23, 15, 25);
    faixa(noite, 16, 25, 18, 22, 16, 24);
    bloco(petroleo, 18, 21, 4, 3);
    bloco(sombra, 9, 10, 22, 4);
    bloco(ouro, 9, 10, 21, 2);
    bloco(mel, 9, 10, 17);
    bloco(cedro, 13, 7, 14, 4);
    bloco(ouro, 14, 7, 12, 3);
    bloco(cedro, 16, 4, 8, 5);
    bloco(mel, 17, 4, 6, 4);
    bloco(telha, 17, 7, 6, 6);
    bloco(telha, 15, 9, 10, 2);
    bloco(telha, 19, 5, 2, 10);
    bloco(mel, 18, 8, 4, 4);
    bloco(sol, 19, 9, 2, 2);
  }

  function moinho() {
    chao(30);
    faixa(tinta, 21, 49, 12, 28, 7, 33);
    faixa(cedro, 22, 48, 13, 27, 8, 32);
    for (let b = 23; b < 47; b += 3) {
      const a = 13 - Math.floor((b - 23) / 5);
      bloco('#96512e', a, b, 40 - 2 * a, 2);
      bloco('#c67b43', a, b, 23 - a, 2);
      bloco('#e29957', a, b, 15 - a, 2);
    }
    bloco(sombra, 10, 35, 20, 2);
    bloco(cobre, 11, 35, 11);
    bloco(tinta, 7, 45, 26, 4);
    bloco(ardosia, 8, 46, 24, 2);
    bloco(pedra, 8, 46, 11, 2);
    bloco(tinta, 16, 39, 8, 10);
    bloco(tinta, 17, 38, 6);
    bloco(cedro, 17, 40, 6, 8);
    bloco(cobre, 18, 40, 2, 8);
    bloco(ouro, 21, 44);
    bloco(pedra, 15, 49, 10);
    bloco(mel, 18, 31, 4, 3);
    bloco(cedro, 19, 31, 1, 3);
    faixa(tinta, 6, 22, 19, 21, 7, 33);
    faixa(barro, 8, 21, 19, 21, 9, 31);
    faixa(telha, 8, 20, 19, 21, 10, 25);
    faixa('#e7703f', 9, 20, 19, 20, 10, 15);
    bloco(tinta, 8, 21, 24, 2);
    bloco(cobre, 8, 21, 13);
    // As quatro velas compartilham a mesma trama, girada sobre o eixo.
    ctx.save();
    ctx.translate(20, 23);
    for (let i = 0; i < 4; i++) {
      for (let u = 0; u < 15; u++) {
        bloco(tinta, u - 1, -u - 1, 3, 3);
        if (u >= 5) bloco(tinta, u - 6, -u - 5, 7, 6);
      }
      for (let u = 5; u < 15; u++) {
        for (let v = 1; v < 5; v++) {
          const cor = u % 4 === 0 ? pedra : v < 3 ? linho : marfim;
          bloco(cor, u - v - 1, -u - v, 2, 2);
        }
      }
      for (let u = 0; u < 15; u++) bloco(cedro, u - 1, -u, 2, 2);
      ctx.rotate(Math.PI / 2);
    }
    ctx.restore();
    bloco(tinta, 16, 21, 8, 4);
    bloco(tinta, 18, 19, 4, 8);
    bloco(cobre, 17, 20, 6, 6);
    bloco(ouro, 17, 20, 5, 4);
    bloco(cedro, 19, 22, 2, 2);
    bloco(sol, 18, 21);
  }

  if (tipo === 'farol') farol();
  else if (tipo === 'templo') templo();
  else if (tipo === 'moinho') moinho();
  ctx.restore();
}
