export function criarPainelComunicacao({ $, esc, enviar, msgConfig, icone, retrato, localizar, rever }) {
  const botao = $('btn-comunicacao');
  const modal = $('modal-comunicacao');
  const estado = $('comunicacao-estado');
  const lista = $('comunicacao-lista');
  const leitura = $('comunicacao-leitura');
  const busca = $('comunicacao-busca');
  const filtro = $('comunicacao-agente');
  const filtroValor = $('comunicacao-filtro-valor');
  const opcoes = $('comunicacao-opcoes');
  const pendentes = $('comunicacao-pendentes');
  const semParecer = ({ raiz }) => raiz.estado === 'aguardando' || raiz.estado === 'indisponivel';
  const total = $('comunicacao-total');
  const estreita = window.matchMedia('(max-width: 720px)');
  const rotulos = {
    mensagem: msgConfig('Mensagem', 'Message'),
    consulta: msgConfig('Consulta', 'Consultation'),
    pergunta: msgConfig('Pergunta', 'Question'),
    resposta: msgConfig('Resposta', 'Reply'),
    parecer: msgConfig('Parecer', 'Feedback'),
    aguardando: msgConfig('Aguardando parecer', 'Awaiting reply'),
    respondida: msgConfig('Respondida', 'Answered'),
    indisponivel: msgConfig('Na caixa do agente', 'In the agent’s inbox'),
    todos: msgConfig('Todos os agentes', 'All agents')
  };
  const idioma = msgConfig('pt-BR', 'en');
  const dia = new Intl.DateTimeFormat(idioma, { dateStyle: 'long' });
  const diaCurto = new Intl.DateTimeFormat(idioma, { day: 'numeric', month: 'short' });
  const hora = new Intl.DateTimeFormat(idioma, { timeStyle: 'short' });
  const iconesEstado = { respondida: 'check', aguardando: 'clock', indisponivel: 'clock' };
  const rotuloBusca = msgConfig('Buscar conversas', 'Search conversations');
  busca.setAttribute('aria-label', rotuloBusca);
  busca.placeholder = rotuloBusca;
  $('comunicacao-fechar').setAttribute('aria-label', msgConfig('Fechar comunicação', 'Close team communication'));
  $('comunicacao-voltar').setAttribute('aria-label', msgConfig('Voltar às conversas', 'Back to conversations'));
  leitura.setAttribute('aria-label', msgConfig('Conversa selecionada', 'Selected conversation'));
  opcoes.setAttribute('aria-label', msgConfig('Filtrar por participante', 'Filter by participant'));

  let projeto;
  let agentes = new Map();
  let conversas = [];
  let participante = '';
  let selecionada = '';
  let ultimaConsulta = 0;
  let fixadas = new Set();
  const chaveFixadas = () => 'ayllu:conversas-fixadas:' + projeto.id;
  const alfinete = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m8 2 6 6M9 3 5 6l-2 .5 6.5 6.5.5-2 3-4M6.2 9.8 2 14"/></svg>';

  function lerFixadas() {
    if (!projeto) return new Set();
    try {
      const ids = JSON.parse(localStorage.getItem(chaveFixadas()) || '[]');
      return new Set(Array.isArray(ids) ? ids : []);
    } catch {
      return new Set();
    }
  }

  function mostrarEstado(texto) {
    estado.textContent = texto;
    estado.hidden = !texto;
  }

  function atualizar() {
    if (!modal.open || !projeto) return;
    if (!enviar({ t: 'listarComunicacao', projetoId: projeto.id, requestId: ++ultimaConsulta })) desconectar();
  }

  function carregarConversas(mensagens) {
    const porId = new Map(mensagens.map(m => [m.id, m]));
    const grupos = new Map();
    agentes = new Map();
    // O histórico vem da atividade mais recente para a mais antiga.
    for (const mensagem of mensagens) {
      let raiz = mensagem;
      while (porId.has(raiz.respostaA)) raiz = porId.get(raiz.respostaA);
      if (!grupos.has(raiz.id)) grupos.set(raiz.id, { raiz, respostas: [], atividade: mensagem.criadaEm });
      if (raiz !== mensagem) grupos.get(raiz.id).respostas.push(mensagem);
      agentes.set(mensagem.de, mensagem.remetente);
      agentes.set(mensagem.para, mensagem.destinatario);
    }
    return [...grupos.values()];
  }

  function avatar(id, nome) {
    const imagem = retrato(id, projeto.id);
    const iniciais = nome.trim().split(/\s+/).slice(0, 2).map(palavra => palavra[0]).join('');
    return imagem ? `<img class="equipe-retrato" src="${esc(imagem)}" alt="" width="28" height="28">`
      : `<span class="equipe-retrato" aria-hidden="true">${esc(iniciais)}</span>`;
  }

  function horario(criadaEm, diaReferencia, compacto = false) {
    const momento = new Date(criadaEm);
    const data = dia.format(momento);
    const horario = hora.format(momento);
    const completo = `${data}, ${horario}`;
    return `<time datetime="${momento.toISOString()}" title="${esc(completo)}">${esc(
      data === diaReferencia ? horario : compacto ? diaCurto.format(momento) : completo
    )}</time>`;
  }

  function renderizarItem({ raiz, atividade }) {
    const fixada = fixadas.has(raiz.id);
    const resumo = raiz.texto.replace(/\s+/g, ' ').trim();
    const situacao = rotulos[raiz.estado] || rotulos[raiz.tipo];
    const iconeStatus = iconesEstado[raiz.estado];
    return `<li><button class="equipe-item" type="button" data-conversa="${esc(raiz.id)}" aria-current="${raiz.id === selecionada}">
      ${avatar(raiz.de, raiz.remetente)}
      <span>
        <span class="equipe-item-titulo">${esc(resumo)}</span>
        <span class="equipe-item-rota">${esc(raiz.remetente)} → ${esc(raiz.destinatario)}</span>
        <span class="equipe-item-meta">
          <span class="equipe-item-estado" data-estado="${esc(raiz.estado)}">${iconeStatus ? icone(iconeStatus, 11) : ''} ${esc(situacao)}</span>
          ${fixada ? `<span class="equipe-fixada" role="img" aria-label="${msgConfig('Fixada', 'Pinned')}">${alfinete}</span>` : ''}
          ${horario(atividade, dia.format(Date.now()), true)}
        </span>
      </span>
    </button></li>`;
  }

  function participanteMapa(id, nome) {
    const dica = esc(msgConfig(`Localizar ${nome} no mapa`, `Locate ${nome} on the map`));
    return `<button type="button" data-localizar="${esc(id)}" title="${dica}" aria-label="${dica}">
      ${avatar(id, nome)} ${esc(nome)} ${icone('map', 13)}</button>`;
  }

  function renderizarLeitura(conversa) {
    if (!conversa) {
      leitura.innerHTML = `<p class="equipe-vazio">${msgConfig('Nenhuma conversa para exibir.', 'No conversation to display.')}</p>`;
      return;
    }
    const { raiz, respostas } = conversa;
    const diaRaiz = dia.format(raiz.criadaEm);
    const pergunta = raiz.texto.trim();
    const cabeNoTitulo = pergunta.length <= 128 && !/[\r\n]/.test(pergunta);
    const assunto = cabeNoTitulo ? pergunta : rotulos[raiz.tipo === 'consulta' ? 'pergunta' : raiz.tipo];
    const iconeStatus = iconesEstado[raiz.estado];
    const status = iconeStatus ? `<span class="equipe-situacao" data-estado="${esc(raiz.estado)}">
      ${icone(iconeStatus, 13)} ${esc(rotulos[raiz.estado])}</span>` : '';
    const notas = respostas.slice().reverse().map(mensagem => {
      const tipo = raiz.tipo === 'consulta' ? 'parecer' : 'resposta';
      return `<li>${avatar(mensagem.de, mensagem.remetente)}
        <div class="equipe-nota">
          <div class="equipe-nota-topo">
            <strong>${esc(mensagem.remetente)} <span class="equipe-nota-tipo">${esc(rotulos[tipo])}</span></strong>
            ${horario(mensagem.criadaEm, diaRaiz)}</div>
          <p>${esc(mensagem.texto)}</p>
        </div>
      </li>`;
    }).join('');
    const fixada = fixadas.has(raiz.id);
    const acao = fixada ? msgConfig('Desafixar conversa', 'Unpin conversation') : msgConfig('Fixar conversa', 'Pin conversation');
    leitura.innerHTML = `<div class="equipe-leitura-interna">
      <header class="equipe-topo-conversa">
        <div class="equipe-participantes">
          <div id="comunicacao-rota" class="equipe-rota">
            ${participanteMapa(raiz.de, raiz.remetente)}
            <span class="equipe-direcao">→</span>
            ${participanteMapa(raiz.para, raiz.destinatario)}
          </div>
          <button type="button" class="equipe-fixar" aria-label="${acao}" title="${acao}" data-fixada="${fixada}">${alfinete}</button>
        </div>
        <div class="equipe-topo-meta">
          <span class="equipe-tipo">${icone(raiz.tipo === 'consulta' ? 'help' : 'messages', 14)} ${esc(rotulos[raiz.tipo])}</span>
          ${status}
          ${horario(raiz.criadaEm)}
        </div>
        <h3 id="comunicacao-assunto" tabindex="-1">${esc(assunto)}</h3>
        ${cabeNoTitulo ? '' : `<p class="equipe-texto-raiz">${esc(raiz.texto)}</p>`}
      </header>
      ${respostas.length ? `<ol class="equipe-trocas" aria-label="${msgConfig('Respostas', 'Replies')}">${notas}</ol>` : ''}
      ${raiz.tipo === 'consulta' && raiz.estado === 'respondida' ? `<button type="button" class="equipe-rever" data-rever>
        ${icone('map', 14)} ${msgConfig('Rever encontro no mapa', 'Replay meeting on map')}</button>` : ''}
    </div>`;
  }

  function normalizar(texto) {
    return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase(idioma);
  }

  function renderizar() {
    const termo = normalizar(busca.value.trim());
    const resultados = conversas.filter(({ raiz, respostas }) => {
      if (participante && raiz.de !== participante && raiz.para !== participante) return false;
      if (!termo) return true;
      const texto = [raiz.remetente, raiz.destinatario, raiz.texto, ...respostas.map(r => r.texto)].join(' ');
      return normalizar(texto).includes(termo);
    });
    // A ordenação estável mantém a atividade mais recente dentro de cada grupo.
    resultados.sort((a, b) => Number(fixadas.has(b.raiz.id)) - Number(fixadas.has(a.raiz.id)));
    const abertas = resultados.filter(semParecer);
    const soPendentes = pendentes.getAttribute('aria-pressed') === 'true';
    const filtradas = soPendentes ? abertas : resultados;
    pendentes.innerHTML = `${icone('clock', 13)} ${msgConfig('Sem resposta', 'Awaiting reply')} <strong>${abertas.length}</strong>`;
    const atual = filtradas.find(({ raiz }) => raiz.id === selecionada) || filtradas[0];
    const mudou = selecionada !== atual?.raiz.id;
    const idFocado = document.activeElement?.dataset.conversa;
    selecionada = atual?.raiz.id || '';
    const textoVazio = soPendentes ? msgConfig('Nenhuma consulta pendente.', 'No pending consultations.') : conversas.length ? msgConfig('Nenhuma conversa encontrada.', 'No matching conversations.')
      : msgConfig('As conversas do projeto aparecem aqui.', 'Project conversations appear here.');
    lista.innerHTML = filtradas.length ? filtradas.map(renderizarItem).join('')
      : `<li class="equipe-sem-resultados">${textoVazio}</li>`;
    if (idFocado) [...lista.querySelectorAll('[data-conversa]')].find(item => item.dataset.conversa === idFocado)?.focus();
    total.textContent = filtradas.length === 1 ? msgConfig('1 conversa', '1 conversation')
      : msgConfig(`${filtradas.length} conversas`, `${filtradas.length} conversations`);
    renderizarLeitura(atual);
    if (mudou) leitura.scrollTop = 0;
  }

  function atualizarFiltro() {
    filtroValor.textContent = agentes.get(participante) || rotulos.todos;
    filtro.title = filtroValor.textContent;
    filtro.dataset.filtrado = String(Boolean(participante));
  }

  function abrirFiltro(aberto, devolverFoco = false) {
    filtro.setAttribute('aria-expanded', String(aberto));
    opcoes.hidden = !aberto;
    if (!aberto) {
      if (devolverFoco) filtro.focus();
      return;
    }
    const participantes = [...agentes].sort((a, b) => a[1].localeCompare(b[1], idioma));
    opcoes.innerHTML = [['', rotulos.todos], ...participantes].map(([id, nome]) => `<button type="button"
      data-participante="${esc(id)}" aria-pressed="${id === participante}">
      ${id ? avatar(id, nome) : icone('users', 15)}<span>${esc(nome)}</span>
      ${id === participante ? icone('check', 13) : ''}</button>`).join('');
    opcoes.querySelector('[aria-pressed="true"]')?.focus();
  }

  function sincronizar(p) {
    botao.disabled = !p;
    const mudou = projeto?.id !== p?.id;
    projeto = p && { id: p.id, nome: p.nome || p.id };
    $('comunicacao-projeto').textContent = projeto?.nome || '';
    if (!mudou) return;
    fixadas = lerFixadas();
    agentes = new Map();
    conversas = [];
    selecionada = '';
    participante = '';
    busca.value = '';
    pendentes.setAttribute('aria-pressed', 'false');
    modal.dataset.tela = 'lista';
    abrirFiltro(false);
    atualizarFiltro();
    renderizar();
    if (!projeto && modal.open) modal.close();
    if (modal.open) {
      mostrarEstado(msgConfig('Carregando conversas…', 'Loading conversations…'));
      atualizar();
    }
  }

  function desconectar() {
    if (modal.open) mostrarEstado(msgConfig('Conexão interrompida. Reconectando…', 'Connection interrupted. Reconnecting…'));
  }

  botao.onclick = () => {
    if (!projeto || modal.open) return;
    modal.dataset.tela = 'lista';
    modal.showModal();
    if (!conversas.length) mostrarEstado(msgConfig('Carregando conversas…', 'Loading conversations…'));
    atualizar();
  };
  $('comunicacao-fechar').onclick = () => modal.close();
  $('comunicacao-voltar').onclick = () => {
    modal.dataset.tela = 'lista';
    lista.querySelector('[aria-current="true"]')?.focus();
  };
  modal.addEventListener('close', () => abrirFiltro(false));
  modal.addEventListener('cancel', e => {
    if (opcoes.hidden) return;
    e.preventDefault();
    abrirFiltro(false, true);
  });
  modal.addEventListener('click', e => {
    if (!e.target.closest('.equipe-seletor') && !opcoes.hidden) abrirFiltro(false);
  });
  filtro.onclick = () => abrirFiltro(opcoes.hidden);
  opcoes.addEventListener('focusout', e => {
    if (e.relatedTarget && !filtro.parentElement.contains(e.relatedTarget)) abrirFiltro(false);
  });
  opcoes.onclick = e => {
    const opcao = e.target.closest('[data-participante]');
    if (!opcao) return;
    participante = opcao.dataset.participante;
    abrirFiltro(false, true);
    atualizarFiltro();
    lista.scrollTop = 0;
    renderizar();
  };
  opcoes.onkeydown = e => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const itens = [...opcoes.querySelectorAll('button')];
    const direcao = e.key === 'ArrowDown' ? 1 : -1;
    itens[(itens.indexOf(document.activeElement) + direcao + itens.length) % itens.length]?.focus();
  };
  leitura.onclick = e => {
    if (e.target.closest('.equipe-fixar') && projeto && selecionada) {
      if (fixadas.has(selecionada)) fixadas.delete(selecionada);
      else fixadas.add(selecionada);
      try {
        localStorage.setItem(chaveFixadas(), JSON.stringify([...fixadas]));
      } catch {
        mostrarEstado(msgConfig('Não foi possível salvar as conversas fixadas neste dispositivo.', 'Could not save pinned conversations on this device.'));
      }
      renderizar();
      lista.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
      leitura.querySelector('.equipe-fixar')?.focus({ preventScroll: true });
      return;
    }
    if (e.target.closest('[data-rever]') && projeto) {
      const conversa = conversas.find(c => c.raiz.id === selecionada);
      if (conversa && rever(conversa.raiz, projeto.id)) modal.close();
      else mostrarEstado(msgConfig('Um dos agentes está em descanso ou fora do mapa.', 'One agent is resting or off the map.'));
      return;
    }
    const alvo = e.target.closest('[data-localizar]');
    if (!alvo || !projeto) return;
    if (localizar(alvo.dataset.localizar, projeto.id)) modal.close();
    else mostrarEstado(msgConfig('Este agente já não está no mapa.', 'This agent is no longer on the map.'));
  };
  pendentes.onclick = () => {
    pendentes.setAttribute('aria-pressed', String(pendentes.getAttribute('aria-pressed') !== 'true'));
    lista.scrollTop = 0;
    renderizar();
  };
  busca.oninput = () => {
    lista.scrollTop = 0;
    renderizar();
  };
  lista.onkeydown = e => {
    if (!['ArrowUp', 'ArrowDown'].includes(e.key) || e.altKey || e.metaKey || e.ctrlKey) return;
    const itens = [...lista.querySelectorAll('[data-conversa]')];
    const indice = itens.indexOf(document.activeElement);
    if (indice < 0) return;
    e.preventDefault();
    const proximo = itens[indice + (e.key === 'ArrowDown' ? 1 : -1)];
    if (!proximo) return;
    proximo.focus();
    if (!estreita.matches) proximo.click();
  };
  lista.onclick = e => {
    const item = e.target.closest('[data-conversa]');
    if (!item) return;
    selecionada = item.dataset.conversa;
    renderizar();
    leitura.scrollTop = 0;
    modal.dataset.tela = 'conversa';
    if (estreita.matches) $('comunicacao-assunto')?.focus();
  };

  return {
    sincronizar, desconectar, reconectar: atualizar,
    receber(m) {
      if (!modal.open || m.projetoId !== projeto?.id) return;
      if (m.t === 'comunicacaoAlterada') return atualizar();
      if (m.requestId !== ultimaConsulta) return;
      if (!m.ok) return mostrarEstado(m.erro);
      conversas = carregarConversas(m.mensagens);
      if (!agentes.has(participante)) participante = '';
      mostrarEstado('');
      atualizarFiltro();
      renderizar();
    }
  };
}
