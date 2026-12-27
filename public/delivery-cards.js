const rotulos = {
  agendada: 'Agendada', cancelada: 'Cancelada',
  preparando: 'Preparando ambiente', preparoFalhou: 'Preparação pendente',
  executando: 'Em execução', interrompida: 'Interrompida', revisao: 'Em revisão',
  verificando: 'Verificando', aceita: 'Aceita'
};
const resultados = { concluida: 'Concluída', interrompida: 'Interrompida', executando: 'Em execução' };
const provas = { aprovada: 'Passou', falhou: 'Falhou', desatualizada: 'Desatualizada' };
const estadosCI = { semChecks: 'Sem checks informados', pendente: 'Checks em andamento', passou: 'Checks passaram',
  falhou: 'Checks falharam', desatualizado: 'A revisão do PR mudou' };
const precisaAcao = ['preparoFalhou', 'interrompida', 'revisao'];
const arquivoDeTeste = /(?:^|\/)(?:tests?|specs?|__tests__|\.github\/workflows)(?:\/|$)|\.(?:test|spec)\.|(?:^|\/)(?:package\.json|[^/]+\.config\.[^/]+)$/i;

export function criarPainelEntregas({ $, esc, enviar, projetoAtivo }) {
  const dialog = $('modal-fichas-entrega');
  const detalhe = $('ficha-detalhe');
  const form = $('ficha-form');
  const agendando = () => $('ficha-momento').value === 'agendar';
  let projetoId = '';
  let fichaId = '';
  let modo = 'carregando';
  let ficha;
  let ultimo;
  let agentes = [];
  let fichas = [];
  let sequencia = 0;
  let ticket = '';
  let previaPr;
  let especialistas = [];
  let rascunhoParecer = { agenteId: '', pergunta: '' };
  const pendentes = new Map();

  function feedback(texto = '') {
    $('fichas-feedback').textContent = texto;
    $('fichas-feedback').hidden = !texto;
  }

  function solicitar(acao, dados = {}) {
    const canal = ['listar', 'abrir'].includes(acao) ? acao : 'alterar';
    const pendente = pendentes.get(canal);
    if (pendente && (canal !== 'abrir' || pendente.id === dados.id)) return;
    const requestId = `ficha-${++sequencia}`;
    if (!enviar({ t: 'fichaEntrega', acao, requestId, projetoId, ...dados })) {
      feedback('A conexão com o Ayllu foi interrompida.');
      return;
    }
    clearTimeout(pendente?.timer);
    const timer = setTimeout(() => {
      pendentes.delete(canal);
      feedback('A consulta demorou mais que o esperado.');
      atualizarBotoes();
    }, acao === 'publicarPr' ? 285000 : 18000);
    pendentes.set(canal, { requestId, id: dados.id, timer });
    if (canal === 'alterar') feedback();
    atualizarBotoes();
  }

  function opcoesAgentes(atual, anterior, permitirIndisponiveis = false) {
    return `<option value="" disabled ${atual ? '' : 'selected'}>Selecione um agente</option>` + agentes.map(a =>
      `<option value="${esc(a.id)}" ${a.id === atual ? 'selected' : ''} ${a.disponivel || permitirIndisponiveis ? '' : 'disabled'}>${esc(`${a.nome} · ${a.motor}${a.id === anterior ? ' · anterior' : ''}${a.disponivel ? '' : ' · indisponível agora'}`)}</option>`
    ).join('');
  }

  function agentesFormulario() {
    const select = $('ficha-agente');
    const permitidos = agentes.filter(a => a.disponivel || agendando());
    const atual = permitidos.some(a => a.id === select.value) ? select.value : permitidos[0]?.id;
    const html = opcoesAgentes(atual, undefined, agendando());
    if (select.dataset.opcoes !== html) {
      select.dataset.opcoes = html;
      select.innerHTML = html;
    }
    atualizarBotoes();
  }

  function renderizarLista() {
    const ordenadas = [...fichas].sort((a, b) => Number(precisaAcao.includes(b.estado)) - Number(precisaAcao.includes(a.estado)));
    const lista = $('fichas-lista');
    const html = ordenadas.map(item => {
      const cota = item.estado === 'interrompida' && item.motivo.includes('limite de uso');
      const proxima = cota ? 'Cota atingida · Escolher agente' : rotulos[item.estado];
      return `<li><button type="button" data-ficha-id="${esc(item.id)}" aria-current="${item.id === fichaId}">
        <strong>${esc(item.pedido)}</strong><small>${esc([item.agente, proxima].filter(Boolean).join(' · '))}</small></button></li>`;
    }).join('');
    if (lista.dataset.conteudo === html) return;
    const foco = lista.contains(document.activeElement) ? document.activeElement.dataset.fichaId : '';
    lista.dataset.conteudo = html;
    lista.innerHTML = html;
    if (foco) [...lista.querySelectorAll('[data-ficha-id]')].find(botao => botao.dataset.fichaId === foco)?.focus();
  }

  function renderizarGit() {
    const { worktree, preparo } = ficha;
    if (!worktree) return '';
    return `<section class="ficha-secao ficha-git"><div><h4>Worktree</h4>
      <p><code>${esc(worktree.branch)}</code></p><p class="fichas-nota">Origem ${esc(worktree.origem)} · ${esc(worktree.commit.slice(0, 8))}</p></div>
      ${preparo?.concluido || ficha.estado === 'preparoFalhou' ? '<button type="button" class="cfg-btn" data-ficha-acao="abrirPasta">Abrir pasta</button>' : ''}
      ${preparo?.comando ? `<p class="fichas-nota">Preparação <code>${esc(preparo.comando)}</code></p>` : ''}
      ${preparo?.saida ? `<details class="fichas-nota" data-preservar="preparo" ${ficha.estado === 'preparoFalhou' ? 'open' : ''}><summary>Saída da preparação</summary><pre>${esc(preparo.saida)}</pre></details>` : ''}</section>`;
  }

  function renderizarPr(pronta) {
    if (!ficha.worktree) return '';
    const { pr, checkout } = ficha;
    const anterior = pr ? `<p><a class="ficha-link" href="${esc(pr.url)}" target="_blank" rel="noopener noreferrer">PR #${esc(pr.numero)} · ${esc(pr.repositorio)}</a></p>
      <p class="fichas-nota">CI no GitHub · ${esc(pr.consultadoEm ? (estadosCI[pr.ci] || '') : 'Aguardando consulta')}</p>
      <button type="button" class="cfg-btn" data-ficha-acao="consultarPr">Atualizar CI</button>` : '';
    const previa = pronta && previaPr?.revisao === checkout.head ? `<div class="ficha-previa-pr">
      <p><strong>${esc(previaPr.titulo)}</strong></p>
      <p class="fichas-nota">${esc(previaPr.repositorio)} · ${esc(previaPr.branch)} → ${esc(previaPr.base)}</p>
      <pre>${esc(previaPr.corpo)}</pre>
      <details><summary>Arquivos que vão para o PR</summary><ul>${previaPr.arquivos.map(nome => `<li><code>${esc(nome)}</code></li>`).join('')}</ul></details>
      <div class="ficha-acoes"><button type="button" class="cfg-btn-primary" data-ficha-acao="publicarPr">${pr ? 'Publicar revisão e atualizar PR' : 'Publicar branch e abrir PR em rascunho'}</button>
        <button type="button" class="cfg-btn" data-ficha-acao="fecharPrevia">Voltar</button></div></div>` : '';
    if (!pronta && !anterior && !['revisao', 'aceita'].includes(ficha.estado)) return '';
    const preparar = pronta && (!pr || pr.revisao !== checkout.head) && !previa;
    return `<section class="ficha-secao"><h4>Pull request</h4>${anterior}${previa}
      ${preparar ? `<button type="button" class="cfg-btn" data-ficha-acao="prepararPr">${pr ? 'Preparar atualização do PR' : 'Preparar PR em rascunho'}</button>` : ''}
      ${!pronta && !pr ? '<p class="fichas-nota">Crie um commit e execute a verificação nessa revisão para preparar o PR.</p>' : ''}</section>`;
  }

  function renderizarConsultas() {
    const consultas = ficha.consultas || [];
    const responsavel = ficha.tentativas.at(-1);
    if (!responsavel && !consultas.length) return '';
    const parecerPendente = consultas.some(c => c.estado === 'consultando');
    const podeConsultar = !parecerPendente && ['interrompida', 'revisao', 'aceita'].includes(ficha.estado);
    const podeAplicar = podeConsultar && ['revisao', 'aceita'].includes(ficha.estado) && agentes.some(a => a.id === responsavel?.agenteId && a.disponivel);
    const equipe = especialistas.filter(a => a.id !== responsavel?.agenteId);
    const historico = consultas.map(c => `<li>
      <strong>${esc(c.remetente)} → ${esc(c.agente)}</strong>
      <small class="ficha-metadata">${esc(c.motor)} · ${esc(new Date(c.inicio).toLocaleString())}${c.revisao ? ` · ${esc(c.revisao.slice(0, 8))}` : ''}
      ${podeConsultar && c.assinatura && c.assinatura !== ficha.checkout.assinatura ? ' · Antes das alterações atuais' : ''}</small>
      <p>${esc(c.pergunta)}</p>
      ${c.estado === 'consultando' ? '<p class="fichas-nota" role="status">Aguardando parecer…</p>' : `<details data-preservar="consulta-${esc(c.id)}" ${c === consultas.at(-1) ? 'open' : ''}>
        <summary>${c.estado === 'respondida' ? 'Parecer' : 'Consulta interrompida'}</summary><p>${esc(c.resposta)}</p>
        ${podeAplicar && c.estado === 'respondida' ? `<button type="button" class="cfg-btn" data-ficha-acao="aplicarParecer" data-consulta-id="${esc(c.id)}">Pedir ajuste a ${esc(responsavel.agente)}</button>` : ''}</details>`}</li>`).join('');
    const formulario = podeConsultar && equipe.some(a => a.disponivel) ? `<details class="ficha-consulta-form" data-preservar="pedir-parecer">
      <summary>Pedir parecer</summary>
      <label for="ficha-parecer-agente">Especialista</label>
      <select id="ficha-parecer-agente"><option value="" disabled ${rascunhoParecer.agenteId ? '' : 'selected'}>Selecione um especialista</option>${equipe.map(a =>
        `<option value="${esc(a.id)}" ${a.id === rascunhoParecer.agenteId ? 'selected' : ''} ${a.disponivel ? '' : 'disabled'}>${esc(`${a.nome} · ${a.motor}`)}</option>`).join('')}</select>
      <label for="ficha-parecer-pergunta">Pergunta ou ponto a revisar</label>
      <textarea id="ficha-parecer-pergunta" rows="2" maxlength="1600">${esc(rascunhoParecer.pergunta)}</textarea>
      <button type="button" class="cfg-btn" data-ficha-acao="pedirParecer">Enviar consulta</button></details>` : '';
    const nota = podeConsultar && !formulario ? '<p class="fichas-nota">Aguardando outro especialista disponível.</p>' : '';
    if (!historico && !formulario && !nota) return '';
    return `<section class="ficha-secao"><h4>Colaboração</h4>${historico ? `<ol class="ficha-consultas">${historico}</ol>` : ''}${formulario}${nota}</section>`;
  }

  function renderizarDetalhe(dados = {}) {
    if (!ficha || modo !== 'ficha') return;
    const anterior = ficha.tentativas.at(-1);
    const prova = ficha.verificacao;
    const revisando = ficha.estado === 'revisao' || ficha.estado === 'aceita';
    const ativo = ['preparando', 'executando', 'verificando'].includes(ficha.estado) || ficha.consultas?.some(c => c.estado === 'consultando');
    const podeRetomar = ['interrompida', 'preparoFalhou'].includes(ficha.estado);
    const prontaPr = revisando && prova?.situacao === 'aprovada' && prova.limpa && prova.revisao === ficha.checkout.head;
    const selecionado = detalhe.querySelector('#ficha-retomar-agente')?.value || '';
    const html = `<div class="ficha-estado" data-estado="${ficha.estado}">${rotulos[ficha.estado]}</div>
      <h3 class="ficha-pedido">${esc(ficha.pedido)}</h3>
      ${ficha.motivo ? `<p>${esc(ficha.motivo)}</p>` : ''}
      ${ficha.renovaEm && ficha.estado === 'interrompida' ? `<p class="fichas-nota">Renovação informada para ${esc(new Date(ficha.renovaEm).toLocaleString())}.</p>` : ''}
      ${renderizarGit()}
      <section class="ficha-secao"><h4>Critérios de aceite</h4><ul>${ficha.criterios.map(c => `<li>${esc(c)}</li>`).join('')}</ul></section>
      ${ficha.agendamento ? `<section class="ficha-secao"><h4>Agendamento</h4>
        <p>${esc(new Date(ficha.agendamento.para).toLocaleString())}</p>
        <p class="fichas-nota">${esc(`${ficha.agendamento.agente} · ${ficha.agendamento.motor}`)}</p></section>` : ''}
      ${ficha.tentativas.length ? `<section class="ficha-secao"><h4>Histórico da entrega</h4><ol>${ficha.tentativas.map(t => `<li class="ficha-tentativa">
        <strong>${esc(t.agente)}</strong> <span class="fichas-nota">· ${esc(t.motor)} · ${resultados[t.resultado]}</span>
        <small class="ficha-metadata">${esc(new Date(t.inicio).toLocaleString())}</small>
        ${t.resumo || t.ultimaAcao ? `<details ${t === anterior ? 'open' : ''}><summary>Resumo da tentativa</summary><p>${esc(t.resumo)}</p>
        ${t.ultimaAcao ? `<p class="fichas-nota"><code>${esc(t.ultimaAcao)}</code></p>` : ''}</details>` : ''}</li>`).join('')}</ol></section>
      <section class="ficha-secao"><h4>Alterações registradas</h4>
        <p class="fichas-nota">${esc(ficha.checkout.branch)} · ${esc(ficha.checkout.head.slice(0, 8))}</p>
        ${dados.aviso ? `<p class="fichas-nota">${esc(dados.aviso)}</p>` : ''}
        ${ficha.arquivos.length ? `<ul>${ficha.arquivos.map(c => `<li><code>${esc(c)}</code>${arquivoDeTeste.test(c) ? ' <small class="ficha-revisar-arquivo">· Revisar verificação</small>' : ''}</li>`).join('')}</ul>` : '<p class="fichas-nota">Nenhuma alteração registrada.</p>'}
        ${dados.diff ? `<details data-preservar="diff"><summary>Diff em relação ao commit inicial</summary><pre>${esc(dados.diff)}</pre></details>` : ''}
      </section>` : ''}
      ${renderizarConsultas()}
      <section class="ficha-secao"><h4>Verificação</h4><p><code>${esc(ficha.comando)}</code></p>
        ${prova ? `<p class="ficha-verificacao" data-verificacao="${prova.situacao}"><strong>${provas[prova.situacao]}</strong>${prova.codigo == null ? '' : ` · código de saída ${prova.codigo}`} <span class="fichas-nota">· ${esc(new Date(prova.em).toLocaleString())}</span></p>
          ${prova.revisao ? `<p class="ficha-metadata">Revisão <code>${esc(prova.revisao.slice(0, 8))}</code>${prova.limpa ? '' : ' · com alterações locais'}</p>` : ''}
          ${prova.saida ? `<details data-preservar="saida" ${prova.situacao === 'falhou' ? 'open' : ''}><summary>Saída do comando</summary><pre>${esc(prova.saida)}</pre></details>` : ''}`
        : `<p class="fichas-nota">${ficha.estado === 'verificando' ? 'Executando o comando de verificação.' : 'Aguardando execução da verificação.'}</p>`}
      </section>
      ${renderizarPr(prontaPr)}
      <div class="ficha-acoes">
        ${ficha.estado === 'agendada' ? '<button type="button" class="cfg-btn" data-ficha-acao="cancelarAgendamento">Cancelar agendamento</button>' : ''}
        ${podeRetomar ? `<select id="ficha-retomar-agente" aria-label="Agente para continuar">${opcoesAgentes(selecionado, anterior?.agenteId)}</select>
          ${ficha.estado === 'preparoFalhou' ? '<button type="button" class="cfg-btn-primary" data-ficha-acao="repetirPreparo">Repetir preparação</button>' : '<button type="button" class="cfg-btn-primary" data-ficha-acao="retomar">Retomar entrega</button>'}` : ''}
        ${revisando && ficha.worktree && ficha.checkout.arquivos.length ? '<button type="button" class="cfg-btn" data-ficha-acao="criarCommit">Criar commit local</button>' : ''}
        ${revisando ? `<button type="button" class="cfg-btn" data-ficha-acao="verificar">${ticket ? 'Confirmar execução' : prova ? 'Verificar novamente' : 'Executar verificação'}</button>` : ''}
        ${ficha.estado === 'revisao' && prova?.situacao === 'aprovada' ? '<button type="button" class="cfg-btn-primary" data-ficha-acao="aceitar">Aceitar entrega</button>' : ''}
        ${ativo ? '<button type="button" class="cfg-btn" data-ficha-acao="cancelar">Interromper</button>' : ''}
      </div>`;
    if (detalhe.dataset.conteudo !== html) {
      const abertos = [...detalhe.querySelectorAll('details[open][data-preservar]')].map(el => el.dataset.preservar);
      const anterior = document.activeElement;
      const campo = detalhe.contains(anterior) && ['ficha-parecer-agente', 'ficha-parecer-pergunta'].includes(anterior.id) ? anterior : null;
      detalhe.dataset.conteudo = html;
      detalhe.innerHTML = html;
      for (const el of detalhe.querySelectorAll('details[data-preservar]')) el.open ||= abertos.includes(el.dataset.preservar);
      if (campo) {
        const atual = detalhe.querySelector(`#${campo.id}`);
        atual?.focus({ preventScroll: true });
        if (campo instanceof HTMLTextAreaElement) atual?.setSelectionRange(campo.selectionStart, campo.selectionEnd);
      }
    }
    atualizarBotoes();
  }

  function atualizarBotoes() {
    const ocupado = pendentes.has('alterar');
    $('ficha-iniciar').disabled = ocupado || !$('ficha-agente').value;
    $('ficha-nova').disabled = ocupado;
    for (const botao of detalhe.querySelectorAll('[data-ficha-acao]')) {
      botao.disabled = ocupado || (['retomar', 'repetirPreparo'].includes(botao.dataset.fichaAcao) && !detalhe.querySelector('#ficha-retomar-agente')?.value);
      if (botao.dataset.fichaAcao === 'pedirParecer') {
        botao.disabled ||= !especialistas.some(a => a.id === rascunhoParecer.agenteId && a.disponivel) || !rascunhoParecer.pergunta.trim();
      }
    }
  }

  function atualizarAgendamento() {
    $('ficha-agendamento').hidden = !agendando();
    $('ficha-horario').required = agendando();
    $('ficha-iniciar').textContent = agendando() ? 'Agendar ficha' : 'Criar e iniciar';
    agentesFormulario();
  }

  function mudar(modoNovo) {
    modo = modoNovo;
    form.hidden = modo !== 'nova';
    detalhe.hidden = modo === 'nova';
    feedback();
  }

  function nova() {
    fichaId = '';
    ficha = null;
    ticket = '';
    previaPr = null;
    rascunhoParecer = { agenteId: '', pergunta: '' };
    mudar('nova');
    form.reset();
    form.querySelector('.ficha-preparo-form').open = false;
    $('ficha-comando').value = projetoAtivo()?.comandoPosEntrega || '';
    $('ficha-agente').dataset.opcoes = '';
    atualizarAgendamento();
    renderizarLista();
    $('ficha-pedido').focus();
  }

  function abrirFicha(id) {
    if (pendentes.has('alterar')) return;
    fichaId = id;
    ficha = null;
    ticket = '';
    previaPr = null;
    rascunhoParecer = { agenteId: '', pergunta: '' };
    mudar('ficha');
    detalhe.innerHTML = '<p class="fichas-nota">Carregando a ficha…</p>';
    detalhe.dataset.conteudo = '';
    renderizarLista();
    solicitar('abrir', { id });
  }

  function limparPedidos() {
    for (const pedido of pendentes.values()) clearTimeout(pedido.timer);
    pendentes.clear();
  }

  function abrirDialog(id = '') {
    const p = projetoAtivo();
    if (!p?.pastaValida || dialog.open) return;
    projetoId = p.id;
    fichaId = id;
    ficha = null;
    fichas = [];
    agentes = [];
    especialistas = [];
    ticket = '';
    previaPr = null;
    mudar('carregando');
    detalhe.innerHTML = '<p class="fichas-nota">Carregando as entregas…</p>';
    detalhe.dataset.conteudo = '';
    $('fichas-projeto').textContent = p.nome;
    renderizarLista();
    dialog.showModal();
    solicitar('listar');
  }
  $('btn-fichas-entrega').onclick = () => abrirDialog();
  $('fichas-fechar').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    limparPedidos();
    $('btn-fichas-entrega').focus();
  });
  $('ficha-nova').onclick = nova;
  $('ficha-agente').onchange = atualizarBotoes;
  $('ficha-momento').onchange = atualizarAgendamento;
  $('fichas-lista').onclick = e => {
    const botao = e.target.closest('[data-ficha-id]');
    if (botao) abrirFicha(botao.dataset.fichaId);
  };
  form.onsubmit = e => {
    e.preventDefault();
    const pedido = {
      pedido: $('ficha-pedido').value, criterios: $('ficha-criterios').value.split('\n').map(c => c.trim()).filter(Boolean),
      comando: $('ficha-comando').value, agenteId: $('ficha-agente').value,
      colaboracao: $('ficha-colaboracao').checked,
      preparo: { comando: $('ficha-setup').value, arquivosLocais: $('ficha-locais').value.split('\n').map(linha => linha.trim()).filter(Boolean) }
    };
    if (agendando()) {
      const para = new Date($('ficha-horario').value).getTime();
      if (!(para > Date.now())) {
        feedback('Escolha uma data e hora futuras.');
        $('ficha-horario').focus();
        return;
      }
      solicitar('agendar', { pedido, para });
    } else solicitar('iniciar', { pedido });
  };
  detalhe.onchange = e => {
    if (e.target.id === 'ficha-parecer-agente') rascunhoParecer.agenteId = e.target.value;
    atualizarBotoes();
  };
  detalhe.oninput = e => {
    if (e.target.id !== 'ficha-parecer-pergunta') return;
    rascunhoParecer.pergunta = e.target.value;
    atualizarBotoes();
  };
  detalhe.onclick = e => {
    const botao = e.target.closest('[data-ficha-acao]');
    const acao = botao?.dataset.fichaAcao;
    if (!acao || !fichaId) return;
    const dados = { id: fichaId };
    if (['retomar', 'repetirPreparo'].includes(acao)) dados.agenteId = detalhe.querySelector('#ficha-retomar-agente').value;
    if (acao === 'pedirParecer') dados.consulta = { ...rascunhoParecer };
    if (acao === 'aplicarParecer') dados.consultaId = botao.dataset.consultaId;
    if (acao === 'fecharPrevia') { previaPr = null; renderizarDetalhe(ultimo); return; }
    if (acao === 'publicarPr') dados.previaId = previaPr?.id;
    if (acao === 'verificar' && ticket) {
      dados.approvalId = ticket;
      ticket = '';
    }
    solicitar(acao, dados);
  };

  function receber(m) {
    if (!dialog.open || m.projetoId !== projetoId) return;
    if (m.t === 'fichaEntregaAlterada') {
      const lista = pendentes.get('listar');
      if (lista) lista.recarregar = true;
      else solicitar('listar');
      if (m.id === fichaId) {
        const aberta = pendentes.get('abrir');
        if (aberta?.id === fichaId) aberta.recarregar = true;
        else solicitar('abrir', { id: fichaId });
      }
      return;
    }
    const registro = [...pendentes].find(([, p]) => p.requestId === m.requestId);
    if (!registro) return;
    const [canal, pedido] = registro;
    clearTimeout(pedido.timer);
    pendentes.delete(canal);
    atualizarBotoes();
    if (canal === 'abrir' && pedido.id !== fichaId) return;
    if (pedido.recarregar) queueMicrotask(() => {
      if (dialog.open && m.projetoId === projetoId && (canal !== 'abrir' || pedido.id === fichaId)) {
        solicitar(canal, canal === 'abrir' ? { id: fichaId } : {});
      }
    });
    if (!m.ok) { feedback(m.erro); return; }
    if (m.agentes) agentes = m.agentes;
    if (m.especialistas) especialistas = m.especialistas;
    if (canal === 'listar') {
      fichas = m.fichas;
      renderizarLista();
      if (modo === 'carregando') (fichaId || fichas.length) ? abrirFicha(fichaId || fichas[0].id) : nova();
      else if (modo === 'nova') agentesFormulario();
      return;
    }
    if (m.approvalId) {
      ticket = m.approvalId;
      feedback(`Confirme a execução de ${ficha.comando} nesta pasta.`);
      renderizarDetalhe(ultimo);
      return;
    }
    if (m.previaPr) {
      previaPr = m.previaPr;
      renderizarDetalhe(ultimo);
      return;
    }
    if (m.acao === 'publicarPr') previaPr = null;
    if (m.acao === 'pedirParecer') rascunhoParecer = { agenteId: '', pergunta: '' };
    if (m.ficha) {
      if (ficha?.id === m.ficha.id && ficha.atualizadoEm > m.ficha.atualizadoEm) return;
      const mudou = fichaId !== m.ficha.id;
      fichaId = m.ficha.id;
      ficha = m.ficha;
      if (mudou || modo !== 'ficha') mudar('ficha');
      ultimo = m;
      renderizarDetalhe(m);
      renderizarLista();
    }
    if (canal === 'alterar') {
      solicitar('listar');
      if (fichaId) solicitar('abrir', { id: fichaId });
    }
  }

  setInterval(() => {
    if (dialog.open && fichaId && ficha?.estado !== 'cancelada') solicitar('abrir', { id: fichaId });
  }, 5000);
  return {
    receber,
    abrirDaCidade: abrirDialog,
    sincronizar(p) {
      $('btn-fichas-entrega').disabled = !p?.pastaValida;
      if (dialog.open && projetoId !== p?.id) dialog.close();
    },
    desconectar() {
      limparPedidos();
      if (dialog.open) feedback('A conexão com o Ayllu foi interrompida.');
      atualizarBotoes();
    },
    reconectar() {
      if (!dialog.open) return;
      feedback();
      solicitar('listar');
      if (fichaId) solicitar('abrir', { id: fichaId });
    }
  };
}
