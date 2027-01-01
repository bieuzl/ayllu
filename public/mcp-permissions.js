// A descoberta autoriza iniciar o servidor. Usar cada ferramenta é uma decisão separada.
const regras = ['bloquear', 'perguntar', 'permitir'];
const textoSeguro = valor => String(valor ?? '').replace(/[\u202a-\u202e\u2066-\u2069]/g, '�');

function elemento(tag, classe, texto) {
  const el = document.createElement(tag);
  el.className = classe;
  if (texto != null) el.textContent = textoSeguro(texto);
  return el;
}

export function mudouConexao(a, b) {
  const ambiente = m => Object.entries(m.env || {}).sort(([x], [y]) => x.localeCompare(y));
  const dados = m => [m.transporte, m.comando, m.args, m.url, m.escopo, ambiente(m)];
  return JSON.stringify(dados(a)) !== JSON.stringify(dados(b));
}

function destino(m) {
  if (m.transporte === 'http') {
    try {
      const url = new URL(m.url);
      return url.origin + url.pathname + (url.search ? '?…' : '');
    } catch { return '—'; }
  }
  const sensivel = /(?:token|secret|password|passwd|senha|api[_-]?key|authorization|credential)/i;
  const args = m.args.map((valor, i) => {
    if (sensivel.test(m.args[i - 1] || '') && !m.args[i - 1].includes('=')) return '••••';
    if (sensivel.test(valor) && valor.includes('=')) return valor.split('=')[0] + '=••••';
    if (/^\w+:\/\/|^(?:sk-|gh[pousr]_|github_pat_)/i.test(valor)) return '••••';
    return /\s/.test(valor) ? JSON.stringify(valor) : valor;
  });
  return [m.comando, ...args].join(' ');
}

export function criarPermissoesMcp({ $, t, enviar, alterar, projeto, projetos }) {
  const descoberta = $('mcp-descoberta-confirmar');
  const aprovacao = $('mcp-aprovacao');
  const aguardando = new Map();
  const estados = new WeakMap();
  const fila = new Map();
  let atual, temporizador;
  const rotulo = regra => ({
    bloquear: t('Bloquear', 'Block'), perguntar: t('Perguntar', 'Ask'), permitir: t('Permitir', 'Allow')
  })[regra];
  const regraDe = (m, nome) => Object.hasOwn(m.permissoes || {}, nome) && regras.includes(m.permissoes[nome])
    ? m.permissoes[nome] : 'bloquear';

  function atualizar(m) {
    const estado = estados.get(m);
    const card = estado?.card;
    if (!card?.isConnected) return;
    const testar = card.querySelector('[data-mcp-test]');
    testar.disabled = !!estado.requestId;
    testar.textContent = estado.requestId ? t('Buscando…', 'Loading…')
      : estado.tools ? t('Atualizar', 'Refresh') : t('Descobrir ferramentas', 'Discover tools');
    const resultado = card.querySelector('[data-mcp-res]');
    resultado.textContent = estado.detalhe || '';
    resultado.hidden = !estado.detalhe;
    resultado.classList.toggle('mcp-falha', !!estado.erro);
    const caixa = card.querySelector('.mcp-acessos');
    caixa.replaceChildren();

    // Antes da descoberta, as permissões salvas só podem ser revogadas.
    const catalogo = new Map((estado.tools || []).map(tool => [tool.name, tool]));
    const antigas = Object.keys(m.permissoes || {}).filter(nome => !catalogo.has(nome) && regraDe(m, nome) !== 'bloquear');
    const nomes = [...catalogo.keys(), ...antigas];
    if (!nomes.length) {
      caixa.append(elemento('p', 'mcp-nota', estado.tools
        ? t('O servidor não anunciou ferramentas.', 'This server reported no tools.')
        : t('Todas as ferramentas estão bloqueadas.', 'All tools are blocked.')));
      return;
    }
    const topo = elemento('div', 'mcp-acessos-topo');
    const contagem = elemento('span', 'mcp-nota');
    const revogar = elemento('button', 'cfg-btn', t('Bloquear todas', 'Block all'));
    revogar.type = 'button';
    revogar.onclick = () => {
      m.permissoes = {};
      alterar();
      atualizar(m);
    };
    function contar() {
      const livres = nomes.filter(nome => regraDe(m, nome) === 'permitir').length;
      const perguntar = nomes.filter(nome => regraDe(m, nome) === 'perguntar').length;
      revogar.disabled = !livres && !perguntar;
      contagem.textContent = t('Sem confirmação', 'Without confirmation') + ' ' + livres
        + '  ·  ' + t('Perguntar', 'Ask') + ' ' + perguntar
        + '  ·  ' + t('Bloqueadas', 'Blocked') + ' ' + (nomes.length - livres - perguntar);
    }
    contar();
    topo.append(contagem, revogar);
    const lista = elemento('div', 'mcp-ferramentas');
    if (nomes.length > 6) {
      const filtro = elemento('input', 'cfg-input');
      filtro.type = 'search';
      filtro.placeholder = t('Buscar ferramenta', 'Search tools');
      filtro.setAttribute('aria-label', filtro.placeholder);
      filtro.oninput = () => {
        const busca = filtro.value.toLowerCase().trim();
        for (const item of lista.children) item.hidden = !item.firstChild.textContent.toLowerCase().includes(busca);
        vazio.hidden = Boolean(lista.querySelector(':not([hidden]).mcp-ferramenta'));
      };
      caixa.append(filtro);
    }
    const vazio = elemento('p', 'mcp-nota', t('Nenhum resultado.', 'No results.'));
    vazio.hidden = true;
    caixa.append(topo, lista, vazio);
    for (const nome of nomes) {
      const tool = catalogo.get(nome);
      const linha = elemento('div', 'mcp-ferramenta');
      const info = elemento('div', 'mcp-info');
      info.append(elemento('code', '', nome));
      if (tool?.description) info.append(elemento('p', 'mcp-nota', tool.description));
      if (tool?.inputSchema && Object.keys(tool.inputSchema.properties || {}).length) {
        const detalhes = elemento('details', 'mcp-entradas');
        detalhes.append(elemento('summary', '', t('Parâmetros', 'Parameters')),
          elemento('code', '', Object.keys(tool.inputSchema.properties).join(', ')));
        info.append(detalhes);
      }
      if (!tool) info.append(elemento('p', 'mcp-nota', t('Descubra novamente para alterar este acesso.', 'Run discovery again to change access.')));
      const select = elemento('select', 'cfg-select');
      select.dataset.mcpPermissao = nome;
      select.setAttribute('aria-label', t('Acesso de ', 'Permission for ') + nome);
      const escolhida = regraDe(m, nome);
      for (const regra of regras) {
        if (tool || regra === 'bloquear' || regra === escolhida) select.add(new Option(rotulo(regra), regra));
      }
      select.dataset.regra = select.value = escolhida;
      select.onchange = () => {
        const valor = select.value;
        if (!regras.includes(valor) || (!tool && valor !== 'bloquear')) return;
        m.permissoes = { ...m.permissoes, [nome]: valor };
        if (m.descoberta) m.revisadas = [...new Set([...(m.revisadas || []), nome])];
        select.dataset.regra = valor;
        alterar();
        if (tool) contar();
        else atualizar(m);
      };
      linha.append(info, select);
      lista.append(linha);
    }
  }

  function finalizar(m, detalhe, erro, tools) {
    const estado = estados.get(m);
    if (!estado) return;
    clearTimeout(estado.timer);
    aguardando.delete(estado.requestId);
    Object.assign(estado, { detalhe, erro, requestId: '' });
    if (tools !== undefined) estado.tools = tools;
    atualizar(m);
  }

  function confirmar(m) {
    const estado = estados.get(m);
    const p = m.escopo === 'global' ? projeto() : projetos().find(item => item.id === m.escopo);
    if (!p && m.escopo !== 'global') return finalizar(m, t('Escolha um projeto antes de continuar.', 'Select a project to continue.'), true);
    const remoto = m.transporte === 'http';
    $('mcp-descoberta-nome').textContent = textoSeguro(m.nome) + ' · ' + textoSeguro(p?.nome || t("Pasta temporária", "Temporary folder"));
    $('mcp-descoberta-destino').textContent = textoSeguro(destino(m));
    $('mcp-descoberta-aviso').textContent = remoto
      ? t('O Ayllu vai se conectar ao endereço acima para listar as ferramentas. Continue apenas se confiar no servidor.',
          'Ayllu will connect to the address above to list its tools. Only continue if you trust the server.')
      : t('O Ayllu vai iniciar este processo na pasta do projeto. Ele pode baixar pacotes, executar código e acessar seus arquivos. Continue apenas se confiar na origem.',
          'Ayllu will run this process in the project folder. It may download packages, run code and access your files. Only continue if you trust its source.');
    $('mcp-descobrir').onclick = () => {
      descoberta.close();
      if (!estado.card?.isConnected || estado.requestId) return;
      const requestId = crypto.randomUUID();
      estado.requestId = requestId;
      estado.detalhe = '';
      aguardando.set(requestId, m);
      if (!enviar({ t: 'testarMcp', mcp: m, projetoId: p?.id || "", requestId })) return finalizar(m, t('Sem conexão com o Ayllu.', 'Ayllu disconnected.'), true);
      estado.timer = setTimeout(() => finalizar(m, t('O servidor demorou a responder. Tente novamente.', 'Server timed out. Please try again.'), true), 45000);
      atualizar(m);
    };
    if (!p && !remoto) $('mcp-descoberta-aviso').textContent = t(
      'O Ayllu vai iniciar este processo em uma pasta temporária. Ele pode baixar pacotes, executar código e acessar seus arquivos. Continue apenas se confiar na origem.',
      'Ayllu will run this process in a temporary folder. It may download packages, run code and access files. Only continue if you trust its source.');
    descoberta.showModal();
  }

  $('mcp-cancelar-descoberta').onclick = () => descoberta.close();
  descoberta.onclose = () => {
    $('mcp-descobrir').onclick = null;
    $('mcp-descoberta-destino').textContent = '';
  };

  function montar(m, card) {
    const estado = estados.get(m) || { tools: m.ferramentas?.length ? m.ferramentas : undefined };
    estado.card = card;
    estados.set(m, estado);
    card.querySelector('[data-mcp-test]').onclick = () => confirmar(m);
    atualizar(m);
  }

  function invalidar(m) {
    const estado = estados.get(m);
    if (estado) {
      clearTimeout(estado.timer);
      aguardando.delete(estado.requestId);
      estados.delete(m);
    }
    m.permissoes = {};
    delete m.descoberta;
    delete m.revisadas;
    delete m.ferramentas;
  }

  function proxima() {
    clearInterval(temporizador);
    atual = fila.values().next().value;
    if (!atual) {
      if (aprovacao.open) aprovacao.close();
      $('mcp-argumentos').textContent = '';
      return;
    }
    $('mcp-projeto').textContent = textoSeguro(atual.projeto);
    $('mcp-agente').textContent = textoSeguro(atual.agente);
    $('mcp-servidor').textContent = textoSeguro(atual.servidor);
    $('mcp-ferramenta').textContent = textoSeguro(atual.ferramenta);
    $('mcp-argumentos').textContent = textoSeguro(atual.argumentos);
    $('mcp-argumentos').scrollTop = 0;
    if (!aprovacao.open) aprovacao.showModal();
    $('mcp-negar').focus();
    function atualizarTempo() {
      const segundos = Math.ceil((atual.expiraEm - Date.now()) / 1000);
      if (segundos <= 0) return decidir(false);
      $('mcp-tempo').textContent = t('Expira em ', 'Expires in ') + segundos + ' s';
    }
    temporizador = setInterval(atualizarTempo, 1000);
    atualizarTempo();
  }

  function remover(id) {
    fila.delete(id);
    $('mcp-fila').textContent = fila.size > 1 ? fila.size + t(' pendentes', ' pending') : '';
    if (atual?.id === id) proxima();
  }

  function decidir(aceitar) {
    if (!atual) return;
    const { id, expiraEm } = atual;
    enviar({ t: 'decisaoFerramentaMcp', id, permitir: aceitar && Date.now() < expiraEm });
    remover(id);
  }

  $('mcp-negar').onclick = () => decidir(false);
  $('mcp-permitir').onclick = e => { if (e.detail < 2) decidir(true); };
  aprovacao.oncancel = e => { e.preventDefault(); decidir(false); };

  function receber(m) {
    if (m.t === 'resultadoTesteMcp') {
      const servidor = aguardando.get(m.requestId);
      if (!servidor || servidor.id !== m.id) return;
      const ok = m.ok && Array.isArray(m.ferramentas);
      if (ok) {
        servidor.descoberta = m.descoberta;
        servidor.ferramentas = m.ferramentas.map(({ name, description }) => ({ name, description }));
        servidor.revisadas = [];
        const inalteradas = new Set(m.inalteradas || []);
        servidor.permissoes = Object.fromEntries(servidor.ferramentas.map(({ name }) =>
          [name, inalteradas.has(name) ? regraDe(servidor, name) : 'bloquear']));
        alterar();
      }
      const detalhe = ok ? (m.ferramentas.length === 1 ? t('1 ferramenta encontrada', '1 tool found') : m.ferramentas.length + t(' ferramentas encontradas', ' tools found')) + ' · ' + m.ms + ' ms'
        : m.detalhe || t('Falha ao listar ferramentas.', 'Tool discovery failed.');
      finalizar(servidor, detalhe, !ok, ok ? m.ferramentas : undefined);
    } else if (m.t === 'aprovarFerramentaMcp' && !fila.has(m.id) && m.expiraEm > Date.now()) {
      fila.set(m.id, m);
      if (!atual) proxima();
      $('mcp-fila').textContent = fila.size > 1 ? fila.size + t(' pendentes', ' pending') : '';
    } else if (m.t === 'fimAprovacaoMcp') remover(m.id);
  }

  function desconectar() {
    fila.clear();
    proxima();
    if (descoberta.open) descoberta.close();
    for (const servidor of aguardando.values()) finalizar(servidor, t('Conexão interrompida.', 'Disconnected.'), true);
  }

  return { montar, receber, invalidar, desconectar };
}
