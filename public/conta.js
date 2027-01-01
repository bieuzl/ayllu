import { renderizarAvatar } from './foto-perfil.js';
import { criarEspacos } from './espacos.js';

const HANDLE_RE = /^[a-z0-9][a-z0-9._-]{1,22}[a-z0-9]$/;

function limparHandle(valor) {
  return String(valor || '').trim().replace(/^@+/, '').toLowerCase();
}

export function criarPerfil({ $, projetos, abrirProjeto, compartilhar, agente, abrirConfiguracao }) {
  const bridge = window.aylluBridge;
  const menus = [['conta-abrir','menu-ayllu']];
  if (bridge?.conta) menus.push(['equipe-ativa','menu-equipes']);
  // Popovers nativos mantêm Escape, clique fora e restauração do foco.
  for (const [botao, painel] of menus) {
    const gatilho = $(botao);
    const pop = $(painel);
    function posicionar() {
      if (!pop.matches(':popover-open')) return;
      const x = Math.max(8, Math.min(gatilho.getBoundingClientRect().left, innerWidth - pop.offsetWidth - 8));
      pop.style.setProperty('--menu-x', x + 'px');
    }
    pop.addEventListener('toggle', posicionar);
    window.addEventListener('resize', posicionar);
    pop.addEventListener('keydown', ev => {
      if (!['ArrowDown','ArrowUp'].includes(ev.key)) return;
      ev.preventDefault();
      const itens = [...pop.querySelectorAll('button:enabled')].filter(b => b.getClientRects().length);
      const atual = itens.indexOf(document.activeElement);
      const destino = ev.key === 'ArrowDown' ? atual + 1 : atual <= 0 ? itens.length - 1 : atual - 1;
      itens[destino % itens.length]?.focus();
    });
    gatilho.addEventListener('keydown', ev => {
      if (ev.key !== 'ArrowDown') return;
      ev.preventDefault();
      pop.showPopover({ source: gatilho });
      [...pop.querySelectorAll(':scope > button:enabled')].find(b => b.getClientRects().length)?.focus();
    });
  }
  const menu = $('menu-ayllu');
  const irPara = pane => {
    menu.hidePopover();
    abrirConfiguracao?.(pane);
  };
  if ($('tab-btn-config')) $('tab-btn-config').onclick = () => irPara('pane-geral');
  $('conta-preferencias').onclick = () => irPara(bridge?.conta ? 'pane-perfil' : 'pane-geral');
  $('conta-atualizacoes').onclick = () => irPara('pane-atualizacoes');
  menu.querySelector('.identidade-barra').hidden = !bridge?.conta;
  $('conta-preferencias').hidden = false;
  if (!bridge?.conta) return null;
  const el = id => $('conta-' + id);
  const dialog = el('entrada');
  const handleForm = el('handle-form');
  const handleCampo = el('handle-campo');
  const nomeCampo = el('nome-campo');
  const handleSalvar = el('handle-salvar');
  const handleAvatar = el('handle-avatar');
  const marca = el('marca');
  const canvasLuz = dialog.querySelector('.entrada-luz');
  const reduzir = matchMedia('(prefers-reduced-motion: reduce)');
  const repetir = el('repetir');

  let perfil = null;
  let nuvem = true;
  let continuar = null;
  let ocupado = false;
  let geracao = 0;
  let quadroLuz = 0;
  let inicioLuz = 0;
  let metodos = ['github'];
  let avisoPendente = '';
  let etapa = 'opcoes';
  let iniciarChamado = false;
  let abrirEspacosApos = false;

  const estrelasLuz = (() => {
    let s = 2026;
    const r = () => (s = s * 16807 % 2147483647) / 2147483647;
    const lista = [];
    while (lista.length < 46) {
      const u = .03 + r() * .94, v = .02 + r() * .20;
      if (v > .065 && Math.abs(u - .31) < (v - .045) * 1.15) continue;
      lista.push([u, v, .35 + r() * .65, .9 + r() * 1.7, r() * Math.PI * 2]);
    }
    return lista;
  })();

  function pararLuz() {
    if (quadroLuz) { cancelAnimationFrame(quadroLuz); quadroLuz = 0; }
    if (canvasLuz) { canvasLuz.width = 0; canvasLuz.height = 0; }
  }

  function desenharLuz(agora) {
    quadroLuz = 0;
    if (!dialog.open || reduzir.matches || !canvasLuz) { pararLuz(); return; }
    const ctx = canvasLuz.getContext('2d');
    if (!ctx) return;
    const rect = canvasLuz.getBoundingClientRect();
    const cw = rect.width, ch = rect.height;
    if (cw < 2 || ch < 2) { quadroLuz = requestAnimationFrame(desenharLuz); return; }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bw = Math.round(cw * dpr), bh = Math.round(ch * dpr);
    if (canvasLuz.width !== bw || canvasLuz.height !== bh) { canvasLuz.width = bw; canvasLuz.height = bh; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    const posY = window.innerWidth <= 760 ? .38 : .5;
    const esc = Math.max(cw / 1122, ch / 1402);
    const dw = 1122 * esc, dh = 1402 * esc, ox = (cw - dw) * .5, oy = (ch - dh) * posY;
    const ix = u => ox + u * dw, iy = v => oy + v * dh;
    const t = Math.max(0, (agora - inicioLuz) / 1000);
    ctx.fillStyle = '#e1f8ff';
    for (const [u, v, brilho, vel, fase] of estrelasLuz) {
      const x = ix(u), y = iy(v);
      if (x < 0 || x > cw || y < 0 || y > ch) continue;
      const a = brilho * (.24 + .56 * (.5 + .5 * Math.sin(t * vel + fase)));
      ctx.globalAlpha = a;
      ctx.fillRect(x, y, 1.3, 1.3);
      if (brilho > .76 && a > .52) {
        ctx.globalAlpha = a * .42;
        ctx.fillRect(x - 1.6, y + .2, 4.5, .8);
        ctx.fillRect(x + .2, y - 1.6, .8, 4.5);
      }
    }
    const sx = ix(.76), sy = iy(.342), raio = dw * .27;
    const pulso = .84 + .16 * Math.sin(t * 1.35);
    const halo = ctx.createRadialGradient(sx, sy, 2, sx, sy, raio);
    halo.addColorStop(0, `rgba(255,212,136,${(.22 * pulso).toFixed(3)})`);
    halo.addColorStop(.36, `rgba(252,145,56,${(.095 * pulso).toFixed(3)})`);
    halo.addColorStop(1, 'rgba(247,134,60,0)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = halo;
    ctx.fillRect(sx - raio, sy - raio, raio * 2, raio * 2);
    const topo = iy(.505), base = iy(.785), alt = base - topo;
    if (base > 0 && topo < ch && alt > 4) {
      ctx.fillStyle = '#ffd488';
      const fatorW = dw / 420;
      for (let y = 0; y < alt; y += 3) {
        const py = topo + y;
        if (py < 0 || py > ch) continue;
        const f = y / alt;
        const onda = Math.sin(y * .42 + t * 2.4) + Math.cos(y * .17 - t * 1.8) * .75;
        const dx = onda * (1.6 + f * 4.2);
        const largo = (10 + f * 21 + onda * 2.8) * fatorW;
        ctx.globalAlpha = (.30 * Math.exp(-f * 2.05) + .05) * (.62 + .38 * Math.sin(y * .65 + t * 2.4));
        ctx.fillRect(sx - largo + dx, py, largo * 2, 1.5);
      }
    }
    ctx.globalAlpha = 1;
    quadroLuz = requestAnimationFrame(desenharLuz);
  }

  function iniciarLuz() {
    if (!canvasLuz || reduzir.matches || !dialog.open || quadroLuz) return;
    inicioLuz = typeof window.__aylluAmanhecerInicio === 'number' ? window.__aylluAmanhecerInicio : performance.now();
    quadroLuz = requestAnimationFrame(desenharLuz);
  }

  function trocarVista(alvo) {
    if (!alvo || reduzir.matches || !dialog.open) return;
    alvo.classList.remove('entrada-troca');
    void alvo.offsetWidth;
    alvo.classList.add('entrada-troca');
  }

  function podeFecharEntrada() {
    return Boolean(perfil && (perfil.handle || perfil.offline) && !continuar);
  }

  dialog.addEventListener('close', () => {
    pararLuz();
    dialog.classList.remove('da-abertura');
    el('opcoes').classList.remove('entrada-troca');
    handleForm.classList.remove('entrada-troca');
  });

  reduzir.addEventListener('change', () => {
    if (reduzir.matches) pararLuz();
    else if (dialog.open) iniciarLuz();
  });

  async function pedir(acao, dados = {}) {
    const r = await bridge.conta({ acao, ...dados });
    if (r.sessaoEncerrada && perfil) {
      espacos.encerrar();
      atualizar({ perfil: null, nuvem });
      avisoPendente = r.erro || '';
      entrar();
    }
    if (!r.ok) throw new Error(r.erro || 'Não foi possível concluir a ação.');
    return r.dados;
  }

  async function executarReconectar() {
    const resposta = await pedir('reconectar');
    atualizar(resposta);
    if (perfil && !perfil.handle && !perfil.offline) {
      entrar();
    }
    return { perfil, nuvem, offline: Boolean(perfil?.offline) };
  }

  async function executarSair() {
    const resposta = await pedir('sair');
    espacos.encerrar();
    atualizar(resposta);
    avisoPendente = resposta?.aviso || '';
    entrar();
  }

  const espacos = criarEspacos({
    $, pedir, projetos, abrirProjeto, compartilhar, agente,
    reconectar: executarReconectar
  });

  function atualizar(estado = {}) {
    const offline = Boolean(estado?.offline ?? estado?.perfil?.offline);
    perfil = estado?.perfil ? { ...estado.perfil, offline } : null;
    if (typeof estado?.nuvem === 'boolean') nuvem = estado.nuvem;

    const btnAbrir = el('abrir');
    if (btnAbrir) {
      btnAbrir.classList.toggle('conectado', Boolean(perfil));
      btnAbrir.classList.toggle('offline', Boolean(perfil?.offline));
      const handleTxt = perfil?.handle ? ` (@${perfil.handle})` : '';
      const offlineTxt = perfil?.offline ? ' · Modo offline' : '';
      const titulo = perfil ? `${perfil.nome}${handleTxt}${offlineTxt} · Menu do Ayllu` : 'Entrar no Ayllu';
      btnAbrir.title = titulo;
      btnAbrir.setAttribute('aria-label', titulo);
    }
    el('seta').hidden = false;
    el('menu').hidden = false;
    el('nome').textContent = perfil?.nome || 'Ayllu';
    el('id').textContent = perfil?.handle ? '@' + perfil.handle : '';
    el('id').title = el('id').textContent;
    el('offline').hidden = !perfil?.offline;
    el('copiar').hidden = !perfil?.handle;
    renderizarAvatar($('conta-avatar'), perfil?.avatarUrl, perfil?.nome);

    for (const id of ['equipe-apelido', 'equipe-visitante']) {
      const input = $(id);
      if (!input) continue;
      if (!input.value || input.value === input.dataset.perfil) {
        input.value = (perfil?.nome || '').slice(0, 60);
      }
      input.dataset.perfil = (perfil?.nome || '').slice(0, 60);
    }

    window.dispatchEvent(new CustomEvent('ayllu:perfil-atualizado', {
      detail: { perfil, nuvem, offline }
    }));
  }

  function opcoes() {
    etapa = 'opcoes';
    marca.hidden = false;
    handleAvatar.hidden = true;
    handleForm.hidden = true;
    el('opcoes').hidden = false;
    el('fechar').hidden = !podeFecharEntrada();
    el('titulo').textContent = 'Entrar no Ayllu';
    el('descricao').textContent = 'Escolha como quer acessar sua conta.';
    el('status').textContent = '';
    for (const id of ['github', 'google']) {
      el(id).hidden = !metodos.includes(id);
      el(id).classList.toggle('primaria', id === metodos[0]);
    }
    repetir.hidden = true;
  }

  function mostrarEtapaHandle(animar = true) {
    etapa = 'handle';
    marca.hidden = true;
    handleAvatar.hidden = false;
    renderizarAvatar(handleAvatar, perfil?.avatarUrl, perfil?.nome);
    el('opcoes').hidden = true;
    repetir.hidden = true;
    el('cancelar').hidden = true;
    handleForm.hidden = false;
    el('fechar').hidden = true;
    el('titulo').textContent = 'Seu perfil no Ayllu';
    el('descricao').textContent = 'Sua equipe usa o @ para encontrar você e enviar convites.';
    el('status').textContent = '';
    handleCampo.disabled = false;
    nomeCampo.disabled = false;
    handleSalvar.disabled = false;

    const sugerido = limparHandle(perfil?.sugerido || perfil?.handle || '');
    handleCampo.value = sugerido;
    nomeCampo.value = (perfil?.nome || '').slice(0, 64);

    if (animar) trocarVista(handleForm);
    handleCampo.focus({ preventScroll: true });

    if (!sugerido) {
      const vez = ++geracao;
      void pedir('perfilConsultar').then(res => {
        if (vez !== geracao || etapa !== 'handle') return;
        const sug = limparHandle(res?.sugerido || res?.perfil?.handle || '');
        if (sug && !handleCampo.value.trim()) handleCampo.value = sug;
        if (res?.perfil?.nome && !nomeCampo.value.trim()) nomeCampo.value = res.perfil.nome.slice(0, 64);
        if (res?.perfil?.avatarUrl && !perfil?.avatarUrl) {
          perfil = { ...perfil, avatarUrl: res.perfil.avatarUrl };
          renderizarAvatar(handleAvatar, perfil.avatarUrl, perfil.nome);
        }
      }).catch(() => {});
    }
  }

  async function consultarMetodos() {
    const vez = ++geracao;
    metodos = nuvem ? [] : ['github'];
    opcoes();
    if (nuvem) {
      el('status').textContent = 'Consultando as formas de entrada…';
      try {
        const ativos = await pedir('metodos');
        if (vez !== geracao) return;
        metodos = Array.isArray(ativos) ? ativos.filter(m => m === 'github' || m === 'google') : [];
        opcoes();
        if (!metodos.length) {
          el('status').textContent = 'Nenhum método de entrada está disponível no momento.';
          repetir.hidden = false;
          return;
        }
      } catch (e) {
        if (vez !== geracao) return;
        el('status').textContent = e.message;
        repetir.hidden = false;
        return;
      }
    }
    el('status').textContent = avisoPendente;
    avisoPendente = '';
    if (dialog.open && metodos.length) {
      el(metodos[0]).focus({ preventScroll: true });
    }
  }

  repetir.onclick = consultarMetodos;

  function entrar(proximo, opcs = {}) {
    if (proximo) continuar = proximo;
    abrirEspacosApos = Boolean(opcs?.abrirEspacos);
    el('fechar').hidden = !podeFecharEntrada();
    const encerrada = window.__aylluAberturaEncerrada;
    const recente = typeof encerrada === 'number' && encerrada > 0 && (performance.now() - encerrada) <= 1200;
    const daAbertura = !reduzir.matches && (Boolean(opcs?.daAbertura) || recente);
    if (recente || opcs?.daAbertura) window.__aylluAberturaEncerrada = 0;

    if (!dialog.open) {
      dialog.classList.toggle('da-abertura', daAbertura);
      dialog.showModal();
    }
    iniciarLuz();

    if (perfil && !perfil.handle && !perfil.offline) {
      mostrarEtapaHandle(false);
    } else {
      void consultarMetodos();
    }
  }

  function terminar(forcar = false) {
    if (!dialog.open) return;
    if (!forcar && !podeFecharEntrada()) return;
    geracao++;
    if (ocupado) void pedir('cancelar').catch(() => {});
    aguardar(false);
    dialog.close();
    const proximo = continuar;
    continuar = null;
    if (proximo) proximo();
  }

  function aguardar(valor, mensagem = 'Aguardando confirmação…') {
    ocupado = valor;
    for (const id of ['github', 'google']) el(id).disabled = valor;
    handleCampo.disabled = valor;
    nomeCampo.disabled = valor;
    handleSalvar.disabled = valor;
    el('cancelar').hidden = !valor || etapa === 'handle';
    el('status').textContent = valor ? mensagem : '';
  }

  async function autenticar(acao) {
    if (ocupado) return;
    const versao = ++geracao;
    aguardar(true, 'Abrindo o navegador para concluir a entrada…');
    try {
      const r = await pedir(acao);
      if (versao !== geracao) return;
      aguardar(false);
      atualizar(r);
      if (perfil && !perfil.handle && !perfil.offline) {
        mostrarEtapaHandle(true);
        return;
      }
      const mostrar = abrirEspacosApos && !continuar;
      abrirEspacosApos = false;
      terminar(true);
      if (mostrar && perfil) espacos.abrir({ ...perfil, nuvemDisponivel: nuvem });
    } catch (e) {
      if (versao !== geracao) return;
      aguardar(false);
      el('status').textContent = e.message;
    }
  }

  handleCampo.addEventListener('input', () => {
    const pos = handleCampo.selectionStart;
    const limpo = handleCampo.value.replace(/^@+/, '').toLowerCase();
    if (limpo !== handleCampo.value) {
      handleCampo.value = limpo;
      if (typeof pos === 'number') handleCampo.setSelectionRange(Math.max(0, pos - 1), Math.max(0, pos - 1));
    }
    if (el('status').textContent) el('status').textContent = '';
  });

  handleForm.onsubmit = async ev => {
    ev.preventDefault();
    if (ocupado) return;
    const handle = limparHandle(handleCampo.value);
    const nome = nomeCampo.value.trim().slice(0, 64);
    handleCampo.value = handle;
    if (!HANDLE_RE.test(handle)) {
      el('status').textContent = 'Use de 3 a 24 caracteres: letras minúsculas, números, ponto, _ ou -, começando e terminando com letra ou número.';
      handleCampo.focus();
      return;
    }
    if (!nome) {
      el('status').textContent = 'Informe seu nome de exibição.';
      nomeCampo.focus();
      return;
    }
    const versao = ++geracao;
    aguardar(true, 'Salvando seu perfil…');
    try {
      const res = await pedir('perfilSalvar', { handle, nome });
      if (versao !== geracao) return;
      aguardar(false);
      const atualizado = res?.perfil || {};
      atualizar({
        perfil: {
          ...perfil,
          ...atualizado,
          handle: atualizado.handle || handle,
          nome: atualizado.nome || nome,
          offline: false
        },
        nuvem
      });
      const mostrar = abrirEspacosApos && !continuar;
      abrirEspacosApos = false;
      terminar(true);
      if (mostrar && perfil) espacos.abrir({ ...perfil, nuvemDisponivel: nuvem });
    } catch (e) {
      if (versao !== geracao) return;
      aguardar(false);
      el('status').textContent = e.message;
      handleCampo.focus();
    }
  };

  bridge.codigoConta?.(valor => {
    if (!dialog.open || !ocupado || etapa !== 'opcoes') return;
    el('status').textContent = 'Digite ' + valor + ' no GitHub para autorizar a entrada.';
  });

  el('cancelar').onclick = () => {
    geracao++;
    void pedir('cancelar').catch(() => {});
    aguardar(false);
    opcoes();
  };

  el('fechar').onclick = () => terminar(false);
  dialog.oncancel = ev => {
    ev.preventDefault();
    if (podeFecharEntrada()) terminar(false);
  };

  for (const k of ['github', 'google']) {
    el(k).onclick = () => autenticar(k);
  }

  const pronto = pedir('estado')
    .then(r => { atualizar(r); return r.aviso || ''; })
    .catch(() => { atualizar({ perfil: null, nuvem: true }); return 'Conta indisponível. Tente novamente mais tarde.'; });

  async function abrirEspacos(espacoId) {
    const aviso = await pronto;
    if (perfil && (perfil.handle || perfil.offline)) {
      espacos.abrir({ ...perfil, nuvemDisponivel: nuvem }, espacoId);
    } else {
      avisoPendente ||= aviso || '';
      entrar(null, { abrirEspacos: true });
    }
  }

  const equipes = $('equipe-ativa');
  equipes.hidden = false;
  equipes.popoverTargetElement = $('menu-equipes');
  equipes.setAttribute('aria-controls','menu-equipes');
  equipes.removeAttribute('aria-haspopup');
  el('menu').onclick = () => {
    $('menu-equipes').hidePopover();
    void abrirEspacos();
  };
  menu.addEventListener('beforetoggle', () => { el('recado').textContent = ''; });
  el('copiar').onclick = async () => {
    if (!perfil?.handle) return;
    try {
      await navigator.clipboard.writeText('@' + perfil.handle);
      el('recado').textContent = 'Identificador copiado';
    } catch {
      el('recado').textContent = 'Selecione o @ para copiar.';
    }
  };

  // Garante login na inicialização mesmo quando o usuário já tem projetos e o onboarding não chama iniciar().
  const verificarNaAbertura = async (daAbertura = false) => {
    const aviso = await pronto;
    setTimeout(() => {
      if (iniciarChamado || dialog.open) return;
      if (perfil && (perfil.handle || perfil.offline)) return;
      avisoPendente ||= aviso || '';
      entrar(null, { daAbertura });
    }, 80);
  };
  const abertura = $('abertura');
  if (abertura?.open) {
    abertura.addEventListener('close', () => { void verificarNaAbertura(true); }, { once: true });
  } else {
    void verificarNaAbertura(false);
  }

  return {
    pronto,
    pedir,
    obterEstado: () => ({ perfil, nuvem, offline: Boolean(perfil?.offline) }),
    atualizarEstado: estado => atualizar(estado),
    reconectar: executarReconectar,
    abrirEspacos,
    recarregarEspacos: () => espacos.recarregarSeAberto?.(),
    abrirEntrada: (opcs = {}) => entrar(null, opcs),
    sair: async () => {
      await espacos.pararAtividade?.();
      await executarSair();
    },
    async iniciar(proximo, opcs) {
      iniciarChamado = true;
      const aviso = await pronto;
      if (perfil && (perfil.handle || perfil.offline)) return proximo?.();
      avisoPendente ||= aviso || '';
      entrar(proximo, opcs);
    }
  };
}
