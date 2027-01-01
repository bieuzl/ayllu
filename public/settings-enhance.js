// Melhorias interativas das Configurações: telemetria na barra lateral,
// indicador de modificado + reset, filtro @modificadas, controles inline na busca,
// controles segmentados progressivos e feedback discreto de autosave.

const DEFAULTS_CONTROLES = Object.freeze({
  // Ambiente (src/config/settings.ts -> DEFAULTS_AMBIENTE + app.js preencherCamposFixos)
  'amb-aba-inicial': 'campus',
  'amb-autosave': true,
  'amb-editor': 'vscode',
  'amb-limpeza': 0,
  'amb-extrapath': '/opt/homebrew/bin:/usr/local/bin',

  // Confirmações (DEFAULTS_CONFIRMACOES)
  'conf-parar': true,
  'conf-descartar': true,
  'conf-limpar': true,
  'conf-excluir': true,

  // Aparência e transparência (aparencia + transparencia.js)
  'apr-agentes': 15,
  'apr-terminal': 15,
  'apr-fonte-log': 12,
  'apr-sb-recursos': true,
  'exp-camera-suave': true,

  // Simulação (simulacao)
  'sim-plaquetas': true,
  'sim-baloes': true,
  'sim-carros': true,
  'sim-vel': 1,
  'sim-vol': 50,

  // Notificações (notificacoes)
  'ntf-ativas': true,
  'ntf-concluir': true,
  'ntf-aprovacao': true,
  'ntf-bastao': true,
  'ntf-som': 'triunfo',

  // Segurança e Git (DEFAULTS_SEGURANCA + raiz)
  'seg-bloquear-destr': true,
  'seg-aprovar-term': false,
  'ws-escrita': true,
  'ws-git': false,
  'ws-prefixo': 'ayllu: ',

  // Orquestração (defaultsOrquestracao)
  'orq-prompter': true,
  'orq-revisao': false,
  'orq-qa': true,
  'orq-fallback': true,
  'orq-ctxarqs': true,
  'orq-ctxkb': 24,
  'orq-bfgit': true,
  'orq-commits': 5,
  'orq-timeout': 180,
  'orq-chamadas-dia': 0,
  'orq-tokens-dia': 0,
  'orq-teto-padrao': 0,
  'orq-cooldown-padrao': 5,
  'orq-auto-429': true,

  // Fluxos (DEFAULTS_FLUXOS)
  'flx-agentesmd': true,
  'flx-skillssetor': true,
  'flx-artefatos': true,
  'flx-verif': false,
  'flx-cmdpos': 'npm test'
});

// Selects fixos sem selectOption em testes automatizados, elegíveis para controle segmentado.
const SELECTS_SEGMENTADOS = Object.freeze([
  { id: 'amb-aba-inicial', compacto: false },
  { id: 'amb-editor', compacto: false },
  { id: 'ntf-som', compacto: true }
]);

const ICONE_UNDO_SVG =
  '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M3.5 6.5h6a3.5 3.5 0 1 1 0 7H7"/>' +
  '<path d="M6 4 3.5 6.5 6 9"/>' +
  '</svg>';

function normalizarTexto(texto) {
  return String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function injetarEstilosBase() {
  if (document.getElementById('cfg-enhance-fallback')) return;
  const style = document.createElement('style');
  style.id = 'cfg-enhance-fallback';
  // Regras com :where() têm especificidade (0,0,0): qualquer regra em settings-redesign.css prevalece.
  style.textContent = `
:where(.cfg-nav-badge):not([hidden]) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  color: var(--cfg-sub);
  background: color-mix(in srgb, var(--cfg-tx) 8%, transparent);
}
:where(.cfg-nav-badge.ativo):not([hidden]) {
  color: var(--cfg-gold);
  background: color-mix(in srgb, var(--cfg-gold) 15%, transparent);
  letter-spacing: 0.03em;
}
:where(.cfg-nav-dot):not([hidden]) {
  display: inline-block;
  flex-shrink: 0;
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: var(--cfg-muted);
}
:where(.cfg-nav-dot.ok):not([hidden]) { background: var(--green, #4ade80); }
:where(.cfg-nav-dot.warn):not([hidden]) { background: #f59e0b; }

:where(.cfg-row-ctrl:has(.cfg-reset-btn)) {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
:where(.cfg-reset-btn):not([hidden]) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  flex-shrink: 0;
  min-width: 26px;
  height: 26px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--cfg-muted);
  font: 500 12px var(--font-sans);
  cursor: pointer;
}
:where(.cfg-reset-btn:hover, .cfg-reset-btn:focus-visible) {
  color: var(--cfg-tx);
  background: var(--cfg-hover);
  border-color: var(--cfg-divider);
}

:where(.cfg-segmented-native) {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}
:where(.cfg-segmented):not([hidden]) {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--cfg-divider);
  border-radius: 7px;
  background: var(--cfg-sidebar);
}
:where(.cfg-segmented-btn) {
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--cfg-sub);
  font: 500 12.5px/1 var(--font-sans);
  padding: 6px 10px;
  cursor: pointer;
  white-space: nowrap;
}
:where(.cfg-segmented-btn:hover) {
  color: var(--cfg-tx);
  background: color-mix(in srgb, var(--cfg-tx) 6%, transparent);
}
:where(.cfg-segmented-btn.ativo) {
  color: var(--cfg-tx);
  background: var(--cfg-elevated);
  box-shadow: 0 1px 2px #00000038;
}
:where(.cfg-segmented-btn:focus-visible) {
  outline: 1.5px solid var(--cfg-gold);
  outline-offset: -1px;
}

:where(.cfg-res-row) {
  display: flex;
  align-items: center;
  gap: 12px;
  border-bottom: 1px solid var(--cfg-divider);
}
:where(.cfg-res-row > button) {
  flex: 1;
  min-width: 0;
  border-bottom: 0 !important;
}
:where(.cfg-res-inline) {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
  padding-right: 10px;
}
:where(.cfg-res-badge) {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 5px;
  background: var(--cfg-elevated);
  border: 1px solid var(--cfg-divider);
  color: var(--cfg-sub);
  font: 500 12px var(--font-sans);
  white-space: nowrap;
}
:where(.cfg-res-diff) {
  font-size: 12px;
  color: var(--cfg-sub);
  white-space: nowrap;
}
:where(.cfg-res-diff strong) {
  color: var(--cfg-gold);
  font-weight: 600;
}
:where(.cfg-res-reset) {
  height: 26px;
  padding: 0 9px;
  border-color: var(--cfg-divider);
  color: var(--cfg-sub);
}
`;
  document.head.prepend(style);
}

function ehModificado(el, def) {
  if (!el) return false;
  if (el.type === 'checkbox') return Boolean(el.checked) !== Boolean(def);
  if (el.type === 'number' || el.type === 'range') {
    if (el.value === '') return def !== '';
    return Number(el.value) !== Number(def);
  }
  return String(el.value) !== String(def);
}

function valorAtualControle(el) {
  if (!el) return '';
  if (el.type === 'checkbox') return Boolean(el.checked);
  if (el.type === 'number' || el.type === 'range') return el.value === '' ? '' : Number(el.value);
  return el.value;
}

function formatarValorControle(el, valor, msgConfig) {
  if (!el) return String(valor ?? '');
  if (el.type === 'checkbox') {
    return valor ? msgConfig('Ativado', 'On') : msgConfig('Desativado', 'Off');
  }
  if (el.tagName === 'SELECT') {
    const opt = [...el.options].find(o => o.value === String(valor));
    return (opt?.textContent || String(valor ?? '')).replace(/\s*\([^)]*\)\s*$/, '').trim();
  }
  if (el.id === 'apr-agentes' || el.id === 'apr-terminal' || el.id === 'sim-vol') return `${valor}%`;
  if (el.id === 'apr-fonte-log') return `${valor}px`;
  if (el.id === 'sim-vel') return `${valor}x`;
  if (el.id === 'orq-ctxkb') return `${valor} KB`;
  if (el.id === 'orq-timeout') return `${valor}s`;
  if (el.id === 'orq-cooldown-padrao' || el.id === 'amb-limpeza') {
    if (el.id === 'amb-limpeza' && Number(valor) === 0) return msgConfig('Desativada', 'Off');
    return `${valor} min`;
  }
  if (el.id === 'orq-teto-padrao' || el.id === 'orq-chamadas-dia' || el.id === 'orq-tokens-dia') {
    const n = Number(valor || 0);
    if (n <= 0) return msgConfig('Ilimitado', 'Unlimited');
    return n >= 1000 && n % 1000 === 0 ? `${n / 1000}k` : n.toLocaleString();
  }
  return String(valor ?? '') || '—';
}

function extrairTituloControle(el, row) {
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const ref = document.getElementById(labelledBy.split(/\s+/)[0]);
    if (ref?.textContent?.trim()) return ref.textContent.trim();
  }
  if (el.id) {
    const lbl = document.querySelector(`#aba-config label[for="${CSS.escape(el.id)}"]`);
    if (lbl?.textContent?.trim()) return lbl.textContent.trim();
  }
  const titleEl = row?.querySelector('.cfg-row-title');
  if (titleEl?.textContent?.trim()) return titleEl.textContent.trim();
  return el.getAttribute('aria-label') || el.id;
}

function parseConsultaModificadas(termo) {
  const q = normalizarTexto(termo);
  const m = q.match(/^@(?:modificadas|modified)(?:\s+(.*))?$/);
  if (!m) return null;
  const resto = (m[1] || '').trim();
  return { palavras: resto ? resto.split(/\s+/) : [] };
}

export function criarMelhoriasConfig({ $, msgConfig, ativarPaneConfig, aplicarFiltroBuscaConfig }) {
  injetarEstilosBase();

  const abaConfig = $('aba-config');
  if (!abaConfig) {
    return {
      atualizar() {},
      sincronizar() {},
      notificarSalvo() {},
      cancelarSalvo() {},
      interceptarBusca() { return false; },
      decorarResultadosBusca() {}
    };
  }

  // Estado para telemetria passiva da sidebar
  const telemetria = {
    clisDetectadas: [],
    contas: {},
    pruneAtivo: false,
    updateAvailable: false,
    perfil: null,
    offline: false
  };

  // Timers de feedback de autosave
  let salvoTimer = null;
  let limparSalvoTimer = null;
  let hidratado = false;

  // Mapa de selects promovidos para controles segmentados
  const segmentados = new Map();

  // -------------------------------------------------------------------------
  // 1. Telemetria passiva da sidebar
  // -------------------------------------------------------------------------
  function garantirIndicadorNav(paneId, classeBase) {
    const btn = abaConfig.querySelector(`.cfg-nav-item[data-pane="${paneId}"]`);
    if (!btn) return null;
    let el = btn.querySelector(`:scope > .${classeBase}`);
    if (!el) {
      el = document.createElement('span');
      el.className = classeBase;
      el.setAttribute('aria-hidden', 'true');
      el.hidden = true;
      btn.append(el);
    }
    return el;
  }

  function atualizarTelemetria() {
    // Motores IA: CLIs instaladas + contas de API prontas (sem duplicar contas CLI)
    const badgeMotores = garantirIndicadorNav('pane-motores', 'cfg-nav-badge');
    if (badgeMotores) {
      const clisProntas = (telemetria.clisDetectadas || []).filter(
        c => c && c.categoria === 'agente-cli' && c.instalado
      ).length;
      const contasLista = Array.isArray(telemetria.contas)
        ? telemetria.contas
        : Object.values(telemetria.contas || {});
      const apisProntas = contasLista.filter(
        c => c && c.adapter && c.adapter !== 'cli' && c.adapter !== 'demo' && c.pronta !== false
      ).length;
      const total = clisProntas + apisProntas;
      badgeMotores.hidden = total === 0;
      badgeMotores.textContent = total > 0 ? String(total) : '';
    }

    // Prune: badge ON quando ativo globalmente
    const badgePrune = garantirIndicadorNav('pane-prune', 'cfg-nav-badge');
    if (badgePrune) {
      const ativo = Boolean(telemetria.pruneAtivo || $('prune-toggle')?.checked);
      badgePrune.hidden = !ativo;
      badgePrune.classList.toggle('ativo', ativo);
      badgePrune.textContent = ativo ? 'ON' : '';
    }

    // Atualizações: ponto âmbar quando há atualização disponível
    const dotUpd = garantirIndicadorNav('pane-atualizacoes', 'cfg-nav-dot');
    if (dotUpd) {
      dotUpd.hidden = !telemetria.updateAvailable;
      dotUpd.classList.toggle('warn', Boolean(telemetria.updateAvailable));
    }

    // Perfil: ponto verde online / âmbar offline quando conectado
    const dotPerfil = garantirIndicadorNav('pane-perfil', 'cfg-nav-dot');
    if (dotPerfil) {
      const conectado = Boolean(telemetria.perfil);
      const off = Boolean(telemetria.offline || telemetria.perfil?.offline);
      dotPerfil.hidden = !conectado;
      dotPerfil.classList.toggle('ok', conectado && !off);
      dotPerfil.classList.toggle('warn', conectado && off);
    }
  }

  window.addEventListener('ayllu:update-status', ev => {
    telemetria.updateAvailable = Boolean(ev.detail?.updateAvailable);
    atualizarTelemetria();
  });

  window.addEventListener('ayllu:perfil-atualizado', ev => {
    telemetria.perfil = ev.detail?.perfil || null;
    telemetria.offline = Boolean(ev.detail?.offline);
    atualizarTelemetria();
  });

  $('prune-toggle')?.addEventListener('change', () => {
    telemetria.pruneAtivo = Boolean($('prune-toggle').checked);
    atualizarTelemetria();
  });

  // -------------------------------------------------------------------------
  // 2. Controles segmentados progressivos (bidirecionais com <select> nativo)
  // -------------------------------------------------------------------------
  function sincronizarSegmentados() {
    for (const [select, grupo] of segmentados) {
      const atual = select.value;
      const botoes = [...grupo.querySelectorAll('.cfg-segmented-btn')];
      botoes.forEach((btn, idx) => {
        const ativo = btn.dataset.segVal === atual;
        btn.classList.toggle('ativo', ativo);
        btn.setAttribute('aria-checked', String(ativo));
        btn.tabIndex = ativo || (!botoes.some(b => b.dataset.segVal === atual) && idx === 0) ? 0 : -1;
      });
    }
  }

  function inicializarSegmentados() {
    for (const { id, compacto } of SELECTS_SEGMENTADOS) {
      const select = $(id);
      if (!select || select.tagName !== 'SELECT' || segmentados.has(select)) continue;
      if (select.options.length < 2 || select.options.length > 5) continue;

      const grupo = document.createElement('div');
      grupo.className = 'cfg-segmented';
      grupo.setAttribute('role', 'radiogroup');
      const labelledBy = select.getAttribute('aria-labelledby');
      if (labelledBy) grupo.setAttribute('aria-labelledby', labelledBy);
      else if (select.getAttribute('aria-label')) grupo.setAttribute('aria-label', select.getAttribute('aria-label'));

      for (const opt of select.options) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cfg-segmented-btn';
        btn.setAttribute('role', 'radio');
        btn.dataset.segVal = opt.value;
        const rotuloCompleto = opt.textContent.trim();
        btn.textContent = compacto ? rotuloCompleto.replace(/\s*\([^)]*\)\s*$/, '').trim() : rotuloCompleto;
        if (compacto && btn.textContent !== rotuloCompleto) btn.title = rotuloCompleto;
        btn.addEventListener('click', () => {
          if (select.value === opt.value) return;
          select.value = opt.value;
          sincronizarSegmentados();
          select.dispatchEvent(new Event('change', { bubbles: true }));
        });
        grupo.append(btn);
      }

      grupo.addEventListener('keydown', e => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
        const botoes = [...grupo.querySelectorAll('.cfg-segmented-btn')];
        const idx = botoes.indexOf(document.activeElement);
        if (idx === -1) return;
        e.preventDefault();
        let prox = idx;
        if (e.key === 'Home') prox = 0;
        else if (e.key === 'End') prox = botoes.length - 1;
        else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') prox = (idx + 1) % botoes.length;
        else prox = (idx - 1 + botoes.length) % botoes.length;
        botoes[prox].focus();
        botoes[prox].click();
      });

      select.classList.add('cfg-segmented-native');
      select.tabIndex = -1;
      select.setAttribute('aria-hidden', 'true');
      select.addEventListener('change', sincronizarSegmentados);
      select.addEventListener('focus', () => {
        const ativo = grupo.querySelector('.cfg-segmented-btn.ativo') || grupo.querySelector('.cfg-segmented-btn');
        ativo?.focus();
      });

      select.insertAdjacentElement('afterend', grupo);
      segmentados.set(select, grupo);
    }
    sincronizarSegmentados();
  }

  // -------------------------------------------------------------------------
  // 3. Indicador de modificado + Reset inline (sem botão flutuante na barra)
  // -------------------------------------------------------------------------
  $('cfg-filtro-modificadas')?.remove();

  function restaurarControle(id) {
    if (!Object.hasOwn(DEFAULTS_CONTROLES, id)) return;
    const el = $(id);
    if (!el) return;
    const def = DEFAULTS_CONTROLES[id];
    if (el.type === 'checkbox') el.checked = Boolean(def);
    else el.value = String(def);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    sincronizarSegmentados();
    atualizarModificados();
    const inputBusca = $('cfg-busca-input');
    if (inputBusca && parseConsultaModificadas(inputBusca.value)) {
      aplicarFiltroBuscaConfig(inputBusca.value);
    }
  }

  function garantirBotaoReset(id, el, row) {
    let btn = row.querySelector(`button.cfg-reset-btn[data-reset-for="${CSS.escape(id)}"]`);
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cfg-reset-btn';
      btn.dataset.resetFor = id;
      const rotulo = msgConfig('Restaurar padrão', 'Reset to default');
      btn.title = rotulo;
      btn.setAttribute('aria-label', rotulo);
      btn.innerHTML = ICONE_UNDO_SVG;
      btn.addEventListener('click', e => {
        e.stopPropagation();
        restaurarControle(id);
      });
      const ctrlWrap = row.querySelector('.cfg-row-ctrl');
      if (ctrlWrap) {
        ctrlWrap.prepend(btn);
      } else {
        const ancora = el.closest('.ag-suffix-wrap, label');
        if (ancora && ancora.parentElement) ancora.insertAdjacentElement('beforebegin', btn);
        else row.append(btn);
      }
    }
    return btn;
  }

  function coletarModificados() {
    const modificados = [];
    for (const [id, def] of Object.entries(DEFAULTS_CONTROLES)) {
      const el = $(id);
      if (!el || !abaConfig.contains(el)) continue;
      if (ehModificado(el, def)) {
        modificados.push({ id, el, row: el.closest('.cfg-row'), def });
      }
    }
    return modificados;
  }

  function atualizarModificados() {
    if (!hidratado) return;
    const linhasModificadas = new Set();
    let total = 0;

    for (const [id, def] of Object.entries(DEFAULTS_CONTROLES)) {
      const el = $(id);
      if (!el || !abaConfig.contains(el)) continue;
      const row = el.closest('.cfg-row');
      const alterado = ehModificado(el, def);
      if (alterado) {
        total++;
        if (row) {
          linhasModificadas.add(row);
          garantirBotaoReset(id, el, row);
        }
      } else if (row) {
        row.querySelector(`button.cfg-reset-btn[data-reset-for="${CSS.escape(id)}"]`)?.remove();
      }
    }

    abaConfig.querySelectorAll('.cfg-row.cfg-modificado').forEach(row => {
      if (!linhasModificadas.has(row)) row.classList.remove('cfg-modificado');
    });
    for (const row of linhasModificadas) row.classList.add('cfg-modificado');
  }

  function navegarParaElemento(el, row) {
    const pane = el.closest('.cfg-pane');
    if (!pane) return;
    const sub = el.closest('.cfg-subpane')?.id;
    const tab = sub && pane.querySelector(`[data-sub="${sub}"]`);
    ativarPaneConfig(pane.id);
    tab?.click();
    const alvo = row || el;
    for (let d = alvo.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true;
    if (alvo.tabIndex < 0) alvo.tabIndex = -1;
    alvo.focus({ preventScroll: true });
    alvo.scrollIntoView({ block: 'center' });
  }

  function interceptarBusca(termo) {
    const parsed = parseConsultaModificadas(termo);
    if (!parsed) return false;

    const resultados = $('cfg-resultados');
    const total = $('cfg-total-resultados');
    const lista = $('cfg-lista-resultados');
    const painel = document.querySelector('.cfg-pane.ativa');
    const local = $('cfg-busca-local');
    const area = document.querySelector('.cfg-body-scroll');

    lista.replaceChildren();
    resultados.hidden = false;
    $('cfg-container').hidden = true;
    area?.classList.remove('modo-split');
    if (area) area.scrollTop = 0;

    const secao = painel?.dataset.titulo;
    if (local?.parentElement) local.parentElement.hidden = !secao;
    if ($('cfg-busca-escopo') && secao) {
      $('cfg-busca-escopo').textContent = msgConfig(`Somente em ${secao}`, `Only in ${secao}`);
    }

    const todos = coletarModificados();
    const filtrados = todos.filter(({ el, row }) => {
      const pane = el.closest('.cfg-pane');
      if (!pane) return false;
      if (local?.checked && pane !== painel) return false;
      if (!parsed.palavras.length) return true;
      const sub = el.closest('.cfg-subpane')?.id;
      const tab = sub && pane.querySelector(`[data-sub="${sub}"]`);
      const titulo = extrairTituloControle(el, row);
      const desc = row?.querySelector('.cfg-row-desc')?.textContent || '';
      const caminho = [pane.dataset.titulo, tab?.textContent].filter(Boolean).join(' / ');
      const haystack = normalizarTexto(`${titulo} ${desc} ${caminho}`);
      return parsed.palavras.every(p => haystack.includes(p));
    });

    for (const { id, el, row, def } of filtrados) {
      const pane = el.closest('.cfg-pane');
      const sub = el.closest('.cfg-subpane')?.id;
      const tab = sub && pane?.querySelector(`[data-sub="${sub}"]`);
      const caminho = [pane?.dataset.titulo, tab?.textContent?.trim()].filter(Boolean).join(' / ');
      const titulo = extrairTituloControle(el, row);
      const atualTxt = formatarValorControle(el, valorAtualControle(el), msgConfig);
      const padraoTxt = formatarValorControle(el, def, msgConfig);

      const linhaRes = document.createElement('div');
      linhaRes.className = 'cfg-res-row cfg-res-modificado';

      const jumpBtn = document.createElement('button');
      jumpBtn.type = 'button';
      if (caminho) {
        const small = document.createElement('small');
        small.textContent = caminho;
        jumpBtn.append(small);
      }
      jumpBtn.append(document.createTextNode(titulo));
      jumpBtn.addEventListener('click', () => navegarParaElemento(el, row));

      const inline = document.createElement('div');
      inline.className = 'cfg-res-inline';

      const diff = document.createElement('span');
      diff.className = 'cfg-res-diff';
      const strong = document.createElement('strong');
      strong.textContent = atualTxt;
      diff.append(strong, document.createTextNode(` (${msgConfig('padrão', 'default')}: ${padraoTxt})`));

      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'cfg-reset-btn cfg-res-reset';
      resetBtn.innerHTML = `${ICONE_UNDO_SVG}<span>${msgConfig('Restaurar', 'Reset')}</span>`;
      resetBtn.addEventListener('click', e => {
        e.stopPropagation();
        restaurarControle(id);
      });

      inline.append(diff, resetBtn);
      linhaRes.append(jumpBtn, inline);
      lista.append(linhaRes);
    }

    const qtd = filtrados.length;
    total.textContent = !qtd
      ? msgConfig('Nenhuma configuração modificada.', 'No modified settings.')
      : qtd === 1
        ? msgConfig('1 configuração modificada', '1 modified setting')
        : msgConfig(`${qtd} configurações modificadas`, `${qtd} modified settings`);

    atualizarModificados();
    return true;
  }

  // -------------------------------------------------------------------------
  // 4. Controles inline nos resultados da busca (VS Code Quick-Control)
  // -------------------------------------------------------------------------
  function decorarResultadosBusca() {
    const lista = $('cfg-lista-resultados');
    if (!lista) return;

    const botoes = [...lista.querySelectorAll(':scope > button[data-ctrl-id]')];
    for (const botao of botoes) {
      const ctrl = $(botao.dataset.ctrlId);
      if (!ctrl || !abaConfig.contains(ctrl)) continue;

      const ehCheckbox = ctrl.tagName === 'INPUT' && ctrl.type === 'checkbox';
      const ehValor = ctrl.tagName === 'SELECT' || (ctrl.tagName === 'INPUT' && (ctrl.type === 'number' || ctrl.type === 'range'));
      if (!ehCheckbox && !ehValor) continue;

      const row = document.createElement('div');
      row.className = 'cfg-res-row';
      botao.replaceWith(row);
      row.append(botao);

      const inline = document.createElement('div');
      inline.className = 'cfg-res-inline';

      if (ehCheckbox) {
        const label = document.createElement('label');
        label.className = 'pill-switch cfg-res-switch';
        const proxy = document.createElement('input');
        proxy.type = 'checkbox';
        proxy.checked = ctrl.checked;
        proxy.disabled = ctrl.disabled;
        const titulo = extrairTituloControle(ctrl, ctrl.closest('.cfg-row'));
        proxy.setAttribute('aria-label', titulo);
        const trilha = document.createElement('i');

        label.addEventListener('click', e => e.stopPropagation());
        proxy.addEventListener('change', () => {
          ctrl.checked = proxy.checked;
          ctrl.dispatchEvent(new Event('change', { bubbles: true }));
          atualizarModificados();
        });

        label.append(proxy, trilha);
        inline.append(label);
      } else {
        const badge = document.createElement('span');
        badge.className = 'cfg-res-badge' + (ctrl.type === 'number' || ctrl.type === 'range' ? ' mono' : '');
        badge.textContent = formatarValorControle(ctrl, valorAtualControle(ctrl), msgConfig);
        inline.append(badge);
      }

      row.append(inline);
    }
  }

  // -------------------------------------------------------------------------
  // 5. Feedback discreto de autosave (✓ Salvo)
  // -------------------------------------------------------------------------
  function cancelarSalvo() {
    clearTimeout(salvoTimer);
    clearTimeout(limparSalvoTimer);
    salvoTimer = null;
    limparSalvoTimer = null;
  }

  function notificarSalvo() {
    cancelarSalvo();
    const el = $('cfg-save-indicator');
    if (el) {
      el.hidden = true;
      el.textContent = '';
      el.className = '';
    }
  }

  // Escuta alterações dentro das configurações para atualizar indicadores em tempo real
  function agendarSincronizacao(ev) {
    const alvo = ev.target;
    if (!alvo || alvo.id === 'cfg-busca-input' || alvo.id === 'cfg-busca-local') return;
    if (alvo.closest?.('#cfg-resultados')) return;
    sincronizarSegmentados();
    atualizarModificados();
  }

  abaConfig.addEventListener('input', agendarSincronizacao);
  abaConfig.addEventListener('change', agendarSincronizacao);
  $('apr-restaurar-paineis')?.addEventListener('click', () => {
    queueMicrotask(atualizarModificados);
  });

  // Inicialização imediata (modificados aguarda hidratação em preencherCamposFixos)
  inicializarSegmentados();
  atualizarTelemetria();

  return {
    atualizar(snapshot = {}) {
      if (snapshot.clisDetectadas) telemetria.clisDetectadas = snapshot.clisDetectadas;
      if (snapshot.contas) telemetria.contas = snapshot.contas;
      if (snapshot.pruneEstado && typeof snapshot.pruneEstado.ativo === 'boolean') {
        telemetria.pruneAtivo = snapshot.pruneEstado.ativo;
      } else if (typeof snapshot.configCompleta?.sistema?.pruneAtivo === 'boolean') {
        telemetria.pruneAtivo = snapshot.configCompleta.sistema.pruneAtivo;
      }
      atualizarTelemetria();
    },
    sincronizar() {
      hidratado = true;
      sincronizarSegmentados();
      atualizarModificados();
      atualizarTelemetria();
    },
    interceptarBusca,
    decorarResultadosBusca,
    notificarSalvo,
    cancelarSalvo
  };
}
