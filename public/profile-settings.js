import { criarEditorFoto } from './foto-perfil.js';
const HANDLE_RE = /^[a-z0-9][a-z0-9._-]{1,22}[a-z0-9]$/;

const PAPEIS_EQUIPE = {
  proprietario: 'Proprietário',
  admin: 'Administrador',
  colaborador: 'Colaborador',
  observador: 'Observador'
};

const ICONE_GITHUB = '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .7a11.6 11.6 0 0 0-3.67 22.6c.58.1.8-.25.8-.55v-2.17c-3.25.71-3.95-1.37-3.95-1.37-.53-1.34-1.3-1.7-1.3-1.7-1.05-.73.08-.71.08-.71 1.17.08 1.78 1.2 1.78 1.2 1.04 1.78 2.72 1.27 3.39.98.11-.75.41-1.27.74-1.56-2.6-.3-5.34-1.3-5.34-5.8 0-1.28.46-2.33 1.21-3.15-.12-.3-.52-1.5.12-3.12 0 0 .99-.32 3.2 1.2a11 11 0 0 1 5.86 0c2.23-1.52 3.21-1.2 3.21-1.2.65 1.62.25 2.82.13 3.12.75.82 1.2 1.87 1.2 3.15 0 4.52-2.75 5.5-5.36 5.79.42.36.79 1.07.79 2.16v3.18c0 .31.22.66.81.55A11.6 11.6 0 0 0 12 .7Z"/></svg>';
const ICONE_GOOGLE = '<svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285f4" d="M22.6 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h6a5.2 5.2 0 0 1-2.2 3.4v2.8h3.6c2-1.9 3.2-4.6 3.2-8.2Z"/><path fill="#34a853" d="M12 23c3 0 5.5-1 7.4-2.6l-3.6-2.8a6.6 6.6 0 0 1-10-3.5H2v2.8A11 11 0 0 0 12 23Z"/><path fill="#fbbc05" d="M5.8 14.1a7 7 0 0 1 0-4.2V7.1H2A11 11 0 0 0 2 17Z"/><path fill="#ea4335" d="M12 5.4c1.7 0 3.2.6 4.3 1.7l3.3-3.2A11 11 0 0 0 2 7.1l3.8 2.8A6.5 6.5 0 0 1 12 5.4Z"/></svg>';

function limparHandle(valor) {
  return String(valor || '').trim().replace(/^@+/, '').toLowerCase();
}

function iniciaisEquipe(nome) {
  const partes = String(nome || '').trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return 'EQ';
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
}

function formatarDesde(iso) {
  if (!iso) return '';
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return '';
  try {
    const mesAno = new Intl.DateTimeFormat('pt-BR', { month: 'short', year: 'numeric' }).format(data);
    return `Na equipe desde ${mesAno}`;
  } catch {
    return '';
  }
}

export function criarPerfilConfig({ $, perfilPessoal, abrirEspacos }) {
  const pane = $('pane-perfil');
  if (!pane) return null;

  const boxDesconectado = $('perfil-desconectado');
  const msgDesconectado = $('perfil-desconectado-msg');
  const btnEntrar = $('perfil-entrar-btn');
  const boxConectado = $('perfil-conectado');
  const mostrarFoto = criarEditorFoto($, perfilPessoal);
  const heroNome = $('perfil-hero-nome');
  const heroCargo = $('perfil-hero-cargo');
  const heroHandle = $('perfil-hero-handle');
  const btnCopiar = $('perfil-handle-copiar');
  const provedorPill = $('perfil-provedor-pill');
  const sessaoPill = $('perfil-sessao-pill');
  const sessaoTexto = $('perfil-sessao-texto');
  const btnReconectar = $('perfil-reconectar-btn');

  const form = $('perfil-form');
  const nomeInput = $('perfil-nome-input');
  const handleInput = $('perfil-handle-input');
  const handleFeedback = $('perfil-handle-feedback');
  const cargoInput = $('perfil-cargo-input');
  const bioInput = $('perfil-bio-input');
  const formStatus = $('perfil-form-status');
  const salvarBtn = $('perfil-salvar-btn');

  const btnEspacos = $('perfil-abrir-espacos-btn');
  const equipesLista = $('perfil-equipes-lista');
  const conexaoProvider = $('perfil-conexao-provider');
  const conexaoDesde = $('perfil-conexao-desde');
  const offlineRow = $('perfil-offline-row');
  const sairCtrl = $('perfil-sair-ctrl');
  const btnSair = $('perfil-sair-btn');

  let estado = perfilPessoal ? perfilPessoal.obterEstado() : { perfil: null, nuvem: false, offline: false };
  let salvando = false;
  let reconectando = false;
  let timerCopia = null;
  let ultimoPerfilId = null;
  let equipes = [];
  let carregandoEquipes = false;
  let equipesGeracao = 0;

  function setStatus(el, texto = '', tipo = '') {
    if (!el) return;
    el.textContent = texto;
    el.className = el.className.replace(/\b(ok|erro)\b/g, '').trim() + (tipo ? ' ' + tipo : '');
  }

  function limparFeedbackForm() {
    if (formStatus.classList.contains('ok') || formStatus.classList.contains('erro')) {
      setStatus(formStatus, '');
    }
  }

  function validarHandleAoVivo() {
    const h = limparHandle(handleInput.value);
    if (!h) {
      setStatus(handleFeedback, 'Informe um identificador.', 'erro');
      return false;
    }
    if (h.length < 3) {
      setStatus(handleFeedback, 'Mínimo de 3 caracteres.', 'erro');
      return false;
    }
    if (!HANDLE_RE.test(h)) {
      setStatus(handleFeedback, 'Use letras minúsculas, números, ., _ ou -, começando e terminando com letra ou número.', 'erro');
      return false;
    }
    if (h === estado.perfil?.handle) {
      setStatus(handleFeedback, '');
    } else {
      setStatus(handleFeedback, 'Formato válido: @' + h, 'ok');
    }
    return true;
  }

  function atualizarBotaoSalvar() {
    const p = estado.perfil;
    if (!p || p.offline === true || salvando) {
      salvarBtn.disabled = true;
      return;
    }
    const nome = nomeInput.value.trim();
    const handle = limparHandle(handleInput.value);
    const cargo = cargoInput ? cargoInput.value.trim().slice(0, 48) : '';
    const bio = bioInput ? bioInput.value.trim().slice(0, 160) : '';
    const valido = Boolean(nome) && HANDLE_RE.test(handle);
    const mudou = nome !== (p.nome || '')
      || handle !== (p.handle || '')
      || (cargoInput ? cargo !== String(p.cargo || '').trim() : false)
      || (bioInput ? bio !== String(p.bio || '').trim() : false);
    salvarBtn.disabled = !valido || !mudou;
  }

  function restaurarBotaoSair() {
    if (!sairCtrl || !btnSair) return;
    sairCtrl.replaceChildren(btnSair);
  }

  function renderizarEquipes() {
    if (!equipesLista) return;
    equipesLista.replaceChildren();

    const p = estado.perfil;
    const offline = p?.offline === true;

    if (carregandoEquipes && !equipes.length) {
      const carregando = document.createElement('div');
      carregando.className = 'perfil-equipes-vazio';
      const pEl = document.createElement('p');
      pEl.textContent = 'Carregando equipes…';
      carregando.append(pEl);
      equipesLista.append(carregando);
      return;
    }

    if (!equipes.length) {
      const vazio = document.createElement('div');
      vazio.className = 'perfil-equipes-vazio';
      const pEl = document.createElement('p');
      pEl.textContent = offline
        ? 'Conecte-se à internet para ver suas equipes sincronizadas.'
        : 'Você ainda não participa de nenhuma equipe.';
      vazio.append(pEl);
      if (!offline && abrirEspacos) {
        const acao = document.createElement('button');
        acao.type = 'button';
        acao.className = 'cfg-btn';
        acao.textContent = 'Criar ou entrar em equipe';
        acao.onclick = () => abrirEspacos?.();
        vazio.append(acao);
      }
      equipesLista.append(vazio);
      return;
    }

    for (const espaco of equipes) {
      const row = document.createElement('div');
      row.className = 'perfil-equipe-row';

      const info = document.createElement('div');
      info.className = 'perfil-equipe-info';

      const badge = document.createElement('span');
      badge.className = 'perfil-equipe-badge';
      badge.setAttribute('aria-hidden', 'true');
      badge.textContent = iniciaisEquipe(espaco.nome);

      const texto = document.createElement('div');
      texto.className = 'perfil-equipe-texto';

      const nome = document.createElement('span');
      nome.className = 'perfil-equipe-nome';
      nome.textContent = espaco.nome || 'Equipe';

      const papel = document.createElement('span');
      papel.className = 'perfil-equipe-papel';
      papel.textContent = PAPEIS_EQUIPE[espaco.papel] || (espaco.local ? 'Local' : 'Integrante');

      texto.append(nome, papel);
      info.append(badge, texto);

      const abrirBtn = document.createElement('button');
      abrirBtn.type = 'button';
      abrirBtn.className = 'cfg-btn perfil-equipe-abrir';
      abrirBtn.textContent = 'Abrir';
      abrirBtn.setAttribute('aria-label', `Abrir equipe ${espaco.nome || ''}`.trim());
      abrirBtn.onclick = () => abrirEspacos?.(espaco.id);

      row.append(info, abrirBtn);
      equipesLista.append(row);
    }
  }

  async function carregarEquipes() {
    if (!equipesLista) return;
    const p = estado.perfil;
    if (!perfilPessoal || !p || p.offline === true) {
      carregandoEquipes = false;
      renderizarEquipes();
      return;
    }
    const atual = ++equipesGeracao;
    carregandoEquipes = true;
    renderizarEquipes();
    try {
      const res = await perfilPessoal.pedir('listar');
      if (atual !== equipesGeracao || !estado.perfil) return;
      equipes = Array.isArray(res?.espacos) ? res.espacos : [];
    } catch {
      // Mantém última lista conhecida em caso de oscilação de rede.
    } finally {
      if (atual === equipesGeracao) {
        carregandoEquipes = false;
        renderizarEquipes();
      }
    }
  }

  function renderizar(sincronizarCampos = false) {
    const p = estado.perfil;
    const disponivel = Boolean(perfilPessoal);
    boxDesconectado.hidden = Boolean(p);
    boxConectado.hidden = !p;
    mostrarFoto(p);

    if (!p) {
      equipes = [];
      carregandoEquipes = false;
      msgDesconectado.textContent = disponivel
        ? 'Entre com GitHub ou Google para gerenciar seu perfil e colaborar em equipes.'
        : 'A conta do Ayllu está disponível no aplicativo desktop.';
      btnEntrar.hidden = !disponivel;
      return;
    }

    heroNome.textContent = p.nome || 'Sem nome';

    if (heroCargo) {
      const cargoTexto = String(p.cargo || '').trim();
      heroCargo.textContent = cargoTexto;
      heroCargo.hidden = !cargoTexto;
    }

    if (p.handle) {
      heroHandle.textContent = '@' + p.handle;
      btnCopiar.disabled = false;
      btnCopiar.title = 'Copiar @' + p.handle;
      btnCopiar.setAttribute('aria-label', 'Copiar @' + p.handle);
    } else {
      heroHandle.textContent = '@sem-identificador';
      btnCopiar.disabled = true;
      btnCopiar.title = 'Escolha um identificador abaixo';
      btnCopiar.setAttribute('aria-label', 'Sem identificador definido');
    }

    const prov = String(p.provedor || '').toLowerCase();
    const provLabel = prov === 'google' ? 'Google' : 'GitHub';
    const provSvg = prov === 'google' ? ICONE_GOOGLE : ICONE_GITHUB;
    provedorPill.innerHTML = provSvg;
    const spanProv = document.createElement('span');
    spanProv.textContent = 'Conectado com ' + provLabel;
    provedorPill.append(spanProv);

    if (conexaoProvider) {
      conexaoProvider.innerHTML = provSvg;
      const spanConexao = document.createElement('span');
      spanConexao.textContent = provLabel;
      conexaoProvider.append(spanConexao);
    }

    if (conexaoDesde) {
      const desdeTexto = formatarDesde(p.criadoEm || p.createdAt);
      conexaoDesde.textContent = desdeTexto;
      conexaoDesde.hidden = !desdeTexto;
    }

    const offline = p.offline === true;
    sessaoPill.classList.toggle('offline', offline);
    sessaoTexto.textContent = offline ? 'Modo offline · dados locais ativos' : 'Online';
    btnReconectar.hidden = !offline;
    btnReconectar.disabled = reconectando;
    btnReconectar.textContent = reconectando ? 'Reconectando…' : 'Reconectar';
    if (offlineRow) offlineRow.hidden = !offline;

    const perfilMudou = ultimoPerfilId !== p.id;
    if (sincronizarCampos || perfilMudou) {
      if (perfilMudou) equipes = [];
      ultimoPerfilId = p.id;
      nomeInput.value = (p.nome || '').slice(0, 64);
      handleInput.value = limparHandle(p.handle || p.sugerido || '');
      if (cargoInput) cargoInput.value = String(p.cargo || '').slice(0, 48);
      if (bioInput) bioInput.value = String(p.bio || '').slice(0, 160);
      setStatus(handleFeedback, '');
    }

    nomeInput.disabled = offline || salvando;
    handleInput.disabled = offline || salvando;
    if (cargoInput) cargoInput.disabled = offline || salvando;
    if (bioInput) bioInput.disabled = offline || salvando;

    if (offline) {
      setStatus(formStatus, 'Reconecte-se para editar seu perfil.');
    } else if (formStatus.textContent === 'Reconecte-se para editar seu perfil.' || formStatus.textContent === 'Reconecte-se para editar nome e identificador.') {
      setStatus(formStatus, '');
    }

    atualizarBotaoSalvar();
    renderizarEquipes();
  }

  btnEntrar.onclick = () => perfilPessoal?.abrirEntrada?.();

  btnCopiar.onclick = async () => {
    const h = estado.perfil?.handle;
    if (!h) return;
    try {
      await navigator.clipboard.writeText('@' + h);
      btnCopiar.classList.add('copiado');
      heroHandle.textContent = '@' + h + ' · copiado';
      clearTimeout(timerCopia);
      timerCopia = setTimeout(() => {
        btnCopiar.classList.remove('copiado');
        if (estado.perfil?.handle) heroHandle.textContent = '@' + estado.perfil.handle;
      }, 1800);
    } catch {
      setStatus(formStatus, 'Não foi possível copiar para a área de transferência.', 'erro');
    }
  };

  btnReconectar.onclick = async () => {
    if (!perfilPessoal || reconectando) return;
    reconectando = true;
    setStatus(formStatus, '');
    renderizar(false);
    try {
      const novo = await perfilPessoal.reconectar();
      estado = novo;
      if (novo?.offline) {
        setStatus(formStatus, 'Ainda sem conexão com a internet.', 'erro');
      } else {
        setStatus(formStatus, 'Conexão restabelecida.', 'ok');
        void carregarEquipes();
      }
    } catch (e) {
      setStatus(formStatus, e.message || 'Não foi possível reconectar.', 'erro');
    } finally {
      reconectando = false;
      renderizar(false);
    }
  };

  nomeInput.addEventListener('input', () => {
    limparFeedbackForm();
    atualizarBotaoSalvar();
  });

  handleInput.addEventListener('input', () => {
    const pos = handleInput.selectionStart;
    const limpo = handleInput.value.replace(/^@+/, '').toLowerCase();
    if (limpo !== handleInput.value) {
      handleInput.value = limpo;
      if (typeof pos === 'number') handleInput.setSelectionRange(Math.max(0, pos - 1), Math.max(0, pos - 1));
    }
    limparFeedbackForm();
    validarHandleAoVivo();
    atualizarBotaoSalvar();
  });

  if (cargoInput) {
    cargoInput.addEventListener('input', () => {
      limparFeedbackForm();
      atualizarBotaoSalvar();
    });
  }

  if (bioInput) {
    bioInput.addEventListener('input', () => {
      limparFeedbackForm();
      atualizarBotaoSalvar();
    });
  }

  form.onsubmit = async ev => {
    ev.preventDefault();
    if (!perfilPessoal || salvando || estado.perfil?.offline === true) return;
    const nome = nomeInput.value.trim().slice(0, 64);
    const handle = limparHandle(handleInput.value);
    const cargo = cargoInput ? cargoInput.value.trim().slice(0, 48) : '';
    const bio = bioInput ? bioInput.value.trim().slice(0, 160) : '';
    handleInput.value = handle;
    if (!nome) {
      setStatus(formStatus, 'Informe seu nome de exibição.', 'erro');
      nomeInput.focus();
      return;
    }
    if (!validarHandleAoVivo()) {
      handleInput.focus();
      return;
    }
    salvando = true;
    salvarBtn.textContent = 'Salvando…';
    setStatus(formStatus, '');
    renderizar(false);
    try {
      const payload = { handle, nome };
      if (cargoInput) payload.cargo = cargo || null;
      if (bioInput) payload.bio = bio || null;
      const res = await perfilPessoal.pedir('perfilSalvar', payload);
      const atualizado = res?.perfil || {};
      const novoPerfil = {
        ...estado.perfil,
        ...atualizado,
        handle: atualizado.handle || handle,
        nome: atualizado.nome || nome,
        cargo: atualizado.cargo !== undefined ? atualizado.cargo : (cargoInput ? (cargo || null) : estado.perfil?.cargo),
        bio: atualizado.bio !== undefined ? atualizado.bio : (bioInput ? (bio || null) : estado.perfil?.bio),
        offline: false
      };
      perfilPessoal.atualizarEstado({ perfil: novoPerfil, nuvem: estado.nuvem, offline: false });
      setStatus(handleFeedback, '');
      setStatus(formStatus, 'Alterações salvas.', 'ok');
    } catch (e) {
      setStatus(formStatus, e.message || 'Não foi possível salvar seu perfil.', 'erro');
    } finally {
      salvando = false;
      salvarBtn.textContent = 'Salvar alterações';
      renderizar(false);
    }
  };

  if (btnEspacos) btnEspacos.onclick = () => abrirEspacos?.();

  btnSair.onclick = () => {
    const wrap = document.createElement('div');
    wrap.className = 'perfil-sair-confirm';
    const cancelar = document.createElement('button');
    cancelar.type = 'button';
    cancelar.className = 'cfg-btn';
    cancelar.textContent = 'Cancelar';
    cancelar.onclick = () => { restaurarBotaoSair(); btnSair.focus(); };

    const confirmar = document.createElement('button');
    confirmar.type = 'button';
    confirmar.className = 'cfg-btn-danger';
    confirmar.textContent = 'Confirmar saída';
    confirmar.onclick = async () => {
      confirmar.disabled = true;
      cancelar.disabled = true;
      try {
        await perfilPessoal?.sair?.();
      } catch (e) {
        setStatus(formStatus, e.message || 'Não foi possível encerrar a sessão.', 'erro');
      } finally {
        restaurarBotaoSair();
      }
    };
    wrap.append(cancelar, confirmar);
    sairCtrl.replaceChildren(wrap);
    cancelar.focus();
  };

  window.addEventListener('ayllu:perfil-atualizado', ev => {
    const detalhe = ev.detail || {};
    const mudouValores = detalhe.perfil?.nome !== estado.perfil?.nome
      || detalhe.perfil?.handle !== estado.perfil?.handle
      || (detalhe.perfil?.cargo ?? null) !== (estado.perfil?.cargo ?? null)
      || (detalhe.perfil?.bio ?? null) !== (estado.perfil?.bio ?? null);
    estado = {
      perfil: detalhe.perfil || null,
      nuvem: Boolean(detalhe.nuvem),
      offline: Boolean(detalhe.offline ?? detalhe.perfil?.offline)
    };
    renderizar(mudouValores);
  });

  async function abrir() {
    restaurarBotaoSair();
    if (perfilPessoal) {
      estado = perfilPessoal.obterEstado();
      renderizar(true);
      if (estado.perfil && estado.perfil.offline !== true) {
        void carregarEquipes();
        try {
          const res = await perfilPessoal.pedir('perfilConsultar');
          if (res?.perfil && estado.perfil) {
            const mesclado = {
              ...estado.perfil,
              ...res.perfil,
              sugerido: res.sugerido ?? estado.perfil.sugerido
            };
            perfilPessoal.atualizarEstado({ perfil: mesclado, nuvem: estado.nuvem, offline: false });
          }
        } catch {
          // Mantém dados já carregados em estado.
        }
      }
    } else {
      renderizar(true);
    }
  }

  renderizar(true);
  return { abrir };
}
