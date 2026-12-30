const mensagens = {
  pt: {
    amostra: 'Diagnóstico local', amostraInfo: 'Verifica os arquivos instalados do Prune. A redução do teste fica fora do histórico.',
    testar: 'Testar compactação', testando: 'Testando…', falhaTeste: 'O teste falhou. Verifique o Python e tente de novo.',
    resultado: (a, b, pct) => `${a} → ${b} bytes · ${pct > 0 ? pct + '% de redução' : 'sem redução'}`,
    toggle: 'Prune em todos os projetos', perfil: 'Nível de economia', conexoes: 'Integrações', diagnostico: 'Diagnóstico',
    descricao: 'Use o interruptor da barra superior para ativar o Prune em todos os projetos, inclusive os novos.',
    economico: 'Econômico', economicoInfo: 'Resume testes aprovados e saídas repetitivas. Recomendado para o dia a dia.',
    forte: 'Forte', forteInfo: 'Resume blocos de 5 ou mais linhas INFO, DEBUG ou TRACE. Mantém a primeira e a última.',
    maximo: 'Super forte', maximoInfo: 'Resume blocos a partir de 2 linhas INFO, DEBUG ou TRACE, sem manter exemplos.',
    aviso: 'Ocultar detalhes dos logs pode dificultar o diagnóstico e afetar as respostas dos agentes.',
    confirmar: nivel => 'Usar o modo ' + nivel + ' em todos os projetos?',
    instalar: 'Instalar Python', verificar: 'Verificar novamente', proxy: 'Proxy local de API',
    proxyInfo: 'Conecte uma API OpenAI ou Anthropic e ligue o Prune na barra superior. O proxy local inicia sozinho e compacta saídas de ferramentas compatíveis. Não se aplica às CLIs.',
    todas: 'Todas as CLIs compatíveis', aplicar: 'Aplicar em todos', remover: 'Remover de todos',
    hooksInfo: 'Opcional. Instala arquivos de automação nas pastas atuais para compactar comandos das CLIs. Abra uma nova sessão depois de aplicar. No Codex, autorize o hook.',
    pastas: n => n === 1 ? '1 projeto' : n + ' projetos', falhas: n => n + ' sem acesso',
    soSkill: 'Somente skill', aguarda: 'Aguardando ativação do Prune', global: 'Todos os projetos',
    ativo: 'Ativo', desligado: 'Desligado', indisponivel: 'Indisponível', semApi: 'Sem conta compatível',
    iniciando: 'Iniciando', erroProxy: 'Falha ao iniciar', semProjeto: 'Nenhum projeto com pasta disponível',
    buscando: 'Verificando Python…', ausente: 'Python não encontrado', detectado: 'Python',
    precisaPython: 'O PRUNE completo precisa do Python 3.10+. Você pode usar a Skill enquanto isso.',
    falhaEngine: 'Python encontrado, mas o engine não respondeu à verificação.',
    semMetricas: 'Nenhum uso registrado.', erroMetricas: 'Não foi possível ler as métricas do PRUNE.',
    semConexao: 'Servidor desconectado.', timeout: 'O servidor demorou a responder.',
    painelTitulo: 'Economia com Prune', configurarPrune: 'Configurar Prune', lendoEconomia: 'Consultando a economia…',
    semEconomiaAgente: 'Ainda não há uso registrado neste agente.', tokensPoupados: 'Tokens poupados · estimativa',
    volume: 'Antes → depois', bytesPoupados: 'Saída reduzida', compactadas: 'Execuções compactadas', porFerramenta: 'Por ferramenta',
    hooksEstado: (n, p) => `${n} ${n === 1 ? 'instalado' : 'instalados'}${p ? ` · ${p} arquivos existentes preservados` : ''}`,
  },
  en: {
    amostra: 'Local diagnostic', amostraInfo: 'Checks installed Prune files. Test savings are excluded from the history.',
    testar: 'Test compression', testando: 'Testing…', falhaTeste: 'Test failed. Check Python and try again.',
    resultado: (a, b, pct) => `${a} → ${b} bytes · ${pct > 0 ? pct + '% reduction' : 'no reduction'}`,
    toggle: 'Prune for all projects', perfil: 'Compression level', conexoes: 'Integrations', diagnostico: 'Diagnostics',
    descricao: 'Use the top bar switch to turn on Prune for all projects, including new ones.',
    economico: 'Economy', economicoInfo: 'Summarizes passing tests and repetitive output. Recommended for everyday use.',
    forte: 'Strong', forteInfo: 'Also summarizes runs of at least 5 INFO, DEBUG or TRACE lines. Keeps the first and last.',
    maximo: 'Extra strong', maximoInfo: 'Summarizes runs of at least 2 INFO, DEBUG or TRACE lines without examples.',
    aviso: 'Hiding log details can make troubleshooting harder and affect agent responses.',
    confirmar: nivel => 'Use ' + nivel + ' for all projects?',
    instalar: 'Install Python', verificar: 'Check again', proxy: 'Local API proxy',
    proxyInfo: 'Connect an OpenAI or Anthropic API and turn on Prune in the top bar. The local proxy starts automatically and compresses compatible tool output. Does not apply to CLIs.',
    todas: 'All compatible CLIs', aplicar: 'Apply to all', remover: 'Remove from all',
    hooksInfo: 'Optional. Installs automation files in current project folders to compress CLI commands. Start a new session after applying. Approve the hook in Codex.',
    pastas: n => n === 1 ? '1 project' : n + ' projects', falhas: n => n + ' unavailable',
    soSkill: 'Skill only', aguarda: 'Waiting for Prune to be turned on', global: 'All projects',
    ativo: 'Active', desligado: 'Off', indisponivel: 'Unavailable', semApi: 'No compatible account',
    iniciando: 'Starting', erroProxy: 'Startup failed', semProjeto: 'No project folders available',
    buscando: 'Checking Python…', ausente: 'Python not found', detectado: 'Python',
    precisaPython: 'Full PRUNE requires Python 3.10+. The Skill is available in the meantime.',
    falhaEngine: 'Python was found, but the engine did not respond to the check.',
    semMetricas: 'No usage recorded.', erroMetricas: 'Could not read PRUNE metrics.',
    semConexao: 'Disconnected from the server.', timeout: 'The server took too long to respond.',
    painelTitulo: 'Prune savings', configurarPrune: 'Configure Prune', lendoEconomia: 'Loading savings…',
    semEconomiaAgente: 'No usage recorded for this agent yet.', tokensPoupados: 'Tokens saved · estimate',
    volume: 'Before → after', bytesPoupados: 'Output reduced', compactadas: 'Compacted runs', porFerramenta: 'By tool',
    hooksEstado: (n, p) => p ? `${n} installed · ${p} existing files preserved` : `${n} installed`,
  }
};

export function criarPainelPrune({ $, enviar, pedirConfirmacao, agenteInspecionado }) {
  const idioma = navigator.language?.toLowerCase().startsWith('en') ? 'en' : 'pt';
  const m = mensagens[idioma];
  const numero = new Intl.NumberFormat(idioma);
  const el = id => $(`prune-${id}`);
  for (const no of document.querySelectorAll('[data-prune-text]')) no.textContent = m[no.dataset.pruneText];
  const niveis = document.querySelectorAll('input[name="prune-nivel"]');
  el('toggle').setAttribute('aria-label', m.toggle);
  el('toggle').parentElement.title = m.toggle;
  let projetosValidos = 0;
  let chaveProjetos = '';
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
    const nivel = estado?.nivel || 'economico';
    for (const input of niveis) {
      input.checked = nivel === input.value;
      input.disabled = !estado || ocupado;
    }
    tag('global', !estado ? '—' : estado.engine ? m.ativo : estado.ativo ? m.soSkill : m.desligado, estado?.engine);
    el('aviso').hidden = nivel === 'economico';
    el('aviso').textContent = m.aviso;
    el('proxy-toggle').checked = configuracao?.acao === 'proxy' ? configuracao.dados.ativo : Boolean(estado?.proxyHabilitado);
    el('proxy-toggle').disabled = !estado || ocupado;
    el('verificar').disabled = ocupado;
    el('testar').disabled = ocupado || !pythonOk;
    el('testar').textContent = configuracao?.acao === 'testarCompactacao' ? m.testando : m.testar;
    if (!pythonOk) el('resultado').textContent = '';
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
    if (estado?.proxyHabilitado) {
      if (!estado.ativo) proxy = m.aguarda;
      else if (!estado.engine) proxy = m.indisponivel;
      else if (estado.erroProxy) proxy = m.erroProxy;
      else if (estado.proxy) proxy = m.ativo;
      else proxy = estado.alvos ? m.iniciando : m.semApi;
    }
    const ativo = estado?.engine ? m.ativo : estado?.ativo ? m.soSkill : m.desligado;
    el('resumo-estado').textContent = estado ? [ativo, m.global].join(' · ') : m.lendoEconomia;
    el('resumo-nivel').textContent = estado ? m[nivel] : '—';
    tag('resumo-proxy', estado ? proxy : '—', estado?.proxy && !estado.erroProxy);
    tag('proxy', proxy, estado?.proxy && !estado.erroProxy);
    const resumo = [m.pastas(projetosValidos)];
    if (pedidos.has('hooks')) resumo.push(idioma === 'pt' ? 'Verificando…' : 'Checking…');
    if (hooks) resumo.push(m.hooksEstado(hooks.instalados, hooks.preservados));
    if (hooks?.falhas) resumo.push(m.falhas(hooks.falhas));
    tag('hooks', projetosValidos ? resumo.join(' · ') : m.semProjeto, hooks?.instalados && !hooks.falhas);
    const bloqueado = pedidos.has('hooks') || !projetosValidos || !pythonOk || ocupado;
    el('agente').disabled = pedidos.has('hooks');
    el('aplicar').disabled = bloqueado || !estado?.ativo;
    el('remover').disabled = bloqueado || !hooks?.instalados;
  }

  function desenharEconomia(canal, dados, aviso) {
    const destino = el(canal === 'agente' ? 'agente-economia' : 'total-economia');
    const assinatura = JSON.stringify([dados, aviso]);
    if (destino.dataset.assinatura === assinatura) return;
    destino.dataset.assinatura = assinatura;
    const detalheAberto = destino.querySelector('details')?.open;
    destino.replaceChildren();
    const criarTexto = (tag, classe, texto) => {
      const elemento = document.createElement(tag);
      elemento.className = classe;
      elemento.textContent = texto;
      return elemento;
    };
    if (!dados) {
      destino.append(criarTexto('p', 'prune-economia-nota', aviso || (canal === 'agente' ? m.semEconomiaAgente : m.semMetricas)));
      return;
    }
    const criarLinhas = valores => {
      const lista = document.createElement('dl');
      lista.className = 'prune-economia-linhas';
      for (const [rotulo, valor] of valores) {
        const linha = document.createElement('div');
        linha.append(criarTexto('dt', '', rotulo), criarTexto('dd', '', valor));
        lista.append(linha);
      }
      return lista;
    };
    destino.append(
      criarTexto('strong', 'prune-economia-valor', `≈ ${numero.format(dados.estimated_tokens_saved)}`),
      criarTexto('p', 'prune-economia-nota', m.tokensPoupados),
      criarLinhas([
        [m.volume, `${numero.format(dados.raw_bytes)} → ${numero.format(dados.out_bytes)} B`],
        [m.bytesPoupados, `${numero.format(dados.saved_bytes)} B · ${numero.format(dados.saved_pct)}%`],
        [m.compactadas, `${numero.format(dados.compacted_runs)} / ${numero.format(dados.runs)}`]
      ])
    );
    const ferramentas = Object.entries(dados.tools || {}).filter(([, uso]) => uso.saved_bytes > 0)
      .sort((a, b) => b[1].saved_bytes - a[1].saved_bytes);
    if (!ferramentas.length) return;
    const detalhes = document.createElement('details');
    detalhes.className = 'prune-economia-ferramentas';
    detalhes.open = Boolean(detalheAberto);
    detalhes.append(criarTexto('summary', '', m.porFerramenta), criarLinhas(ferramentas.map(([nome, uso]) => [
      nome, `${numero.format(uso.saved_bytes)} B · ≈ ${numero.format(uso.estimated_tokens_saved)} tok`
    ])));
    destino.append(detalhes);
  }

  function solicitar(acao, dados = {}) {
    const canal = acao === 'economiaAgente' ? 'agente' : acao === 'hooks' ? 'hooks' : acao === 'status' ? 'status' : 'config';
    const pendente = pedidos.get(canal);
    if (pendente && (canal === 'config' || canal === 'status' || (canal === 'agente'
      && pendente.dados.agenteId === dados.agenteId && pendente.dados.projetoId === dados.projetoId))) return;
    const requestId = `prune-${++seq}`;
    if (!enviar({ t: 'prune', acao, requestId, ...dados })) {
      if (canal === 'agente' || canal === 'status') desenharEconomia(canal, null, m.semConexao);
      else el('status').textContent = m.semConexao;
      desenhar();
      return;
    }
    clearTimeout(pedidos.get(canal)?.timer);
    const timer = setTimeout(() => {
      pedidos.delete(canal);
      if (canal === 'agente' || canal === 'status') desenharEconomia(canal, null, m.timeout);
      else el('status').textContent = m.timeout;
      desenhar();
    }, canal === 'hooks' ? Math.max(20000, projetosValidos * 13000) : 20000);
    pedidos.set(canal, { requestId, timer, acao, dados });
    if (canal === 'config' || canal === 'hooks') el('status').textContent = '';
    desenhar();
  }

  function solicitarHooks(operacao = 'status') {
    if (!projetosValidos || estado?.python.estado !== 'pronto') return;
    solicitar('hooks', { operacao, projetoId: '*', agente: el('agente').value });
  }

  const visivel = () => document.body.classList.contains('config-aberta') && $('pane-prune').classList.contains('ativa');
  const resumoVisivel = () => $('pop-prune').classList.contains('aberto');
  function abrir() {
    if (!visivel()) return;
    solicitar('status');
    solicitarHooks();
  }

  function atualizarMetricas() {
    if (!visivel() && !resumoVisivel() && !agenteInspecionado()) return;
    clearTimeout(timerMetricas);
    timerMetricas = setTimeout(consultarMetricasVisiveis, 220);
  }

  function consultarMetricasVisiveis() {
    if (visivel() || resumoVisivel()) solicitar('status');
    const a = agenteInspecionado();
    if (a) solicitar('economiaAgente', { projetoId: a.projetoId, agenteId: a.id });
  }

  function abrirResumo() {
    desenharEconomia('status', null, m.lendoEconomia);
    solicitar('status');
  }

  function abrirAgente() {
    desenharEconomia('agente', null, m.lendoEconomia);
    consultarMetricasVisiveis();
  }

  function atualizarProjetos(projetos) {
    const ids = projetos.filter(p => p.pastaValida).map(p => p.id);
    const chave = JSON.stringify(ids);
    if (chave === chaveProjetos) return;
    chaveProjetos = chave;
    projetosValidos = ids.length;
    hooks = undefined;
    if (visivel()) solicitarHooks();
    desenhar();
  }

  function receber(evento) {
    if (evento.t === 'pruneEstado') {
      const pronto = estado?.python.estado === 'pronto';
      estado = evento.estado;
      if (!pronto && estado.python.estado === 'pronto' && visivel()) solicitarHooks();
      atualizarMetricas();
      desenhar();
      return;
    }
    if (evento.t !== 'pruneResultado') return;
    for (const [canal, pedido] of pedidos) {
      if (pedido.requestId !== evento.requestId) continue;
      clearTimeout(pedido.timer);
      pedidos.delete(canal);
      if (canal === 'hooks' && pedido.dados.agente !== el('agente').value) break;
      if (canal === 'agente') {
        const a = agenteInspecionado();
        if (a?.id === pedido.dados.agenteId && a.projetoId === pedido.dados.projetoId) {
          desenharEconomia('agente', evento.metricas, !evento.ok || evento.erroMetricas ? m.erroMetricas : '');
        }
        break;
      }
      if (!estado || canal === 'config') estado = evento.estado || estado;
      if (pedido.acao === 'testarCompactacao') {
        const { antes, depois } = evento.amostra || {};
        el('resultado').textContent = evento.ok && antes > 0 && depois > 0
          ? m.resultado(numero.format(antes), numero.format(depois), Math.round((1 - depois / antes) * 100)) : m.falhaTeste;
        break;
      }
      if (!evento.ok) {
        el('status').textContent = evento.erro;
        if (canal === 'status') desenharEconomia('status', null, m.erroMetricas);
      }
      else if (canal === 'hooks') hooks = evento.hooks;
      else {
        const dados = evento.metricas;
        desenharEconomia('status', dados, evento.erroMetricas ? m.erroMetricas : '');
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
    for (const canal of ['status', 'agente']) desenharEconomia(canal, null, m.semConexao);
    desenhar();
  }

  el('agente').onchange = () => {
    hooks = undefined;
    solicitarHooks();
    desenhar();
  };
  for (const input of niveis) input.onchange = async () => {
    const nivel = input.value;
    desenhar();
    if (nivel !== 'economico' && !await pedirConfirmacao(m.confirmar(m[nivel]), m[nivel + 'Info'] + ' ' + m.aviso)) {
      el(estado?.nivel || 'economico').focus();
      return;
    }
    el('resultado').textContent = '';
    solicitar('nivel', { nivel });
  };
  el('proxy-toggle').onchange = () => solicitar('proxy', { ativo: el('proxy-toggle').checked });
  el('toggle').onchange = () => solicitar('ativar', { ativo: el('toggle').checked });
  el('testar').onclick = () => {
    el('resultado').textContent = '';
    solicitar('testarCompactacao');
  };
  el('verificar').onclick = () => solicitar('verificar');
  el('aplicar').onclick = () => solicitarHooks('aplicar');
  el('remover').onclick = () => solicitarHooks('remover');
  setInterval(consultarMetricasVisiveis, 5000);
  desenhar();
  return { abrir, abrirResumo, abrirAgente, receber, desconectar, atualizarProjetos, atualizarMetricas };
}
