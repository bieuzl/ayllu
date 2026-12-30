const limpar = valor => String(valor ?? '').replace(/[\u202a-\u202e\u2066-\u2069]/g, '�');
function el(tag, classe, texto) {
  const node = document.createElement(tag);
  if (classe) node.className = classe;
  if (texto != null) node.textContent = limpar(texto);
  return node;
}

export function criarFilaPedidos({ enviar, projetoAtivo, msgConfig: t, icone }) {
  const modal = el('dialog');
  modal.id = 'fila-projeto';
  modal.setAttribute('aria-labelledby', 'fila-titulo');
  document.body.append(modal);
  const $ = id => modal.querySelector('#fila-' + id);
  let projetoId, dados, pendente, timer, confirmarId, hora;

  function montar() {
    hora = new Intl.DateTimeFormat(t('pt-BR', 'en-US'), { timeStyle: 'short', hourCycle: 'h23' });
    modal.innerHTML = `
      <header class="fp-topo">
        ${icone('clock', 21)}
        <div>
          <h2 id="fila-titulo">${t('Fila de pedidos', 'Request queue')}</h2>
          <p id="fila-nome"></p>
        </div>
        <button type="button" id="fila-atualizar" aria-label="${t('Atualizar fila', 'Refresh queue')}">${icone('refresh', 16)}</button>
        <button type="button" id="fila-fechar" aria-label="${t('Fechar fila', 'Close queue')}" autofocus>${icone('close', 18)}</button>
      </header>
      <p role="alert" id="fila-aviso"></p>
      <div class="fp-corpo">
        <section id="fila-atual" hidden></section>
        <h3 id="fila-total"></h3>
        <ol aria-labelledby="fila-total" id="fila-pendentes"></ol>
        <p id="fila-vazio"></p>
      </div>
      <p id="fila-status" role="status"></p>`;
    $('fechar').onclick = () => modal.close();
    $('atualizar').onclick = () => consultar();
    $('pendentes').onclick = evento => {
      const botao = evento.target.closest('button[data-acao]');
      if (!botao || pendente) return;
      const id = botao.closest('li').dataset.pedidoId;
      const acao = botao.dataset.acao;
      if (acao === 'cancelar' || acao === 'manter') {
        confirmarId = acao === 'cancelar' ? id : null;
        renderizar();
      } else {
        consultar(acao === 'confirmar' ? 'cancelar' : acao, id);
      }
    };
  }

  function descricao(item) {
    const bloco = el('div', 'fp-pedido');
    const modos = { auto: t('Automático', 'Auto'), chat: t('Conversa', 'Chat'), tarefa: t('Tarefa', 'Task') };
    const meta = [item.destino, modos[item.modo], item.revisarPrompt && t('Revisar prompt', 'Review prompt')];
    if (item.criadoEm) meta.push(hora.format(item.criadoEm));
    bloco.append(el('p', '', item.resumo || t('Prévia oculta por segurança', 'Preview hidden for security')), el('p', 'fp-meta', meta.filter(Boolean).join(' · ')));
    return bloco;
  }

  function linha(item, indice) {
    const li = el('li');
    li.dataset.pedidoId = item.id;
    const pedido = descricao(item);
    pedido.firstChild.id = 'fila-pedido-' + indice;
    const grupo = el('div', 'fp-acoes');
    function botao(acao, rotulo, simbolo, desativado = false) {
      const b = el('button');
      b.type = 'button';
      b.dataset.acao = acao;
      b.setAttribute('aria-describedby', pedido.firstChild.id);
      if (simbolo) {
        b.title = rotulo;
        b.setAttribute('aria-label', rotulo);
        b.innerHTML = icone(simbolo, 16);
      } else b.textContent = rotulo;
      b.disabled = desativado;
      grupo.append(b);
    }
    if (item.id === confirmarId) {
      grupo.classList.add('fp-confirma');
      grupo.append(el('span', '', t('Cancelar este pedido?', 'Cancel this request?')));
      botao('manter', t('Manter', 'Keep'));
      botao('confirmar', t('Cancelar pedido', 'Cancel request'));
    } else {
      botao('subir', t('Mover para cima', 'Move up'), 'chevronUp', indice === 0);
      botao('descer', t('Mover para baixo', 'Move down'), 'chevronDown', indice === dados.pendentes.length - 1);
      botao('cancelar', t('Cancelar pedido', 'Cancel request'), 'trash');
    }
    li.append(el('span', 'fp-ordem', indice + 1), pedido, grupo);
    return li;
  }

  function renderizar() {
    const { rodando, atual, pendentes } = dados;
    const lista = $('pendentes');
    const foco = document.activeElement;
    const anterior = foco.closest('#fila-pendentes li');
    const indice = Array.from(lista.children).indexOf(anterior);
    const emCurso = $('atual');
    emCurso.hidden = !rodando;
    emCurso.replaceChildren();
    if (rodando) {
      const titulo = el('h3', '', t('Em execução', 'Running'));
      emCurso.append(titulo, atual ? descricao(atual) : el('p', '', t('O projeto está ocupado.', 'The project is busy.')));
    }
    $('total').textContent = t('Aguardando', 'Waiting') + ' · ' + pendentes.length;
    $('total').hidden = !pendentes.length;
    $('vazio').textContent = rodando ? t('Nenhum pedido em espera.', 'No requests waiting.')
      : t('A fila está vazia. Novos pedidos do projeto aparecerão aqui.', 'The queue is empty. New project requests will appear here.');
    $('vazio').hidden = !!pendentes.length;
    const mesmo = pendentes.findIndex(item => item.id === anterior?.dataset.pedidoId);
    if (!pendentes.some(item => item.id === confirmarId)) confirmarId = null;
    lista.replaceChildren(...pendentes.map(linha));
    if (anterior) {
      const alvo = lista.children[mesmo >= 0 ? mesmo : Math.min(indice, pendentes.length - 1)];
      const acao = foco.dataset.acao === 'manter' ? 'cancelar' : foco.dataset.acao;
      const botoes = Array.from(alvo?.querySelectorAll('button:enabled') || []);
      (botoes.find(b => b.dataset.acao === acao) || botoes[0] || $('fechar')).focus();
    }
  }

  function liberar() {
    clearTimeout(timer);
    pendente = null;
    modal.setAttribute('aria-busy', 'false');
  }

  function falhar(texto) {
    liberar();
    if (!dados) $('vazio').hidden = true;
    $('aviso').textContent = texto;
    $('status').textContent = '';
  }

  function consultar(acao, pedidoId) {
    if (pendente || !modal.open) return;
    if (projetoAtivo()?.id !== projetoId) return modal.close();
    const requestId = crypto.randomUUID();
    pendente = { requestId, acao, pedidoId, versaoVista: projetoAtivo().filaVersao };
    modal.setAttribute('aria-busy', 'true');
    $('aviso').textContent = '';
    if (!dados) {
      $('vazio').hidden = false;
      $('status').textContent = $('vazio').textContent = t('Consultando a fila…', 'Loading queue…');
    }
    const mensagem = acao ? { t: 'alterarFila', pedidoId, acao, versao: dados.versao } : { t: 'listarFila' };
    if (!enviar({ ...mensagem, projetoId, requestId })) return falhar(t('Sem conexão com o Ayllu.', 'Disconnected from Ayllu.'));
    timer = setTimeout(() => falhar(t('Sem resposta. Atualize a fila para conferir a ordem.', 'No response. Refresh to check the queue order.')), 12000);
  }

  function receber(m) {
    if (!modal.open || m.t !== 'filaProjeto' || m.projetoId !== projetoId || !pendente || m.requestId !== pendente.requestId) return;
    if (projetoAtivo()?.id !== projetoId) return modal.close();
    const { acao, pedidoId, versaoVista } = pendente;
    liberar();
    if (acao || m.erro) confirmarId = null;
    if (!Array.isArray(m.pendentes) || !Number.isSafeInteger(m.versao)) {
      return falhar(t('Não foi possível consultar a fila. Tente atualizar.', 'Could not load the queue. Try refreshing.'));
    }
    dados = m;
    renderizar();
    $('aviso').textContent = m.erro ? t(m.erro, 'The queue changed. Check the order and try again.') : '';
    const posicao = m.pendentes.findIndex(item => item.id === pedidoId) + 1;
    $('status').textContent = acao === 'cancelar' && !m.erro ? t('Pedido cancelado.', 'Request cancelled.')
      : posicao && !m.erro ? t('Nova posição ', 'New position ') + posicao : t('Pedidos em espera ', 'Requests waiting ') + m.pendentes.length;
    // Uma nova versão pode ter chegado enquanto a alteração aguardava resposta.
    const versao = projetoAtivo().filaVersao;
    if (versao > versaoVista && versao > m.versao) consultar();
  }

  function sincronizar(reconectou = false) {
    if (!modal.open) return;
    const projeto = projetoAtivo();
    if (projeto?.id !== projetoId) return modal.close();
    const nome = limpar(projeto.nome);
    if ($('nome').textContent !== nome) $('nome').textContent = nome;
    if (reconectou) liberar();
    if (reconectou || projeto.filaVersao > dados?.versao) consultar();
  }

  function abrir() {
    const projeto = projetoAtivo();
    if (!projeto || modal.open) return;
    liberar();
    dados = confirmarId = null;
    montar();
    projetoId = projeto.id;
    $('nome').textContent = limpar(projeto.nome);
    modal.showModal();
    consultar();
  }

  modal.oncancel = evento => {
    if (!confirmarId || pendente) return;
    evento.preventDefault();
    confirmarId = null;
    renderizar();
  };
  modal.onclose = () => {
    if (modal.open) return;
    liberar();
    projetoId = dados = confirmarId = null;
    modal.replaceChildren();
  };
  return { abrir, sincronizar, receber };
}
