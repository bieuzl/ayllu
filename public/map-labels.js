// Preserve o final de nomes com o mesmo prefixo, inclusive sufixos com emoji.
// O CSS encurta só o início quando falta espaço e mantém o texto completo no DOM.
const grafemas = new Intl.Segmenter();
export function exibirNomeProjeto(el, nome) {
  if (el.textContent === nome) return;
  const partes = Array.from(grafemas.segment(nome));
  if (partes.length <= 7) {
    el.textContent = nome;
    return;
  }
  const corte = partes.at(-7).index;
  const inicio = document.createElement('span');
  inicio.textContent = nome.slice(0, corte);
  el.replaceChildren(inicio, nome.slice(corte));
}

// As coordenadas vêm do canvas. Os botões mantêm a tipografia em pixels de tela.
export function criarRotulosMapa(camada, visitar) {
  const botoes = new Map();
  let lugares = [], listaAnterior, geometriasAnteriores, ativoAnterior;
  let panoramaAnterior;
  const en = navigator.language.toLowerCase().startsWith('en');
  function atividade(p) {
    if (p.precisamDeVoce) return en ? 'Needs review' : 'Revisão pendente';
    if (p.trabalhandoQtd) return en ? `${p.trabalhandoQtd} working` : `${p.trabalhandoQtd} em execução`;
    if (p.filaTamanho) return en ? `${p.filaTamanho} queued` : `${p.filaTamanho} na fila`;
    if (p.dormindoQtd) return en ? `${p.dormindoQtd} resting` : `${p.dormindoQtd} em descanso`;
    const n = p.agentes?.length ?? 0;
    return `${n} ${en ? 'agent' : 'agente'}${n === 1 ? '' : 's'}`;
  }
  let ultimaVista = '';

  function sincronizar(projetos, geometrias, ativo, panorama) {
    for (const [id, botao] of botoes) {
      if (projetos.some(p => p.id === id)) continue;
      botao.remove();
      botoes.delete(id);
    }
    lugares = projetos.flatMap(p => {
      const predio = geometrias.get(p.lote)?.predioBox;
      if (!predio) return [];
      let botao = botoes.get(p.id);
      if (!botao) {
        botao = document.createElement('button');
        botao.type = 'button';
        botao.hidden = true;
        botao.dataset.projetoMapa = p.id;
        botao.append(document.createElement('span'), document.createElement('small'));
        botao.addEventListener('click', () => visitar(p.id));
        botoes.set(p.id, botao);
        camada.append(botao);
      }
      const estado = atividade(p);
      botao.lastElementChild.textContent = estado;
      botao.lastElementChild.hidden = !panorama;
      exibirNomeProjeto(botao.firstElementChild, p.nome);
      botao.title = [p.nome, estado].filter(Boolean).join(' · ');
      botao.setAttribute('aria-label', (en ? 'Go to ' : 'Ir para ') + botao.title);
      if (p.id === ativo) botao.setAttribute('aria-current', 'true');
      else botao.removeAttribute('aria-current');
      botao.dataset.estado = p.precisamDeVoce ? 'revisao' : p.trabalhandoQtd ? 'trabalho' : p.filaTamanho ? 'fila' : '';
      const prioridade = p.id === ativo ? 3 : p.precisamDeVoce ? 2 : p.trabalhandoQtd ? 1 : 0;
      return [{ botao, predio, prioridade }];
    }).sort((a, b) => b.prioridade - a.prioridade);
    // Meça uma vez por atualização do projeto. A animação só muda a posição dos botões.
    for (const item of lugares) item.largura = item.botao.offsetWidth;
    ultimaVista = '';
  }

  function atualizar(projetos, geometrias, ativo, area, camera, panorama) {
    if (listaAnterior !== projetos || geometriasAnteriores !== geometrias || ativoAnterior !== ativo || panoramaAnterior !== panorama) {
      camada.classList.toggle('panoramica', panorama);
      sincronizar(projetos, geometrias, ativo, panorama);
      panoramaAnterior = panorama;
      listaAnterior = projetos;
      geometriasAnteriores = geometrias;
      ativoAnterior = ativo;
    }
    const { x, y, w, h } = area;
    const { x:cx, y:cy, z } = camera;
    const vista = [x, y, w, h, cx, cy, z, panorama].join(',');
    if (vista === ultimaVista) return;
    ultimaVista = vista;

    const altura = panorama ? 45 : 28;
    const ocupados = [];
    for (const { botao, predio, largura } of lugares) {
      const esquerda = Math.max(x, cx + predio.x * z);
      const direita = Math.min(x + w, cx + (predio.x + predio.w) * z);
      const topo = Math.max(y, cy + predio.y * z);
      const base = Math.min(y + h, cy + (predio.y + predio.h) * z);
      if (direita - esquerda < 12 || base - topo < 15 || w < largura + 8) {
        botao.hidden = true;
        continue;
      }
      const centro = (esquerda + direita) / 2;
      const px = Math.max(x + 4, Math.min(x + w - largura - 4, centro - largura / 2));
      const meio = (topo + base - altura) / 2;
      const posicoes = [base + 5, topo - altura - 5, meio];
      const py = posicoes.map(p => Math.round(Math.max(y, Math.min(y + h - altura, p))))
        .find(p => ocupados.every(o => px + largura + 8 <= o.x || o.x + o.w + 8 <= px ||
          p + altura + 5 <= o.y || o.y + altura + 5 <= p));

      botao.hidden = py === undefined;
      if (botao.hidden) continue;
      ocupados.push({ x:px, y:py, w:largura });
      botao.style.transform = `translate(${Math.round(px)}px, ${py}px)`;
    }
  }

  return { atualizar, invalidar: () => { listaAnterior = undefined; } };
}
