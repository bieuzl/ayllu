const mensagens = {
  pt: {
    titulo: 'Reduzir tokens e consumo (PRUNE)', toggle: 'Reduzir tokens e consumo (PRUNE)',
    descricao: 'Reduz a saída repetitiva dos comandos e preserva o cache das APIs compatíveis.',
    preferencia: 'Preferência global para todos os projetos.',
    instalar: 'Instalar Python', verificar: 'Verificar novamente', camadas: 'Camadas', proxy: 'Proxy cache-safe',
    todas: 'Todas as CLIs compatíveis', aplicar: 'Aplicar hooks', remover: 'Remover hooks',
    hooksInfo: 'Os hooks são usados pelas sessões de tarefa do Ayllu. No Codex, revise e autorize o hook na CLI.',
    metricas: 'Economia registrada', seleciona: 'Selecione um projeto', projeto: 'Projeto',
    ativo: 'Ativo', desligado: 'Desligado', indisponivel: 'Indisponível', semApi: 'Sem conta compatível',
    iniciando: 'Iniciando', erroProxy: 'Falha ao iniciar', semProjeto: 'Selecione um projeto',
    buscando: 'Verificando Python…', ausente: 'Python não encontrado', detectado: 'Python',
    precisaPython: 'O PRUNE completo precisa do Python 3.10+. Você pode usar a Skill enquanto isso.',
    falhaEngine: 'Python encontrado, mas o engine não respondeu à verificação.',
    semMetricas: 'Nenhum uso registrado.', erroMetricas: 'Não foi possível ler as métricas do PRUNE.',
    semConexao: 'Servidor desconectado.', timeout: 'O servidor demorou a responder.',
    hooksEstado: (n, p) => `${n} ${n === 1 ? 'instalado' : 'instalados'}${p ? ` · ${p} arquivos existentes preservados` : ''}`,
    economia: (runs, compactados, bytes, tokens) => `${runs} ${runs === '1' ? 'execução' : 'execuções'} · ${compactados} ${compactados === '1' ? 'compactada' : 'compactadas'} · ${bytes} bytes poupados · ≈ ${tokens} tokens estimados`
  },
  en: {
    titulo: 'Reduce tokens & usage (PRUNE)', toggle: 'Reduce tokens & usage (PRUNE)',
    descricao: 'Compacts repetitive command output and preserves prompt caching for compatible APIs.',
    preferencia: 'Global preference for all projects.',
    instalar: 'Install Python', verificar: 'Check again', camadas: 'Layers', proxy: 'Cache-safe proxy',
    todas: 'All compatible CLIs', aplicar: 'Apply hooks', remover: 'Remove hooks',
    hooksInfo: 'Ayllu task sessions use these hooks. In Codex, review and trust the hook in the CLI.',
    metricas: 'Recorded savings', seleciona: 'Select a project', projeto: 'Project',
    ativo: 'Active', desligado: 'Off', indisponivel: 'Unavailable', semApi: 'No compatible account',
    iniciando: 'Starting', erroProxy: 'Startup failed', semProjeto: 'Select a project',
    buscando: 'Checking Python…', ausente: 'Python not found', detectado: 'Python',
    precisaPython: 'Full PRUNE requires Python 3.10+. The Skill is available in the meantime.',
    falhaEngine: 'Python was found, but the engine did not respond to the check.',
    semMetricas: 'No usage recorded.', erroMetricas: 'Could not read PRUNE metrics.',
    semConexao: 'Disconnected from the server.', timeout: 'The server took too long to respond.',
    hooksEstado: (n, p) => p ? `${n} installed · ${p} existing files preserved` : `${n} installed`,
    economia: (runs, compactados, bytes, tokens) => `${runs} ${runs === '1' ? 'run' : 'runs'} · ${compactados} compacted · ${bytes} bytes saved · ≈ ${tokens} estimated tokens`
  }
};

export function criarPainelPrune({ $, enviar }) {
  const idioma = navigator.language?.toLowerCase().startsWith('en') ? 'en' : 'pt';
  const m = mensagens[idioma];
  const numero = new Intl.NumberFormat(idioma);
  const el = id => $(`prune-${id}`);
  for (const no of document.querySelectorAll('[data-prune-text]')) no.textContent = m[no.dataset.pruneText];
  el('projeto').setAttribute('aria-label', m.projeto);
  let estado;
  let hooks;
  let seq = 0;
  let timerMetricas;
  const pedidos = new Map();

  function tag(id, texto, ok) {
    const item = el(id);
    item.textContent = texto;
    item.classList.toggle('ok', Boolean(ok));
  }

  function desenhar() {
    const configuracao = pedidos.get('config');
    const ocupado = Boolean(configuracao);
    const pythonOk = estado?.engine || estado?.python.estado === 'pronto';
    const precisaPython = estado?.verificado && ['ausente', 'antigo'].includes(estado.python.estado);
    el('toggle').disabled = !estado || ocupado;
    el('toggle').checked = configuracao?.acao === 'ativar' ? configuracao.dados.ativo : Boolean(estado?.ativo);
    el('verificar').disabled = ocupado;
    el('instalar').hidden = !precisaPython;
    el('python').textContent = estado?.python.versao
      ? `${m.detectado} ${estado.python.versao}`
      : estado?.verificado ? m.ausente : m.buscando;
    el('python-aviso').textContent = precisaPython ? m.precisaPython : estado?.python.estado === 'indisponivel' ? m.falhaEngine : '';
    el('indicador').hidden = !estado?.skill;
    el('indicador').textContent = estado?.engine ? 'PRUNE' : 'PRUNE (Skill)';
    tag('skill', estado?.skill ? m.ativo : m.desligado, estado?.skill);
    tag('engine', estado?.engine ? m.ativo : estado?.ativo ? m.indisponivel : m.desligado, estado?.engine);
    let proxy = m.desligado;
    if (estado?.ativo) {
      if (!estado.engine) proxy = m.indisponivel;
      else if (estado.proxy) proxy = m.ativo;
      else if (!estado.alvos) proxy = m.semApi;
      else proxy = estado.erroProxy ? m.erroProxy : m.iniciando;
    }
    tag('proxy', proxy, estado?.proxy);
    tag('hooks', !el('projeto').value ? m.semProjeto : hooks
      ? m.hooksEstado(hooks.instalados, hooks.preservados) : '—', estado?.ativo && hooks?.instalados);
    const bloqueado = pedidos.has('hooks') || !el('projeto').value || !pythonOk;
    el('aplicar').disabled = bloqueado || !estado?.ativo;
    el('remover').disabled = bloqueado || !hooks?.instalados;
  }

  function solicitar(acao, dados = {}) {
    const canal = acao === 'hooks' ? 'hooks' : acao === 'status' ? 'status' : 'config';
    if (pedidos.has(canal) && canal === 'config') return;
    const requestId = `prune-${++seq}`;
    if (!enviar({ t: 'prune', acao, requestId, ...dados })) {
      el('status').textContent = m.semConexao;
      desenhar();
      return;
    }
    clearTimeout(pedidos.get(canal)?.timer);
    const timer = setTimeout(() => {
      pedidos.delete(canal);
      el('status').textContent = m.timeout;
      desenhar();
    }, 20000);
    pedidos.set(canal, { requestId, timer, acao, dados });
    if (canal !== 'status') el('status').textContent = '';
    desenhar();
  }

  function solicitarHooks(operacao = 'status') {
    if (!el('projeto').value || estado?.python.estado !== 'pronto') return;
    solicitar('hooks', { operacao, projetoId: el('projeto').value, agente: el('agente').value });
  }

  const visivel = () => document.body.classList.contains('config-aberta') && $('pane-prune').classList.contains('ativa');
  function abrir() {
    if (!visivel()) return;
    solicitar('status');
    solicitarHooks();
  }

  function atualizarMetricas() {
    if (!visivel() || !estado?.engine) return;
    clearTimeout(timerMetricas);
    timerMetricas = setTimeout(() => {
      if (visivel()) solicitar('status');
    }, 220);
  }

  function atualizarProjetos(projetos) {
    const seletor = el('projeto');
    const anterior = seletor.value;
    const opcoes = projetos.filter(p => p.pastaValida).map(p => [p.id, p.nome]);
    const chave = JSON.stringify(opcoes);
    if (seletor.dataset.opcoes === chave) return;
    seletor.dataset.opcoes = chave;
    seletor.replaceChildren(new Option(m.seleciona, ''), ...opcoes.map(([id, nome]) => new Option(nome, id)));
    seletor.value = opcoes.some(([id]) => id === anterior) ? anterior : opcoes[0]?.[0] || '';
    if (seletor.value !== anterior) {
      hooks = undefined;
      if (visivel()) solicitarHooks();
    }
    desenhar();
  }

  function receber(evento) {
    if (evento.t === 'pruneEstado') {
      const pronto = estado?.python.estado === 'pronto';
      estado = evento.estado;
      if (!pronto && estado.python.estado === 'pronto' && visivel()) solicitarHooks();
      desenhar();
      return;
    }
    if (evento.t !== 'pruneResultado') return;
    for (const [canal, pedido] of pedidos) {
      if (pedido.requestId !== evento.requestId) continue;
      clearTimeout(pedido.timer);
      pedidos.delete(canal);
      if (canal === 'hooks' && (pedido.dados.projetoId !== el('projeto').value || pedido.dados.agente !== el('agente').value)) break;
      if (!estado || canal === 'config') estado = evento.estado || estado;
      if (!evento.ok) el('status').textContent = evento.erro;
      else if (canal === 'hooks') hooks = evento.hooks;
      else {
        const dados = evento.metricas;
        el('metricas').textContent = evento.erroMetricas ? m.erroMetricas : dados
          ? m.economia(...[dados.runs, dados.compacted_runs, dados.saved_bytes, dados.estimated_tokens_saved].map(item => numero.format(item)))
          : m.semMetricas;
      }
      break;
    }
    desenhar();
  }

  function desconectar() {
    clearTimeout(timerMetricas);
    for (const { timer } of pedidos.values()) clearTimeout(timer);
    pedidos.clear();
    estado = undefined;
    hooks = undefined;
    desenhar();
  }

  for (const id of ['projeto', 'agente']) el(id).onchange = () => {
    hooks = undefined;
    solicitarHooks();
    desenhar();
  };
  el('toggle').onchange = () => solicitar('ativar', { ativo: el('toggle').checked });
  el('verificar').onclick = () => solicitar('verificar');
  el('aplicar').onclick = () => solicitarHooks('aplicar');
  el('remover').onclick = () => solicitarHooks('remover');
  desenhar();
  return { abrir, receber, desconectar, atualizarProjetos, atualizarMetricas };
}
