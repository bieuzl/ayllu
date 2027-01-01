// Uma consulta por projeto. Filtros, seleção e rolagem pertencem à janela atual.
const limpar = valor => String(valor ?? '').replace(/[\u202a-\u202e\u2066-\u2069]/g, '�');
const normalizar = valor => limpar(valor).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
function el(tag, classe, texto) {
  const node = document.createElement(tag);
  if (classe) node.className = classe;
  if (texto != null) node.textContent = limpar(texto);
  return node;
}

export function criarAuditoria({ enviar, projeto, ingles, icone, retrato }) {
  const modal = el('dialog');
  modal.id = 'auditoria-agentes';
  modal.setAttribute('aria-labelledby', 'auditoria-titulo');
  document.body.append(modal);
  const t = (pt, en) => ingles() ? en : pt;
  const $ = id => modal.querySelector('#auditoria-' + id);
  const estreita = matchMedia('(max-width: 720px)');
  const simbolo = (nome, tamanho = 15) => {
    const span = el('span', 'aud-icone');
    span.innerHTML = icone(nome, tamanho);
    return span;
  };
  let projetoId, pedido, timer, novaConsulta, relogio;
  let execucoes = [], selecionada, detalheAtual, erro, carregando, agentes;
  let dia, hora, horario, numero, estados, acoes, tipos, motivos;
  const avatares = new Map();

  function montar() {
    const idioma = t('pt-BR', 'en-US');
    dia = new Intl.DateTimeFormat(idioma, { dateStyle: 'medium' });
    hora = new Intl.DateTimeFormat(idioma, { timeStyle: 'short', hourCycle: 'h23' });
    horario = new Intl.DateTimeFormat(idioma, { timeStyle: 'medium', hourCycle: 'h23' });
    numero = new Intl.NumberFormat(idioma);
    estados = {
      executando: t('Em execução', 'Running'), ok: t('Concluída', 'Completed'),
      erro: t('Erro', 'Error'), cancelado: t('Cancelada', 'Cancelled'), interrompido: t('Interrompida', 'Interrupted')
    };
    acoes = {
      solicitada: t('Aprovação solicitada', 'Approval requested'), aprovada: t('Aprovada', 'Approved'),
      automatica: t('Permissão automática', 'Automatic approval'), negada: t('Negada', 'Denied'),
      expirada: t('Expirada', 'Expired'), revogada: t('Revogada', 'Revoked'),
      executada: t('Executada', 'Executed'), falhou: t('Falhou', 'Failed'), cancelada: t('Cancelada', 'Cancelled')
    };
    tipos = { tarefa: t('Tarefa', 'Task'), conversa: t('Conversa', 'Conversation'), parecer: t('Parecer', 'Review') };
    motivos = {
      delegacao: t('Delegação', 'Delegation'), consulta: t('Consulta', 'Consultation'),
      limite: t('Limite atingido', 'Limit reached'), revisao: t('Revisão', 'Review'),
      retorno: t('Retorno', 'Return'), refinamento: t('Refinamento', 'Refinement'),
      transferencia: t('Transferência', 'Transfer')
    };
    // Este molde contém apenas textos e ícones da aplicação. Dados do histórico entram via textContent.
    modal.innerHTML = `
      <header class="aud-topo">
        <button id="auditoria-voltar" type="button" aria-label="${t('Voltar às execuções','Back to runs')}">${icone('arrowLeft', 17)}</button>
        <span class="aud-marca">${icone('shield', 22)}</span>
        <div class="aud-identidade">
          <h2 id="auditoria-titulo">${t('Auditoria dos agentes', 'Agent audit')}</h2>
          <p id="auditoria-projeto"></p>
        </div>
        <button id="auditoria-atualizar" type="button" title="${t('Atualizar', 'Refresh')}" aria-label="${t('Atualizar', 'Refresh')}">${icone('refresh', 16)}</button>
        <button id="auditoria-fechar" type="button" aria-label="${t('Fechar auditoria','Close audit')}">${icone('close', 19)}</button>
      </header>
      <div class="aud-filtros">
        <label>${icone('search', 15)}<input autofocus type="text" role="searchbox" id="auditoria-busca" autocomplete="off" aria-label="${t('Buscar nas execuções','Search runs')}" placeholder="${t('Agente, origem, ferramenta ou arquivo','Agent, source, tool or file')}"></label>
        <select id="auditoria-agente" aria-label="${t('Agente','Agent')}"></select>
        <select id="auditoria-estado" aria-label="${t('Estado da execução','Run status')}"></select>
        <select id="auditoria-mcp" aria-label="${t('Evento MCP','MCP event')}"></select>
        <button id="auditoria-limpar" type="button">${t('Limpar', 'Clear')}</button>
      </div>
      <p id="auditoria-aviso" role="status" hidden></p>
      <div class="aud-corpo">
        <section class="aud-indice">
          <header><h3>${t('Execuções', 'Runs')}</h3><span id="auditoria-total" role="status"></span></header>
          <div id="auditoria-lista"></div>
        </section>
        <section id="auditoria-detalhe" tabindex="0" aria-label="${t('Detalhes da execução', 'Run details')}"></section>
        <div id="auditoria-vazio" hidden></div>
      </div>`;
    const opcoes = (id, titulo, rotulos) => {
      $(id).add(new Option(titulo, ''));
      for (const [valor, texto] of Object.entries(rotulos)) $(id).add(new Option(texto, valor));
    };
    opcoes('estado', t('Todos os estados', 'All statuses'), estados);
    opcoes('mcp', t('Eventos MCP', 'MCP events'), { todos: t('Com eventos MCP', 'With MCP events'), ...acoes });
    $('fechar').onclick = () => modal.close();
    $('atualizar').onclick = consultar;
    $('voltar').onclick = voltar;
    $('limpar').onclick = () => {
      for (const campo of campos()) campo.value = '';
      filtrar();
      $('busca').focus();
    };
    for (const campo of campos()) campo.oninput = filtrar;
    $('lista').onkeydown = evento => {
      if (!['ArrowUp', 'ArrowDown'].includes(evento.key)) return;
      const botoes = [...$('lista').querySelectorAll('button')];
      const i = botoes.indexOf(evento.target);
      if (i < 0) return;
      evento.preventDefault();
      const proximo = botoes[i + (evento.key === 'ArrowUp' ? -1 : 1)];
      proximo?.focus();
      if (!estreita.matches) proximo?.click();
    };
    $('lista').onclick = evento => {
      const botao = evento.target.closest('[data-execucao]');
      if (!botao) return;
      selecionada = botao.dataset.execucao;
      $('lista').querySelector('[aria-current]')?.removeAttribute('aria-current');
      botao.setAttribute('aria-current', 'true');
      detalhar(execucoes.find(e => e.execucaoId === selecionada));
      if (estreita.matches) {
        modal.classList.add('aud-lendo');
        $('detalhe').focus();
      }
    };
  }

  const campos = () => [$('busca'), $('agente'), $('estado'), $('mcp')];
  function voltar() {
    modal.classList.remove('aud-lendo');
    $('lista').querySelector('[aria-current]')?.focus();
  }

  function avatar(e) {
    if (!avatares.has(e.agenteId)) avatares.set(e.agenteId, retrato?.(e.agenteId, projetoId));
    const src = avatares.get(e.agenteId);
    if (!src) return el('span', 'aud-avatar', e.agente.trim().split(/\s+/).slice(0, 2).map(s => s[0]).join(''));
    const foto = el('img', 'aud-avatar');
    foto.alt = '';
    foto.src = src;
    return foto;
  }

  function estado(e) {
    const linha = el('span', 'aud-estado');
    linha.dataset.estado = e.estado;
    const nomes = { executando: 'clock', ok: 'checkCircle', cancelado: 'stop', interrompido: 'alert', erro: 'alert' };
    linha.append(simbolo(nomes[e.estado], 14), estados[e.estado]);
    return linha;
  }

  function tokens(e, curto) {
    if (e.tokens == null) return curto ? '—' : t('Indisponível', 'Unavailable');
    const valor = numero.format(e.tokens);
    if (curto) return (e.estimado ? '≈ ' : '') + valor + ' tok';
    return valor + (e.estimado ? t(' (estimativa)', ' (estimate)') : '');
  }

  function duracao(e) {
    if (e.fim == null && e.estado !== 'executando') return '—';
    const s = Math.max(0, Math.floor(((e.fim ?? Date.now()) - e.inicio) / 1000));
    return s ? [s >= 3600 && Math.floor(s / 3600) + ' h', s >= 60 && Math.floor(s / 60) % 60 + ' min', s % 60 + ' s'].filter(Boolean).join(' ') : '< 1 s';
  }

  function passagem(e) {
    if (!e.origem && !e.motivo) return null;
    const titulo = t('Passagem de bastão', 'Handoff');
    return {
      titulo, motivo: motivos[e.motivo] || titulo,
      origem: e.origem || t('Origem desconhecida', 'Unknown source')
    };
  }

  function detalhar(e) {
    const chave = JSON.stringify(e);
    if (detalheAtual === chave) return;
    detalheAtual = chave;
    const painel = $('detalhe');
    const topo = painel.dataset.execucaoId === e.execucaoId ? painel.scrollTop : 0;
    painel.dataset.execucaoId = e.execucaoId;
    const identidade = el('header', 'aud-perfil');
    const nome = el('div');
    nome.append(el('h3', '', e.agente), el('p', '', [tipos[e.tipo], e.motor].filter(Boolean).join(' · ')));
    identidade.append(avatar(e), nome, estado(e));

    const dados = el('dl', 'aud-resumo');
    for (const [rotulo, valor] of [[t('Início', 'Started'), dia.format(e.inicio) + ' · ' + horario.format(e.inicio)],
      [t('Duração', 'Duration'), duracao(e)], ['Tokens', tokens(e)]]) {
      const campo = el('div');
      campo.append(el('dt', '', rotulo), el('dd', '', valor));
      dados.append(campo);
    }
    const eventos = el('section', 'aud-secao');
    eventos.id = 'auditoria-eventos';
    const titulo = el('h4');
    titulo.append(simbolo('plug', 16), t('Ferramentas MCP', 'MCP tools'));
    eventos.append(titulo);
    if (e.eventosOmitidos > 0) eventos.append(el('p', 'aud-nota', t('Eventos anteriores omitidos', 'Earlier events omitted') + ' · ' + numero.format(e.eventosOmitidos)));
    if (!e.eventos.length) eventos.append(el('p', 'aud-nota', t('Nenhum evento MCP registrado.', 'No MCP events recorded.')));
    let grupo, chaveAnterior;
    for (const evento of e.eventos) {
      const { ferramenta, servidor, acao, instante } = evento;
      const chaveGrupo = JSON.stringify([ferramenta, servidor]);
      if (chaveGrupo !== chaveAnterior) {
        const nome = el('div', 'aud-ferramenta');
        nome.append(el('code', '', ferramenta), el('span', '', servidor));
        grupo = el('ol', 'aud-tempos');
        eventos.append(nome, grupo);
        chaveAnterior = chaveGrupo;
      }
      const linha = el('li');
      linha.dataset.acao = acao;
      const tempo = el('time', '', horario.format(instante));
      tempo.title = dia.format(instante);
      linha.append(tempo, el('span', '', acoes[acao]));
      grupo.append(linha);
    }

    const arquivos = el('section', 'aud-secao');
    arquivos.id = 'auditoria-arquivos';
    const resumo = el('h4');
    resumo.append(simbolo('folder', 16), t('Arquivos observados', 'Observed files'));
    if (e.arquivos.length) resumo.append(el('span', '', e.arquivos.length));
    arquivos.append(resumo);
    const nota = texto => arquivos.append(el('p', 'aud-nota', texto));
    if (e.simultanea) nota(t('Houve execuções simultâneas. As alterações podem ter outras origens.', 'Runs overlapped. Changes may have other sources.'));
    if (e.cobertura === 'pendente') nota(t('A comparação será feita ao final da execução.', 'Files will be compared when the run ends.'));
    if (e.cobertura === 'indisponivel') nota(e.tipo === 'tarefa'
      ? t('Comparação Git indisponível nesta execução.', 'Git comparison unavailable for this run.')
      : t('O Ayllu compara arquivos apenas em tarefas.', 'Only tasks track file changes.'));
    if (e.cobertura === 'parcial') nota(t('A comparação é parcial. Algumas mudanças podem não aparecer.', 'Partial comparison. Some changes may be missing.'));
    if (e.cobertura === 'completa' && !e.arquivos.length) nota(t('Nenhuma mudança observada.', 'No changes observed.'));
    const alteracoes = { novo: t('Novo', 'Added'), alterado: t('Alterado', 'Modified'), removido: t('Removido', 'Deleted') };
    for (const arquivo of e.arquivos) {
      const linha = el('div', 'aud-arquivo');
      linha.dataset.estado = arquivo.estado;
      linha.append(el('code', '', arquivo.caminho), el('span', '', alteracoes[arquivo.estado]));
      arquivos.append(linha);
    }
    painel.replaceChildren(identidade, dados);
    const rota = passagem(e);
    if (rota) {
      const secao = el('section', 'aud-secao');
      secao.id = 'auditoria-passagem';
      const titulo = el('h4');
      titulo.append(simbolo('workflow', 16), rota.titulo);
      if (e.motivo) titulo.append(el('span', '', rota.motivo));
      const percurso = el('p', 'aud-percurso');
      const seta = el('span', '', '→');
      seta.setAttribute('aria-label', t('para', 'to'));
      percurso.append(el('span', '', rota.origem), seta, el('span', '', e.agente));
      secao.append(titulo, percurso);
      painel.append(secao);
    }
    painel.append(eventos, arquivos, el('p', 'aud-id', t('Execução ', 'Run ') + e.execucaoId));
    painel.scrollTop = topo;
  }

  function filtrar() {
    $('lista').scrollTop = 0;
    renderizar();
    $('lista').querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }

  function renderizar() {
    const opcoes = new Map();
    for (const e of execucoes) if (!opcoes.has(e.agenteId)) opcoes.set(e.agenteId, e.agente);
    const assinatura = JSON.stringify([...opcoes]);
    if (assinatura !== agentes) {
      agentes = assinatura;
      const selecionado = $('agente').value;
      const nomes = [...opcoes].sort((a, b) => a[1].localeCompare(b[1]));
      $('agente').replaceChildren(new Option(t('Todos os agentes', 'All agents'), ''),
        ...nomes.map(([id, nome]) => new Option(limpar(nome), id)));
      if (opcoes.has(selecionado)) $('agente').value = selecionado;
    }
    const [busca, agente, situacao, mcp] = campos().map(c => c.value);
    const termo = normalizar(busca.trim());
    const lista = execucoes.filter(e => {
      if (agente && e.agenteId !== agente || situacao && e.estado !== situacao) return false;
      if (mcp && !e.eventos.some(ev => mcp === 'todos' || ev.acao === mcp)) return false;
      if (!termo) return true;
      const rota = passagem(e);
      return [e.agente, e.motor, e.execucaoId, tipos[e.tipo], rota?.titulo, rota?.origem, rota?.motivo, ...e.arquivos.map(a => a.caminho),
        ...e.eventos.flatMap(ev => [ev.servidor, ev.ferramenta])].some(v => normalizar(v).includes(termo));
    });
    $('limpar').disabled = !campos().some(c => c.value);
    const total = execucoes.length === 100 ? t('100 últimas', 'Last 100') : String(execucoes.length);
    $('total').textContent = lista.length === execucoes.length ? total : lista.length + ' / ' + total;
    const aviso = $('aviso');
    aviso.textContent = erro || '';
    aviso.hidden = !erro || !execucoes.length;
    $('atualizar').setAttribute('aria-busy', String(carregando));
    const vazio = $('vazio');
    vazio.hidden = !!lista.length;
    if (!lista.length) {
      modal.classList.remove('aud-lendo');
      let titulo = t('Nenhuma execução registrada', 'No recorded runs');
      let dica = t('As próximas tarefas, conversas e pareceres deste projeto aparecerão aqui.', 'New tasks, conversations and reviews in this project will appear here.');
      if (execucoes.length) {
        titulo = t('Nenhuma execução encontrada', 'No matching runs');
        dica = t('Ajuste os filtros ou limpe a busca.', 'Adjust the filters or clear the search.');
      } else if (!projetoId) {
        titulo = t('Escolha um projeto', 'Select a project');
        dica = t('Abra um projeto para consultar a auditoria.', 'Open a project to see its audit history.');
      } else if (erro || carregando) {
        titulo = erro ? t('Histórico indisponível', 'History unavailable') : t('Buscando execuções…', 'Loading runs…');
        dica = erro || '';
      }
      vazio.replaceChildren(simbolo(erro ? 'alert' : 'archive', 25), el('h3', '', titulo), el('p', '', dica));
      $('lista').replaceChildren();
      $('detalhe').replaceChildren();
      detalheAtual = null;
      return;
    }
    const e = lista.find(r => r.execucaoId === selecionada) || lista[0];
    selecionada = e.execucaoId;
    const foco = document.activeElement?.dataset.execucao;
    const fragmento = document.createDocumentFragment();
    let anterior, restaurarFoco;
    for (const item of lista) {
      const data = dia.format(item.inicio);
      if (anterior !== data) {
        fragmento.append(el('h4', 'aud-dia', data));
        anterior = data;
      }
      const botao = el('button', 'aud-execucao');
      botao.type = 'button';
      botao.dataset.execucao = item.execucaoId;
      if (item.execucaoId === selecionada) botao.setAttribute('aria-current', 'true');
      if (item.execucaoId === foco) restaurarFoco = botao;
      const nome = el('strong', '', item.agente);
      nome.title = limpar(item.agente);
      botao.append(avatar(item), nome, el('time', '', hora.format(item.inicio)), estado(item), el('span', 'aud-consumo', tokens(item, true)));
      const rota = passagem(item);
      if (rota) {
        const origem = el('span', 'aud-origem');
        origem.append(simbolo('workflow', 13), el('span', '', item.origem ? t('De ', 'From ') + rota.origem : rota.motivo));
        origem.title = rota.motivo + ' · ' + rota.origem + ' → ' + limpar(item.agente);
        botao.append(origem);
      }
      fragmento.append(botao);
    }
    $('lista').replaceChildren(fragmento);
    if (foco) (restaurarFoco || $('lista').querySelector('[aria-current]')).focus({ preventScroll: true });
    detalhar(e);
  }

  function falhar(mensagem) {
    clearTimeout(timer);
    pedido = null;
    carregando = false;
    erro = mensagem;
    renderizar();
  }

  function consultar() {
    clearTimeout(novaConsulta);
    novaConsulta = null;
    clearTimeout(timer);
    pedido = null;
    erro = '';
    carregando = !!projetoId;
    if (!projetoId) return renderizar();
    pedido = crypto.randomUUID();
    if (!enviar({ t: 'listarAuditoria', projetoId, requestId: pedido })) {
      return falhar(t('Sem conexão com o Ayllu.', 'Disconnected from Ayllu.'));
    }
    $('atualizar').setAttribute('aria-busy', 'true');
    if (!execucoes.length) renderizar();
    timer = setTimeout(() => falhar(t('A consulta demorou demais. Tente atualizar.', 'Request timed out. Try refreshing.')), 12000);
  }

  function receber(m) {
    if (!modal.open || m.projetoId !== projetoId) return;
    if (m.t === 'auditoriaAlterada') {
      if (!novaConsulta) novaConsulta = setTimeout(consultar, 280);
      return;
    }
    if (m.t !== 'auditoriaAgentes' || !pedido || m.requestId !== pedido) return;
    if (m.erro || !Array.isArray(m.execucoes)) return falhar(t('Não foi possível atualizar o histórico.', 'Could not refresh history.'));
    clearTimeout(timer);
    pedido = null;
    erro = '';
    carregando = false;
    execucoes = m.execucoes.filter(e => e.projetoId === projetoId);
    renderizar();
  }

  function sincronizar(reconectou = false) {
    if (!modal.open) return;
    const p = projeto();
    if (p?.id !== projetoId) return modal.close();
    if ($('projeto').textContent !== p?.nome) $('projeto').textContent = limpar(p?.nome);
    if (reconectou) consultar();
  }

  function abrir() {
    if (modal.open) return;
    montar();
    const p = projeto();
    projetoId = p?.id;
    $('projeto').textContent = limpar(p?.nome);
    modal.showModal();
    consultar();
    relogio = setInterval(() => {
      const item = execucoes.find(e => e.execucaoId === selecionada);
      const campo = $('detalhe').querySelector('dl div:nth-child(2) dd');
      if (campo && item?.estado === 'executando') campo.textContent = duracao(item);
    }, 1000);
  }
  estreita.addEventListener('change', () => {
    if (!modal.open) return;
    if (!estreita.matches) modal.classList.remove('aud-lendo');
    else if ($('detalhe').contains(document.activeElement)) modal.classList.add('aud-lendo');
  });
  modal.onclose = () => {
    clearTimeout(timer);
    clearTimeout(novaConsulta);
    clearInterval(relogio);
    avatares.clear();
    execucoes = [];
    selecionada = detalheAtual = agentes = pedido = novaConsulta = null;
    modal.classList.remove('aud-lendo');
    modal.replaceChildren();
  };
  return { abrir, receber, sincronizar };
}

