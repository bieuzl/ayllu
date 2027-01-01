import { marco } from './map-landmarks.js';
import { animarInterior, pintarInterior, pintarMiniInterior } from './map-inland.js';

const bioma = cidade => (cidade.regiao ?? 0) % 3;

// Todos os contornos são calculados em coordenadas de mundo. O recorte de cada
// tile e o nível de zoom só alteram a resolução e a quantidade de detalhes finos.
const arred = (n, passo = 8) => Math.round(n / passo) * passo;
const entre = (n, a, b) => Math.max(a, Math.min(b, n));
function ruido(x, y, s = 0) {
  let v = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s, 1274126177);
  v = Math.imul(v ^ v >>> 13, 1274126177);
  return ((v ^ v >>> 16) >>> 0) / 4294967296;
}
function visivel(v, x, y, rx, ry) {
  return x + rx >= v.x && y + ry >= v.y && x - rx <= v.x + v.w && y - ry <= v.y + v.h;
}

const mundos = new WeakMap();
export function arquipelago(cidade) {
  if (mundos.has(cidade)) return mundos.get(cidade);
  const ilhas = [], pontes = [], posicoes = new Map();
  for (const q of cidade.quadras) {
    if (q.col % 2 !== 1 || q.linha % 2 !== 1) continue;
    const col = (q.col - 1) / 2, linha = (q.linha - 1) / 2;
    const id = linha * 97 + col * 11 + 211 * Math.floor((cidade.regiao ?? 0) / 3);
    const p = q.lote && cidade.parcelas.get(q.lote.idx);
    const livre = p && q.lote === cidade.livre;
    const sede = p && !livre;
    const x = p ? p.x + p.w / 2 : q.x + q.w * (.26 + .45 * ruido(col, linha, 8));
    const y = p ? p.y + p.h / 2 : q.y + q.h * (.35 + .38 * ruido(col, linha, 9));
    const rx = sede ? p.w * .5 + 640 : livre ? 824 : 630 + 370 * ruido(id, 9);
    const ry = sede ? (linha < 2 ? 870 : 748) : livre ? 588 : rx * .60;
    const z = sede ? (linha < 2 ? 310 : 250) : livre ? 185 : 165 + ruido(id, 17) * 210;
    const ilha = { x, y, rx, ry, z, id, p, sede, livre, col, linha };
    if (p) {
      for (const vizinha of [posicoes.get((col - 1) + '/' + linha), posicoes.get(col + '/' + (linha - 1))]) {
        if (!vizinha?.p) continue;
        const vertical = vizinha.col === col;
        const ponte = { a: vizinha, b: ilha, vertical };
        pontes.push(ponte);
        vizinha[vertical ? 'sul' : 'leste'] = true;
        ilha[vertical ? 'norte' : 'oeste'] = true;
      }
    }
    posicoes.set(col + '/' + linha, ilha);
    ilhas.push(ilha);
  }
  // Reserve rotas que nunca atravessam terra nem os pilares de uma ponte.
  const rotas = [];
  for (const i of ilhas) {
    if (i.col % 2 || i.sul) continue;
    const sul = posicoes.get(i.col + '/' + (i.linha + 1));
    const min = i.y + i.ry * 1.16 + i.z + 470;
    const max = sul ? sul.y - sul.ry * 1.16 - 190 : cidade.altura - 45;
    if (min < max) rotas.push({ x: i.x, y: min + .26*(max-min), id: i.id });
  }
  const mapa = { ilhas, pontes, rotas };
  mundos.set(cidade, mapa);
  return mapa;
}

export function pintarMiniArquipelago(ctx, cidade, escala) {
  const { ilhas, pontes } = arquipelago(cidade);
  if (bioma(cidade)) return pintarMiniInterior(ctx, cidade, ilhas, escala, bioma(cidade));
  ctx.fillStyle = '#16465a';
  ctx.fillRect(0, 0, cidade.largura * escala, cidade.altura * escala);
  ctx.strokeStyle = '#dfb376';
  ctx.lineWidth = 1.5;
  for (const { a, b } of pontes) {
    ctx.beginPath();
    ctx.moveTo(a.x * escala, a.y * escala);
    ctx.lineTo(b.x * escala, b.y * escala);
    ctx.stroke();
  }
  for (const i of ilhas) {
    ctx.fillStyle = i.p ? '#6a955d' : '#315f58';
    ctx.beginPath();
    ctx.ellipse(i.x * escala, i.y * escala, i.rx * escala, i.ry * escala, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

// Paletas de vegetação, da sombra à face iluminada.
const folhas = [
  ['#153e42','#1b5b51','#298065','#63a65c','#a1cb68'],
  ['#173d44','#215050','#327363','#559471','#8cbd78'],
  ['#384e37','#547032','#8ba337','#bbbf4c','#e4d767'],
  ['#643c30','#9b492f','#ce6232','#ed9340','#ffca61']
];

export function pintarArquipelago(ctx, cidade, vista, meta, detalhado, noite) {
  const { x, y, w, h } = vista;
  const { ilhas, pontes } = arquipelago(cidade);
  const escala = vista.escala || 1;
  const alinhar = a => Math.round(a * escala) / escala;
  const r = (cor, x, y, w, h) => {
    ctx.fillStyle = cor;
    ctx.fillRect(alinhar(x), alinhar(y), alinhar(x+w)-alinhar(x), alinhar(y+h)-alinhar(y));
  };
  const pol = (cor, pts) => {
    ctx.fillStyle = cor;
    ctx.beginPath();
    for (const [px, py] of pts) ctx.lineTo(px, py);
    ctx.closePath();
    ctx.fill();
  };
  function mancha(cor, cx, cy, rx, ry) {
    r(cor, cx - rx * .72, cy - ry, 1.44 * rx, 2 * ry);
    r(cor, cx - rx, cy - ry * .58, rx * 2, ry * 1.16);
  }
  function luz(px, py) {
    meta.postes.push({ x: px, y: py });
    r('#49352b', px - 7, py, 14, 55);
    r('#70482f', px - 19, py - 20, 38, 41);
    r('#ffb34e', px - 13, py - 13, 26, 26);
    r('#fff4b0', px - 9, py - 11, 12, 20);
    r('#384348', px - 24, py - 24, 48, 10);
    r('#4f6360', px - 14, py - 32, 28, 10);
  }

  function arvore(px, py, tam, tipo, pinheiro) {
    if (!visivel(vista, px, py - tam, tam, tam * 1.65)) return;
    const c = folhas[tipo], u = tam / 10;
    const b = (tom, dx, dy, l, a) => r(tom, px + dx * u, py + dy * u, l * u, a * u);
    b('#28493873', -5, -3, 14, 4);
    b('#28493873', 0, -5, 11, 4);
    b('#483629', -1.5, -9, 3, 9);
    b('#a3723b', -1, -7, 1, 6);
    if (pinheiro) {
      for (let j = 0; j < 3; j++) {
        const t = -5 - j * 6, l = 8 - j * 1.5;
        b(c[0], -l + 1, t, l * 2 - 2, 2);
        for (let n = 0; n < 4; n++) {
          const v = Math.ceil(l * (4 - n) / 4);
          b(c[1], -v, t - n * 2 - 2, v * 2, 2.2);
          b(c[2], -v, t - n * 2 - 2, v * 1.36, 2.2);
          b(c[3], -v, t - n * 2 - 2, v * .62, 2.2);
        }
      }
      b(c[4], -1, -27, 2, 5);
    } else {
      b(c[0], -7, -15, 14, 13);
      b(c[0], -10, -12, 20, 7);
      for (const [dx,dy,l,t] of [[2,-14,7,1],[-5,-12,5,2],[1,-8,7,1],[-2,-16,5,3],[5,-10,4,2],[-6,-8,3,3]]) {
        b(c[t], dx-l, dy-2, l*2, 5);
        b(c[t], dx-l+2, dy-4, l*2-4, 9);
        b(c[t+1], dx-l+1,dy-2, l, 2);
      }
      b(c[4], -4, -20, 4, 2);
      if (detalhado) {
        b(c[3], 4, -9, 1.5, 1.5);
        b(c[4], -6, -10, 1.5, 1);
        b(c[2], -2, -6, 3, 1);
      }
    }
  }

  const interior = bioma(cidade);
  if (interior) {
    r(interior === 1 ? '#9eae65' : '#194841', x, y, w, h);
  } else {
    // Enseadas de cor quebrada e pequenas cristas ao longo das correntes.
    r('#156887', x, y, w, h);
    // Faixas irregulares de profundidade com bordas em degraus, cortadas pela ondulação.
    for (let py = Math.floor(y / 48) * 48; py < y+h; py+=48) {
      const fase = py / 780;
      for (let j = Math.floor((x-3650)/3100); j <= Math.ceil((x+w+450)/3100); j++) {
        const esquerda = arred(3100*j + 312*Math.sin(fase*2+j) + 270*Math.sin(fase*4+j*9), 36);
        const faixa = 1240 + Math.sin(fase*2.8+j*34)*550;
        r('#126482',esquerda,py,faixa,48);
        r('#135f80',esquerda+faixa*.15,py,faixa*.70,48);
        r('#115b7e',esquerda+faixa*.28,py,faixa*.44,48);
        r('#1a708a',esquerda+faixa+115,py,(2600-faixa)*.48,48);
      }
    }
    for (let py=Math.floor((y-136)/136)*136;py<y+h;py+=136) {
      for (let px=Math.floor((x-310)/168)*168;px<x+w;px+=168) {
        const n = ruido(px,py);
        const wx=px+ruido(px,py,13)*134, wy=py+ruido(px,py,7)*110;
        if (n>.35) r('#60bdbc40',wx,wy,35+n*83,7);
        if (n<.18) {
          r('#7fddcd96',wx+28,wy+4,58,6);
          r('#8cd7c99c',wx+5,wy+15,26,5);
          if (n<.07 && wy>805) meta.reflexos.push({x:wx, y:wy+6, w:66});
        }
        if (detalhado) {
          r('#8bd2c832', wx-4, wy+36, 25,3);
          r('#73cecc4d', wx+42,wy-5,33,2);
        }
      }
    }
  }

  // Cordilheira ao norte. A neve cobre a face voltada para a luz.
  function pico(cx, base, largura, altura, fundo) {
    if (!visivel(vista,cx,base-altura/2,largura,altura*.62)) return;
    const passo = 24;
    for (let dy = 0; dy < altura; dy += passo) {
      const k = dy / altura;
      const l = arred(largura * k * (.94 + .1 * Math.sin(k*17)) + ruido(cx,dy)*37, 16);
      const d = arred(largura * k * (.83 + .08 * Math.cos(k*21)) + ruido(dy,cx)*38, 16);
      const centro = arred(cx + k * (Math.sin(dy/141) * 80 - largura*.16),16);
      const py = base - altura + dy;
      const neve = k < .28;
      r(fundo ? '#47768a' : '#345665', centro-l, py, l + d, passo);
      r(fundo ? '#648994' : '#678284', centro-l, py, l, passo);
      r(fundo ? '#83a9ac' : '#90a191', centro-l, py, l*.43, passo);
      r('#253f532e', centro+d*.26, py, d*.4, passo);
      if (neve || k < .46) {
        const a = entre(1 - (k - .25)*5,0,1);
        r('#abcbd0', centro - l*a, py, (l+d)*a, passo);
        r('#f4f0cc', centro - l*a, py, l*a, passo);
        if (k > .19) r('#86adba', centro - l*.53*a, py, l*.28, passo);
      }
    }
  }
  if (y < 845) {
    const ceu = noite ? ['#102746','#163457','#20456b','#285e7c','#33738c']
      : ['#62a9ca','#79bdcf','#9dd5d7','#c4e6d6','#fce0aa'];
    [-512,-340,-244,-141,-50].forEach((py,k) => r(ceu[k],x,py,w,419-py));
    if (noite) {
      for(let px=Math.floor((x-84)/94)*94;px<x+w;px+=94) {
        const py = -500 + ruido(px,0)*311;
        const raio = ruido(px,7)>.89 ? 9 : 5;
        r('#ffefbd',px,py,raio*2,raio*2);
        if(raio>5) r('#fdf3dc',px+6,py-10,6,36);
      }
    }
    for (let j=Math.floor(x/1400)-1;j<=Math.ceil((x+w)/1400)+1;j++) {
      const px=j*1400+ruido(j,8)*520;
      const py=-354+ruido(j,24)*245;
      mancha(noite?'#2a4f6b':'#d5eeea',px,py,280,32);
      mancha(noite?'#355977':'#fff1d3',px+27,py-29,147,34);
      mancha(noite?'#406683':'#fff5db',px-41,py-54,81,28);
    }
    for (let j=Math.floor(x/1040)-2;j<=Math.ceil((x+w)/1040)+2;j++)
      pico(j*1040+ruido(j,18)*420,348,1090,355+ruido(j,3)*354,true);
    for (let j=Math.floor(x/1980)-2;j<=Math.ceil((x+w)/1980)+2;j++)
      pico(j*1980+ruido(j,14)*710,406,1480,490+ruido(j,19)*354,false);
    const costa = px => 485 + 91*Math.sin(px/697)+48*Math.sin(px/338)+32*Math.cos(px/153);
    for (let px=Math.floor(x/64)*64;px<x+w;px+=64) {
      const py=arred(costa(px),16);
      if (!interior) {
        r('#1a8c96', px, py-180, 64, 320);
        r('#54c0af', px, py-180, 64, 282);
      }
      r('#28555a', px, py-180, 64, 250);
      r('#286454', px, py-195, 64, 222);
    }
    for (let j=-1;j<=2;j++) {
      for (let px=Math.floor((x-256)/123)*123;px<x+w+256;px+=123) {
        const n=ruido(px,j);
        const py=costa(px)+64*j-141+61*n;
        arvore(px+n*83,py,48+60*n+(j===-1?27:0),j<1?1:n>.91?2:0,true);
      }
    }
  }

  if (interior) {
    pintarInterior(ctx, cidade, ilhas, vista, meta, interior, {
      r, arvore, canteiro, luz, mancha, ruido, visivel, trilha, detalhado
    });
    return;
  }

  function cascata(cx, inicio, fim, largura, seed) {
    const altura = fim - inicio;
    const l = cx - largura/2;
    r('#195574',l-14,inicio,largura+32,altura);
    r('#4fbbbf',l,inicio,largura,altura);
    for (let i=0; i<12; i++) {
      const k = ruido(i,seed);
      r(k > .5 ? '#a4e9db' : '#6cd6d4',l + i*largura/12,inicio,largura/12+1,altura*(.42 + .57*k));
      r('#cff5db',l + i*largura/12,inicio-12,largura/12+1,22+22*k);
    }
    for (let j=0; j<8; j++) {
      const px = l + j*largura/7;
      mancha('#5fd3cc',px,fim + 25,54,20);
      mancha('#a5eae0',px,fim + ruido(seed,j)*28,39,24);
      mancha('#e4fff0',px,fim - 15,23,24*ruido(j,6)+8);
    }
    meta.quedas.push({ x:l, y:inicio, w:largura, h:altura });
  }

  function rocha(px, py, a) {
    mancha('#46989d',px,py,a*1.35,a*.47);
    mancha('#95d8bf',px,py,a*1.08,a*.36);
    mancha('#263f50',px,py-a*.3,a,a*.48);
    mancha('#476065',px-a*.15,py-a*.62,a*.75,a*.47);
    mancha('#8b9884',px-a*.36,py-a*.85,a*.44,a*.26);
  }

  // Uma seção por coluna de basalto. Borda, vegetação e quedas usam o mesmo perfil.
  function margem(i, dx) {
    const k = dx / i.rx;
    const perfil = Math.sqrt(Math.max(0,1-Math.pow(Math.abs(k), i.sede ? 3.4 : 2.4)));
    const yt = 1 + .065*Math.sin(k*11+i.id) + .06*Math.sin(k*6-i.id);
    const yb = 1 + .072*Math.sin(k*10+i.id) + .04*Math.sin(k*17+i.id);
    return [i.y - arred(i.ry*perfil*yt,20), i.y + arred(i.ry*perfil*yb,20)];
  }

  function canteiro(px,py,tom) {
    const flor = ['#ffbd45','#ef794a','#fff1b6'][tom];
    mancha('#639143',px,py,73,39);
    for(let k=0;k<7;k++) {
      const dx=px+ruido(px,py,k)*112-56;
      const dy=py+ruido(py,px,k)*48-24;
      r('#397648',dx-9,dy-6,18,12);
      r(flor,dx-8,dy-14,16,13);
      r('#fff2a5',dx-7,dy-14,6,6);
    }
  }

  function trilha(a,b,c) {
    const rota = new Path2D();
    rota.moveTo(...a);
    rota.quadraticCurveTo(...b,...c);
    ctx.save();
    ctx.lineCap='round';
    for(const [cor,tam] of [['#799648',114],['#d2aa69',100],['#ebcf8c',86]]) {
      ctx.strokeStyle=cor;
      ctx.lineWidth=tam;
      ctx.stroke(rota);
    }
    ctx.restore();
    for (let j=0;j<18;j++) {
      const t=ruido(a[0],a[1],j),u=1-t;
      const dx=u*u*a[0]+2*t*u*b[0]+t*t*c[0];
      const dy=u*u*a[1]+2*t*u*b[1]+t*t*c[1];
      r('#bd935660',dx-10,dy+ruido(j,1)*46-23,20,7);
    }
  }

  function cais(px,py,z) {
    r('#123d4bcc',px-50,py+105,140,z+165);
    r('#754932',px-66,py,132,z+235);
    for(let k=0;k<z+231;k+=24) {
      r('#cd884f',px-60,py+k,120,19);
      r('#edb16c',px-60,py+k,120,5);
    }
    for(const d of [-1,1]) {
      luz(px+d*60,py+z+190);
      for(let k=0;k<z+155;k+=130) {
        r('#4f372e',px+d*62-9,py+k-22,18,44);
        r('#f2bb71',px+d*62-9,py+k-22,18,9);
      }
    }
  }

  function ilha(i) {
    const {x:cx,y:cy,rx,ry,z,id,p,livre,sede} = i;
    if (!visivel(vista,cx,cy,rx+330,ry+z+450)) return;
    // Os brilhos animados são renderizados depois dos prédios e das encostas.
    meta.reflexos = meta.reflexos.filter(r =>
      Math.abs(r.x + r.w/2 - cx) > rx + 105 || r.y < cy - ry - 245 || r.y > cy + ry + z + 155);
    const passo = 28;
    const laterais = [];
    const tipo = ['farol','templo','moinho'][(i.col + i.linha + 2)%3];
    const grama = livre ? '#b5c66b' : i.col%3===1 ? '#86bd64' : i.col%3===2 ? '#a8ba61' : '#a7c957';
    for (let dx = -arred(rx,passo); dx < rx; dx+=passo) {
      const [topo,base] = margem(i,dx+passo/2);
      const n = ruido(dx,id);
      const px = cx+dx;
      const ate = arred(base + z*(.89+.14*n),12);
      laterais.push({px, topo, base, n, ate});
    }
    // Bancos de areia, água rasa e uma linha de espuma quebrada.
    for (const [dist,cor] of [[186,'#1d8999'],[117,'#2fa8a7'],[69,'#56c3b5'],[33,'#b1ead0'],[19,'#347e84']]) {
      for (const {px,topo,ate,n} of laterais) {
        const a = arred(dist*(.91+.15*n),8);
        r(cor,px-a,topo-a*.78,passo+a*2,ate-topo+1.5*a);
      }
    }
    for (const {px,topo,base,n,ate} of laterais) {
      const tom = ruido(arred(px,112),id);
      r('#253e4a',px,base-24,passo,ate-base+24);
      r(tom < .34 ? '#3f5557' : tom < .74 ? '#59645b' : '#776c55',px,base-13,passo,ate-base-22);
      r(n>.62 ? '#9a7e57' : '#79694f',px,base-12,passo,z*(.38+.24*n));
      r(n>.5 ? '#c59762' : '#aa835a',px,base-10,passo,z*.27);
      r('#ded580',px,base-7,passo,22);
      if (n > .62) r('#27444b',px+passo-8,base+32,8,ate-base-35);
      if (n < .33) r('#41805d',px,base,passo,28+z*n*1.32);
      if (n < .11) r('#72ad55',px,base-5,10,45+z*n*2);
      r('#406d48',px,topo,passo,base-topo);
      r('#7eb752',px,topo+12,passo,Math.max(0,base-topo-24));
      r('#a5c65a',px,topo+16,passo,Math.max(0,base-topo-70));
      if (base-topo > 220) {
        r(grama,px,topo+48,passo,base-topo-140);
        r('#8cb553',px,base-110+n*22,passo,33);
      }
    }
    const casc = (sede && i.linha < 2) || (!p && tipo==='templo');
    const quedaX = arred(rx * (i.col % 2 ? .5 : -.49),passo);
    const quedaY = margem(i,quedaX)[1];
    const largura = sede ? 154 : 110;
    const nascente = quedaY - (sede ? 188 : 133);
    for (let j = 0; j < rx*ry/2300; j++) {
      const dx = (ruido(j, id,4)*2-1)*(rx-36);
      const [cima,baixo] = margem(i, dx);
      const py = cima+28+(baixo-cima-96)*ruido(id,j,12);
      if (baixo-cima < 130 || !visivel(vista,cx+dx,py,64,32)) continue;
      const n=ruido(j,id,78);
      if (n>.92) mancha('#2b6e4221',cx+dx,py,63,27);
      r(n>.4 ? '#58883140' : '#e2eb8b69',cx+dx,py,22+24*n,8);
      if (detalhado && n<.29) {
        r('#779a45',cx+dx+8,py-9,7,11);
        r(n<.1 ? '#fff7bc' : '#efa342',cx+dx+5,py-15,10,9);
      }
    }
    if (casc) {
      mancha('#73a667',cx+quedaX,nascente+30,largura*1.05,97);
      mancha('#6dc7b1',cx+quedaX,nascente+30,largura*.92,76);
      mancha('#248f9c',cx+quedaX,nascente+30,largura*.78,49);
      r('#60c5be',cx+quedaX-largura/2-12,nascente+30,largura+24,quedaY-nascente-30);
      r('#3fabaf',cx+quedaX-largura*.32,nascente+30,largura*.64,quedaY-nascente-30);
      cascata(cx+quedaX,quedaY-22,quedaY+z+13,largura,id);
    }
    const arvores = [];
    const entradaNorte = i.norte;
    const saidaSul = i.sul;
    if (p) {
      for (const d of [-1, 1]) {
        if (!(d === 1 ? i.leste : i.oeste)) continue;
        const caminhoY = cy+(livre?140:264);
        const curva = cx+(p.w/2+108)*d;
        trilha([cx+rx*.74*d,caminhoY],[curva,cy+(livre?190:524)],[cx,cy+(livre?160:461)]);
        if (sede) canteiro(curva,cy+365,1);
      }
      if (entradaNorte) trilha([cx,cy-ry+90],[cx+81,cy-523],[cx,cy-156]);
      if (saidaSul && livre) trilha([cx,cy+125],[cx-24,cy+ry-200],[cx,cy+ry-90]);
      if (sede) for(const d of [-1,1]) {
        for(let j=0;j<3;j++) canteiro(cx+d*(p.w/2+95),cy-270+j*160,(j+i.col)%3);
        canteiro(cx+d*210,cy+569,i.col%3);
      }
    } else {
      const fim=margem(i,0)[1];
      trilha([cx,cy+77],[cx+85,cy+96],[cx,fim-50]);
      if (tipo==='farol') cais(cx,fim-100,z);
      if (tipo==='moinho') {
        for(const lado of [-1,1]) for(let k=0;k<6;k++) {
          const px=cx+lado*345,py=cy-138+k*50;
          r('#957242',px-110,py,220,52);
          for (let v=0;v<7;v++) {
            const dx=px-98+v*29;
            r('#ba8338',dx,py-16,24,50);
            r(k%2?'#f4c85c':'#e4ae4c',dx,py-20,24,34);
            r('#ffdf84',dx,py-20,8,24);
          }
        }
      }
    }
    for (let j=0; j<Math.floor(rx/12); j++) {
      const dx = (ruido(id,j,8)*2-1)*(rx-82);
      const [t,b] = margem(i,dx);
      const n = ruido(j,id,9);
      const py = t + 45 + (b-t-110)*ruido(j,id,72);
      const tam = 45 + 53*n;
      if (p && Math.abs(dx)<p.w/2+tam+18 && py>p.y-30 && py<p.y+p.h+tam*2.15) continue;
      if (p && Math.abs(py - cy - (livre ? 140 : 264)) < 160 && Math.abs(dx) > rx*.4) continue;
      if (p && Math.abs(dx)<168 && py>cy) continue;
      if (casc && Math.abs(dx-quedaX)<largura+65 && py>nascente-112) continue;
      if (entradaNorte && Math.abs(dx)<167 && py<cy) continue;
      if (!p && Math.abs(dx)<(tipo==='moinho'?500:252) && Math.abs(py-cy)<317) continue;
      if (!p && Math.abs(dx)<122 && py>=cy) continue;
      arvores.push({px:cx+dx,py,tam,tipo:n>.84 ? 3 : Math.floor(ruido(j,id,23)*3), pin:n<.6});
    }
    arvores.sort((a,b)=>a.py-b.py);
    for (const a of arvores) arvore(a.px,a.py,a.tam,a.tipo,a.pin);
    if (sede) {
      // Passeio central da sede e degraus com corrimão na beira do platô.
      const fim = Math.max(margem(i,0)[1]-78,p.y+p.h+138);
      r('#ac8650',cx-83,p.y+p.h-24,166,fim-p.y-p.h+24);
      for (let py=p.y+p.h-24;py<fim;py+=33) {
        r('#e3be7d',cx-76,py,152,30);
        r('#ffe2a0',cx-76,py,152,6);
        r('#bc935a',cx+(py%2?22:-23),py,5,30);
      }
      for (const d of [-1,1]) {
        luz(cx+d*105,fim-85);
        luz(cx+d*105,p.y+p.h+42);
      }
    } else if (livre) {
      mancha('#8fa94f',cx,cy+19,375,207);
      mancha('#edd192',cx,cy+5,326,161);
      for (let j=0;j<4;j++) {
        const px = cx + (j%2 ? 280 : -280);
        const py = cy + (j<2 ? -124 : 144);
        luz(px,py);
      }
    } else {
      marco(ctx,tipo,cx,cy+100,1.55);
      if (tipo === 'farol') meta.postes.push({x:cx,y:cy-350});
    }
    for (let j=0;j<6;j++) {
      const dx = (ruido(id,j,18)*2-1)*rx*.95;
      const base = margem(i,dx)[1]+z;
      if (casc && Math.abs(dx-quedaX)<280) continue;
      rocha(cx+dx,base+108+ruido(id,j)*136,24+ruido(j,id,20)*45);
    }
  }
  // Pequenos recifes com vegetação entre os conjuntos maiores.
  for (const i of ilhas) {
    if (i.col===0 || i.linha>1 || i.sul || i.norte) continue;
    const px=i.x-1825, py=i.y+(i.id%2 ? 1040 : -765);
    if (!visivel(vista,px,py,340,430)) continue;
    meta.reflexos = meta.reflexos.filter(r => Math.abs(r.x-px)>350 || Math.abs(r.y-py)>350);
    mancha('#1d8b95',px,py,312,138);
    mancha('#31a29d',px-32,py-4,245,87);
    for (const [dx,dy,a] of [[-218,12,45],[0,0,156],[116,35,62],[210,62,34],[-117,96,26]]) {
      rocha(px+dx,py+dy,a);
    }
    mancha('#639c4a',px-31,py-130,103,50);
    if (i.col%2 && !i.linha) {
      arvore(px-69,py-126,92,1,true);
      arvore(px+18,py-110,62,0,true);
    } else if (i.linha) arvore(px-29,py-101,83,i.col%2 ? 3 : 0,false);
    else luz(px-34,py-196);
  }
  for (const i of ilhas) ilha(i);

  // Pontes suspensas. A catenária é amostrada nas tábuas e nos cabos de apoio.
  function ponte({a,b,vertical}) {
    const ax = a.x + (vertical ? 0 : a.rx * .73);
    const ay = a.y + (vertical ? a.ry - 100 : a.livre ? 140 : 264);
    const bx = b.x - (vertical ? 0 : b.rx * .73);
    const by = b.y + (vertical ? -b.ry + 90 : b.livre ? 140 : 264);
    const dx = bx-ax, dy = by-ay;
    if (!visivel(vista,(ax+bx)/2,(ay+by)/2, Math.abs(dx)/2+200,Math.abs(dy)/2+540)) return;
    meta.reflexos = meta.reflexos.filter(r => {
      const t = entre(((r.x-ax)*dx + (r.y-ay)*dy) / (dx*dx+dy*dy), 0, 1);
      return Math.abs(r.x-ax-t*dx)>150 || Math.abs(r.y-ay-t*dy)>210;
    });
    const n = Math.max(1, Math.ceil(Math.hypot(dx,dy) / 33));
    const pontos = Array.from({length:n+1},(_,k) => {
      const t = k/n, curva = 4*t*(1-t);
      return {x:ax+dx*t, y:ay+dy*t+(vertical ? 0 : curva*80), cabo:148-91*curva};
    });
    const linha = (cor,espessura,offsetX,offsetY,cabo=0) => {
      ctx.beginPath();
      for(const p of pontos) ctx.lineTo(p.x+offsetX,p.y+offsetY-cabo*p.cabo);
      ctx.strokeStyle=cor;
      ctx.lineWidth=espessura;
      ctx.stroke();
    };
    ctx.save();
    ctx.lineJoin = 'round';
    linha('#092e4759',105,35,vertical ? 12 : 286);
    linha('#4a3331',126,0,13);
    linha('#8e5238',118,0,0);
    const vx = vertical ? 54 : 0, vy = vertical ? 0 : 52;
    for (const [k,p] of pontos.entries()) {
      r(k%3 ? '#d8914f' : '#edb86a',p.x-vx-12,p.y-vy-12,2*vx+27,2*vy+27);
    }
    for (const d of [-1,1]) {
      const ox = vx*d, oy = vy*d;
      pilares(ox,oy);
      cabos(ox,oy);
    }
    function pilares(ox,oy) {
      for (const [k,p] of pontos.entries()) {
        if (k && k!==n && k%5) continue;
        const largura = k && k!==n ? 10 : 28;
        r('#50322e',p.x+ox-largura/2,p.y+oy-p.cabo-8,largura,p.cabo+30);
        if (largura===28) luz(p.x+ox,p.y+oy-p.cabo-19);
      }
    }
    function cabos(ox,oy) {
      linha('#55342b',13,ox,oy,1);
      linha('#e8b469',6,ox,oy-6,1);
    }
    if (!vertical) {
      for (let k=2;k<n-1;k+=3) {
        const p=pontos[k];
        const ty=p.y-vy-p.cabo;
        pol(['#e9814c','#f3cf6f','#2f898a'][Math.floor(k/3)%3],[[p.x-18,ty],[p.x+18,ty],[p.x,ty+40]]);
      }
    }
    ctx.restore();
  }
  for (const p of pontes) ponte(p);
}

function barco(ctx, x, y, dir, tempo, cor) {
  ctx.save();
  ctx.translate(x, y + Math.sin(tempo/720+x/875)*5);
  ctx.scale(dir,1);
  const r=(c,x,y,w,h)=>{ctx.fillStyle=c;ctx.fillRect(x,y,w,h);};
  r('#11536a',-100,0,188,25);
  r('#78d9c4',-103,13,190,8);
  r('#523637',-80,-22,154,35);
  r('#603d2d',-96,-26,191,22);
  r('#ce7842',-97,-27,184,14);
  r('#ffdc87',-102,-32,202,9);
  r('#513b31',-6,-181,9,160);
  for (let i=0;i<12;i++) {
    const l=(i+1)*6;
    r(i%4===0 ? cor : '#ffe8b0',-l-10,-163+i*10,l,10);
    r('#e5c893',10,-145+i*9,l,9);
  }
  r(cor,-46,-186,48,18);
  r('#ffefbb',-126,2,42,6);
  r('#9bdaca',-168,12,49,4);
  ctx.restore();
}

export function animarArquipelago(ctx, cidade, vista, camadas, t, navegar) {
  for (const q of camadas.meta.quedas) {
    if (!visivel(vista,q.x,q.y,q.w,q.h+80)) continue;
    for (let j=0;j<9;j++) {
      const f = (t / (880 + (j%4)*112) + j*.371) % 1;
      ctx.fillStyle=j%2 ? '#fcffdfbc' : '#befbefaa';
      ctx.fillRect(q.x+q.w*(j+.35)/9,q.y+f*f*q.h*.84,8,10+f*q.h*.16);
    }
    for (let j=0;j<4;j++) {
      const f = (t/1220 + j*.25)%1;
      ctx.fillStyle = 'rgba(215,255,237,' + (1-f)*.92 + ')';
      ctx.fillRect(q.x+(j%2 ? 38 : -17)-f*32,q.y+q.h+39+f*48,q.w*.7+f*49,7);
    }
  }
  if (!navegar) return;
  if (bioma(cidade)) return animarInterior(ctx, cidade, vista, t, bioma(cidade));
  // Gaivotas sobre a água, sem interferir nas áreas de seleção das sedes.
  for (const rota of arquipelago(cidade).rotas) {
    if (!visivel(vista,rota.x,rota.y,1260,270)) continue;
    const fase = t/21300+rota.id*.87;
    const px=rota.x+Math.sin(fase)*1030;
    barco(ctx,px,rota.y,Math.cos(fase)>0?1:-1,t,rota.id ? '#d95a3b' : '#298a87');
    if (rota.id%3===0) continue;
    ctx.save();
    ctx.strokeStyle='#fff7da';
    ctx.lineWidth=8;
    for(let j=0;j<3;j++) {
      const x = rota.x + Math.cos(t/9580+rota.id)*880+94*j;
      const y = rota.y - 155 - (j===1?61:0) + Math.sin(t/1360+j)*14;
      const asa = 14+Math.sin(t/280+j)*11;
      ctx.beginPath();
      ctx.moveTo(x-33,y-asa); ctx.lineTo(x-13,y-asa); ctx.lineTo(x,y);
      ctx.lineTo(x+13,y-asa); ctx.lineTo(x+33,y-asa); ctx.stroke();
    }
    ctx.restore();
  }
}
