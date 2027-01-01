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

const SVG_IMAGEM = '<svg class="ico" width="15" height="15" viewBox="0 0 16 16" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.2" y="2.8" width="11.6" height="10.4" rx="1.7"/><circle cx="5.8" cy="6.2" r="1.1"/><path d="M2.6 11.4 6 8.2l2.6 2.4 2-1.8 2.8 2.6"/></svg>';

function limparMensagemIpc(erro) {
  return String(erro?.message || erro || 'Falha ao anexar imagem.')
    .replace(/^Error invoking remote method .*?Error:\s*/, '');
}

function formatarCaminhoLocal(caminho) {
  const txt = String(caminho || '');
  if (window.aylluBridge?.platform === 'win32') return `"${txt.replace(/"/g, '\\"')}" `;
  return `'${txt.replace(/'/g, "'\\''")}' `;
}

function ehMacOs() {
  const plat = window.aylluBridge?.platform || navigator.platform || '';
  return plat === 'darwin' || /mac/i.test(plat);
}

function temArquivosArrastados(dataTransfer) {
  if (!dataTransfer) return false;
  const tipos = Array.from(dataTransfer.types || []);
  if (!tipos.includes('Files')) return false;
  const itens = Array.from(dataTransfer.items || []);
  if (!itens.length) return true;
  return itens.some(item => item.kind === 'file' && (!item.type || item.type.startsWith('image/')));
}

export function criarTerminal({
  configurar, confirmar, esc, retrato,
  aoMudarEstado, aoSelecionarAgente, aoDefinirCliAgente, aoIsolar
}) {
  const bridge = window.aylluBridge?.terminal;
  const el = id => document.getElementById('cli-' + id);
  const screen = el('screen');
  const sessoes = new Map(); // chaveSlot -> sessao (interativa PTY ou delegada em background)
  const interativas = new Map(); // sessaoId -> terminal, sem percorrer todas as abas por pacote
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

  function cliPreferidaAgente(agObj) {
    const conta = agObj && contasAtuais[agObj.conta];
    if (conta) {
      const id = cliIdDaConta(conta);
      return clisConectadas.includes(id) ? id : '';
    }
    return clisConectadas.length === 1 ? clisConectadas[0] : '';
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

  // O terminal interativo continua disponível quando o mesmo agente recebe uma tarefa.
  const slotTarefa = (projetoId, agenteId) => chaveSlot(projetoId, agenteId) + '\0tarefa';
  const sessaoEscolhida = new Map();
  function atual() {
    const slot = slotAtual();
    const escolhida = sessoes.get(sessaoEscolhida.get(projeto?.id));
    if (escolhida && escolhida.agenteId === agenteSelecionado()?.id) return escolhida;
    return sessoes.get(slot) || sessoes.get(slotTarefa(projeto?.id, agenteSelecionado()?.id));
  }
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
    if (!bridge || !projeto || !agObj || !s || s.delegada) {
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
    if (!projeto || !agObj || !novoCliId || atual()?.delegada) return;
    const s = atual();
    if (!s || s.cliId === novoCliId) {
      chave = '';
      exibir();
      if (s && atual() === s && ativo(s)) s.term.focus();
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
        if (atual() === s && ativo(s)) s.term.focus();
        return;
      }
    }
    if (atual() !== s || !ativo(s)) return;
    if (novoCliId !== 'shell') aoDefinirCliAgente?.(agObj.id, novoCliId);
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
    const detalhe = sala && (sala.includes(papel) || agObj?.nome === papel) ? sala : [papel, sala].filter(Boolean).join(' · ');
    const estadoTxt = s?.tarefa ? s.tarefa.resumo : s?.trabalhando ? 'Trabalhando…' : detalhe;
    const sub = el('agent-sub');
    sub.setAttribute('role', 'status');
    const texto = estadoTxt || projeto.nome || '';
    if (sub.textContent !== texto) sub.textContent = texto;
    sub.title = texto;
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
    const selecionada = atual();
    barra.hidden = false;
    barra.replaceChildren(...abertas.map(s => {
      const agObj = agentesDoProjeto().find(a => a.id === s.agenteId);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      const isAtiva = s === selecionada;
      btn.dataset.tipo = s.delegada ? 'tarefa' : 'terminal';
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
      if (s.delegada) btn.insertAdjacentHTML('beforeend', icone('workflow', 13));
      const dot = document.createElement('i');
      dot.className = 'cli-session-dot';
      dot.setAttribute('aria-hidden', 'true');
      btn.append(lbl, dot);
      btn.title = `${agObj?.nome || s.nome} · ${s.nome}${s.trabalhando ? ' (trabalhando)' : ''}`;
      if (s.tarefa?.estado === 'erro' || s.tarefa?.estado === 'desconectada') btn.dataset.estado = 'erro';
      if (s.tarefa) btn.title = [lbl.textContent, s.nome, s.tarefa.resumo].join(' · ');
      btn.setAttribute('aria-label', btn.title);
      btn.onclick = () => {
        if (s.agenteId) selecionarAgente(s.agenteId, { autoAbrir: false, notificar: true, slot: s.slot });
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

  function garantirControlesImagem() {
    const tools = el('tools');
    const closeBtn = el('close');
    let btn = el('anexar-img');
    if (!btn && tools && closeBtn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'cli-anexar-img';
      btn.className = 'ghost-btn cli-img-btn';
      btn.title = 'Anexar imagem ao terminal (Cmd/Ctrl+V ou arraste)';
      btn.setAttribute('aria-label', 'Anexar imagem ao terminal');
      btn.innerHTML = SVG_IMAGEM;
      btn.hidden = true;
      btn.onclick = () => { void escolherImagemNoTerminal(); };
      tools.insertBefore(btn, closeBtn);
    }

    let strip = el('img-strip');
    if (!strip && screen) {
      strip = document.createElement('div');
      strip.id = 'cli-img-strip';
      strip.className = 'cli-img-strip';
      strip.hidden = true;
      strip.setAttribute('role', 'region');
      strip.setAttribute('aria-label', 'Imagens anexadas ao terminal');
      screen.after(strip);
    }

    let overlay = el('drop-overlay');
    if (!overlay && screen) {
      overlay = document.createElement('aside');
      overlay.id = 'cli-drop-overlay';
      overlay.className = 'cli-drop-overlay';
      overlay.hidden = true;
      overlay.setAttribute('aria-hidden', 'true');
      overlay.innerHTML = `<div class="cli-drop-card">${SVG_IMAGEM}<strong>Solte a imagem para enviar ao terminal da IA</strong><small>PNG, JPG, WEBP ou GIF · até 15 MB</small></div>`;
      screen.append(overlay);
    }

    return { btn, strip, overlay };
  }

  function limparObjectUrlImagem(item) {
    if (item?.objectUrl) {
      try { URL.revokeObjectURL(item.objectUrl); } catch {}
      item.objectUrl = '';
    }
  }

  function mostrarAvisoImagem(s, mensagem) {
    if (!s || !ativo(s)) return;
    s.avisoImagem = mensagem;
    clearTimeout(s.timerAvisoImagem);
    s.timerAvisoImagem = setTimeout(() => {
      if (!ativo(s)) return;
      s.avisoImagem = '';
      if (atual() === s) renderizarFaixaImagens();
    }, 4500);
    if (atual() === s) renderizarFaixaImagens();
  }

  function registrarImagemAnexada(s, item) {
    if (!s || !ativo(s) || !item?.caminho) return;
    s.imagens ??= [];
    s.avisoImagem = '';
    clearTimeout(s.timerAvisoImagem);
    s.imagens.push({
      id: crypto.randomUUID(),
      caminho: item.caminho,
      nome: item.nome || item.caminho.split(/[\\/]/).pop() || 'imagem',
      mime: item.mime || 'image/png',
      tamanho: item.tamanho || 0,
      dataUrl: item.dataUrl || '',
      objectUrl: item.objectUrl || ''
    });
    while (s.imagens.length > 12) {
      const removida = s.imagens.shift();
      limparObjectUrlImagem(removida);
    }
    if (atual() === s) renderizarFaixaImagens();
  }

  function renderizarFaixaImagens() {
    const { strip } = garantirControlesImagem();
    if (!strip) return;
    const s = atual();
    const lista = s && !s.delegada ? (s.imagens || []) : [];
    const aviso = s && !s.delegada ? (s.avisoImagem || '') : '';
    if (!lista.length && !aviso) {
      strip.hidden = true;
      strip.replaceChildren();
      return;
    }
    strip.hidden = false;
    const filhos = [];
    if (aviso) {
      const pill = document.createElement('div');
      pill.className = 'cli-img-chip cli-img-erro';
      pill.setAttribute('role', 'status');
      const txt = document.createElement('span');
      txt.className = 'cli-img-nome';
      txt.textContent = aviso;
      txt.title = aviso;
      const fechar = document.createElement('button');
      fechar.type = 'button';
      fechar.className = 'cli-img-remover';
      fechar.setAttribute('aria-label', 'Fechar aviso de imagem');
      fechar.innerHTML = icone('close', 11);
      fechar.onclick = () => {
        s.avisoImagem = '';
        clearTimeout(s.timerAvisoImagem);
        renderizarFaixaImagens();
        if (atual() === s && ativo(s)) s.term.focus();
      };
      pill.append(txt, fechar);
      filhos.push(pill);
    }
    for (const item of lista) {
      const chip = document.createElement('div');
      chip.className = 'cli-img-chip';

      const mainBtn = document.createElement('button');
      mainBtn.type = 'button';
      mainBtn.className = 'cli-img-chip-btn';
      mainBtn.title = `${item.nome}\n${item.caminho}\nClique para inserir o caminho novamente no terminal`;
      mainBtn.setAttribute('aria-label', `Reinserir caminho da imagem ${item.nome} no terminal`);
      const srcThumb = item.dataUrl || item.objectUrl;
      if (srcThumb) {
        const thumb = document.createElement('img');
        thumb.className = 'cli-img-thumb';
        thumb.src = srcThumb;
        thumb.alt = '';
        mainBtn.append(thumb);
      } else {
        mainBtn.insertAdjacentHTML('beforeend', SVG_IMAGEM);
      }
      const nomeEl = document.createElement('span');
      nomeEl.className = 'cli-img-nome';
      nomeEl.textContent = item.nome;
      mainBtn.append(nomeEl);
      mainBtn.onclick = () => {
        if (!ativo(s) || s.delegada) return;
        bridge.escrever(s.id, formatarCaminhoLocal(item.caminho)).catch(erro => {
          mostrarAvisoImagem(s, limparMensagemIpc(erro));
        });
        s.term.focus();
      };

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'cli-img-remover';
      rmBtn.title = 'Ocultar miniatura';
      rmBtn.setAttribute('aria-label', `Ocultar imagem ${item.nome}`);
      rmBtn.innerHTML = icone('close', 11);
      rmBtn.onclick = () => {
        limparObjectUrlImagem(item);
        s.imagens = (s.imagens || []).filter(x => x.id !== item.id);
        renderizarFaixaImagens();
        if (atual() === s && ativo(s)) s.term.focus();
      };

      chip.append(mainBtn, rmBtn);
      filhos.push(chip);
    }
    strip.replaceChildren(...filhos);
  }

  async function anexarArquivosImagem(s, arquivos) {
    if (!s || s.delegada || !ativo(s) || !bridge?.anexarImagem) return;
    const lista = Array.from(arquivos || []);
    if (!lista.length) return;
    let erroRecente = '';
    for (const file of lista) {
      if (!ativo(s)) break;
      try {
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        const res = await bridge.anexarImagem(s.id, { bytes, nome: file.name || 'imagem.png' });
        if (res?.ok && ativo(s)) {
          let objectUrl = '';
          try { objectUrl = URL.createObjectURL(file); } catch {}
          registrarImagemAnexada(s, { ...res, objectUrl });
        } else if (res?.erro) {
          erroRecente = res.erro;
        }
      } catch (erro) {
        erroRecente = limparMensagemIpc(erro);
      }
    }
    if (erroRecente && ativo(s)) mostrarAvisoImagem(s, erroRecente);
    if (atual() === s && ativo(s)) s.term.focus();
  }

  async function colarNoTerminal(s) {
    if (!s || s.delegada || !ativo(s)) return;
    try {
      if (bridge?.colarImagem) {
        const res = await bridge.colarImagem(s.id);
        if (!ativo(s)) return;
        if (res?.ok) {
          registrarImagemAnexada(s, res);
          if (atual() === s) s.term.focus();
          return;
        }
        if (res && !res.vazia && res.erro) {
          mostrarAvisoImagem(s, res.erro);
          if (atual() === s) s.term.focus();
          return;
        }
      }
    } catch (erro) {
      if (ativo(s)) mostrarAvisoImagem(s, limparMensagemIpc(erro));
      if (atual() === s && ativo(s)) s.term.focus();
      return;
    }
    try {
      const texto = await navigator.clipboard?.readText?.();
      if (texto && ativo(s)) s.term.paste(texto);
    } catch {}
  }

  async function escolherImagemNoTerminal() {
    const s = atual();
    if (!s || s.delegada || !ativo(s) || !bridge?.escolherImagem) return;
    try {
      const res = await bridge.escolherImagem(s.id);
      if (!ativo(s)) return;
      if (res?.ok && Array.isArray(res.imagens)) {
        for (const item of res.imagens) registrarImagemAnexada(s, item);
      } else if (res && !res.cancelado && res.erro) {
        mostrarAvisoImagem(s, res.erro);
      }
    } catch (erro) {
      if (ativo(s)) mostrarAvisoImagem(s, limparMensagemIpc(erro));
    } finally {
      if (atual() === s && ativo(s)) s.term.focus();
    }
  }

  function exibir() {
    renderizarCabecalhoAgente();
    renderizarBarraSessoes();
    const { btn: btnAnexar } = garantirControlesImagem();
    const s = atual();
    if (s) s.concluiu = false;
    el('tools').hidden = screen.hidden = !s;
    el('welcome').hidden = !!s;
    for (const aberta of sessoes.values()) aberta.node.hidden = aberta !== s;
    if (btnAnexar) btnAnexar.hidden = !s || s.delegada || !bridge?.escolherImagem;
    renderizarFaixaImagens();
    if (s) {
      const tagModo = s.delegada ? ' · Delegado' : '';
      const marca = s.cliId === 'shell' ? icone('terminal', 15) : (s.cliId ? aiIcon(s.cliId, 15) : '');
      el('running').innerHTML = marca + '<span>' + esc(s.nome + tagModo) + '</span>';
      el('running').title = `${s.nomeAgente ? s.nomeAgente + ' · ' : ''}${s.nome} (${s.pasta})`;
      const escopo = s.delegada ? '' : 'Pasta compartilhada · ';
      el('cwd').textContent = escopo + caminhoCurto(s.pasta);
      el('cwd').title = escopo + s.pasta;
      // A saída delegada é de leitura. Fechar a aba não cancela o processo remoto.
      el('close').hidden = s.delegada && s.trabalhando;
      el('close').textContent = s.delegada ? 'Fechar' : 'Encerrar';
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
    el('branch').title = git?.branch || '';
    el('branch').innerHTML = icone('gitBranch', 14) + '<span>' + esc(git?.branch || '') + '</span>';
    const invalida = !projeto.pastaValida;
    el('compartilhada').hidden = invalida;
    el('isolar').hidden = invalida || !aoIsolar;
    el('isolar').onclick = () => aoIsolar({ agenteId: agObj?.papel === 'codador' ? agObj.id : '', pedido: '' });
    const ordenadas = clisOrdenadasParaAgente(agObj);
    const escolher = ordenadas.length > 1 && !cliPreferidaAgente(agObj);
    el('title').textContent = invalida
      ? 'Pasta indisponível'
      : escolher ? 'Escolha uma IA' : (ordenadas.length ? 'Iniciar sessão' : 'Terminal local');
    const lista = el('agents');
    lista.classList.toggle('escolher-ia', escolher);
    lista.replaceChildren();
    if (invalida) {
      const btn = document.createElement('button');
      btn.textContent = 'Revisar pasta';
      btn.onclick = () => configurar('pane-workspaces');
      lista.append(btn);
    } else {
      for (const [i, id] of [...ordenadas, 'shell'].entries()) {
        const shell = id === 'shell';
        const nome = shell ? 'Terminal' : perfis[id].nome;
        const row = document.createElement('div');
        row.className = 'cli-row';
        row.dataset.cliOpcao = id;
        // O nome e a marca acionam o mesmo botão, sem criar outra parada de teclado.
        const rotulo = document.createElement('label');
        rotulo.htmlFor = i ? 'cli-start-' + id : 'cli-start';
        const detalhe = shell ? 'Shell do sistema' : !i && !escolher && agObj ? 'Padrão do agente' : '';
        rotulo.innerHTML = (shell ? icone('terminal', 19) : aiIcon(id, 19))
          + '<span><span>' + esc(nome) + '</span>' + (detalhe ? '<small>' + detalhe + '</small>' : '') + '</span>';
        row.append(rotulo);
        const acao = retomar => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.innerHTML = icone(retomar ? 'clock' : 'play', 13) + '<span>' + (retomar ? 'Retomar' : 'Iniciar') + '</span>';
          btn.setAttribute('aria-label', (retomar ? 'Retomar' : 'Iniciar terminal') + ' · ' + nome);
          btn.title = retomar ? 'Escolher uma conversa anterior no ' + nome
            : shell ? 'Abrir shell do sistema nesta pasta (suporta seus aliases como codex2)'
            : 'Iniciar ' + nome + ' como ' + (agObj?.nome || 'agente');
          btn.disabled = abrindo.has(slot);
          btn.onclick = () => {
            if (!shell && agObj && cliIdDaConta(contasAtuais[agObj.conta]) !== id) aoDefinirCliAgente?.(agObj.id, id);
            void abrir(id, retomar, agObj?.id);
          };
          row.append(btn);
          return btn;
        };
        if (id === 'codex' || id === 'claude') acao(true);
        const nova = acao(false);
        nova.className = 'cli-new';
        nova.id = rotulo.htmlFor;
        rotulo.title = nova.title;
        lista.append(row);
      }
    }
    const nota = el('note');
    const aviso = avisos.get(slot) || (invalida ? 'Confira se a pasta mudou de lugar.' : '');
    nota.classList.toggle('cli-aviso', !!aviso);
    if (aviso) {
      nota.textContent = aviso;
    } else if (!ordenadas.length) {
      const conectar = document.createElement('button');
      conectar.type = 'button';
      conectar.textContent = 'Conectar IA';
      conectar.onclick = () => configurar('pane-motores');
      nota.replaceChildren('Nenhuma CLI de IA conectada. ', conectar);
    } else {
      nota.textContent = escolher ? 'A IA escolhida será o padrão deste agente no projeto.'
        : agObj?.papel === 'lider' ? 'O Diretor pode delegar tarefas aos especialistas da equipe.' : '';
    }
  }

  function rolarParaGit(alvos) {
    requestAnimationFrame(() => {
      for (const id of alvos) {
        const alvo = document.getElementById(id);
        if (!alvo) continue;
        const reduzir = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
        alvo.scrollIntoView({ behavior: reduzir ? 'auto' : 'smooth', block: 'center' });
        if (typeof alvo.focus === 'function' && alvo.matches('button, [tabindex], input, select, textarea')) {
          alvo.focus({ preventScroll: true });
        }
        return;
      }
    });
  }

  function abrirAlteracoesLocais() {
    const btnArqs = document.getElementById('btn-arqs');
    if (btnArqs && !btnArqs.hidden && !btnArqs.disabled && getComputedStyle(btnArqs).display !== 'none') {
      btnArqs.click();
      return;
    }
    configurar('pane-git');
    rolarParaGit(['git-criar-checkpoint', 'git-status-desc']);
  }

  function abrirHistoricoCommits() {
    configurar('pane-git');
    rolarParaGit(['git-historico-lista', 'git-commits-list']);
  }

  function atualizarContexto() {
    const git = projeto.gitInfo;
    const agObj = agenteSelecionado();
    const head = git?.commits?.[0];
    const alterados = git?.alterados?.length;
    const contexto = el('context');
    const linhas = [];
    if (agObj) {
      linhas.push(['sliders', 'Perfil do agente', 'Instruções, modelo e setor', () => configurar('pane-agentes', agObj.id)]);
    }
    if (alterados) linhas.push(['fileCode', 'Alterações locais', alterados === 30 ? '30 ou mais alterações' : alterados + (alterados === 1 ? ' alteração' : ' alterações'), abrirAlteracoesLocais]);
    if (head) linhas.push(['gitBranch', 'Último commit', head.msg, abrirHistoricoCommits]);
    const html = linhas.map(([ico, legenda, valor]) =>
      '<button type="button">' + icone(ico,16) + '<span>' + esc(legenda) + '<small>' + esc(valor) + '</small></span>' + icone('chevronRight',14) + '</button>').join('');
    const chaveAtual = JSON.stringify([agObj?.id, html]);
    if (chaveContexto === chaveAtual) return;
    chaveContexto = chaveAtual;
    contexto.innerHTML = html;
    Array.from(contexto.children).forEach((btn, i) => {
      btn.title = linhas[i][2];
      btn.onclick = linhas[i][3];
    });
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
    clisConectadas = [...new Set(Object.values(contasAtuais).filter(c => c.adapter === 'cli' && c.pronta !== false).map(c =>
      cliIdDaConta(c)
    ).filter(id => Object.hasOwn(perfis, id)))];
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
    clearTimeout(s.timerAvisoImagem);
    for (const img of s.imagens || []) limparObjectUrlImagem(img);
    s.imagens = [];
    s.observer?.disconnect();
    s.term?.dispose();
    s.node?.remove();
    if (!s.delegada) interativas.delete(s.id);
    sessoes.delete(s.slot);
    if (sessaoEscolhida.get(s.projetoId) === s.slot) sessaoEscolhida.delete(s.projetoId);
    if (aviso) avisos.set(s.slot, aviso);
    if (projeto?.id === s.projetoId) exibir();
    aoMudarEstado?.();
  }

  el('close').onclick = async () => {
    const s = atual();
    if (!s) return;
    if (s.delegada) {
      if (!s.trabalhando) remover(s);
      return;
    }
    const alvo = s.nomeAgente ? `${s.nome} de ${s.nomeAgente}` : s.nome;
    if (!await confirmar('Encerrar terminal', `Finalizar ${alvo} em ${projeto.nome}? Processos em andamento neste terminal poderão ser interrompidos.`)) {
      if (atual() === s && ativo(s)) s.term.focus();
      return;
    }
    try {
      if (!s.delegada) await bridge.fechar(s.id);
      if (ativo(s)) remover(s);
    } catch (erro) { if (ativo(s)) s.term.writeln('\r\n' + erro.message); }
  };

  bridge?.ouvir(evento => {
    const s = interativas.get(evento.sessaoId);
    if (!s) return;
    if (typeof evento.data === 'string') {
      const ate = evento.confirmarAte;
      s.term.write(evento.data, ate ? () => {
        if (ativo(s)) bridge.confirmar(s.id, ate).catch(erro => {
          if (ativo(s)) console.warn('Falha na confirmação do terminal', erro.message);
        });
      } : undefined);
      registrarSaidaViva(s, evento.data);
    } else {
      remover(s, evento.exitCode ? 'Sessão encerrada com código ' + evento.exitCode : '');
    }
  });
  screen.addEventListener('keydown', e => e.stopPropagation());

  let dragProfundidade = 0;
  function definirOverlayArraste(visivel) {
    const { overlay } = garantirControlesImagem();
    if (overlay) overlay.hidden = !visivel;
    screen.classList.toggle('cli-arrastando', Boolean(visivel));
  }
  screen.addEventListener('dragenter', e => {
    const s = atual();
    if (!s || s.delegada || !bridge?.anexarImagem || !temArquivosArrastados(e.dataTransfer)) return;
    e.preventDefault();
    dragProfundidade += 1;
    definirOverlayArraste(true);
  });
  screen.addEventListener('dragover', e => {
    const s = atual();
    if (!s || s.delegada || !bridge?.anexarImagem || !temArquivosArrastados(e.dataTransfer)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    definirOverlayArraste(true);
  });
  screen.addEventListener('dragleave', () => {
    if (!dragProfundidade) return;
    dragProfundidade = Math.max(0, dragProfundidade - 1);
    if (!dragProfundidade) definirOverlayArraste(false);
  });
  screen.addEventListener('drop', e => {
    dragProfundidade = 0;
    definirOverlayArraste(false);
    const s = atual();
    const arquivos = Array.from(e.dataTransfer?.files || []);
    if (!s || s.delegada || !bridge?.anexarImagem || !arquivos.length) return;
    e.preventDefault();
    e.stopPropagation();
    void anexarArquivosImagem(s, arquivos);
  });

  function criarInstanciaXterm(Terminal, FitAddon) {
    const term = new Terminal({
      fontSize: 13.5, lineHeight: 1.24, fontFamily: 'Menlo, Consolas, monospace',
      allowTransparency: true,
      cursorBlink: true, cursorStyle: 'bar', scrollback: 5000,
      theme: { background: 'rgba(0, 0, 0, 0)', foreground: '#f0f0ef', cursor: '#f5bf74', selectionBackground: 'rgba(245, 191, 116, 0.24)' }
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
    if (sessoes.has(slot) || abrindo.has(slot)) return;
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
        imagens: [], avisoImagem: '', timerAvisoImagem: null,
        trabalhando: false, aguardandoResposta: false, bytesTurno: 0, concluiu: false, timerOcioso: null
      };
      sessoes.set(slot, s);
      interativas.set(id, s);
      node.hidden = atual() !== s;
      screen.append(node);
      exibir();
      aoMudarEstado?.();
      term.open(node);
      let ptyAberto = false;
      const falha = err => { if (ativo(s)) term.writeln('\r\n' + err.message); };
      term.onResize(({ cols, rows }) => {
        if (ptyAberto && ativo(s)) bridge.redimensionar(id, cols, rows).catch(falha);
      });
      observer.observe(node);
      if (!node.hidden && node.clientWidth && node.clientHeight) fit.fit();

      const mac = ehMacOs();
      term.attachCustomKeyEventHandler(ev => {
        const tecla = (ev.key || '').toLowerCase();
        const ehColar = tecla === 'v' && (mac
          ? (ev.metaKey && !ev.ctrlKey && !ev.altKey)
          : (ev.ctrlKey && !ev.metaKey && !ev.altKey));
        if (ehColar) {
          if (ev.type === 'keydown') {
            ev.preventDefault();
            void colarNoTerminal(s);
          }
          return false;
        }
        const ehCopiarWinLinux = !mac && tecla === 'c' && ev.ctrlKey && !ev.metaKey && !ev.altKey;
        if (ehCopiarWinLinux && term.hasSelection()) {
          if (ev.type === 'keydown') {
            ev.preventDefault();
            const sel = term.getSelection();
            if (sel) navigator.clipboard?.writeText?.(sel).catch(() => {});
            term.clearSelection();
          }
          return false;
        }
        return true;
      });
      node.addEventListener('paste', e => {
        const imgs = Array.from(e.clipboardData?.files || []).filter(f => f.type?.startsWith('image/'));
        if (!imgs.length || !bridge?.anexarImagem) return;
        e.preventDefault();
        e.stopPropagation();
        void anexarArquivosImagem(s, imgs);
      }, true);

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
      const colsIniciais = Math.max(2, term.cols || 80);
      const rowsIniciais = Math.max(1, term.rows || 24);
      await bridge.abrir({
        projetoId, cliId, sessaoId: id,
        cols: colsIniciais,
        rows: rowsIniciais,
        retomar,
        ...(continuar ? { continuar: true } : {}),
        ...(agenteId ? { agenteId } : {})
      });
      if (!ativo(s)) return;
      ptyAberto = true;
      if (!node.hidden && node.clientWidth && node.clientHeight) fit.fit();
      const colsAtuais = Math.max(2, term.cols || 80);
      const rowsAtuais = Math.max(1, term.rows || 24);
      if (colsAtuais !== colsIniciais || rowsAtuais !== rowsIniciais) {
        bridge.redimensionar(id, colsAtuais, rowsAtuais).catch(falha);
      }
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
    const slot = slotTarefa(evento.projetoId, evento.agenteId);
    const existente = sessoes.get(slot);
    if (existente) return existente;
    if (filaDelegada.has(slot)) return filaDelegada.get(slot);

    const promessa = (async () => {
      const [{ Terminal }, { FitAddon }] = await carregarXterm();
      const agObj = prjAlvo.agentes?.find(a => a.id === evento.agenteId);
      const { term, fit, node, observer } = criarInstanciaXterm(Terminal, FitAddon);
      const s = {
        id: 'delegada-' + evento.execucaoId,
        slot,
        projetoId: evento.projetoId,
        agenteId: evento.agenteId,
        nomeAgente: agObj?.nome || evento.agente || '',
        pasta: prjAlvo.pasta,
        cliId: '',
        nome: evento.motor || 'Agente',
        delegada: true,
        execucaoIdAtual: '',
        viuResposta: false,
        term, fit, observer, node,
        trabalhando: false, concluiu: false
      };
      sessoes.set(slot, s);
      // Nunca muda agentePorProjeto: mantém o usuário na tela em que ele está (ex.: Diretor)!
      node.hidden = atual() !== s;
      screen.append(node);
      term.open(node);
      observer.observe(node);
      if (!node.hidden && node.clientWidth && node.clientHeight) fit.fit();
      // Só o Enter explícito assume o terminal. Uma colagem multilinha não deve disparar a CLI.
      term.onKey(({ domEvent: tecla }) => {
        if (s.tarefa?.estado !== 'ok' || atual() !== s || tecla.key !== 'Enter'
          || tecla.repeat || tecla.altKey || tecla.ctrlKey || tecla.metaKey || tecla.shiftKey) return;
        const terminal = sessoes.get(chaveSlot(s.projetoId, s.agenteId));
        if (terminal) selecionarAgente(s.agenteId, { slot: terminal.slot });
        else if (s.cliId && clisConectadas.includes(s.cliId)) {
          remover(s);
          void abrir(s.cliId, false, s.agenteId, { continuar: true, focarTela: true });
        }
      });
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
    if (!s || !ativo(s)) return;

    if (evento.tipo === 'inicio' || !s.execucaoIdAtual) {
      s.execucaoIdAtual = evento.execucaoId;
      s.cliId = clisConectadas.find(id => perfis[id]?.nome === evento.motor) || '';
      const titulo = (evento.tarefaDelegada || evento.etapa || 'Tarefa').trim().split('\n')[0].slice(0, 240);
      s.tarefa = { titulo, inicio: evento.inicio, runId: evento.runId, estado: 'em-curso', resumo: 'Em execução · ' + titulo };
      s.viuResposta = false;
      s.nome = evento.motor || s.nome;
      definirTrabalhando(s, true);
      s.term.write(`\r\n\x1b[1;36m▸ Tarefa delegada por ${evento.delegadoPor || 'Diretor Executivo'}\x1b[0m\r\n`);
      if (evento.tarefaDelegada) {
        s.term.write(`\x1b[37m  ${normalizarQuebrasTty(evento.tarefaDelegada)}\x1b[0m\r\n\r\n`);
      }
      if (projeto?.id === evento.projetoId) exibir();
    }
    if (s.execucaoIdAtual !== evento.execucaoId) return;
    if (s.tarefa.estado === 'desconectada' && evento.tipo !== 'fim') {
      s.tarefa.estado = 'em-curso';
      s.tarefa.resumo = 'Em execução · ' + s.tarefa.titulo;
      definirTrabalhando(s, true);
    }
    if (evento.tipo === 'comando') {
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
      if (evento.resumoEntrega && !s.viuResposta) s.term.write(normalizarQuebrasTty(evento.resumoEntrega));
      const resultado = evento.estado === 'ok' ? 'Concluída' : evento.estado === 'cancelado' ? 'Interrompida' : 'Falhou';
      s.tarefa.estado = evento.estado;
      s.tarefa.resumo = resultado + ' · ' + s.tarefa.titulo;
      if (evento.estado === 'ok') {
        s.term.write('\r\n\r\n\x1b[1;32m✓ Entrega concluída e enviada ao Diretor\x1b[0m');
        if (sessoes.has(chaveSlot(s.projetoId, s.agenteId))) {
          s.term.write(' (Enter para voltar ao seu terminal)');
        } else if (s.cliId && clisConectadas.includes(s.cliId)) {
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

  function desconectarTarefas() {
    for (const s of sessoes.values()) {
      if (s.tarefa?.estado !== 'em-curso') continue;
      s.tarefa.estado = 'desconectada';
      s.tarefa.resumo = 'Conexão perdida · ' + s.tarefa.titulo;
      definirTrabalhando(s, false);
    }
    if (atual()?.delegada) exibir();
  }

  function selecionarAgente(agenteId, { autoAbrir = false, notificar = false, slot } = {}) {
    if (!bridge || !projeto) return;
    const agObj = agentesDoProjeto().find(a => a.id === agenteId);
    if (!agObj) return;
    agentePorProjeto.set(projeto.id, agObj.id);
    const tarefa = sessoes.get(slotTarefa(projeto.id, agObj.id));
    const preferida = tarefa?.trabalhando || tarefa?.concluiu ? tarefa.slot : chaveSlot(projeto.id, agObj.id);
    sessaoEscolhida.set(projeto.id, slot || preferida);
    chave = '';
    chaveContexto = '';
    exibir();
    atualizarContexto();
    if (notificar) aoSelecionarAgente?.(agObj.id);
    const existente = atual();
    if (existente) {
      requestAnimationFrame(() => {
        if (atual() !== existente || !ativo(existente)) return;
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
    desconectarTarefas,
    cliPreferidaAgente,
    clisDisponiveis: () => clisConectadas.map(id => ({ id, nome: perfis[id]?.nome || id })),
    agenteAtivoId: () => agenteSelecionado()?.id || '',
    qtdSessoesProjeto: projetoId => [...sessoes.values()].filter(s => s.projetoId === projetoId).length,
    tarefaAgente: (projetoId, agenteId) => sessoes.get(slotTarefa(projetoId, agenteId))?.tarefa,
    temSessaoAgente: agenteId => [...sessoes.values()].some(s => s.agenteId === agenteId),
    trabalhandoAgente: agenteId => [...sessoes.values()].some(s => s.agenteId === agenteId && s.trabalhando),
    focar: () => atual() ? atual().term.focus() : el('agents').querySelector('.cli-new,button:only-child')?.focus()
  };
}
