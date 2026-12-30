const CATEGORIAS = {
  architecture: 'Arquitetura',
  rules: 'Regras',
  bugs: 'Bugs resolvidos',
  context: 'Contexto'
};

const ESTADOS_TAREFA = {
  running: 'Em execução',
  interrupted: 'Interrompida',
  scheduled: 'Agendada',
  preparing: 'Em preparação',
  setup_failed: 'Falha na preparação',
  awaiting_review: 'Aguardando revisão',
  verifying: 'Em verificação',
  completed: 'Concluída',
  cancelled: 'Interrompida',
  failed: 'Com erro',
  discarded: 'Descartada'
};

const dataHora = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
export const rotuloMemoriasUsadas = quantidade => quantidade === 1 ? '1 memória usada' : `${quantidade} memórias usadas`;

export function criarPainelMemoriaProjeto({ $, enviar, pedirConfirmacao, esc }) {
  const el = sufixo => $(`prj-memoria-${sufixo}`);
  const lista = el('lista');
  const historico = $('prj-execucoes-lista');
  const formulario = el('form');
  const abas = [...$('prj-tabs').querySelectorAll('[data-prj-tab]')];
  const controles = ['criar', 'abrir', 'captura', 'injecao', 'limite', 'aplicar-limite', 'salvar', 'cancelar'].map(el);
  const pendentes = new Map();
  let projetoId = '';
  let aba = 'detalhes';
  let seq = 0;
  let timerBusca;
  let config = null;
  let entradas = [];
  let editando = '';
  let limiteEditado = false;
  let runDestacado = '';

  function status(mensagem = '', erro = false, elemento = el('status')) {
    elemento.textContent = mensagem;
    elemento.classList.toggle('erro', erro);
  }

  function atualizarControles() {
    const salvando = pendentes.has('acao');
    for (const controle of [...controles, ...lista.querySelectorAll('button')]) {
      controle.disabled = !config || salvando;
    }
  }

  function mostrarConfig(novaConfig) {
    config = novaConfig;
    el('captura').checked = novaConfig.capturaAutomatica;
    el('injecao').checked = novaConfig.injecaoAutomatica;
    if (!limiteEditado) el('limite').value = novaConfig.maxCaracteres;
    atualizarControles();
  }

  function liberar(canal) {
    const pendente = pendentes.get(canal);
    if (pendente) clearTimeout(pendente.timeout);
    pendentes.delete(canal);
  }

  function requisitar(acao, dados = {}) {
    if (!projetoId) return;
    const canal = acao === 'listar' || acao === 'execucoes' ? acao : 'acao';
    if (canal === 'acao' && pendentes.has(canal)) return;
    liberar(canal);
    const requestId = String(++seq);
    const destino = canal === 'execucoes' ? $('prj-execucoes-status') : el('status');
    if (!enviar({ t: 'memoriaProjeto', requestId, projetoId, acao, ...dados })) {
      status('Servidor desconectado. Aguarde a reconexão.', true, destino);
      if (config) mostrarConfig(config);
      return;
    }
    const timeout = setTimeout(() => {
      liberar(canal);
      if (canal === 'acao' && config) mostrarConfig(config);
      if (canal === 'listar') lista.removeAttribute('aria-busy');
      status('O servidor demorou a responder. Tente novamente.', true, destino);
    }, 12000);
    pendentes.set(canal, { requestId, timeout, dados });
    if (canal === 'listar') lista.setAttribute('aria-busy', 'true');
    if (canal === 'acao') {
      status();
      atualizarControles();
    }
  }

  function listar() {
    clearTimeout(timerBusca);
    requisitar('listar', { consulta: el('busca').value.trim() });
  }

  function fecharFormulario() {
    editando = '';
    formulario.hidden = true;
    formulario.reset();
  }

  function editar(entrada) {
    editando = entrada?.id || '';
    formulario.hidden = false;
    el('titulo').value = entrada?.titulo || '';
    el('categoria').value = entrada?.categoria || 'context';
    el('conteudo').value = entrada?.conteudo || '';
    el('fixada').checked = Boolean(entrada?.fixada);
    status();
    el('titulo').focus();
  }

  function renderizarLista(consulta) {
    if (!entradas.length) {
      lista.innerHTML = `<p class="prj-memoria-vazio">${consulta ? 'Nenhuma memória encontrada.' : 'Nenhuma memória registrada neste projeto.'}</p>`;
      return;
    }
    lista.innerHTML = Object.entries(CATEGORIAS).map(([categoria, rotulo]) => {
      const grupo = entradas.filter(entrada => entrada.categoria === categoria);
      if (!grupo.length) return '';
      return `<section class="prj-memoria-grupo">
        <h3 class="cfg-sec-title">${rotulo}</h3>
        <div class="cfg-group">
          ${grupo.map(({ id, titulo, conteudo, fixada }) => `<article class="cfg-row prj-memoria-item" data-memoria-id="${esc(id)}">
            <div class="prj-memoria-item-cabecalho">
              <h4>${esc(titulo)}</h4>
              ${fixada ? '<span class="st-tag">Fixada</span>' : ''}
              <div class="prj-memoria-acoes">
                <button class="cfg-btn" type="button" data-memoria-acao="editar">Editar</button>
                <button class="cfg-btn" type="button" data-memoria-acao="fixar">${fixada ? 'Desafixar' : 'Fixar'}</button>
                <button class="cfg-btn cfg-btn-danger" type="button" data-memoria-acao="apagar">Apagar</button>
              </div>
            </div>
            <div class="prj-memoria-conteudo">${esc(conteudo)}</div>
          </article>`).join('')}
        </div>
      </section>`;
    }).join('');
    atualizarControles();
  }

  function renderizarHistorico(execucoes) {
    const abertas = new Set([...historico.querySelectorAll('details[open]')].map(item => item.dataset.runId));
    if (!execucoes.length) {
      historico.innerHTML = '<p class="prj-memoria-vazio">Nenhuma tarefa executada neste projeto.</p>';
      return;
    }
    historico.innerHTML = execucoes.map(execucao => {
      const { id, prompt, status: estado, agente_nome: agente, created_at: criadaEm, memorias = [] } = execucao;
      const quantidade = new Set(memorias.flatMap(etapa => etapa.entradas.map(entrada => entrada.id))).size;
      const data = new Date(criadaEm);
      const classe = estado === 'completed' ? 'ok' : ['failed', 'interrupted', 'setup_failed'].includes(estado) ? 'warn' : '';
      return `<details class="cfg-group prj-memoria-tarefa" data-run-id="${esc(id)}"${id === runDestacado || abertas.has(id) ? ' open' : ''}>
        <summary>
          <span class="prj-memoria-tarefa-pedido">${esc(prompt)}</span>
          <span class="prj-memoria-tarefa-meta">
            <span class="st-tag ${classe}">${esc(ESTADOS_TAREFA[estado] || estado)}</span>
            ${agente ? `<span>${esc(agente)}</span>` : ''}
            <time datetime="${data.toISOString()}">${dataHora.format(data)}</time>
            <span>${quantidade ? rotuloMemoriasUsadas(quantidade) : 'Sem memórias usadas'}</span>
          </span>
        </summary>
        ${estado === 'interrupted' ? '<p class="prj-memoria-conteudo">Confira as alterações locais antes de repetir o pedido. Para uma ficha de entrega, use Retomar em Entregas.</p>' : ''}
        ${quantidade ? memorias.map(({ etapa, entradas }) => `<section class="prj-memoria-etapa">
          <h4>${esc(etapa)}</h4>
          <ul>${entradas.map(item => `<li>
            <strong>${esc(item.titulo)}</strong>
            <span class="st-tag">${esc(CATEGORIAS[item.categoria])}${item.fixada ? ' · Fixada' : ''}</span>
            <div class="prj-memoria-conteudo">${esc(item.trecho)}</div>
          </li>`).join('')}</ul>
        </section>`).join('') : ''}
      </details>`;
    }).join('');
    if (runDestacado) {
      const item = [...historico.children].find(tarefa => tarefa.dataset.runId === runDestacado);
      if (item) {
        runDestacado = '';
        item.querySelector('summary').focus({ preventScroll: true });
        item.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  function selecionarAba(nome, focar = false) {
    aba = nome;
    for (const botao of abas) {
      const ativa = botao.dataset.prjTab === nome;
      botao.classList.toggle('ativa', ativa);
      botao.setAttribute('aria-selected', String(ativa));
      botao.tabIndex = ativa ? 0 : -1;
      $(botao.getAttribute('aria-controls')).hidden = !ativa;
      if (ativa && focar) botao.focus();
    }
    if (nome === 'memoria') listar();
    if (nome === 'execucoes') requisitar('execucoes');
  }

  function atualizarAba() {
    if (aba === 'memoria') listar();
    if (aba === 'execucoes') requisitar('execucoes');
  }

  $('prj-tabs').addEventListener('click', evento => {
    const botao = evento.target.closest('[data-prj-tab]');
    if (botao) selecionarAba(botao.dataset.prjTab);
  });
  $('prj-tabs').addEventListener('keydown', evento => {
    const atual = abas.indexOf(evento.target);
    if (atual < 0) return;
    const indices = { ArrowLeft: (atual + abas.length - 1) % abas.length, ArrowRight: (atual + 1) % abas.length, Home: 0, End: abas.length - 1 };
    const indice = indices[evento.key];
    if (indice === undefined) return;
    evento.preventDefault();
    selecionarAba(abas[indice].dataset.prjTab, true);
  });

  el('busca').addEventListener('input', () => {
    clearTimeout(timerBusca);
    status();
    timerBusca = setTimeout(listar, 130);
  });
  el('criar').addEventListener('click', () => editar());
  el('cancelar').addEventListener('click', () => {
    fecharFormulario();
    el('criar').focus();
  });
  el('abrir').addEventListener('click', () => requisitar('abrir'));
  formulario.addEventListener('submit', evento => {
    evento.preventDefault();
    requisitar('salvar', { entrada: {
      ...(editando ? { id: editando } : {}),
      titulo: el('titulo').value.trim(),
      categoria: el('categoria').value,
      conteudo: el('conteudo').value.trim(),
      fixada: el('fixada').checked
    } });
  });
  lista.addEventListener('click', async evento => {
    const botao = evento.target.closest('[data-memoria-acao]');
    if (!botao) return;
    const entrada = entradas.find(item => item.id === botao.closest('[data-memoria-id]').dataset.memoriaId);
    if (!entrada) return;
    const { id, titulo, fixada } = entrada;
    const { memoriaAcao } = botao.dataset;
    if (memoriaAcao === 'editar') editar(entrada);
    if (memoriaAcao === 'fixar') requisitar('fixar', { id, fixada: !fixada });
    if (memoriaAcao === 'apagar') {
      const projeto = projetoId;
      const ok = await pedirConfirmacao('Apagar memória', `Deseja apagar “${titulo}” do projeto?`);
      if (ok && projetoId === projeto) requisitar('apagar', { id });
      else if (projetoId === projeto) botao.focus();
    }
  });
  el('captura').addEventListener('change', () => requisitar('configurar', { config: { capturaAutomatica: el('captura').checked } }));
  el('injecao').addEventListener('change', () => requisitar('configurar', { config: { injecaoAutomatica: el('injecao').checked } }));
  el('limite').addEventListener('input', () => { limiteEditado = true; });
  el('limite-form').addEventListener('submit', evento => {
    evento.preventDefault();
    requisitar('configurar', { config: { maxCaracteres: el('limite').valueAsNumber } });
  });

  function abrir(id, tarefaId = '') {
    clearTimeout(timerBusca);
    for (const canal of pendentes.keys()) liberar(canal);
    projetoId = id;
    runDestacado = tarefaId;
    config = null;
    entradas = [];
    limiteEditado = false;
    el('busca').value = el('limite').value = '';
    el('pasta').textContent = '';
    el('pasta').removeAttribute('title');
    el('captura').checked = el('injecao').checked = false;
    el('config').open = false;
    lista.replaceChildren();
    lista.removeAttribute('aria-busy');
    historico.replaceChildren();
    status();
    status('', false, $('prj-execucoes-status'));
    fecharFormulario();
    atualizarControles();
    selecionarAba(tarefaId ? 'execucoes' : 'detalhes');
  }

  function receber(evento) {
    if (evento.projetoId !== projetoId) return;
    if (evento.t === 'memoriaProjetoAlterada') {
      if (aba === 'memoria') listar();
      return;
    }
    if (evento.t === 'memoriaProjetoExecucaoAtualizada') {
      if (aba === 'execucoes') requisitar('execucoes');
      return;
    }
    const { acao, requestId, ok, erro } = evento;
    const canal = acao === 'listar' || acao === 'execucoes' ? acao : 'acao';
    const pendente = pendentes.get(canal);
    if (pendente?.requestId !== requestId) return;
    liberar(canal);
    if (canal === 'listar') {
      lista.removeAttribute('aria-busy');
      if (pendente.dados.consulta !== el('busca').value.trim()) return;
    }
    atualizarControles();
    const destino = canal === 'execucoes' ? $('prj-execucoes-status') : el('status');
    if (!ok) {
      if (config && canal === 'acao') mostrarConfig(config);
      status(erro, true, destino);
      return;
    }
    if (acao === 'listar') {
      status('');
      mostrarConfig(evento.config);
      el('pasta').textContent = el('pasta').title = evento.pasta;
      entradas = evento.entradas;
      renderizarLista(pendente.dados.consulta);
    }
    if (acao === 'execucoes') {
      status('', false, destino);
      renderizarHistorico(evento.execucoes);
    }
    if (acao === 'salvar') {
      fecharFormulario();
      el('criar').focus();
    }
    if (acao === 'apagar' || acao === 'fixar') {
      if (acao === 'apagar' && pendente.dados.id === editando) fecharFormulario();
      el('busca').focus();
    }
    if (acao === 'configurar') {
      if (pendente.dados.config.maxCaracteres !== undefined) limiteEditado = false;
      mostrarConfig(evento.config);
    }
    if (acao === 'abrir') status('Pasta aberta no sistema.');
  }

  function desconectar() {
    clearTimeout(timerBusca);
    for (const canal of pendentes.keys()) liberar(canal);
    if (config) mostrarConfig(config);
    config = null;
    lista.removeAttribute('aria-busy');
    atualizarControles();
    const destino = aba === 'execucoes' ? $('prj-execucoes-status') : el('status');
    status('Servidor desconectado. Aguarde a reconexão.', true, destino);
  }

  function rascunhar(ficha) {
    if (projetoId !== ficha.projetoId || ficha.estado !== 'aceita') return;
    selecionarAba('memoria');
    editar({
      titulo: ficha.pedido.trim().replace(/\s+/g,' ').slice(0,160),
      conteudo: ['Entrega aceita', ficha.pedido, ...ficha.criterios.map(c=>'• '+c)].join('\n').slice(0,12000)
    });
    status('Revise o que os agentes devem lembrar e remova informações privadas antes de salvar.');
  }
  return { abrir, receber, desconectar, rascunhar, reconectar: atualizarAba };
}
