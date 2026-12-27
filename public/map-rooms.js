// Ordem física da planta, inclusive para o Tab. Cada porte tem um conjunto diferente.
const siglas = {
  copa: 'Café', presidencia: 'Dir', prompt: 'Esc', core: 'Dev', frontend: 'UI',
  lounge: 'Zzz', qa: 'QA', dados: 'BD', entrega: 'Ops', devops: 'Infra'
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

export function criarPlanta(card, focar) {
  const planta = card.querySelector('.mini-planta');
  const dica = card.querySelector('.mini-dica');
  const modos = card.querySelectorAll('[data-mini-modo]');
  let ultima = 0, anterior, alvo;
  for (const botao of modos) {
    botao.onclick = () => {
      card.dataset.modo = botao.dataset.miniModo;
      for (const b of modos) b.setAttribute('aria-pressed', String(botao === b));
      alvo = undefined;
      ultima = 0;
    };
  }
  function mostrar(sala) {
    alvo = sala;
    dica.textContent = sala
      ? sala.nome + ' · ' + sala.total + (sala.total === 1 ? ' agente' : ' agentes')
      : 'Escolha uma sala para ampliar';
  }
  function atualizar(projeto, geom, agentes, tempo) {
    if (!geom || card.dataset.modo !== 'salas') return;
    if (anterior !== geom) {
      anterior = geom;
      mostrar();
      planta.replaceChildren();
      ultima = 0;
    }
    if (ultima && tempo - ultima < 250) return;
    ultima = tempo;
    const salas = salasDaPlanta(projeto, geom, agentes);
    if (!planta.children.length) planta.style.gridTemplateColumns = 'repeat(' + (salas.length / 2) + ', 1fr)';
    salas.forEach((s, i) => {
      let b = planta.children[i];
      if (!b) {
        b = document.createElement('button');
        b.type = 'button';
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
      b.classList.toggle('ocupada', !!s.total);
      b.classList.toggle('ativa', !!s.ativos);
      b.lastElementChild.textContent = s.total > 5 ? String(s.total) : '•'.repeat(s.total);
    });
  }
  return { atualizar, destaque: () => alvo?.r };
}
