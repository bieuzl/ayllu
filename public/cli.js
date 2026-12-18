import { aiIcon } from './ai-icons.js';
import { icone } from './icons.js?v=2.0.0';

export function caminhoCurto(pasta) {
  const partes = pasta.replace(/[\\/]+$/, '').split(/[\\/]/);
  return partes.length > 3 ? '…/' + partes.slice(-2).join('/') : pasta;
}

const PAPEIS_CURTOS = {
  lider: 'Diretor Geral',
  'engenheiro-de-prompt': 'Eng. de Prompt',
  codador: 'Engenharia',
  revisor: 'Qualidade & QA'
};

function normalizarQuebrasTty(texto) {
  return String(texto || '').replace(/\r?\n/g, '\r\n');
}

export function criarTerminal({
  configurar, confirmar, esc, retrato,
  aoMudarEstado, aoSelecionarAgente, aoDefinirCliAgente
}) {
  const bridge = window.aylluBridge?.terminal;
  const el = id => document.getElementById('cli-' + id);
  const screen = el('screen');
  const sessoes = new Map(); // chaveSlot -> sessao (interativa PTY ou delegada em background)
  const abrindo = new Set(); // chaveSlot
  const avisos = new Map();  // chaveSlot -> msg
  const agentePorProjeto = new Map(); // projetoId -> agenteId
  let moduloXtermPromise = null;
  let projeto, contasAtuais = {}, perfis = {}, clisConectadas = [], chave = '', chaveContexto = '';

  const chaveSlot = (projetoId, agenteId) => `${projetoId}\0${agenteId || '__projeto__'}`;

  function carregarXterm() {
    moduloXtermPromise ??= Promise.all([import('/terminal/xterm.js'), import('/terminal/fit.js')]);
    return moduloXtermPromise;
  }

  function agentesDoProjeto(p = projeto) {
    return p?.agentes || [];
  }

  function agentePadraoProjeto(p = projeto) {
    const lista = agentesDoProjeto(p);
    return lista.find(a => a.papel === 'lider') || lista[0] || null;
  }

  function agenteSelecionado(p = projeto) {
    if (!p) return null;
    const lista = agentesDoProjeto(p);
    if (!lista.length) return null;
    const salvo = agentePorProjeto.get(p.id);
    const achado = salvo && lista.find(a => a.id === salvo);
    if (achado) return achado;
    const padrao = agentePadraoProjeto(p);
    if (padrao) agentePorProjeto.set(p.id, padrao.id);
    return padrao;
  }

  function cliIdDaConta(conta) {
    if (!conta || conta.adapter !== 'cli') return '';
    return conta.cliId || Object.keys(perfis).find(k => perfis[k].aliases?.includes(conta.comando)) || '';
  }

  function cliPreferidaAgente(agObj, p = projeto) {
    const daConta = agObj && cliIdDaConta(contasAtuais[agObj.conta]);
    if (daConta && clisConectadas.includes(daConta)) return daConta;
    const doLider = cliIdDaConta(contasAtuais[agentePadraoProjeto(p)?.conta]);
    if (doLider && clisConectadas.includes(doLider)) return doLider;
    return clisConectadas[0] || '';
  }

  function clisOrdenadasParaAgente(agObj) {
    const pref = cliPreferidaAgente(agObj);
    if (!pref || !clisConectadas.includes(pref)) return [...clisConectadas];
    return [pref, ...clisConectadas.filter(x => x !== pref)];
  }

  function slotAtual() {
    if (!projeto) return '';
    return chaveSlot(projeto.id, agenteSelecionado()?.id);
  }

  const atual = () => sessoes.get(slotAtual());
  const ativo = s => sessoes.get(s.slot) === s;

  function nomeSalaAgente(agObj, p = projeto) {
    if (!agObj) return '';
    return p?.salas?.find(s => s.id === agObj.sala)?.nome || agObj.sala || '';
  }

  function renderizarSeletorCliRapido(agObj) {
    const sel = el('agent-cli');
    if (!sel) return;
    const s = atual();
    // Só exibe a setinha de troca no topo DEPOIS que o terminal já está aberto.
    if (!bridge || !projeto || !agObj || !s) {
      sel.hidden = true;
      return;
    }
    sel.hidden = false;
    const opcoes = [
      ...clisConectadas.map(id => ({ id, nome: perfis[id]?.nome || id })),
      { id: 'shell', nome: 'Terminal' }
    ];
    const atualCli = s.cliId || cliPreferidaAgente(agObj) || 'shell';
    const assinatura = opcoes.map(o => `${o.id}:${o.nome}`).join('|');
    if (sel.dataset.assinatura !== assinatura) {
      sel.dataset.assinatura = assinatura;
      sel.replaceChildren(...opcoes.map(o => new Option(o.nome, o.id)));
    }
    if (opcoes.some(o => o.id === atualCli)) sel.value = atualCli;
  }

  el('agent-cli')?.addEventListener('change', async e => {
    const novoCliId = e.target.value;
    const agObj = agenteSelecionado();
    if (!projeto || !agObj || !novoCliId) return;
    if (novoCliId !== 'shell') aoDefinirCliAgente?.(agObj.id, novoCliId);
    const s = atual();
    if (!s || s.cliId === novoCliId) {
      chave = '';
      exibir();
      return;
    }
    const nomeDestino = novoCliId === 'shell' ? 'Terminal' : (perfis[novoCliId]?.nome || novoCliId);
    if (s.trabalhando) {
      const ok = await confirmar(
        'Trocar terminal do agente',
        `${agObj.nome} está trabalhando agora em ${s.nome}. Deseja encerrar a sessão atual e abrir com ${nomeDestino}?`
      );
      if (!ok) {
        e.target.value = s.cliId;
        return;
      }
    }
    if (!s.delegada) {
      try { await bridge.fechar(s.id); } catch {}
    }
    if (ativo(s)) remover(s);
    await abrir(novoCliId, false, agObj.id);
  });

  function renderizarCabecalhoAgente() {
    const head = el('agent-head');
    const infoBtn = el('agent-info');
    if (!bridge || !head) return;
    const agObj = agenteSelecionado();
    head.hidden = !projeto;
    if (infoBtn) infoBtn.hidden = !agObj;
    renderizarSeletorCliRapido(agObj);
    if (!projeto) return;
    const avatar = el('agent-avatar');
    if (agObj && retrato) {
      avatar.src = retrato(agObj);
      avatar.hidden = false;
    } else {
      avatar.hidden = true;
    }
    el('agent-nome').textContent = agObj ? agObj.nome : (projeto.nome || 'Terminal');
    const sala = nomeSalaAgente(agObj);
    const papel = agObj ? (agObj.especializacao || PAPEIS_CURTOS[agObj.papel] || agObj.papel) : '';
    const s = atual();
    const estadoTxt = s?.trabalhando ? 'Trabalhando…' : [papel, sala].filter(Boolean).join(' · ');
    el('agent-sub').textContent = estadoTxt || projeto.nome || '';
    head.dataset.trabalhando = s?.trabalhando ? 'true' : 'false';
  }

  function renderizarBarraSessoes() {
    const barra = el('sessions');
    if (!barra) return;
    if (!projeto) { barra.hidden = true; barra.replaceChildren(); return; }
    const abertas = [...sessoes.values()].filter(s => s.projetoId === projeto.id);
    if (!abertas.length) {
      barra.hidden = true;
      barra.replaceChildren();
      return;
    }
    const selId = agenteSelecionado()?.id || '__projeto__';
    barra.hidden = false;
    barra.replaceChildren(...abertas.map(s => {
      const agObj = agentesDoProjeto().find(a => a.id === s.agenteId);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      const isAtiva = (s.agenteId || '__projeto__') === selId;
      btn.className = 'cli-session-pill' + (isAtiva ? ' ativa' : '');
      btn.setAttribute('aria-selected', String(isAtiva));
      if (s.agenteId) btn.dataset.sessaoAgente = s.agenteId;
      if (s.trabalhando) btn.dataset.estado = 'trabalhando';
      else if (s.concluiu && !isAtiva) btn.dataset.estado = 'concluiu';
      else btn.dataset.estado = 'ativo';

      if (agObj && retrato) {
        const img = document.createElement('img');
        img.src = retrato(agObj);
        img.alt = '';
        btn.append(img);
      }
      const lbl = document.createElement('span');
      lbl.textContent = agObj?.nome || s.nome;
      const dot = document.createElement('i');
      dot.className = 'cli-session-dot';
      dot.setAttribute('aria-hidden', 'true');
      btn.append(lbl, dot);
      btn.title = `${agObj?.nome || s.nome} · ${s.nome}${s.trabalhando ? ' (trabalhando)' : ''}`;
      btn.onclick = () => {
        if (s.agenteId) selecionarAgente(s.agenteId, { autoAbrir: false, notificar: true });
      };
      return btn;
    }));
  }

  function definirTrabalhando(s, valor) {
    if (s.trabalhando === valor) return;
    s.trabalhando = valor;
    if (!valor && atual() !== s) s.concluiu = true;
    renderizarCabecalhoAgente();
    renderizarBarraSessoes();
    aoMudarEstado?.();
  }

  function registrarSaidaViva(s, chunk) {
    if (!s.aguardandoResposta) return;
    s.bytesTurno = (s.bytesTurno || 0) + chunk.length;
    if (s.bytesTurno > 20) definirTrabalhando(s, true);
    clearTimeout(s.timerOcioso);
    s.timerOcioso = setTimeout(() => {
      s.aguardandoResposta = false;
      s.bytesTurno = 0;
      definirTrabalhando(s, false);
    }, 2400);
  }

  function exibir() {
    renderizarCabecalhoAgente();
    renderizarBarraSessoes();
    const s = atual();
    if (s) s.concluiu = false;
    const temAlgumaNoProjeto = [...sessoes.values()].some(x => x.projetoId === projeto?.id);
    el('tab').classList.toggle('sessao-aberta', temAlgumaNoProjeto);
    el('tools').hidden = screen.hidden = !s;
    el('welcome').hidden = !!s;
    for (const aberta of sessoes.values()) aberta.node.hidden = aberta !== s;
    if (s) {
      const tagModo = s.delegada ? ' · Delegado' : '';
      const marca = s.cliId === 'shell' ? icone('terminal', 15) : (s.cliId ? aiIcon(s.cliId, 15) : '');
      el('running').innerHTML = marca + '<span>' + esc(s.nome + tagModo) + '</span>';
      el('running').title = `${s.nomeAgente ? s.nomeAgente + ' · ' : ''}${s.nome} (${s.pasta})`;
      el('cwd').textContent = caminhoCurto(s.pasta);
      el('cwd').title = s.pasta;
      el('close').textContent = s.delegada && !s.trabalhando ? 'Fechar' : 'Encerrar';
      requestAnimationFrame(() => {
        if (s.node.clientWidth && s.node.clientHeight) s.fit?.fit();
      });
      return;
    }
    if (!projeto) return;
    const agObj = agenteSelecionado();
    const slot = slotAtual();
    el('path').textContent = caminhoCurto(projeto.pasta);
    el('path').title = projeto.pasta;
    const git = projeto.gitInfo;
    el('branch').hidden = !git?.branch;
    el('branch').innerHTML = icone('gitBranch', 14) + esc(git?.branch);
    const invalida = !projeto.pastaValida;
    const ordenadas = clisOrdenadasParaAgente(agObj);
    el('title').textContent = invalida
      ? 'Pasta indisponível'
      : (agObj ? `Terminal de ${agObj.nome}` : 'Abrir terminal');
    const lista = el('agents');
    lista.replaceChildren();
    if (invalida) {
      const btn = document.createElement('button');
      btn.textContent = 'Revisar pasta';
      btn.onclick = () => configurar('pane-workspaces');
      lista.append(btn);
    } else {
      for (const [i, id] of ordenadas.entries()) {
        const nome = perfis[id].nome;
        const row = document.createElement('div');
        row.className = 'cli-row';
        row.dataset.cliOpcao = id;
        row.innerHTML = '<span>' + aiIcon(id, 19) + esc(nome) + '</span>';
        const acao = (label, retomar) => {
          const btn = document.createElement('button');
          btn.textContent = label;
          btn.setAttribute('aria-label', label + ' · ' + nome);
          btn.title = retomar ? 'Escolher uma conversa anterior no ' + nome : 'Iniciar ' + nome + ' como ' + (agObj?.nome || 'agente');
          btn.disabled = abrindo.has(slot);
          btn.onclick = () => {
            if (agObj && cliPreferidaAgente(agObj) !== id) aoDefinirCliAgente?.(agObj.id, id);
            void abrir(id, retomar, agObj?.id);
          };
          row.append(btn);
          return btn;
        };
        if (id === 'codex' || id === 'claude') acao('Retomar', true);
        const nova = acao('Iniciar terminal', false);
        nova.className = 'cli-new';
        if (!i) nova.id = 'cli-start';
        lista.append(row);
      }
      // Opção "Terminal" puro (shell do sistema com aliases locais como codex2, zshrc, etc.)
      const rowShell = document.createElement('div');
      rowShell.className = 'cli-row';
      rowShell.dataset.cliOpcao = 'shell';
      rowShell.innerHTML = '<span>' + icone('terminal', 18) + 'Terminal</span>';
      const btnShell = document.createElement('button');
      btnShell.textContent = 'Iniciar terminal';
      btnShell.className = 'cli-new';
      btnShell.setAttribute('aria-label', 'Iniciar terminal · Terminal');
      btnShell.title = 'Abrir shell do sistema nesta pasta (suporta seus aliases como codex2)';
      btnShell.disabled = abrindo.has(slot);
      if (!ordenadas.length) btnShell.id = 'cli-start';
      btnShell.onclick = () => void abrir('shell', false, agObj?.id);
      rowShell.append(btnShell);
      lista.append(rowShell);
    }
    const sala = nomeSalaAgente(agObj);
    const textoPrompt = agObj?.promptSistema || agObj?.prompt || '';
    const resumoPrompt = textoPrompt ? ` “${textoPrompt.slice(0, 110)}${textoPrompt.length > 110 ? '…' : ''}”` : '';
    el('note').textContent = avisos.get(slot) || (invalida
      ? 'Confira se a pasta mudou de lugar.'
      : agObj?.papel === 'lider'
        ? `Diretor conectado à equipe do Ayllu: ele só aciona os especialistas necessários em segundo plano. Use “Terminal” para rodar comandos ou aliases próprios (ex.: codex2).${resumoPrompt}`
        : agObj
          ? `Perfil de ${agObj.nome}${sala ? ' (' + sala + ')' : ''}. Escolha uma CLI ou “Terminal” abaixo; o terminal só abre quando você iniciar ou quando o Diretor delegar.${resumoPrompt}`
          : 'Escolha uma CLI conectada ou abra o Terminal do sistema nesta pasta.');
  }

  function atualizarContexto() {
    const git = projeto.gitInfo;
    const agObj = agenteSelecionado();
    const head = git?.commits?.[0];
    const alterados = git?.alterados?.length;
    const contexto = el('context');
    const linhas = [];
    if (agObj) {
      const sub = agObj.papel === 'lider'
        ? 'Peça uma entrega ao Diretor: ele delega em segundo plano apenas aos especialistas necessários'
        : 'Personalizar instruções, modelo e setor deste agente';
      linhas.push(['users', `Perfil · ${agObj.nome}`, sub, () => configurar('pane-agentes', agObj.id)]);
    }
    if (alterados) linhas.push(['fileCode', 'Alterações locais', alterados === 30 ? '30 ou mais alterações' : alterados + (alterados === 1 ? ' alteração' : ' alterações'), () => configurar('pane-git')]);
    if (head) linhas.push(['gitBranch', 'Último commit', head.msg, () => configurar('pane-git')]);
    const html = linhas.map(([ico, legenda, valor]) =>
      '<button type="button">' + icone(ico,16) + '<span><small>' + esc(legenda) + '</small>' + esc(valor) + '</span>' + icone('chevronRight',14) + '</button>').join('');
    if (chaveContexto === html) return;
    chaveContexto = html;
    contexto.innerHTML = html;
    Array.from(contexto.children).forEach((btn, i) => { btn.onclick = linhas[i][3]; });
  }

  function sincronizar(p, contas, catalogo, projetosLista) {
    if (!bridge) return;
    projeto = p;
    contasAtuais = contas || {};
    perfis = catalogo || {};
    for (const s of [...sessoes.values()]) {
      const prjVivo = projetosLista.find(x => x.id === s.projetoId && x.pasta === s.pasta);
      const agVivo = !s.agenteId || prjVivo?.agentes?.some(a => a.id === s.agenteId);
      if (!prjVivo || !agVivo) {
        if (!s.delegada) void bridge.fechar(s.id).catch(console.error);
        remover(s);
      }
    }
    clisConectadas = [...new Set(Object.values(contasAtuais).filter(c => c.adapter === 'cli').map(c =>
      cliIdDaConta(c)
    ).filter(id => Object.hasOwn(perfis, id)))];
    el('tab').hidden = !p;
    const agSel = agenteSelecionado(p);
    const nova = JSON.stringify([
      p?.id, p?.pasta, p?.pastaValida, p?.gitInfo?.branch, clisConectadas,
      agSel?.id, agSel?.nome, agSel?.papel, agSel?.especializacao, agSel?.sala, agSel?.conta, agSel?.promptSistema
    ]);
    if (nova !== chave) {
      chave = nova;
      exibir();
    } else {
      renderizarCabecalhoAgente();
      renderizarBarraSessoes();
    }
    if (p) atualizarContexto();
    for (const k of [...avisos.keys()]) {
      const pid = k.split('\0')[0];
      if (!projetosLista.some(x => x.id === pid)) avisos.delete(k);
    }
  }

  function remover(s, aviso) {
    clearTimeout(s.timerOcioso);
    s.observer?.disconnect();
    s.term?.dispose();
    s.node?.remove();
    sessoes.delete(s.slot);
    if (aviso) avisos.set(s.slot, aviso);
    if (projeto?.id === s.projetoId) exibir();
    aoMudarEstado?.();
  }

  el('close').onclick = async () => {
    const s = atual();
    if (!s) return;
    if (s.delegada && !s.trabalhando) {
      remover(s);
      return;
    }
    const alvo = s.nomeAgente ? `${s.nome} de ${s.nomeAgente}` : s.nome;
    if (!await confirmar('Encerrar terminal', `Finalizar ${alvo} em ${projeto.nome}? Processos em andamento neste terminal poderão ser interrompidos.`)) return;
    try {
      if (!s.delegada) await bridge.fechar(s.id);
      if (ativo(s)) remover(s);
    } catch (erro) { if (ativo(s)) s.term.writeln('\r\n' + erro.message); }
  };

  bridge?.ouvir(evento => {
    const s = Array.from(sessoes.values()).find(x => !x.delegada && x.id === evento.sessaoId);
    if (!s) return;
    if (typeof evento.data === 'string') {
      s.term.write(evento.data);
      registrarSaidaViva(s, evento.data);
    } else {
      remover(s, evento.exitCode ? 'Sessão encerrada com código ' + evento.exitCode : '');
    }
  });
  screen.addEventListener('keydown', e => e.stopPropagation());

  function criarInstanciaXterm(Terminal, FitAddon) {
    const term = new Terminal({
      fontSize: 13.5, lineHeight: 1.24, fontFamily: 'Menlo, Consolas, monospace',
      allowTransparency: true,
      cursorBlink: true, cursorStyle: 'bar', scrollback: 5000,
      theme: { background: 'rgba(0, 0, 0, 0)', foreground: '#ececef', cursor: '#fafafa', selectionBackground: 'rgba(120, 140, 175, 0.36)' }
    });
    const fit = new FitAddon();
    const node = document.createElement('div');
    const observer = new ResizeObserver(() => { if (!node.hidden && node.clientWidth && node.clientHeight) fit.fit(); });
    term.loadAddon(fit);
    return { term, fit, node, observer };
  }

  async function abrir(cliId, retomar = false, agIdExplicito, { continuar = false, focarTela = true } = {}) {
    if (!projeto) return;
    const { id: projetoId, pasta } = projeto;
    const agObj = (agIdExplicito && agentesDoProjeto().find(a => a.id === agIdExplicito)) || agenteSelecionado();
    const agenteId = agObj?.id;
    const slot = chaveSlot(projetoId, agenteId);
    const anterior = sessoes.get(slot);
    if (anterior) {
      if (!anterior.delegada) return;
      remover(anterior);
    }
    if (abrindo.has(slot)) return;
    abrindo.add(slot);
    avisos.delete(slot);
    exibir();
    let s;
    try {
      const [{ Terminal }, { FitAddon }] = await carregarXterm();
      const cliValida = cliId === 'shell' || clisConectadas.includes(cliId);
      if (projetoId !== projeto?.id || projeto.pasta !== pasta || !cliValida) return;
      const { term, fit, node, observer } = criarInstanciaXterm(Terminal, FitAddon);
      const id = crypto.randomUUID();
      s = {
        id, slot, projetoId, agenteId, nomeAgente: agObj?.nome || '',
        pasta, cliId, nome: cliId === 'shell' ? 'Terminal' : perfis[cliId].nome, delegada: false,
        term, fit, observer, node,
        trabalhando: false, aguardandoResposta: false, bytesTurno: 0, concluiu: false, timerOcioso: null
      };
      sessoes.set(slot, s);
      node.hidden = atual() !== s;
      screen.append(node);
      exibir();
      aoMudarEstado?.();
      term.open(node);
      if (!node.hidden && node.clientWidth && node.clientHeight) fit.fit();
      const falha = err => { if (ativo(s)) term.writeln('\r\n' + err.message); };
      term.onData(data => {
        if (data.includes('\x03')) {
          s.aguardandoResposta = false;
          clearTimeout(s.timerOcioso);
          s.timerOcioso = setTimeout(() => definirTrabalhando(s, false), 450);
        } else if (data.includes('\r') || data.includes('\n')) {
          s.aguardandoResposta = true;
          s.bytesTurno = 0;
        }
        bridge.escrever(id, data).catch(falha);
      });
      await bridge.abrir({
        projetoId, cliId, sessaoId: id,
        cols: Math.max(40, term.cols || 80),
        rows: Math.max(12, term.rows || 24),
        retomar,
        ...(continuar ? { continuar: true } : {}),
        ...(agenteId ? { agenteId } : {})
      });
      if (!ativo(s)) return;
      term.onResize(({ cols, rows }) => bridge.redimensionar(id, cols, rows).catch(falha));
      observer.observe(node);
      if (focarTela && !el('panel').hidden && atual() === s) term.focus();
    } catch (erro) {
      avisos.set(slot, erro.message.replace(/^Error invoking remote method .*?Error: /, ''));
      if (s && ativo(s)) remover(s);
    } finally {
      abrindo.delete(slot);
      if (projetoId === projeto?.id && !atual()) exibir();
    }
  }

  // Recebe execuções delegadas pelo Diretor (ayllu-equipe) em segundo plano sem roubar a tela atual
  const filaDelegada = new Map();
  async function garantirSessaoDelegada(evento, prjAlvo) {
    const slot = chaveSlot(evento.projetoId, evento.agenteId);
    const existente = sessoes.get(slot);
    if (existente) return existente;
    if (filaDelegada.has(slot)) return filaDelegada.get(slot);

    const promessa = (async () => {
      const [{ Terminal }, { FitAddon }] = await carregarXterm();
      const agObj = prjAlvo.agentes?.find(a => a.id === evento.agenteId);
      const cliId = cliPreferidaAgente(agObj, prjAlvo);
      const { term, fit, node, observer } = criarInstanciaXterm(Terminal, FitAddon);
      const s = {
        id: 'delegada-' + evento.execucaoId,
        slot,
        projetoId: evento.projetoId,
        agenteId: evento.agenteId,
        nomeAgente: agObj?.nome || evento.agente || '',
        pasta: prjAlvo.pasta,
        cliId,
        nome: evento.motor || perfis[cliId]?.nome || 'Agente',
        delegada: true,
        execucaoIdAtual: '',
        viuResposta: false,
        term, fit, observer, node,
        trabalhando: true, aguardandoResposta: false, bytesTurno: 0, concluiu: false, timerOcioso: null
      };
      sessoes.set(slot, s);
      // Nunca muda agentePorProjeto: mantém o usuário na tela em que ele está (ex.: Diretor)!
      node.hidden = atual() !== s;
      screen.append(node);
      term.open(node);
      observer.observe(node);
      if (!node.hidden && node.clientWidth && node.clientHeight) fit.fit();
      term.onData(data => {
        if (!s.trabalhando && (data.includes('\r') || data.includes('\n')) && s.cliId && clisConectadas.includes(s.cliId)) {
          void abrir(s.cliId, false, s.agenteId, { continuar: true, focarTela: true });
        }
      });
      if (projeto?.id === evento.projetoId) exibir();
      aoMudarEstado?.();
      return s;
    })().finally(() => filaDelegada.delete(slot));

    filaDelegada.set(slot, promessa);
    return promessa;
  }

  async function receberExecucaoDelegada(evento, listaProjetos = []) {
    if (!bridge || !evento?.delegado || !evento.agenteId || !evento.projetoId) return;
    const prjAlvo = (projeto?.id === evento.projetoId ? projeto : null) || listaProjetos.find(x => x.id === evento.projetoId);
    if (!prjAlvo) return;
    const s = await garantirSessaoDelegada(evento, prjAlvo);
    if (!s) return;

    if (evento.tipo === 'inicio') {
      s.execucaoIdAtual = evento.execucaoId;
      s.viuResposta = false;
      s.nome = evento.motor || s.nome;
      definirTrabalhando(s, true);
      s.term.write(`\r\n\x1b[1;36m▸ Tarefa delegada por ${evento.delegadoPor || 'Diretor Executivo'}\x1b[0m\r\n`);
      if (evento.tarefaDelegada) {
        s.term.write(`\x1b[37m  ${normalizarQuebrasTty(evento.tarefaDelegada)}\x1b[0m\r\n\r\n`);
      }
      if (projeto?.id === evento.projetoId) exibir();
    } else if (evento.tipo === 'comando' && s.delegada) {
      s.term.write(`\x1b[90m$ ${normalizarQuebrasTty(evento.texto)}\x1b[0m\r\n`);
    } else if (evento.tipo === 'resposta') {
      s.viuResposta = true;
      s.term.write(normalizarQuebrasTty(evento.texto));
    } else if (evento.tipo === 'stdout') {
      // Para CLIs estruturadas (agy/codex), a resposta decodificada já chega em 'resposta'; filtra JSON bruto de protocolo
      const bruto = String(evento.texto || '');
      const pareceJsonProtocolo = /^\s*\{.*"event"|"type"\s*:/.test(bruto);
      if (!pareceJsonProtocolo && !s.viuResposta) {
        s.term.write(normalizarQuebrasTty(bruto));
      }
    } else if (evento.tipo === 'stderr') {
      s.term.write(`\x1b[33m${normalizarQuebrasTty(evento.texto)}\x1b[0m`);
    } else if (evento.tipo === 'fim') {
      if (evento.estado === 'ok') {
        s.term.write('\r\n\r\n\x1b[1;32m✓ Entrega concluída e enviada ao Diretor\x1b[0m');
        if (s.cliId && clisConectadas.includes(s.cliId)) {
          s.term.write(' \x1b[90m(Enter para assumir terminal interativo)\x1b[0m');
        }
        s.term.write('\r\n');
      } else {
        const msg = evento.texto ? `: ${normalizarQuebrasTty(evento.texto)}` : '';
        s.term.write(`\r\n\x1b[1;31m✕ ${evento.estado === 'cancelado' ? 'Interrompido' : 'Falha na execução'}${msg}\x1b[0m\r\n`);
      }
      definirTrabalhando(s, false);
      if (projeto?.id === evento.projetoId) exibir();
    }
  }

  function selecionarAgente(agenteId, { autoAbrir = false, notificar = false } = {}) {
    if (!bridge || !projeto) return;
    const agObj = agentesDoProjeto().find(a => a.id === agenteId);
    if (!agObj) return;
    agentePorProjeto.set(projeto.id, agObj.id);
    chave = '';
    chaveContexto = '';
    exibir();
    atualizarContexto();
    if (notificar) aoSelecionarAgente?.(agObj.id);
    const existente = atual();
    if (existente) {
      requestAnimationFrame(() => {
        existente.fit?.fit();
        existente.term.focus();
      });
      return;
    }
    if (autoAbrir && projeto.pastaValida && clisConectadas.length) {
      const cliId = cliPreferidaAgente(agObj);
      if (cliId) void abrir(cliId, false, agObj.id);
    }
  }

  return {
    ativo: () => Boolean(bridge),
    sincronizar,
    selecionarAgente,
    receberExecucaoDelegada,
    cliPreferidaAgente,
    clisDisponiveis: () => clisConectadas.map(id => ({ id, nome: perfis[id]?.nome || id })),
    agenteAtivoId: () => agenteSelecionado()?.id || '',
    temSessao: projetoId => [...sessoes.values()].some(s => s.projetoId === projetoId),
    qtdSessoesProjeto: projetoId => [...sessoes.values()].filter(s => s.projetoId === projetoId).length,
    temSessaoAgente: agenteId => [...sessoes.values()].some(s => s.agenteId === agenteId),
    trabalhandoAgente: agenteId => [...sessoes.values()].some(s => s.agenteId === agenteId && s.trabalhando),
    disponivel: () => Boolean(bridge && (atual() || clisConectadas.length || projeto)),
    focar: () => atual() ? atual().term.focus() : el('agents').querySelector('.cli-new,button:only-child')?.focus()
  };
}
