// Ordem física da planta, inclusive para o Tab. Cada porte tem um conjunto diferente.
export const siglas = {
  copa: 'Café', presidencia: 'Direção', prompt: 'Escopo', core: 'Dev', frontend: 'Design',
  lounge: 'Pausa', qa: 'QA', dados: 'Dados', entrega: 'Ops', devops: 'Infra'
};

export function salasDaPlanta(projeto, geometria, agentes) {
  const nomes = new Map(projeto.salas?.map(s => [s.id, s.nome]));
  const equipe = Object.values(agentes).filter(a => a.projetoId === projeto.id);
  return Object.values(geometria.salasMundo)
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map(r => {
      const nome = nomes.get(r.id) || siglas[r.id] || r.id;
      const presentes = equipe.filter(a => a.x >= r.x && a.x < r.x + r.w && a.y >= r.y && a.y < r.y + r.h);
      const ativos = presentes.filter(a => a.estado === 'trabalhando' || a.statusTipo === 'work').length;
      return { r, nome, sigla: siglas[r.id] || nome.slice(0, 3), total: presentes.length, ativos };
    });
}

// Uma única cópia reduzida do interior em cache. As regiões clicáveis seguem a planta.
function desenharPlanta(canvas, geom, interior) {
  const { x, y, w, h } = geom.predioBox;
  canvas.width = 768;
  canvas.height = Math.round(canvas.width * h / w);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(interior, x - geom.lote.x, y - geom.lote.y, w, h, 0, 0, canvas.width, canvas.height);
}

export function criarPlanta(card, focar, redimensionar) {
  if (!card) return { atualizar() {}, destruir() {}, destaque: () => undefined };
  const planta = card.querySelector('.mini-planta');
  const dica = card.querySelector('.mini-dica');
  const modos = card.querySelectorAll('[data-mini-modo]');
  const toggle = card.querySelector('#mini-toggle');
  const conteudo = card.querySelector('#mini-conteudo');
  if (!planta || !dica || !toggle || !conteudo) {
    return { atualizar() {}, destruir() {}, destaque: () => undefined };
  }
  const fundo = document.createElement('canvas');
  fundo.setAttribute('aria-hidden', 'true');
  let ultima = 0, anterior, alvo, imagem, equipe = 0;
  function expandir(aberto) {
    conteudo.hidden = !aberto;
    toggle.setAttribute('aria-expanded', String(aberto));
    toggle.setAttribute('aria-label', (aberto ? 'Recolher' : 'Expandir') + ' minimapa');
    mostrar();
    ultima = 0;
    redimensionar();
  }
  toggle.onclick = () => expandir(conteudo.hidden);
  for (const botao of modos) {
    botao.onclick = () => {
      card.dataset.modo = botao.dataset.miniModo;
      for (const b of modos) b.setAttribute('aria-pressed', String(botao === b));
      expandir(true);
    };
  }
  function mostrar(sala) {
    alvo = sala;
    const total = sala ? sala.total : equipe;
    dica.textContent = (sala ? sala.nome + ' · ' : '') + total + (total === 1 ? ' agente' : ' agentes')
      + (sala?.ativos ? ' · ' + sala.ativos + ' em atividade' : '');
    dica.title = dica.textContent;
  }
  function atualizar(projeto, geom, agentes, tempo, obterInterior) {
    if (!geom || conteudo.hidden || card.dataset.modo !== 'salas' || (ultima && tempo - ultima < 250 && anterior === geom)) return;
    ultima = tempo;
    const salas = salasDaPlanta(projeto, geom, agentes);
    const interior = obterInterior();
    if (imagem !== interior || anterior !== geom) {
      imagem = interior;
      desenharPlanta(fundo, geom, imagem);
    }
    if (anterior !== geom) {
      anterior = geom;
      planta.replaceChildren(fundo);
      planta.dataset.porte = geom.porte;
      mostrar();
    }
    const total = Object.values(agentes).filter(a => a.projetoId === projeto.id).length;
    if (equipe !== total) {
      equipe = total;
      if (!alvo) mostrar();
    }
    salas.forEach((s, i) => {
      let b = planta.children[i + 1];
      if (!b) {
        const box = geom.predioBox;
        b = document.createElement('button');
        b.type = 'button';
        b.style.left = (s.r.x - box.x) / box.w * 100 + '%';
        b.style.top = (s.r.y - box.y) / box.h * 100 + '%';
        b.style.width = s.r.w / box.w * 100 + '%';
        b.style.height = s.r.h / box.h * 100 + '%';
        b.textContent = s.sigla;
        b.append(document.createElement('span'));
        b.onfocus = b.onpointerenter = () => mostrar(b.sala);
        b.onblur = b.onpointerleave = () => mostrar();
        b.onclick = () => focar(b.sala.r);
        planta.append(b);
      }
      const old = b.sala;
      if (old && old.total === s.total && old.ativos === s.ativos && old.nome === s.nome) return;
      b.sala = s;
      if (alvo?.r === s.r) mostrar(s);
      b.setAttribute('aria-label', 'Ampliar ' + s.nome + '. Agentes presentes ' + s.total + ', trabalhando ' + s.ativos);
      b.classList.toggle('ativa', !!s.ativos);
      b.lastElementChild.textContent = s.total ? String(s.total) : '';
    });
  }
  return { atualizar, destruir() {}, destaque: () => alvo?.r };
}
