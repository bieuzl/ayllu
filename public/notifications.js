import { renderizarAvatar } from './foto-perfil.js';

const PAPEIS = {
  proprietario: 'Proprietário',
  admin: 'Administrador',
  colaborador: 'Colaborador',
  observador: 'Observador'
};

const ICONE_UPDATE = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.8v7.4M5.2 7.5 8 10.3l2.8-2.8"/><path d="M3 12.8h10"/></svg>';
const ICONE_EQUIPE = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6.2" cy="5.5" r="2.2"/><path d="M2.4 13c.4-2.1 1.9-3.3 3.8-3.3S9.6 10.9 10 13"/><circle cx="11.2" cy="6" r="1.7"/><path d="M11.6 9.8c1.3.2 2.2 1.2 2.5 2.8"/></svg>';
const ICONE_SINO = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.2 6.8a3.8 3.8 0 0 1 7.6 0c0 2.7.9 3.8 1.5 4.4H2.7c.6-.6 1.5-1.7 1.5-4.4Z"/><path d="M6.6 13a1.5 1.5 0 0 0 2.8 0"/></svg>';
const ICONE_FECHAR = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6"/></svg>';

function tempoRelativo(iso) {
  if (!iso) return '';
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return '';
  const diffSeg = Math.max(0, Math.floor((Date.now() - data.getTime()) / 1000));
  if (diffSeg < 60) return 'agora';
  const min = Math.floor(diffSeg / 60);
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  return data.toLocaleDateString();
}

function ehConvite(n) {
  const tipo = String(n?.tipo || '').toLowerCase();
  return tipo.includes('convite') || Boolean(n?.dados?.convite) || Boolean(n?.espaco && n?.dados?.papel);
}

function estadoPendente(n) {
  const e = String(n?.estado || '').toLowerCase();
  return !e || e === 'pendente';
}

function rotuloEstado(estado) {
  const e = String(estado || '').toLowerCase();
  if (e === 'aceito' || e === 'aceita') return { texto: 'Aceito', classe: 'aceito' };
  if (e === 'recusado' || e === 'recusada') return { texto: 'Recusado', classe: 'recusado' };
  if (e === 'expirado' || e === 'expirada') return { texto: 'Expirado', classe: '' };
  if (e === 'revogado' || e === 'revogada') return { texto: 'Revogado', classe: '' };
  return null;
}

function formatarMensagemConvite(n) {
  if (n?.mensagem) return String(n.mensagem);
  const d = n?.dados || {};
  const remetente = d.remetenteHandle ? '@' + d.remetenteHandle : (d.remetenteNome || 'Alguém');
  const espaco = d.espacoNome || 'uma equipe';
  const papel = PAPEIS[d.papel] || d.papel || 'Observador';
  return `${remetente} convidou você para ${espaco} como ${papel}.`;
}

export function criarNotificacoes({ $, perfilPessoal, fetchApi, abrirEspacos, abrirAtualizacoes }) {
  const btn = $('btn-notificacoes');
  const badge = $('notif-badge');
  const painel = $('notif-painel');
  const listaEl = $('notif-lista');
  const countSub = $('notif-count-sub');
  const btnMarcarTodas = $('notif-marcar-todas');
  const statusEl = $('notif-status');
  const toastsEl = $('notif-toasts');
  if (!btn || !painel || !listaEl) return null;

  let itensNuvem = [];
  let naoLidasNuvem = 0;
  let atualizacao = null;
  let updateLidaVersao = null;
  let buscando = false;
  let ultimaBusca = 0;
  let intervalo = null;
  const respondendo = new Set();
  const toastedKeys = new Set();

  function mostrarStatus(texto = '') {
    if (!statusEl) return;
    statusEl.textContent = texto;
    statusEl.hidden = !texto;
  }

  function estaOnlineAutenticado() {
    const st = perfilPessoal?.obterEstado?.();
    return Boolean(st?.perfil && !st.offline && !st.perfil.offline);
  }

  function contarNaoLidas() {
    const nuvem = typeof naoLidasNuvem === 'number'
      ? naoLidasNuvem
      : itensNuvem.filter(n => !n.lidaEm).length;
    const upd = atualizacao && updateLidaVersao !== atualizacao.version ? 1 : 0;
    return nuvem + upd;
  }

  function abrirPainel() {
    try {
      if (!painel.matches(':popover-open')) painel.showPopover();
    } catch {}
  }

  async function abrirLinkAtualizacao(target, version) {
    if (!version) return;
    mostrarStatus('');
    try {
      if (window.aylluBridge?.abrirAtualizacao) {
        const ok = await window.aylluBridge.abrirAtualizacao(target, version);
        if (!ok) throw new Error('A versão disponível mudou. Confira em Atualizações.');
        return;
      }
      if (fetchApi) {
        const janela = window.open('', '_blank');
        if (!janela) throw new Error('Não foi possível abrir o link no navegador.');
        janela.opener = null;
        const r = await fetchApi('/api/updates/link', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ target, version })
        });
        const dados = await r.json();
        if (!r.ok || !dados.url) {
          janela.close();
          throw new Error('Não foi possível abrir o link no navegador.');
        }
        janela.location.replace(dados.url);
        return;
      }
      abrirAtualizacoes?.();
    } catch (e) {
      mostrarStatus(e.message || 'Não foi possível abrir o link.');
    }
  }

  function criarToast({ chave, titulo, mensagem, acoes = [] }) {
    if (!toastsEl) return;
    if (chave && toastedKeys.has(chave)) return;
    if (chave) toastedKeys.add(chave);

    while (toastsEl.children.length >= 3) {
      toastsEl.firstElementChild?.remove();
    }

    const card = document.createElement('div');
    card.className = 'notif-toast';
    card.setAttribute('role', 'status');

    const head = document.createElement('div');
    head.className = 'notif-toast-head';
    const strong = document.createElement('strong');
    strong.className = 'notif-toast-titulo';
    strong.textContent = titulo;
    const fechar = document.createElement('button');
    fechar.type = 'button';
    fechar.className = 'notif-toast-fechar';
    fechar.setAttribute('aria-label', 'Fechar notificação');
    fechar.innerHTML = ICONE_FECHAR;
    head.append(strong, fechar);
    card.append(head);

    if (mensagem) {
      const p = document.createElement('p');
      p.className = 'notif-toast-msg';
      p.textContent = mensagem;
      card.append(p);
    }

    let timer = null;
    const remover = () => {
      clearTimeout(timer);
      if (!card.isConnected) return;
      card.classList.add('saindo');
      setTimeout(() => card.remove(), 190);
    };

    if (acoes.length) {
      const bar = document.createElement('div');
      bar.className = 'notif-toast-acoes';
      for (const acao of acoes) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = acao.rotulo;
        if (acao.primaria) b.className = 'notif-btn-primary';
        b.onclick = async () => {
          b.disabled = true;
          try {
            await acao.aoClicar();
            remover();
          } finally {
            b.disabled = false;
          }
        };
        bar.append(b);
      }
      card.append(bar);
    }

    fechar.onclick = remover;
    const iniciarTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(remover, 6000);
    };
    card.addEventListener('mouseenter', () => clearTimeout(timer));
    card.addEventListener('mouseleave', iniciarTimer);
    card.addEventListener('focusin', () => clearTimeout(timer));
    card.addEventListener('focusout', iniciarTimer);

    toastsEl.append(card);
    iniciarTimer();
  }

  async function responderConvite(notificacao, decisao) {
    if (!perfilPessoal || respondendo.has(notificacao.id)) return;
    respondendo.add(notificacao.id);
    mostrarStatus('');
    renderizar();
    try {
      const res = await perfilPessoal.pedir('responderConvite', {
        notificacao: notificacao.id,
        decisao
      });
      await atualizarNuvem(true);
      if (decisao === 'aceitar') {
        perfilPessoal.recarregarEspacos?.();
        mostrarStatus('Convite aceito! A equipe já está em Conta e espaços.');
        criarToast({
          titulo: 'Convite aceito',
          mensagem: 'Você entrou na equipe com sucesso.',
          acoes: [{ rotulo: 'Abrir equipe', primaria: true, aoClicar: () => abrirEspacos?.(res?.id || notificacao.espaco) }]
        });
      } else {
        mostrarStatus('Convite recusado.');
      }
    } catch (e) {
      mostrarStatus(e.message || 'Não foi possível responder ao convite.');
    } finally {
      respondendo.delete(notificacao.id);
      renderizar();
    }
  }

  async function marcarUmaComoLida(n) {
    if (!perfilPessoal || !n || n.lidaEm || !estaOnlineAutenticado()) return;
    try {
      await perfilPessoal.pedir('marcarNotificacao', { id: n.id });
      n.lidaEm = new Date().toISOString();
      naoLidasNuvem = Math.max(0, itensNuvem.filter(x => !x.lidaEm).length);
      renderizar();
    } catch {}
  }

  function renderizar() {
    const totalNaoLidas = contarNaoLidas();
    badge.hidden = totalNaoLidas === 0;
    badge.textContent = totalNaoLidas > 9 ? '9+' : String(totalNaoLidas);
    btn.classList.toggle('tem-nao-lidas', totalNaoLidas > 0);
    btn.setAttribute('aria-label', totalNaoLidas > 0 ? `Notificações (${totalNaoLidas} não lidas)` : 'Notificações');
    countSub.hidden = totalNaoLidas === 0;
    countSub.textContent = totalNaoLidas === 1 ? '1 nova' : `${totalNaoLidas} novas`;
    btnMarcarTodas.hidden = totalNaoLidas === 0;

    listaEl.replaceChildren();
    const nos = [];

    // 1. Notificação persistida de atualização do GitHub
    if (atualizacao?.version) {
      const lida = updateLidaVersao === atualizacao.version;
      const itemEl = document.createElement('article');
      itemEl.className = `notif-item tipo-update ${lida ? 'lida' : 'nao-lida'}`;
      itemEl.setAttribute('role', 'listitem');

      const ico = document.createElement('div');
      ico.className = 'notif-icone';
      ico.innerHTML = ICONE_UPDATE;

      const corpo = document.createElement('div');
      corpo.className = 'notif-corpo';

      const topo = document.createElement('div');
      topo.className = 'notif-topo';
      if (!lida) {
        const dot = document.createElement('span');
        dot.className = 'notif-dot';
        dot.setAttribute('aria-hidden', 'true');
        topo.append(dot);
      }
      const tit = document.createElement('span');
      tit.className = 'notif-titulo';
      tit.textContent = `Nova versão disponível · Ayllu v${atualizacao.version}`;
      topo.append(tit);
      corpo.append(topo);

      if (atualizacao.notes) {
        const p = document.createElement('p');
        p.className = 'notif-msg';
        const resumo = String(atualizacao.notes).trim();
        p.textContent = resumo.length > 140 ? resumo.slice(0, 137) + '…' : resumo;
        corpo.append(p);
      }

      const acoes = document.createElement('div');
      acoes.className = 'notif-acoes';
      const btnBaixar = document.createElement('button');
      btnBaixar.type = 'button';
      btnBaixar.className = 'notif-btn-primary';
      btnBaixar.textContent = 'Baixar';
      btnBaixar.onclick = () => {
        updateLidaVersao = atualizacao.version;
        renderizar();
        void abrirLinkAtualizacao('download', atualizacao.version);
      };
      const btnNotas = document.createElement('button');
      btnNotas.type = 'button';
      btnNotas.textContent = 'Ver notas';
      btnNotas.onclick = () => {
        updateLidaVersao = atualizacao.version;
        renderizar();
        void abrirLinkAtualizacao('notes', atualizacao.version);
      };
      acoes.append(btnBaixar, btnNotas);
      corpo.append(acoes);

      itemEl.append(ico, corpo);
      nos.push(itemEl);
    }

    // 2. Notificações de equipe (convites por @handle primeiro, depois histórico lido/respondido)
    const ordenadas = [...itensNuvem].sort((a, b) => {
      const pa = (ehConvite(a) && estadoPendente(a)) || !a.lidaEm ? 0 : 1;
      const pb = (ehConvite(b) && estadoPendente(b)) || !b.lidaEm ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return new Date(b.criadaEm || 0).getTime() - new Date(a.criadaEm || 0).getTime();
    });

    for (const n of ordenadas) {
      const convite = ehConvite(n);
      const pendente = convite && estadoPendente(n);
      const lida = Boolean(n.lidaEm) && !pendente;
      const itemEl = document.createElement('article');
      itemEl.className = `notif-item ${convite ? 'tipo-convite' : ''} ${lida ? 'lida' : 'nao-lida'}`;
      itemEl.setAttribute('role', 'listitem');

      const ico = document.createElement('div');
      ico.className = 'notif-icone';
      if (convite && n.dados?.remetenteAvatar) {
        ico.classList.add('notif-avatar');
        renderizarAvatar(ico, n.dados.remetenteAvatar, n.dados.remetenteNome || n.dados.remetenteHandle || 'A');
      } else {
        ico.innerHTML = convite ? ICONE_EQUIPE : ICONE_SINO;
      }

      const corpo = document.createElement('div');
      corpo.className = 'notif-corpo';

      const topo = document.createElement('div');
      topo.className = 'notif-topo';
      if (!lida) {
        const dot = document.createElement('span');
        dot.className = 'notif-dot';
        dot.setAttribute('aria-hidden', 'true');
        topo.append(dot);
      }
      const tit = document.createElement('span');
      tit.className = 'notif-titulo';
      tit.textContent = n.titulo || (convite ? 'Convite para equipe' : 'Notificação');
      topo.append(tit);

      const tempo = tempoRelativo(n.criadaEm);
      if (tempo) {
        const tEl = document.createElement('span');
        tEl.className = 'notif-tempo';
        tEl.textContent = tempo;
        topo.append(tEl);
      }
      corpo.append(topo);

      const msgEl = document.createElement('p');
      msgEl.className = 'notif-msg';
      msgEl.textContent = convite ? formatarMensagemConvite(n) : (n.mensagem || '');
      if (msgEl.textContent) corpo.append(msgEl);

      if (pendente) {
        const ocupado = respondendo.has(n.id);
        const acoes = document.createElement('div');
        acoes.className = 'notif-acoes';
        const aceitar = document.createElement('button');
        aceitar.type = 'button';
        aceitar.className = 'notif-btn-primary';
        aceitar.textContent = ocupado ? 'Processando…' : 'Aceitar';
        aceitar.disabled = ocupado;
        aceitar.onclick = () => void responderConvite(n, 'aceitar');

        const recusar = document.createElement('button');
        recusar.type = 'button';
        recusar.textContent = 'Recusar';
        recusar.disabled = ocupado;
        recusar.onclick = () => void responderConvite(n, 'recusar');

        acoes.append(aceitar, recusar);
        corpo.append(acoes);
      } else {
        const pillInfo = rotuloEstado(n.estado);
        if (pillInfo) {
          const pill = document.createElement('span');
          pill.className = 'notif-pill ' + pillInfo.classe;
          pill.textContent = pillInfo.texto;
          corpo.append(pill);
        }
        if (!n.lidaEm) {
          itemEl.addEventListener('click', () => void marcarUmaComoLida(n), { once: true });
        }
      }

      itemEl.append(ico, corpo);
      nos.push(itemEl);
    }

    if (!nos.length) {
      const vazio = document.createElement('div');
      vazio.className = 'notif-vazio';
      vazio.textContent = 'Nenhuma notificação por enquanto.';
      listaEl.append(vazio);
      return;
    }

    listaEl.append(...nos);
  }

  async function atualizarNuvem(silencioso = false) {
    if (!perfilPessoal || buscando || !estaOnlineAutenticado()) return;
    buscando = true;
    ultimaBusca = Date.now();
    try {
      const res = await perfilPessoal.pedir('notificacoes');
      const novas = Array.isArray(res?.notificacoes) ? res.notificacoes : [];
      itensNuvem = novas;
      naoLidasNuvem = typeof res?.naoLidas === 'number'
        ? res.naoLidas
        : novas.filter(n => !n.lidaEm).length;
      renderizar();

      if (!silencioso) {
        for (const n of novas) {
          if (n.lidaEm) continue;
          const convite = ehConvite(n) && estadoPendente(n);
          if (!convite) continue;
          const chave = `convite:${n.id}`;
          criarToast({
            chave,
            titulo: n.titulo || 'Convite para equipe',
            mensagem: formatarMensagemConvite(n),
            acoes: [
              { rotulo: 'Aceitar', primaria: true, aoClicar: () => responderConvite(n, 'aceitar') },
              { rotulo: 'Ver', aoClicar: () => abrirPainel() }
            ]
          });
        }
      }
    } catch {
      // Silencioso em polling para não incomodar em oscilações de rede.
    } finally {
      buscando = false;
    }
  }

  btnMarcarTodas.onclick = async () => {
    mostrarStatus('');
    if (atualizacao?.version) updateLidaVersao = atualizacao.version;
    if (estaOnlineAutenticado()) {
      try {
        await perfilPessoal.pedir('marcarNotificacao', { todas: true });
        const agora = new Date().toISOString();
        itensNuvem = itensNuvem.map(n => n.lidaEm ? n : { ...n, lidaEm: agora });
        naoLidasNuvem = 0;
      } catch (e) {
        mostrarStatus(e.message || 'Não foi possível marcar as notificações como lidas.');
      }
    }
    renderizar();
  };

  painel.addEventListener('toggle', ev => {
    if (ev.newState === 'open') {
      mostrarStatus('');
      renderizar();
      void atualizarNuvem(true);
    }
  });

  window.addEventListener('ayllu:update-status', ev => {
    const d = ev.detail || {};
    const disp = Boolean(d.updateAvailable && d.update?.version && d.update.version !== d.dismissedUpdateVersion);
    if (!disp) {
      atualizacao = null;
      renderizar();
      return;
    }
    atualizacao = d.update;
    renderizar();
    criarToast({
      chave: `update:${atualizacao.version}`,
      titulo: `Nova versão disponível · Ayllu v${atualizacao.version}`,
      mensagem: atualizacao.notes ? String(atualizacao.notes).trim().slice(0, 120) : 'Uma atualização do Ayllu está pronta para baixar.',
      acoes: [
        { rotulo: 'Baixar', primaria: true, aoClicar: () => abrirLinkAtualizacao('download', atualizacao.version) },
        { rotulo: 'Ver', aoClicar: () => abrirPainel() }
      ]
    });
  });

  window.addEventListener('ayllu:perfil-atualizado', ev => {
    const d = ev.detail || {};
    if (!d.perfil) {
      itensNuvem = [];
      naoLidasNuvem = 0;
      renderizar();
      return;
    }
    if (!d.offline && !d.perfil.offline) {
      void atualizarNuvem(false);
    } else {
      renderizar();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && estaOnlineAutenticado() && Date.now() - ultimaBusca >= 10000) {
      void atualizarNuvem(false);
    }
  });

  intervalo = setInterval(() => {
    if (document.visibilityState === 'visible' && estaOnlineAutenticado()) {
      void atualizarNuvem(false);
    }
  }, 30000);

  renderizar();
  if (estaOnlineAutenticado()) {
    void atualizarNuvem(false);
  }

  return {
    atualizar: () => atualizarNuvem(false),
    destruir: () => clearInterval(intervalo)
  };
}
