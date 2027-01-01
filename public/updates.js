const mensagens = {
  'pt-BR': {
    title: 'Atualizações',
    installed: 'Versão instalada',
    lastCheck: 'Última verificação',
    never: 'Ainda não realizada',
    auto: 'Verificar atualizações automaticamente ao iniciar',
    check: 'Verificar atualizações',
    checking: 'Verificando…',
    idle: 'Verifique se há uma nova versão disponível.',
    stable: 'Você está na versão mais recente.',
    noStable: 'O GitHub ainda não publicou uma versão estável.',
    available: 'Nova versão disponível',
    bannerTitle: 'Atualização Disponível',
    ready: v => `O Ayllu ${v} está pronto.`,
    safeSessions: 'As sessões não serão interrompidas.',
    download: 'Baixar atualização',
    notes: 'Notas da versão',
    dismiss: 'Ignorar esta versão',
    close: 'Fechar aviso de atualização',
    offline: 'Não foi possível conectar ao GitHub. Verifique sua conexão e tente novamente.',
    timeout: 'O GitHub demorou para responder. Tente novamente.',
    rateLimit: 'O GitHub limitou as verificações. Tente novamente mais tarde.',
    invalidRelease: 'O GitHub retornou dados inválidos para a versão mais recente. Tente novamente mais tarde.',
    githubUnavailable: 'O GitHub não conseguiu informar a versão mais recente. Tente novamente mais tarde.',
    checkFailed: 'Não foi possível verificar atualizações. Tente novamente.',
    saveFailed: 'Não foi possível salvar a preferência. Tente novamente.',
    dismissFailed: 'Não foi possível ignorar esta versão. Tente novamente.',
    linkFailed: 'Não foi possível abrir o link no navegador. Tente novamente.',
    updateChanged: 'A versão disponível mudou. Confira as atualizações novamente.'
  },
  en: {
    title: 'Updates',
    installed: 'Installed version',
    lastCheck: 'Last checked',
    never: 'Never',
    auto: 'Automatically check for updates at startup',
    check: 'Check for updates',
    checking: 'Checking…',
    idle: 'Check to see if a new version is available.',
    stable: 'You’re running the latest version.',
    noStable: 'GitHub has no published stable release yet.',
    available: 'New version available',
    bannerTitle: 'Update Available',
    ready: v => `Ayllu ${v} is ready.`,
    safeSessions: 'Sessions will not be interrupted.',
    download: 'Download update',
    notes: 'Release notes',
    dismiss: 'Skip this version',
    close: 'Close update notification',
    offline: 'Couldn’t reach GitHub. Check your connection and try again.',
    timeout: 'GitHub took too long to respond. Try again.',
    rateLimit: 'GitHub limited update requests. Try again later.',
    invalidRelease: 'GitHub returned invalid data for the latest release. Try again later.',
    githubUnavailable: 'GitHub couldn’t provide the latest version. Try again later.',
    checkFailed: 'Couldn’t check for updates. Try again.',
    saveFailed: 'Couldn’t save your preference. Try again.',
    dismissFailed: 'Couldn’t skip this version. Try again.',
    linkFailed: 'Couldn’t open the link in your browser. Try again.',
    updateChanged: 'The available version has changed. Check for updates again.'
  }
};

export function criarInterfaceAtualizacoes(fetchApi) {
  const locale = /^en(?:-|$)/i.test(navigator.language) ? 'en' : 'pt-BR';
  const t = mensagens[locale];
  const dataHora = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const $ = id => document.getElementById(id);
  const banner = $('update-banner');
  const subtitulo = $('update-banner-subtitle');
  const resumo = $('update-summary');
  const botao = $('update-check');
  const auto = $('update-auto');
  const erroBanner = $('update-banner-error');
  const erroConfig = $('update-settings-error');

  for (const el of document.querySelectorAll('[data-update-text]')) el.textContent = t[el.dataset.updateText];
  $('pane-atualizacoes').dataset.titulo = t.title;
  $('pane-atualizacoes').lang = locale;
  banner.lang = locale;
  $('update-close').setAttribute('aria-label', t.close);
  $('update-close').title = t.close;

  let estado;
  let notificacoesRecebidas = 0;
  let fechada = null;
  let verificando = false;
  let salvando = false;
  let erroVerificacao = '';

  function renderizar() {
    const update = estado?.update;
    const versao = update ? `v${update.version}` : '';
    banner.hidden = !update || update.version === estado.dismissedUpdateVersion || update.version === fechada;
    $('update-banner-title').textContent = update ? t.bannerTitle : '';
    if (subtitulo) subtitulo.textContent = update ? t.ready(versao) : '';
    resumo.textContent = update?.notes ?? '';
    resumo.hidden = !update?.notes;
    $('update-card').hidden = !update;
    $('update-card-title').textContent = versao;
    $('update-installed').textContent = estado ? `v${estado.currentVersion}` : '—';
    $('update-last-check').textContent = estado?.lastUpdateCheckAt ? dataHora.format(new Date(estado.lastUpdateCheckAt)) : t.never;
    $('update-status').textContent = verificando ? t.checking : erroVerificacao || (update ? t.available : t[estado?.checkResult ?? 'idle']);
    botao.disabled = verificando;
    botao.textContent = verificando ? t.checking : t.check;
    auto.disabled = salvando || !estado;
    auto.checked = estado?.autoCheckUpdates ?? true;
  }

  function feedback(el, mensagem = '') {
    el.textContent = mensagem;
    el.hidden = !mensagem;
  }

  function receber(status) {
    if (estado?.update?.version !== status.update?.version) feedback(erroBanner);
    notificacoesRecebidas++;
    estado = status;
    erroVerificacao = status.error ? (t[status.error] ?? t.checkFailed) : '';
    renderizar();
    window.dispatchEvent(new CustomEvent('ayllu:update-status', {
      detail: { ...estado, updateAvailable: Boolean(estado?.updateAvailable ?? estado?.update) }
    }));
  }

  async function requisitar(rota, opcoes = {}) {
    const response = await fetchApi('/api/updates/' + rota, opcoes);
    const dados = await response.json();
    if (!response.ok) throw new Error(dados.code);
    return dados;
  }

  async function carregar() {
    const inicio = notificacoesRecebidas;
    try {
      const status = await requisitar('status');
      if (inicio === notificacoesRecebidas) receber(status);
    } catch {
      // O botão manual continua disponível quando o estado inicial não chega.
    }
  }

  function enviar(rota, dados, method = 'POST') {
    return requisitar(rota, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(dados)
    });
  }

  botao.addEventListener('click', async () => {
    verificando = true;
    erroVerificacao = '';
    feedback(erroConfig);
    renderizar();
    const inicio = notificacoesRecebidas;
    try {
      const status = await requisitar('check', { method: 'POST' });
      if (inicio === notificacoesRecebidas) receber(status);
      if (status.error) erroVerificacao = t[status.error] ?? t.checkFailed;
    } catch {
      erroVerificacao = t.checkFailed;
    } finally {
      verificando = false;
      renderizar();
    }
  });

  auto.addEventListener('change', async () => {
    const autoCheckUpdates = auto.checked;
    salvando = true;
    feedback(erroConfig);
    renderizar();
    const inicio = notificacoesRecebidas;
    try {
      const status = await enviar('preferences', { autoCheckUpdates }, 'PATCH');
      if (inicio === notificacoesRecebidas) receber(status);
    } catch {
      feedback(erroConfig, t.saveFailed);
    } finally {
      salvando = false;
      renderizar();
    }
  });

  $('update-close').addEventListener('click', () => {
    fechada = estado?.update?.version;
    renderizar();
  });

  $('update-dismiss').addEventListener('click', async ({ currentTarget: controle }) => {
    const version = estado?.update?.version;
    if (!version) return;
    controle.disabled = true;
    feedback(erroBanner);
    const inicio = notificacoesRecebidas;
    try {
      const status = await enviar('dismiss', { version });
      if (inicio === notificacoesRecebidas) receber(status);
    } catch (erro) {
      feedback(erroBanner, erro.message === 'updateChanged' ? t.updateChanged : t.dismissFailed);
    } finally {
      controle.disabled = false;
    }
  });

  async function abrir(target, erroEl) {
    const version = estado?.update?.version;
    if (!version) return;
    feedback(erroEl);
    let janela;
    try {
      if (window.aylluBridge?.isDesktop) {
        if (!await window.aylluBridge.abrirAtualizacao(target, version)) throw new Error('updateChanged');
        return;
      }
      janela = window.open('', '_blank');
      if (!janela) throw new Error('linkFailed');
      janela.opener = null;
      const { url } = await enviar('link', { target, version });
      janela.location.replace(url);
    } catch (erro) {
      janela?.close();
      feedback(erroEl, erro.message === 'updateChanged' ? t.updateChanged : t.linkFailed);
    }
  }

  $('update-banner-download').addEventListener('click', () => abrir('download', erroBanner));
  $('update-notes').addEventListener('click', () => abrir('notes', erroBanner));
  $('update-settings-download').addEventListener('click', () => abrir('download', erroConfig));
  renderizar();

  return { carregar, receber };
}
