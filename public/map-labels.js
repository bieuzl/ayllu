// As coordenadas vêm do canvas. Os botões mantêm a tipografia em pixels de tela.
export function criarRotulosMapa(camada, visitar) {
  const botoes = new Map();
  let lugares = [], listaAnterior, geometriasAnteriores, ativoAnterior;
  let ultimaVista = '';

  function sincronizar(projetos, geometrias, ativo) {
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
        botao.append(document.createElement('span'));
        botao.addEventListener('click', () => visitar(p.id));
        botoes.set(p.id, botao);
        camada.append(botao);
      }
      const estado = p.precisamDeVoce ? 'Aguardando revisão' : p.trabalhandoQtd ? 'Em execução' : '';
      botao.firstElementChild.textContent = p.nome;
      botao.title = [p.nome, estado].filter(Boolean).join(' · ');
      botao.setAttribute('aria-label', 'Ir para ' + botao.title);
      if (p.id === ativo) botao.setAttribute('aria-current', 'true');
      else botao.removeAttribute('aria-current');
      botao.dataset.estado = p.precisamDeVoce ? 'revisao' : p.trabalhandoQtd ? 'trabalho' : '';
      const prioridade = p.id === ativo ? 3 : p.precisamDeVoce ? 2 : p.trabalhandoQtd ? 1 : 0;
      return [{ botao, predio, prioridade }];
    }).sort((a, b) => b.prioridade - a.prioridade);
    // Meça uma vez por atualização do projeto. A animação só muda a posição dos botões.
    for (const item of lugares) item.largura = item.botao.offsetWidth;
    ultimaVista = '';
  }

  function atualizar(projetos, geometrias, ativo, area, camera, panorama) {
    if (listaAnterior !== projetos || geometriasAnteriores !== geometrias || ativoAnterior !== ativo) {
      sincronizar(projetos, geometrias, ativo);
      listaAnterior = projetos;
      geometriasAnteriores = geometrias;
      ativoAnterior = ativo;
    }
    const { x, y, w, h } = area;
    const { x:cx, y:cy, z } = camera;
    const vista = [x, y, w, h, cx, cy, z, panorama].join(',');
    if (vista === ultimaVista) return;
    ultimaVista = vista;

    const altura = 28;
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
      const posicoes = panorama || z < .32 ? [meio, base + 5, topo - altura - 5] : [base + 5, topo - altura - 5, meio];
      const py = posicoes.map(p => Math.round(Math.max(y, Math.min(y + h - altura, p))))
        .find(p => ocupados.every(o => px + largura + 8 <= o.x || o.x + o.w + 8 <= px ||
          p + altura + 5 <= o.y || o.y + altura + 5 <= p));

      botao.hidden = py === undefined;
      if (botao.hidden) continue;
      ocupados.push({ x:px, y:py, w:largura });
      botao.style.transform = `translate(${Math.round(px)}px, ${py}px)`;
    }
  }

  return { atualizar };
}
