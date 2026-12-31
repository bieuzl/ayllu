import { criarHistoricoUso } from './usage-history.js';
import { configurarInspecao, receberInspecao, abrirArvoreLocal } from './inspection.js';
import { criarCompartilhamento } from './shared.js';
import { criarAtlas } from './atlas.js';
import { CAPACIDADE } from './regions.js';
import { estilos, estiloProjeto, escolherEstilo } from './project-identity.js';
import { criarEncontros, desenharEncontro } from './project-meetings.js';
import { criarEscolhaIa } from './agent-choice.js';
import { criarTerminal, caminhoCurto } from './cli.js';
import { aiIcon, aiGroup } from './ai-icons.js';
import {
  MAP_PAD_Y, obterLotesCidade,
  obterCanvasInteriorPredio, obterCanvasTelhadoPredio,
  obterGeometriaPredio, desenharJanelasAcesasFachada,
  desenharDetalhesDinamicosPredio, calcularRotaNoPredio, atribuirPosicoesAgentesCidade,
  agenteDeitado, atingeAgente, desenharSpritePersonagem, gerarRetratoDataURL,
  obterEstadoSolar, desenharSombrasDinamicasCidade, desenharIluminacaoEAnimacoesCidade
} from './world.js?v=2.0.0';
import { criarPlanta, siglas as siglasSalas } from './map-rooms.js';
import { criarRotulosMapa, exibirNomeProjeto } from './map-labels.js';
import { animarArquipelago, pintarMiniArquipelago } from './archipelago.js';
import { criarCacheMapa, desenharCamadaMapa } from './map-cache.js';
import { icone, anelProgressoSVG, injetarIcones } from './icons.js?v=2.0.0';
import { resumirCotas, saldoJanela, saldoLocal, nivelCota } from './usage-status.js';
import { criarPainelPrune } from './prune.js';
import { criarFilaPedidos } from './project-queue.js';
import { criarAuditoria } from './agent-audit.js';
import { criarPermissoesMcp, mudouConexao } from './mcp-permissions.js';
import { criarPainelEntregas } from './delivery-cards.js';
import { criarPainelComunicacao } from './project-comms.js';
import { criarOnboarding } from './onboarding.js';
import { criarPainelMemoriaProjeto, rotuloMemoriasUsadas } from './project-memory.js';
import { criarInterfaceAtualizacoes } from './updates.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const idiomaIngles = /^en\b/i.test(navigator.language);
const msgConfig = (pt, en) => idiomaIngles ? en : pt;

if (idiomaIngles) {
  const atributos = {
    'data-settings-en': null,
    'data-settings-title-en': 'data-titulo',
    'data-settings-placeholder-en': 'placeholder',
    'data-settings-aria-en': 'aria-label',
    'data-settings-title-tooltip-en': 'title'
  };
  for (const [origem, alvo] of Object.entries(atributos)) {
    document.querySelectorAll(`[${origem}]`).forEach(el => {
      if (alvo) el.setAttribute(alvo, el.getAttribute(origem));
      else el.textContent = el.getAttribute(origem);
    });
  }
}

injetarIcones(document);

const palco = $('palco'), canvas = $('c'), ctx = canvas.getContext('2d', { alpha: false });
const miniCanvas = $('c-mini'), miniCtx = miniCanvas.getContext('2d', { alpha: false });
const rotulosMapa = criarRotulosMapa($('mapa-projetos'), id => {
  focarPredio(id);
  canvas.focus({ preventScroll: true });
});
let cidade = obterLotesCidade(0, new Map());
const cacheMapa = criarCacheMapa();
let projetosPorLote = new Map();
let geometriasPorLote = new Map();

// Estado vivo da Cidade Multi-Projeto (v0.5.0)
const ag = {};
const encontros = criarEncontros(ag, lote => geometriasPorLote.get(lote));
const alphaTelhado = {}; // projId -> 0..1
let projetos = [], projetoAtivoId = '', modoVisaoCidade = false;
let recebeuCidade = false;
let contas = {}, clisDetectadas = [], agentProfiles = {}, integracoesStatus = {}, iaConectada = false, versaoAtual = 'v1.7.0';
const instalacaoCliEstado = {}; // cliId -> { estado, detalhe }
let permDdAbertoId = ''; // 'global' | cliId
let configServidor = { orquestracao: {}, simulacao: {}, ambiente: {}, confirmacoes: {}, fluxos: {}, perfisCli: {}, notificacoes: {}, aparencia: {}, sistema: {}, comandosRapidos: [] };
let dbInfoServidor = null;
let estatisticas = { tarefasConcluidas: 0, tempoTotalMs: 0, tokensTotais: 0, passagensBastao: 0, iniciadoEm: Date.now() };
let cotasProvedores = {};
let ipLan = '127.0.0.1', recursosSistema = null;
let projetoDetalheId = '', popRecTab = 'recursos';
let ws = null, revId = 0, revisaoPendente = null, promptOriginalRevisao = '';
let selecionadoId = null, agenteAlvoDireto = '';
const execucoesChat = new Map();
let projetoFeedChat = '', saidaChatAgendada = false;
let execucaoDetalhes = null, ultimaEntradaTerminal, tempoFeedbackDetalhes;
const setoresRecolhidos = new Set();
const setoresDaBusca = new Set();
let ultimaBuscaSetores;
let filtroAtivo = '', termoBusca = '', somAtivo = false, audioCtx = null;
let agenteSobCursor = null;
let loteHoverIdx = -1, arquivados = [], projetosLocais = [], agentesLocais = [], detalheSolicitado;

// Estado da Aba de Configurações
let rascunho = null, camposFixosHidratados = false, agEditIdx = 0, autoSaveTimer = null, saveFadeTimer = null, resolverConfirm = null;
let agFiltroTexto = '', agFiltroConta = '', ultimoStatusSave = { txt: '', cls: '', visivel: false };
let inicioOculto = localStorage.getItem('ayllu:inicio-oculto') === '1';
let ocultarInicioConcluido = localStorage.getItem('ayllu:inicio-auto-ocultar') !== '0';
let statusAcaoTimer = null, configAlterada = false, configSalvando = null;
let proximoSalvamentoConfig = 0;
const leiturasPendentes = new Map();
let sequenciaLeitura = 0;

// A câmera usa pixels CSS, independentemente da resolução dos canvases.
const cam = { x: 0, y: 0, z: 1 };
const movimentoReduzido = window.matchMedia('(prefers-reduced-motion: reduce)');
let transicaoCamera = null;
const ZOOM_MAX = 2.2;
const ZOOM_ABRIR_TELHADO = 0.32;
let enquadramento = 'inicial';
let areaMapa, telaMapa, dprMapa, estadoMinimapa;
let arrastando = null, moveuDrag = false;

const projetoAtivo = () => projetos.find(p => p.id === projetoAtivoId) || projetos[0] || null;
const salasAtivas = () => projetoAtivo()?.salas || [];

if (window.aylluBridge?.segundoPlano) {
  const configurar = window.aylluBridge.segundoPlano;
  const campos = ['ativo','iniciarComSistema','manterAcordado'];
  const aviso = $('execucao-aviso');
  const campo = chave => $('execucao-'+chave);
  let estado;
  function aplicar() {
    for (const chave of campos) {
      campo(chave).checked=estado[chave];
      campo(chave).disabled=chave==='manterAcordado' && !estado.ativo;
    }
    campo('iniciarComSistema').closest('.cfg-row').hidden=!estado.podeIniciarComSistema;
    $('execucao-desktop').hidden=false;
  }
  async function atualizar(chave) {
    const valor=chave && campo(chave).checked;
    campos.forEach(c=>campo(c).disabled=true);
    aviso.textContent='';
    try {
      estado=await configurar(chave ? {[chave]:valor} : undefined);
      if (chave && estado[chave]!==valor) aviso.textContent=msgConfig(
        'Confira os itens de início nas configurações do sistema.',
        'Check login items in system settings.');
    } catch {
      aviso.textContent=msgConfig('Não foi possível aplicar o ajuste de execução.','Unable to apply the background setting.');
    } finally { if (estado) aplicar(); }
  }
  for (const chave of campos) campo(chave).onchange=()=>atualizar(chave);
  void atualizar();
}

configurarInspecao(enviar);
const compartilhar = criarCompartilhamento({
  novo: adicionarProjeto, abrirProjeto: abrirProjetoNaCidade,
  $, t: msgConfig, projetos: () => projetos, projetoAtivo, agente: id => ag[id], avisar: exibirFeedbackAcao,
  enviarLocal: enviar, tarefa: (id, dados = {}) => id ? painelEntregas.abrirDaCidade(id) : painelEntregas.isolar(dados)
});
const atlas = criarAtlas({
  compartilhar,
  $, esc, t: msgConfig, enviar, abrir: abrirProjetoNaCidade, novo: adicionarProjeto,
  viajar(p) {
    alternarSuperficie('campus');
    focarPredio(p.id, false);
    mostrarVisaoPanoramicaCidade(false);
  },
  reposicionar() {
    atualizarMalhaCidade();
    atribuirPosicoesAgentesCidade(ag, projetos, atlas.posicao);
    aplicarEstadoTerminaisNaCidade(false);
    reenquadrarMapa();
  }
});

function atualizarMalhaCidade() {
  const anterior = projetosPorLote;
  atlas.carregar(projetos, arquivados, projetoAtivo(), recentes);
  projetosLocais = atlas.projetos();
  projetosPorLote = new Map(projetosLocais.map(p => [atlas.posicao(p), p]));
  agentesLocais = projetosLocais.flatMap(p => p.agentes || []);
  const regiao = atlas.regiao(projetoAtivo());
  if (cidade.regiao === regiao && anterior.size === projetosPorLote.size &&
    projetosLocais.every(p => {
      const antes = anterior.get(atlas.posicao(p));
      return antes?.id === p.id && antes.porte === p.porte && antes.lote === p.lote;
    })) return false;
  geometriasPorLote = new Map(projetosLocais.map(p => {
    const antes = geometriasPorLote.get(p.lote);
    const pos = atlas.posicao(p);
    return [p.lote, antes?.porte === p.porte && antes.lote.idx === pos ? antes : obterGeometriaPredio(pos,p.porte)];
  }));
  cidade = { ...obterLotesCidade(CAPACIDADE, projetosPorLote), regiao };
  estadoMinimapa = null;
  return true;
}

function medirAreaMapa() {
  const r = palco.getBoundingClientRect();
  telaMapa = r;
  const esquerda = $('painel-esq').getBoundingClientRect();
  const chat = $('painel-cmd');
  const direita = chat.getBoundingClientRect();
  const atividade = $('painel-ativ').getBoundingClientRect();
  const mini = $('minimapa-card').getBoundingClientRect();
  const x = !modoVisaoCidade && esquerda.width ? esquerda.right - r.left + 12 : 18;
  const fimX = !modoVisaoCidade && direita.width && !chat.classList.contains('expandido')
    ? direita.left - r.left - 12 : r.width - 18;
  const y = modoVisaoCidade ? 68 : mini.height ? mini.bottom - r.top + 12 : 18;
  const fimY = !modoVisaoCidade && atividade.height
    ? Math.min(atividade.top - r.top - 12, r.height - 64)
    : r.height - 64;
  areaMapa = fimX > x && fimY > y
    ? { x, y, w: fimX - x, h: fimY - y }
    : { x: 0, y: 0, w: Math.max(1, r.width), h: Math.max(1, r.height) };
}

function obterMinZoom() {
  return Math.max(telaMapa.width / cidade.larguraTotal, telaMapa.height / cidade.alturaTotal);
}

function limitarCamera(vista = cam) {
  vista.z = Math.max(obterMinZoom(), Math.min(ZOOM_MAX, vista.z));
  const maxX = (cidade.larguraTotal - cidade.largura) / 2 * vista.z;
  const minX = telaMapa.width - cidade.largura * vista.z - maxX;
  const minY = telaMapa.height - (cidade.altura + MAP_PAD_Y) * vista.z;
  const maxY = MAP_PAD_Y * vista.z;
  vista.x = minX > maxX ? (minX + maxX) / 2 : Math.max(minX, Math.min(maxX, vista.x));
  vista.y = minY > maxY ? (minY + maxY) / 2 : Math.max(minY, Math.min(maxY, vista.y));
}

function ajustarMinimapa() {
  miniCanvas.width = Math.max(1, Math.round(miniCanvas.clientWidth * dprMapa));
  miniCanvas.height = Math.max(1, Math.round(miniCanvas.clientHeight * dprMapa));
  estadoMinimapa = null;
}

function ajustarCanvas() {
  dprMapa = window.devicePixelRatio || 1;
  medirAreaMapa();
  canvas.width = Math.max(1, Math.round(telaMapa.width * dprMapa));
  canvas.height = Math.max(1, Math.round(telaMapa.height * dprMapa));
  ajustarMinimapa();
  const p = projetoAtivo();
  if (enquadramento === 'predio' && p && precisaRecolherChat(caixaPredio(p))) definirChatDirRecolhido(true);
  else reenquadrarMapa();
}

function caixaCidade() {
  return { x: 0, y: 0, w: cidade.largura, h: cidade.altura };
}

function caixaProjetosNoMapa() {
  const parcelas = [...cidade.parcelas.values()];
  if (!projetos.length || !parcelas.length) return caixaCidade();
  const margem = 870;
  const x = Math.min(...parcelas.map(p => p.x)) - margem;
  const y = Math.min(...parcelas.map(p => p.y)) - margem;
  const fimX = Math.max(...parcelas.map(p => p.x + p.w)) + margem;
  const fimY = Math.max(...parcelas.map(p => p.y + p.h)) + margem;
  return { x, y, w: fimX - x, h: fimY - y };
}

function caixaPredio(p) {
  const { predioBox: b } = geometriasPorLote.get(p.lote);
  return { x: b.x - 42, y: b.y - 104, w: b.w + 84, h: b.h + 224 };
}

function moverCamera(destino, suave) {
  if (!suave || movimentoReduzido.matches) {
    Object.assign(cam, destino);
    transicaoCamera = null;
    return;
  }
  const x = areaMapa.x + areaMapa.w / 2;
  const y = areaMapa.y + areaMapa.h / 2;
  const origemX = (x - cam.x) / cam.z, origemY = (y - cam.y) / cam.z;
  const destinoX = (x - destino.x) / destino.z, destinoY = (y - destino.y) / destino.z;
  const distancia = Math.hypot(destinoX - origemX, destinoY - origemY);
  transicaoCamera = {
    inicio: performance.now(), duracao: Math.min(900, 360 + distancia * 0.075),
    origemX, origemY, destinoX, destinoY, origemZ: cam.z, destino
  };
}

function atualizarTransicaoCamera(t) {
  if (!transicaoCamera) return;
  if (movimentoReduzido.matches) {
    moverCamera(transicaoCamera.destino, false);
    return;
  }
  const { inicio, duracao, origemX, origemY, destinoX, destinoY, origemZ, destino } = transicaoCamera;
  const p = Math.max(0, Math.min(1, (t - inicio) / duracao));
  const k = p * p * (3 - 2 * p);
  cam.z = origemZ + (destino.z - origemZ) * k;
  cam.x = areaMapa.x + areaMapa.w / 2 - (origemX + (destinoX - origemX) * k) * cam.z;
  cam.y = areaMapa.y + areaMapa.h / 2 - (origemY + (destinoY - origemY) * k) * cam.z;
  if (p === 1) moverCamera(destino, false);
}

function enquadrarMapa(limites, zoomMax, suave) {
  const { x, y, w, h } = areaMapa;
  const z = Math.max(obterMinZoom(), Math.min(zoomMax, 0.96 * Math.min(w / limites.w, h / limites.h)));
  const vista = {
    z,
    x: (x + w / 2) - (limites.x + limites.w / 2) * z,
    y: (y + h / 2) - (limites.y + limites.h / 2) * z
  };
  limitarCamera(vista);
  moverCamera(vista, suave);
}

function precisaRecolherChat(limites) {
  const chat = $('painel-cmd').classList;
  return innerWidth < 740 && !chat.contains('recolhido') && !chat.contains('expandido') &&
    0.96 * areaMapa.w / limites.w < 0.48;
}

function reenquadrarMapa() {
  if (enquadramento === 'cidade') enquadrarMapa(caixaProjetosNoMapa(), 0.55, false);
  else if (enquadramento === 'inicial') enquadrarMapa(caixaCidade(), ZOOM_MAX, false);
  else if (enquadramento === 'predio' && projetoAtivo()) enquadrarMapa(caixaPredio(projetoAtivo()), 1.05, false);
  else limitarCamera();
}

function definirPanoramica(ativa) {
  modoVisaoCidade = ativa;
  const botao = $('btn-visao-cidade');
  botao.classList.toggle('ativa', ativa);
  botao.setAttribute('aria-pressed', String(ativa));
}

function focarPredio(projId, suave = true) {
  const p = projetos.find(x => x.id === projId) || projetos[0];
  if (!p) return;
  definirPanoramica(false);
  if (projetoAtivoId !== p.id) {
    projetoAtivoId = p.id;
    selecionadoId = null;
    $('inspetor').style.display = 'none';
    sincronizarContextoProjetoUI();
  }
  medirAreaMapa();
  const limites = caixaPredio(p);
  if (precisaRecolherChat(limites)) definirChatDirRecolhido(true);
  enquadramento = 'predio';
  enquadrarMapa(limites, 1.05, suave);
}

function mostrarVisaoPanoramicaCidade(suave = true) {
  definirPanoramica(true);
  selecionadoId = null;
  $('inspetor').style.display = 'none';
  enquadramento = 'cidade';
  medirAreaMapa();
  enquadrarMapa(caixaProjetosNoMapa(), 0.55, suave);
}

function focarAgente(id, { abrirTerminal = true, centralizar = true } = {}) {
  const a = ag[id];
  if (!a) return;
  alternarSuperficie('campus');
  definirPanoramica(false);
  if (a.projetoId && a.projetoId !== projetoAtivoId) {
    projetoAtivoId = a.projetoId;
    sincronizarContextoProjetoUI();
  }
  selecionadoId = id;
  if (centralizar) {
    enquadramento = null;
    medirAreaMapa();
    const z = Math.max(cam.z, 0.95);
    const vista = { x: areaMapa.x + areaMapa.w / 2 - a.x * z, y: areaMapa.y + areaMapa.h / 2 - a.y * z, z };
    limitarCamera(vista);
    moverCamera(vista, true);
  }
  if (abrirTerminal && a.fichaEntregaId && painelCli.tarefaAgente(a.projetoId, id)?.runId !== a.fichaEntregaId) {
    painelEntregas.abrirDaCidade(a.fichaEntregaId);
  } else if (painelCli.ativo()) {
    $('inspetor').style.display = 'none';
    if ($('painel-cmd').classList.contains('recolhido')) definirChatDirRecolhido(false);
    if (abrirTerminal) painelCli.selecionarAgente(id, { autoAbrir: false });
  } else {
    abrirInspetor(id);
  }
  renderizarSidebar();
}

window.addEventListener('resize', ajustarCanvas);
ajustarCanvas();

// Modal de confirmação
function pedirConfirmacao(titulo, mensagem) {
  if (resolverConfirm) return Promise.resolve(false);
  return new Promise(resolve => {
    resolverConfirm = resolve;
    $('confirm-title').textContent = titulo;
    $('confirm-msg').textContent = mensagem;
    $('modal-confirm').style.display = 'grid';
    $('confirm-cancel').focus();
  });
}
$('confirm-cancel').onclick = () => { $('modal-confirm').style.display = 'none'; resolverConfirm?.(false); resolverConfirm = null; };
$('confirm-ok').onclick = () => { $('modal-confirm').style.display = 'none'; resolverConfirm?.(true); resolverConfirm = null; };

// Alternância Cidade vs Configurações
function alternarSuperficie(qual, subPane = null, focarAgId = null) {
  const ehCfg = qual === 'config';
  $('aba-config').classList.toggle('aberta', ehCfg);
  document.body.classList.toggle('config-aberta', ehCfg);
  $('tab-btn-config').classList.toggle('ativa', ehCfg);
  $('tab-btn-config').setAttribute('aria-expanded', String(ehCfg));
  fecharTodosPopovers();
  if (ehCfg) {
    if (!rascunho || (!configAlterada && !configSalvando)) inicializarRascunhoConfig();
    if (focarAgId && rascunho) {
      const idx = rascunho.agentes.findIndex(x => x.id === focarAgId);
      if (idx >= 0) agEditIdx = idx;
    }
    renderizarTudoConfig();
    ativarPaneConfig(subPane || document.querySelector('.cfg-nav-item.ativa')?.dataset.pane || 'pane-geral');
  }
  if (recebeuCidade) localStorage.setItem('ayllu:superficie', ehCfg ? 'config' : 'campus');
}

$('tab-btn-config').onclick = () => alternarSuperficie('config');
$('btn-voltar-app').onclick = () => {
  alternarSuperficie('campus');
  $('tab-btn-config').focus();
};

// O modo automático acompanha o relógio. A prévia manual dura só nesta janela.
const iluminacoes = [
  ['auto', 'clock', 'Auto'],
  ['manha', 'sun', msgConfig('Manhã', 'Morning')],
  ['tarde', 'sun', msgConfig('Tarde', 'Afternoon')],
  ['noite', 'moon', msgConfig('Noite', 'Night')]
];
let modoIluminacao = 'auto', ultimoSegundoSolar, estadoSolar;
function mostrarModoSolar(indice) {
  const botao = $('mapa-luz');
  const [modo, desenho, nome] = iluminacoes[indice];
  modoIluminacao = modo;
  ultimoSegundoSolar = undefined;
  botao.dataset.modo = modo;
  botao.innerHTML = icone(desenho, 15) + '<span>' + nome + '</span>';
  const proximo = (indice + 1) % iluminacoes.length;
  botao.title = msgConfig('Iluminação do mapa', 'Map lighting') + ' · ' + nome +
    msgConfig(' · Mudar para ', ' · Switch to ') + iluminacoes[proximo][2];
  botao.setAttribute('aria-label', botao.title);
  botao.onclick = () => mostrarModoSolar(proximo);
}
mostrarModoSolar(0);

function ativarPaneConfig(paneId) {
  const integracoes = paneId === 'pane-mcps';
  if (integracoes) paneId = 'pane-motores';
  if (paneId === 'pane-checklist' && $('chk-nav-wrap')?.hidden) paneId = 'pane-geral';
  if ($('cfg-busca-input').value.trim()) {
    $('cfg-busca-input').value = '';
    aplicarFiltroBuscaConfig('');
  }
  document.querySelectorAll('.cfg-nav-item').forEach(b => {
    const ativo = b.dataset.pane === paneId;
    b.classList.toggle('ativa', ativo);
    if (ativo) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  document.querySelectorAll('.cfg-pane').forEach(p => {
    const ativo = p.id === paneId;
    p.classList.toggle('ativa', ativo);
  });
  document.querySelector('.cfg-body-scroll')?.classList.toggle('modo-split', paneId === 'pane-agentes');
  document.querySelector('.cfg-body-scroll').scrollTop = 0;
  if (paneId === 'pane-motores') {
    const sub = integracoes ? 'pane-mcps' : 'sub-mot-contas';
    $('pane-motores').querySelector(`[data-sub="${sub}"]`).click();
  }
  if (paneId === 'pane-prune') painelPrune.abrir();
}

// Sub-abas internas (Motores IA, Skills, Geral)
document.querySelectorAll('.cfg-subtabs').forEach(bar => {
  bar.querySelectorAll('.cfg-subtab[data-sub]').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.classList.contains('ativa')));
    btn.setAttribute('aria-controls', btn.dataset.sub);
  });
  bar.addEventListener('click', e => {
    const btn = e.target.closest('.cfg-subtab[data-sub]');
    if (!btn || btn.closest('.cfg-subtabs') !== bar) return;
    const pane = bar.closest('.cfg-pane');
    if (!pane) return;
    bar.querySelectorAll('.cfg-subtab[data-sub]').forEach(b => {
      b.classList.toggle('ativa', b === btn);
      b.setAttribute('aria-pressed', String(b === btn));
    });
    pane.querySelectorAll('.cfg-subpane').forEach(sp => {
      if (!sp.parentElement.closest('.cfg-subpane')) sp.classList.toggle('ativa', sp.id === btn.dataset.sub);
    });
  });
});
document.querySelectorAll('.cfg-nav-item').forEach(btn => {
  btn.onclick = () => {
    if (rascunho) coletarCamposFixosNoRascunho();
    ativarPaneConfig(btn.dataset.pane);
  };
});

// As setas movem o foco sem trocar de página nem fechar uma busca em andamento.
document.querySelectorAll('.cfg-nav-scroll, .cfg-subtabs').forEach(barra => {
  barra.addEventListener('keydown', e => {
    const lateral = barra.classList.contains('cfg-nav-scroll');
    const vertical = lateral && !window.matchMedia('(max-width: 760px)').matches;
    const anterior = vertical ? 'ArrowUp' : 'ArrowLeft';
    const proxima = vertical ? 'ArrowDown' : 'ArrowRight';
    if (![anterior, proxima, 'Home', 'End'].includes(e.key) || e.altKey || e.metaKey || e.ctrlKey) return;
    const botoes = [...barra.querySelectorAll(lateral ? '.cfg-nav-item' : '.cfg-subtab')]
      .filter(btn => !btn.disabled && btn.getClientRects().length);
    const atual = botoes.indexOf(e.target);
    if (atual === -1) return;
    e.preventDefault();
    const ultimo = botoes.length - 1;
    const indice = e.key === 'Home' ? 0 : e.key === 'End' ? ultimo : atual + (e.key === proxima ? 1 : -1);
    botoes[Math.max(0, Math.min(indice, ultimo))].focus();
  });
});

// Buscar por rótulo e navegar até o controle real, inclusive em abas inativas.
function aplicarFiltroBuscaConfig(termo) {
  const normalizar = texto => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const q = normalizar(termo);
  const resultados = $('cfg-resultados');
  const total = $('cfg-total-resultados');
  const lista = $('cfg-lista-resultados');
  const painel = document.querySelector('.cfg-pane.ativa');
  lista.replaceChildren();
  total.textContent = '';
  resultados.hidden = !q;
  $('cfg-container').hidden = Boolean(q);
  const area = document.querySelector('.cfg-body-scroll');
  area.classList.toggle('modo-split', !q && painel?.id === 'pane-agentes');
  area.scrollTop = 0;
  const local = $('cfg-busca-local');
  if (!q) {
    local.checked = false;
    return;
  }
  const secao = painel?.dataset.titulo;
  local.parentElement.hidden = !secao;
  $('cfg-busca-escopo').textContent = msgConfig(`Somente em ${secao}`, `Only in ${secao}`);

  const palavras = q.split(/\s+/);
  const secundarios = document.createDocumentFragment();
  const itens = document.querySelectorAll('.cfg-pane, .cfg-pane button[data-busca], .cfg-pane .cfg-subtab[data-sub], .cfg-pane details > summary, .cfg-sec-title, .cfg-pane .cfg-row-title, .cfg-pane [data-prj-tab], .cfg-pane .cfg-field > label[for]');
  for (const item of itens) {
    const pane = item.closest('.cfg-pane');
    if (local.checked && pane !== painel) continue;
    if (!pane || item.closest('.cfg-sec-wrap[hidden]') || (pane.id === 'pane-checklist' && $('chk-nav-wrap').hidden)) continue;
    if (item.closest('#prj-inline-editor')?.style.display === 'none' || item.closest('.cfg-row[hidden]')) continue;
    const sub = item.dataset.sub || item.closest('.cfg-subpane')?.id;
    const tab = sub && pane.querySelector(`[data-sub="${sub}"]`);
    const nome = item === pane ? pane.dataset.titulo : item.textContent.trim();
    const caminho = item === pane ? '' : [pane.dataset.titulo, item !== tab && tab?.textContent].filter(Boolean).join(' / ');
    const linha = item.closest('.cfg-row');
    const descricao = linha?.querySelector('.cfg-row-desc')?.textContent || '';
    const texto = normalizar([nome, descricao, item.dataset.settingsEn, item.dataset.busca].join(' '));
    const contexto = normalizar(caminho);
    if (!nome || !palavras.some(p => texto.includes(p)) ||
      !palavras.every(p => texto.includes(p) || contexto.includes(p))) continue;
    const botao = document.createElement('button');
    botao.type = 'button';
    for (const parte of nome.split(/([\p{L}\p{N}\p{M}]+)/u)) {
      if (!parte) continue;
      if (palavras.some(p => normalizar(parte).includes(p))) {
        const destaque = document.createElement('mark');
        destaque.textContent = parte;
        botao.append(destaque);
      } else botao.append(parte);
    }
    if (caminho) {
      const legenda = document.createElement('small');
      legenda.textContent = caminho;
      botao.prepend(legenda);
    }
    botao.onclick = () => {
      ativarPaneConfig(pane.id);
      tab?.click();
      const painelProjeto = item.closest('.prj-tab-panel');
      if (painelProjeto) $(painelProjeto.getAttribute('aria-labelledby'))?.click();
      if (item.dataset.prjTab) item.click();
      if (item.closest('#sec-int-mcp')) pane.querySelector('[data-integ-tab="mcps"]').click();
      if (item.closest('#sec-int-prov')) pane.querySelector('[data-integ-tab="provedores"]').click();
      const alvo = linha || item;
      for (let d = alvo.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true;
      if (alvo.tabIndex < 0) alvo.tabIndex = -1;
      alvo.focus({ preventScroll: true });
      alvo.scrollIntoView({ block: 'center' });
    };
    const titulo = normalizar(nome);
    if (palavras.every(p => titulo.includes(p))) lista.append(botao);
    else secundarios.append(botao);
  }
  lista.append(secundarios);
  const qtd = lista.childElementCount;
  total.textContent = !qtd
    ? msgConfig('Nenhuma configuração encontrada.', 'No settings found.')
    : qtd === 1
      ? msgConfig('1 resultado encontrado', '1 result found')
      : msgConfig(`${qtd} resultados encontrados`, `${qtd} results found`);
}
$('cfg-busca-input').addEventListener('keydown', e => {
  if (e.isComposing) return;
  if (e.key === 'ArrowDown' && $('cfg-lista-resultados').firstElementChild) {
    e.preventDefault();
    $('cfg-lista-resultados').firstElementChild.focus();
  }
  if (e.key === 'Enter') $('cfg-lista-resultados').querySelector('button')?.click();
  else if (e.key === 'Escape' && $('cfg-busca-input').value) {
    e.preventDefault();
    $('cfg-busca-input').value = '';
    aplicarFiltroBuscaConfig('');
  }
});
$('cfg-lista-resultados').addEventListener('keydown', e => {
  const atual = e.target.closest('button');
  if (!atual || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
  e.preventDefault();
  if (e.key === 'ArrowDown') atual.nextElementSibling?.focus();
  else (atual.previousElementSibling || $('cfg-busca-input')).focus();
});
$('cfg-busca-local').onchange = () => aplicarFiltroBuscaConfig($('cfg-busca-input').value);
$('cfg-busca-input').oninput = e => aplicarFiltroBuscaConfig(e.target.value);

function beep(freq = 520, dur = 0.08, tipo = 'triangle', forcar = false) {
  if (!somAtivo && !forcar) return;
  const volPct = Number(configServidor.simulacao?.volumeSom ?? 50) / 100;
  if (volPct <= 0 && !forcar) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator(), g = audioCtx.createGain();
    osc.type = tipo;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    g.gain.setValueAtTime(0.06 * Math.max(0.25, volPct), audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    osc.connect(g); g.connect(audioCtx.destination);
    osc.start(); osc.stop(audioCtx.currentTime + dur);
  } catch {}
}

function tocarChime(estilo = null, forcar = false) {
  const s = estilo || configServidor.notificacoes?.som || 'triunfo';
  if (s === 'cristal') {
    beep(880, 0.09, 'sine', forcar);
    setTimeout(() => beep(1320, 0.14, 'sine', forcar), 90);
  } else if (s === 'sino') {
    beep(660, 0.14, 'triangle', forcar);
    setTimeout(() => beep(990, 0.18, 'sine', forcar), 110);
  } else if (s === 'pulso') {
    beep(440, 0.07, 'sine', forcar);
    setTimeout(() => beep(554, 0.09, 'sine', forcar), 80);
  } else {
    beep(523.25, 0.08, 'triangle', forcar);
    setTimeout(() => beep(659.25, 0.09, 'triangle', forcar), 80);
    setTimeout(() => beep(783.99, 0.14, 'triangle', forcar), 160);
  }
}

function dispararNotificacao(titulo, corpo, forcar = false) {
  const n = configServidor.notificacoes || {};
  tocarChime(n.som, forcar);
  if (!forcar && n.ativadas === false) return;
  if (typeof Notification === 'undefined') return;
  if (Notification.permission === 'granted') {
    try { new Notification(titulo, { body: corpo }); } catch {}
  } else if (forcar && Notification.permission !== 'denied') {
    Notification.requestPermission().then(p => {
      if (p === 'granted') try { new Notification(titulo, { body: corpo }); } catch {}
      atualizarPermissaoNotifUI();
    }).catch(() => {});
  }
}

function exibirFeedbackAcao(texto, tipo = '') {
  const status = $('acao-status');
  if (!status) return;
  clearTimeout(statusAcaoTimer);
  status.textContent = texto;
  status.classList.toggle('erro', tipo === 'erro');
  status.hidden = false;
  statusAcaoTimer = setTimeout(() => { status.hidden = true; }, tipo === 'erro' ? 5200 : 3200);
}

const escolhaIa = criarEscolhaIa(enviar);

function enviar(mensagem) {
  if (ws?.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(mensagem));
      return true;
    } catch {
      // A conexão pode fechar entre a verificação de estado e o envio.
    }
  }
  exibirFeedbackAcao(msgConfig('A conexão com o Ayllu caiu. Tente novamente em instantes.', 'Ayllu disconnected. Try again in a moment.'), 'erro');
  return false;
}

const painelPrune = criarPainelPrune({ $, enviar, pedirConfirmacao, agenteInspecionado: () =>
  !document.body.classList.contains('config-aberta') && $('inspetor').style.display === 'block' ? ag[selecionadoId] : null });
const painelMcp = criarPermissoesMcp({ $, t: msgConfig, enviar, alterar: marcarAlteracaoConfig,
  projeto: projetoAtivo, projetos: () => projetos });
if (compartilhar) {
  $('btn-salas-equipe').hidden = false;
  $('btn-salas-equipe').onclick = () => {
    $('opcoes-app').hidePopover();
    compartilhar.abrir(projetoAtivo());
  };
}
// A fila pertence ao compositor web. O Electron despacha pelo terminal de cada agente.
const usaTerminal = Boolean(window.aylluBridge?.terminal);
const receberHistorico = criarHistoricoUso({ enviar, projetos:()=>projetos, contas:()=>contas, fechar:fecharTodosPopovers, esc, traduzir:msgConfig });
const filaPedidos = usaTerminal ? null : criarFilaPedidos({ enviar, projetoAtivo, msgConfig, icone });
if (filaPedidos) {
  $('btn-fila').hidden = false;
  $('btn-fila').onclick = () => {
    $('opcoes-app').hidePopover();
    filaPedidos.abrir();
  };
  $('chat-abrir-fila').onclick = () => filaPedidos.abrir();
}
const auditoria = criarAuditoria({
  enviar, projeto: projetoAtivo, ingles: () => idiomaIngles, icone,
  retrato: (id, projetoId) => ag[id]?.projetoId === projetoId ? gerarRetratoDataURL(id, ag[id].visual) : ''
});
$('btn-ativ-auditoria').title = msgConfig('Auditoria dos agentes', 'Agent audit');
$('btn-ativ-auditoria').setAttribute('aria-label', $('btn-ativ-auditoria').title);
$('btn-ativ-auditoria').onclick = () => auditoria.abrir();
$('btn-auditoria').onclick = () => {
  $('opcoes-app').hidePopover();
  auditoria.abrir();
};
const painelEntregas = criarPainelEntregas({ $, esc, enviar, projetoAtivo, uso:()=>({contas,cotas:cotasProvedores}), coordenacao: compartilhar?.coordenacao,
  memorizar(ficha) {
    alternarSuperficie('config', 'pane-workspaces');
    abrirEditorInlineProjeto(ficha.projetoId);
    painelMemoriaProjeto.rascunhar(ficha);
  }
});
const painelComunicacao = criarPainelComunicacao({ $, esc, enviar, msgConfig, icone,
  rever(raiz, projetoId) {
    if (projetoAtivoId !== projetoId) return false;
    const r = encontros.solicitar({ projetoId, de: raiz.de, para: raiz.para }, true);
    if (!r) return false;
    if ($('painel-cmd').classList.contains('expandido')) alternarExpandirPrompt(false);
    definirPanoramica(false);
    medirAreaMapa();
    if (areaMapa.w < 350) definirChatDirRecolhido(true);
    enquadramento = null;
    enquadrarMapa({ x: r.x - 195, y: r.y - 160, w: 390, h: 260 }, 1.65, true);
    return true;
  },
  localizar(id, projetoId) {
    if (ag[id]?.projetoId !== projetoId || projetoAtivoId !== projetoId) return false;
    if ($('painel-cmd').classList.contains('expandido')) alternarExpandirPrompt(false);
    focarAgente(id, { abrirTerminal: false });
    return true;
  },
  retrato: (id, projetoId) => {
    const agente = ag[id];
    return agente?.projetoId === projetoId ? gerarRetratoDataURL(id, agente.visual) : '';
  }
});

function atualizarIndicadorSave(txt, cls = '', persistir = false) {
  clearTimeout(saveFadeTimer);
  const el = $('cfg-save-indicator');
  const pill = $('ag-save-pill');
  const visivel = Boolean(txt);
  ultimoStatusSave = { txt, cls, visivel };
  if (el) { el.textContent = txt; el.className = visivel ? `visivel ${cls}`.trim() : ''; }
  if (pill) { pill.textContent = txt; pill.className = visivel ? `ag-save-pill visivel ${cls}`.trim() : 'ag-save-pill'; }
  if (visivel && !$('aba-config').classList.contains('aberta')) exibirFeedbackAcao(txt, cls);
  if (!persistir) {
    saveFadeTimer = setTimeout(() => {
      ultimoStatusSave.visivel = false;
      el?.classList.remove('visivel');
      pill?.classList.remove('visivel');
    }, 3200);
  }
}

function enviarRascunhoConfig() {
  clearTimeout(autoSaveTimer);
  autoSaveTimer = null;
  if (!rascunho || !configAlterada || configSalvando) return;
  coletarCamposFixosNoRascunho();
  const requisicaoId = String(++proximoSalvamentoConfig);
  if (enviar({ t: 'salvarConfigCompleta', requisicaoId, cfg: rascunho })) {
    configAlterada = false;
    configSalvando = requisicaoId;
    $('btn-salvar-manual').disabled = true;
    atualizarIndicadorSave('');
  } else {
    $('btn-salvar-manual').style.display = 'inline-flex';
    atualizarIndicadorSave(msgConfig('Alterações não salvas', 'Unsaved changes'), 'pendente', true);
  }
}

function marcarAlteracaoConfig() {
  if (!rascunho) return;
  coletarCamposFixosNoRascunho();
  configAlterada = true;
  clearTimeout(autoSaveTimer);
  autoSaveTimer = null;
  const auto = rascunho.ambiente?.autoSalvarConfig !== false;
  $('btn-salvar-manual').style.display = auto ? 'none' : 'inline-flex';
  if (auto) autoSaveTimer = setTimeout(enviarRascunhoConfig, 380);
  else atualizarIndicadorSave(msgConfig('Alterações não salvas', 'Unsaved changes'), 'pendente', true);
}

$('btn-salvar-manual').onclick = enviarRascunhoConfig;

// =========================================================================
// AUTENTICACAO LOCAL DE SESSAO (BRIDGE ELECTRON + FETCH / WEBSOCKET)
// =========================================================================
let tokenSessaoCache = '';
let tokenSessaoPromise = null;

if (window.aylluBridge?.isDesktop && window.aylluBridge.platform === 'darwin') {
  document.body.classList.add('electron-mac');
}

async function obterTokenSessaoAyllu() {
  if (tokenSessaoCache) return tokenSessaoCache;
  if (!tokenSessaoPromise) {
    tokenSessaoPromise = (async () => {
      if (window.aylluBridge && typeof window.aylluBridge.getSessionToken === 'function') {
        const tok = await window.aylluBridge.getSessionToken();
        if (typeof tok === 'string' && tok.trim()) {
          tokenSessaoCache = tok.trim();
          return tokenSessaoCache;
        }
      }
      const meta = document.querySelector('meta[name="ayllu-session-token"]');
      if (meta) {
        const tok = String(meta.getAttribute('content') || '').trim();
        meta.remove();
        if (tok) {
          tokenSessaoCache = tok;
          return tokenSessaoCache;
        }
      }
      return '';
    })().finally(() => { tokenSessaoPromise = null; });
  }
  return tokenSessaoPromise;
}

async function fetchApi(url, opts = {}) {
  const token = await obterTokenSessaoAyllu();
  const headers = new Headers(opts.headers || {});
  if (token) headers.set('x-ayllu-token', token);
  return fetch(url, { ...opts, headers });
}

const interfaceAtualizacoes = criarInterfaceAtualizacoes(fetchApi);

// =========================================================================
// CONEXÃO WEBSOCKET MULTI-PROJETO
// =========================================================================
async function conecta() {
  const token = await obterTokenSessaoAyllu();
  detalheSolicitado = projetoAtivoId || recentes[0] || '';
  const wsUrl = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host +
    '/?projeto=' + encodeURIComponent(detalheSolicitado);
  const protocolos = token ? ['ayllu-v1', `ayllu-token.${token}`] : ['ayllu-v1'];
  ws = new WebSocket(wsUrl, protocolos);
  ws.onopen = () => {
    void interfaceAtualizacoes.carregar();
    painelMemoriaProjeto.reconectar();
    painelEntregas.reconectar();
    painelComunicacao.reconectar();
    filaPedidos?.sincronizar(true);
    auditoria.sincronizar(true);
    if (document.querySelector('#aba-config.aberta #pane-prune.ativa')) painelPrune.abrir();
    painelPrune.atualizarMetricas();
  };
  ws.onclose = () => {
    compartilhar?.suspender();
    painelCli.desconectarTarefas();
    escolhaIa.desconectar();
    onboarding.desconectar();
    definirEnvioProjeto(false);
    painelMemoriaProjeto.desconectar();
    painelPrune.desconectar();
    painelEntregas.desconectar();
    painelMcp.desconectar();
    painelComunicacao.desconectar();
    for (const [id, status] of Object.entries(instalacaoCliEstado)) {
      if (status.estado === 'instalando') {
        instalacaoCliEstado[id] = { estado: 'erro', detalhe: 'Conexão interrompida. Busque as CLIs para confirmar a instalação.' };
        renderizarClisDetectadas();
      }
    }
    if (configSalvando) {
      configSalvando = null;
      configAlterada = true;
      $('btn-salvar-manual').disabled = false;
      $('btn-salvar-manual').style.display = 'inline-flex';
      atualizarIndicadorSave(msgConfig('Conexão interrompida. Confirme o salvamento.', 'Connection interrupted. Save the changes again.'), 'erro', true);
    }
    for (const estado of execucoesChat.values()) {
      if (estado.execucao?.estado === 'running') estado.execucao.estado = 'desconectado';
    }
    atualizarIndicadorChat();
    agendarSaidaChat();
    $('modal-rev').style.display = 'none';
    for (const [destino, leitura] of leiturasPendentes) {
      preencherVisualizador(destino, leitura.nome, msgConfig('Conexão interrompida.', 'Connection interrupted.'), true);
    }
    leiturasPendentes.clear();
    setTimeout(conecta, 2000);
  };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.t==='inspecaoLocal') { receberInspecao(m); return; }
    if (m.t === 'codigoEquipe' || m.t === 'githubEquipe') { compartilhar?.receberCodigo(m); return; }
    if (m.t === 'update-status') {
      interfaceAtualizacoes.receber(m.status);
      return;
    }
    if (m.t === 'fichaEntregaResultado' || m.t === 'fichaEntregaAlterada') {
      if (m.acao==='disponibilidade') { compartilhar?.delegacao.receber(m); return; }
      compartilhar?.coordenacao.entrega(m);
      painelEntregas.receber(m);
      return;
    }
    if (m.t === 'historicoUso') return receberHistorico(m);
    if (m.t === 'filaProjeto') {
      filaPedidos?.receber(m);
      return;
    }
    if (m.t === 'auditoriaAgentes' || m.t === 'auditoriaAlterada') {
      auditoria.receber(m);
      return;
    }
    if (m.t === 'comunicacaoLista' || m.t === 'comunicacaoAlterada') {
      painelComunicacao.receber(m);
      return;
    }
    if (escolhaIa.receber(m) || onboarding.receber(m)) return;
    if (m.t === 'pruneEstado' || m.t === 'pruneResultado') painelPrune.receber(m);
    if ((m.t === 'execucaoIa' && m.tipo === 'fim') || (m.t === 'terminalSaida' && m.tipo === 'done')) {
      painelPrune.atualizarMetricas();
    }
    if (m.t === 'snap') {
      const primeiraVez = !recebeuCidade;
      recebeuCidade = true;
      const projetoAnterior = projetoAtivoId;
      arquivados = m.arquivados || [];
      versaoAtual = m.versao || 'v1.7.0';
      if ($('sobre-versao-lbl')) $('sobre-versao-lbl').textContent = versaoAtual;
      iaConectada = Boolean(m.iaConectada);
      projetos = m.projetos || [];
      painelPrune.atualizarProjetos(projetos);
      if (projetoDetalheId && !projetos.some(p => p.id === projetoDetalheId)) fecharEditorInlineProjeto();
      if (!projetoAtivoId || !projetos.some(p => p.id === projetoAtivoId)) {
        projetoAtivoId = recentes.find(id => projetos.some(p => p.id === id)) || projetos[0]?.id || '';
      }
      const malhaMudou = atualizarMalhaCidade();
      if (projetoAnterior !== projetoAtivoId) {
        selecionadoId = null;
        $('inspetor').style.display = 'none';
        if (!projetoAtivoId) definirPanoramica(false);
      }
      contas = {};
      (m.contas || []).forEach(c => { contas[c.id] = c; });
      if (rascunho) {
        rascunho.contas = Object.values(contas).map(({ tokensUsados, tokensEstimados, chaveDefinida, ...c }) => structuredClone(c));
      }
      configServidor = m.configCompleta || configServidor;
      $('rev').checked = Boolean(configServidor.orquestracao?.revisaoPadrao);
      for (const id of execucoesChat.keys()) {
        if (!projetos.some(projeto => projeto.id === id)) execucoesChat.delete(id);
      }
      clisDetectadas = m.clisDetectadas || [];
      if (m.agentProfiles) agentProfiles = m.agentProfiles;
      integracoesStatus = m.integracoesStatus || {};
      if (m.estatisticas) estatisticas = m.estatisticas;
      if (m.fusoHorario) $('auto-fuso').textContent=msgConfig(
        'Horário do computador que executa o Ayllu · ', 'Time zone of the computer running Ayllu · ')+m.fusoHorario;
      if (m.usoDiario) {
        const {chamadas,tokens,bloqueado,falha} = m.usoDiario;
        const situacao = falha ? msgConfig('Falha de registro. Confira o disco.','Recording failed. Check storage.') :
          bloqueado ? msgConfig('Limite atingido','Limit reached') : msgConfig('Hoje','Today');
        $('orq-uso-diario').textContent=[situacao,
          chamadas.toLocaleString()+(chamadas===1 ? msgConfig(' chamada',' call') : msgConfig(' chamadas',' calls')), tokens.toLocaleString()+' tokens'].join(' · ');
      }
      cotasProvedores = m.cotasProvedores || {};
      atualizarIndicadorUso();
      if (m.dbInfo) { dbInfoServidor = m.dbInfo; renderizarInfoBancoLocal(); }
      if (m.ipLan) ipLan = m.ipLan;

      atribuirPosicoesAgentesCidade(ag, projetos, atlas.posicao);
      for (const a of Object.values(ag)) {
        a.estadoServidor = a.estado;
        a.statusTextoServidor = a.statusTexto;
        a.statusTipoServidor = a.statusTipo;
      }
      aplicarEstadoTerminaisNaCidade(false);
      compartilhar?.sincronizar();
      if (primeiraVez) {
        if (projetoAtivoId) focarPredio(projetoAtivoId, false);
        else reenquadrarMapa();
      } else if (malhaMudou || projetoAnterior !== projetoAtivoId) {
        if (enquadramento === 'inicial' && projetoAtivoId) focarPredio(projetoAtivoId);
        else reenquadrarMapa();
      }

      atualizarTopbarCidade();
      renderizarContasTopbar();
      if ($('modal-conectar-ia') && $('modal-conectar-ia').style.display !== 'none') {
        renderizarModalConectarIaClis();
      }
      sincronizarContextoProjetoUI();
      onboarding.atualizar({
        estado: m.onboarding, projetos, projetoAtivoId, iaConectada,
        contas: Object.values(contas), clis: clisDetectadas.filter(c => c.categoria === 'agente-cli' && c.id !== 'ollama')
      });
      if (primeiraVez && configServidor.ambiente?.abaInicial === 'mais-recente' &&
          localStorage.getItem('ayllu:superficie') === 'config' && !$('modal-onboarding').open) {
        alternarSuperficie('config');
      }
      aplicarAparenciaGlobal();
      renderizarComandosRapidosCampus();
      atualizarStatusBarConfig();
      atualizarPopoversAbertos();

      if ($('aba-config').classList.contains('aberta') && rascunho) {
        renderizarLotesCidadeSettings();
        renderizarChecklist();
        renderizarClisDetectadas();
        renderizarConfigAgentes();
        renderizarSkillsDetectadas();
        renderizarIntegracoesProvedores();
        renderizarMcps();
        renderizarArtefatosPills();
        renderizarGitStatus();
        renderizarAutomacoesConfig();
      }
      if (selecionadoId && ag[selecionadoId]) atualizarDadosInspetor(ag[selecionadoId]);
    } else if (m.t === 'log') {
      const p = projetos.find(x => x.id === m.projetoId);
      if (p) {
        p.logs = p.logs || [];
        p.logs.push(m);
        if (p.logs.length > 120) p.logs.shift();
      }
      const execucao = execucoesChat.get(m.projetoId)?.execucao;
      if (execucao && m.execucaoId === execucao.execucaoId) execucao.resposta = '';
      if (!m.projetoId || m.projetoId === projetoAtivoId) {
        adicionarLinhaLog(m, true);
        renderizarFeedChatDiretor();
      }
      if (m.tipo === 'ok') {
        if (configServidor.notificacoes?.tarefaConcluida !== false) dispararNotificacao(`Entrega concluída · ${p?.nome || 'Ayllu'}`, m.msg || 'Tarefa finalizada.');
        else beep(660, 0.08, 'triangle');
      } else if (m.msg?.includes('Bastão')) {
        if (configServidor.notificacoes?.passagemBastao) dispararNotificacao(`Passagem de Bastão · ${p?.nome || 'Ayllu'}`, m.msg);
        else { beep(440, 0.07, 'square'); setTimeout(() => beep(660, 0.11, 'triangle'), 85); }
      }
    } else if (m.t === 'cotasProvedores') {
      cotasProvedores = m.cotas || {};
      atualizarIndicadorUso();
      if ($('pop-uso').classList.contains('aberto')) renderizarPopoverUso();
    } else if (m.t === 'execucaoIa') {
      if (usaTerminal) void painelCli.receberExecucaoDelegada(m, projetos);
      else receberExecucaoChat(m);
    } else if (m.t === 'automacoesAtualizadas') {
      automacoesLista = Array.isArray(m.lista) ? m.lista : [];
      renderizarAutomacoesConfig();
    } else if (m.t === 'automacaoResultado') {
      const errEl = $('auto-erro');
      if (m.ok) {
        if (errEl) errEl.textContent = '';
        if (m.acao === 'criar' && $('auto-form')) {
          $('auto-form').hidden = true;
          $('auto-form').reset();
          sincronizarHorario();
        }
      } else if (errEl) {
        errEl.textContent = m.erro || 'Não foi possível concluir a ação.';
        if ($('auto-form').hidden) exibirFeedbackAcao(errEl.textContent,'erro');
      }
    } else if (['memoriaProjetoResultado', 'memoriaProjetoAlterada', 'memoriaProjetoExecucaoAtualizada'].includes(m.t)) {
      painelMemoriaProjeto.receber(m);
    } else if (m.t === 'passagem') {
      if (m.consulta) {
        encontros.solicitar(m);
        return;
      }
      const a = ag[m.de], b = ag[m.para];
      if (a && b && a !== b && a.projetoId === m.projetoId && b.projetoId === m.projetoId) {
        if (!a.encontro && !a.carry && !a.wait && !a.visitas?.length) a.q = [];
        (a.visitas ??= []).push({ agenteId: b.id, bastao: m.bastao });
      }
    } else if (m.t === 'revisar') {
      $('fila-projeto')?.close();
      revId = m.id;
      revisaoPendente = m;
      promptOriginalRevisao = m.prompt || '';
      $('rev-title').innerHTML = `${icone('crown', 16)} Aprovação Executiva · ${esc(m.projetoNome || 'Edifício')}`;
      $('rp').value = promptOriginalRevisao;
      $('modal-rev').style.display = 'grid';
      $('rp').focus();
      if (configServidor.notificacoes?.precisaAprovacao !== false) {
        dispararNotificacao(`Aprovação necessária · ${m.projetoNome || 'Edifício'}`, 'O Diretor Geral aguarda sua revisão do prompt.');
      } else beep(580, 0.09, 'sine');
    } else if (m.t === 'parado') {
      if (!revisaoPendente || revisaoPendente.projetoId === m.projetoId) {
        revisaoPendente = null;
        $('modal-rev').style.display = 'none';
      }
    } else if (m.t === 'projetoCriado') {
      definirEnvioProjeto(false);
      if (m.ok) {
        if (!m.existente && $('modal-lote').open) atlas.adicionar(m.projetoId);
        $('modal-lote').close();
        abrirProjetoNaCidade(m.projetoId);
        beep(680, 0.1, 'triangle');
      } else {
        $('lote-erro').textContent = m.erro || 'Erro ao criar edifício';
      }
    } else if (m.t === 'arquivo') {
      finalizarLeituraArquivo(m.requisicaoId, m.caminho, m.conteudo || msgConfig('(arquivo vazio)', '(empty file)'));
    } else if (m.t === 'terminalSaida') {
      const sid = m.sessaoId || 'console';
      const buf = (termHistorico[sid] ||= []);
      if (m.tipo === 'done') {
        if (m.codigo !== 0) buf.push(`\x1b[31m[processo encerrou com código ${m.codigo}]\x1b[0m`);
      } else if (m.texto) {
        const linhas = String(m.texto).replace(/\r\n/g, '\n').split('\n');
        for (const l of linhas) {
          if (l || linhas.length === 1) buf.push(m.tipo === 'err' && !l.includes('\x1b[') ? `\x1b[31m${l}\x1b[0m` : l);
        }
        if (buf.length > 400) buf.splice(0, buf.length - 400);
      }
      fwAtualizarTerminalSaida(sid);
    } else if (m.t === 'aprovarComandoTerminal' && m.approvalId) {
      const titulo = m.destrutivo ? 'Confirmar comando potencialmente destrutivo' : 'Aprovar execução no terminal';
      const corpo = `${m.motivo || 'Confirmação de segurança obrigatória.'}\n\nComando:\n${m.comando}\n\nDeseja autorizar esta execução única?`;
      pedirConfirmacao(titulo, corpo).then(ok => {
        if (ok) {
          enviar({ t: 'confirmarAprovacaoComando', approvalId: m.approvalId });
        } else {
          enviar({ t: 'rejeitarAprovacaoComando', approvalId: m.approvalId });
        }
      });
    } else if (m.t === 'aprovacaoComandoResultado') {
      if (m.ok && m.approvalId && m.comando) {
        enviar({
          t: 'executarTerminal',
          projetoId: m.projetoId || projetoAtivoId,
          sessaoId: m.sessaoId || 'console',
          comando: m.comando,
          approvalId: m.approvalId
        });
      } else {
        exibirFeedbackAcao(m.rejeitada ? 'Execução do comando cancelada.' : (m.erro || 'Não foi possível autorizar o comando.'), m.rejeitada ? '' : 'erro');
      }
    } else if (m.t === 'listaNotasMd') {
      fwReceberListaNotas(m);
    } else if (m.t === 'notaMdConteudo') {
      fwReceberConteudoNota(m);
    } else if (m.t === 'notaMdSalva') {
      fwReceberNotaSalva(m);
    } else if (m.t === 'resultadoGit') {
      atualizarIndicadorSave(m.detalhe || (m.ok ? 'Git atualizado' : 'Erro Git'), m.ok ? 'salvo' : 'erro');
    } else if (m.t === 'resultadoAcao') {
      if (['arquivarProjeto','restaurarProjeto'].includes(m.acao)) atlas.resultado(m);
      else if (!m.ok && ['lerArquivo', 'lerArtefato'].includes(m.acao)) {
        finalizarLeituraArquivo(m.requisicaoId, '', m.detalhe, true);
      } else {
        atualizarIndicadorSave(m.detalhe, m.ok ? 'salvo' : 'erro');
      }
    } else if (m.t === 'configSalva') {
      const confirmouConfig = configSalvando !== null && m.requisicaoId === configSalvando;
      if (confirmouConfig) {
        configSalvando = null;
        $('btn-salvar-manual').disabled = false;
      }
      if (m.projetoId && m.projetoId === projetoDetalheId) {
        $('prj-det-erro').textContent = m.ok ? '' : (m.erro || 'Erro ao salvar projeto');
      }
      if (!m.ok) {
        if (confirmouConfig && rascunho) {
          configAlterada = true;
          $('btn-salvar-manual').style.display = 'inline-flex';
        }
        atualizarIndicadorSave(m.erro || msgConfig('Não foi possível salvar.', 'Could not save changes.'), 'erro', true);
      } else if (m.projetoId || !configAlterada) {
        if (!m.projetoId && rascunho?.ambiente?.autoSalvarConfig !== false) $('btn-salvar-manual').style.display = 'none';
        if (confirmouConfig) atualizarIndicadorSave('');
      } else if (confirmouConfig && rascunho?.ambiente?.autoSalvarConfig !== false && !autoSaveTimer) {
        enviarRascunhoConfig();
      }
    } else if (m.t === 'contasIaAtualizadas') {
      if (!m.ok) {
        atualizarIndicadorSave('Erro ao atualizar IA: ' + (m.erro || 'falha desconhecida'), 'erro');
      }
    } else if (m.t === 'resultadoTesteConta') {
      const el = document.querySelector(`[data-teste-res="${m.id}"]`);
      if (el) {
        el.className = 'st-tag ' + (m.ok ? 'ok' : 'warn');
        el.textContent = m.ok ? `Conectado (${m.ms}ms): ${m.detalhe}` : `Falha (${m.ms}ms): ${m.detalhe}`;
      }
    } else if (['resultadoTesteMcp', 'aprovarFerramentaMcp', 'fimAprovacaoMcp'].includes(m.t)) {
      painelMcp.receber(m);
    } else if (m.t === 'resultadoTesteIntegracao') {
      if (m.provedor !== integModalAtual?.id || m.metodo !== integModalMetodo) return;
      const box = $('integ-modal-teste-res');
      if (box) {
        box.style.display = 'block';
        box.innerHTML = `<span class="st-tag ${m.ok ? 'ok' : 'warn'}">${m.ok ? `Conectado (${m.ms}ms): ` : `Falha (${m.ms}ms): `}${esc(m.detalhe || '')}</span>`;
      }
    } else if (m.t === 'integracaoSalva') {
      if (m.provedor !== integModalAtual?.id) return;
      if (m.ok) {
        if ($('modal-integracao')) $('modal-integracao').style.display = 'none';
      } else {
        const box = $('integ-modal-teste-res');
        if (box) { box.style.display = 'block'; box.innerHTML = `<span class="st-tag warn">Erro: ${esc(m.erro || '')}</span>`; }
      }
    } else if (m.t === 'statusInstalacaoCli' && m.id) {
      const atualizando = m.estado === 'instalando' && instalacaoCliEstado[m.id]?.estado === 'instalando';
      instalacaoCliEstado[m.id] = { estado: m.estado || 'idle', detalhe: m.detalhe || '' };
      if (atualizando) {
        const progresso = document.querySelector('[data-inst-progresso]');
        if (progresso?.dataset.instProgresso === m.id) progresso.textContent = m.detalhe || 'Instalando…';
        return;
      }
      if (m.estado === 'concluido') delete instalacaoCliEstado[m.id];
      renderizarClisDetectadas();
    } else if (m.t === 'clisEscaneadas') {
      atualizarIndicadorSave(`${m.total} ferramentas verificadas`, 'salvo');
    } else if (m.t === 'abertoExterno') {
      atualizarIndicadorSave(m.ok ? `Aberto em ${m.app}` : `Falha: ${m.erro}`, m.ok ? 'salvo' : 'erro');
    } else if (m.t === 'recursosSistema') {
      recursosSistema = m;
      renderizarPopoverRecursos();
    } else if (m.t === 'resultadoBuscaSessoes') {
      renderizarResultadoBuscaSessoes(m.termo || '', m.itens || []);
    } else if (m.t === 'projetoAtualizado') {
      atualizarIndicadorSave(m.ok ? 'Projeto atualizado' : ('Erro: ' + (m.erro || '')), m.ok ? 'salvo' : 'erro');
    } else if (m.t === 'avisoSistema') {
      atualizarIndicadorSave(m.mensagem || 'Ação bloqueada', 'erro');
      if (m.tipo === 'sem-ia') {
        pedirConfirmacao('Nenhuma IA conectada', m.mensagem + '\n\nAbrir Provedores e CLIs?').then(ok => {
          if (ok) alternarSuperficie('config', 'pane-motores');
        });
      } else if (m.tipo === 'sem-projeto') {
        pedirConfirmacao('Nenhum projeto ativo', m.mensagem + '\n\nDeseja abrir Projetos agora?').then(ok => {
          if (ok) alternarSuperficie('config', 'pane-workspaces');
        });
      } else if (m.tipo === 'sem-agentes') {
        pedirConfirmacao('Equipe vazia', m.mensagem + '\n\nDeseja abrir Equipes agora?').then(ok => {
          if (ok) alternarSuperficie('config', 'pane-agentes');
        });
      }
    } else if (m.t === 'estadoResetado') {
      if (m.ok) {
        compartilhar?.suspender();
        atlas.limpar();
        clearTimeout(autoSaveTimer);
        autoSaveTimer = null;
        configAlterada = false;
        configSalvando = null;
        $('btn-salvar-manual').disabled = false;
        $('btn-salvar-manual').disabled = false;
        rascunho = null;
        if ($('aba-config').classList.contains('aberta')) {
          inicializarRascunhoConfig();
          renderizarTudoConfig();
        }
        atualizarIndicadorSave('Estado limpo restaurado', 'salvo');
      } else {
        atualizarIndicadorSave('Erro ao resetar: ' + (m.erro || ''), 'erro');
      }
    }
  };
}

// =========================================================================
// SELETOR DE PROJETO, MODAL DE LOTE LIVRE & HUD CONTEXTUAL
// =========================================================================
let recentes;
try {
  const ids = JSON.parse(localStorage.getItem('ayllu:recentes') || '[]');
  recentes = Array.isArray(ids) ? ids.filter(id => typeof id === 'string' && id.length <= 256) : [];
} catch { recentes = []; }

function abrirProjetoNaCidade(id, pedido = false) {
  alternarSuperficie('campus');
  focarPredio(id, true);
  if ($('painel-cmd').classList.contains('recolhido')) definirChatDirRecolhido(false);
  if (painelCli.ativo()) painelCli.focar();
  else if (pedido) focarCompositorChat();
}

function adicionarProjeto(regiao) {
  abrirModalConstruirLote(Number.isInteger(regiao) ? regiao : undefined);
}

const projetosMenu = $('menu-projetos');
const filtroProjetos = $('buscar-projetos');
const botaoProjetos = $('sel-projeto-hud');
function sincronizarSeletorProjetosTopbar() {
  const p = projetoAtivo();
  const nome = p?.nome || msgConfig('Projetos', 'Projects');
  exibirNomeProjeto($('projeto-hud-nome'), nome);
  botaoProjetos.setAttribute('aria-label', p ? msgConfig('Trocar de projeto · ', 'Switch project · ') + nome : nome);
  $('cidade-inicio').hidden = !!p;
  document.body.classList.toggle('sem-projeto', !p);
  if (p && recentes[0] !== p.id) {
    recentes = [p.id, ...recentes.filter(id => id !== p.id && projetos.some(pr => pr.id === id))];
    localStorage.setItem('ayllu:recentes', JSON.stringify(recentes));
  }
}

function listarProjetos() {
  const q = filtroProjetos.value.trim().toLowerCase();
  const itens = $('projetos-recentes');
  itens.replaceChildren();
  const ordem = new Map(recentes.map((id,i) => [id,i]));
  const lista = projetos.filter(p => (p.nome+' '+p.pasta).toLowerCase().includes(q))
    .sort((a,b) => (ordem.get(a.id) ?? Infinity) - (ordem.get(b.id) ?? Infinity));
  for (const p of lista) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.abrirProjeto = p.id;
    btn.setAttribute('aria-current', String(p.id === projetoAtivoId));
    const qtdTerm = painelCli.qtdSessoesProjeto(p.id);
    const estado = !p.pastaValida ? msgConfig('Pasta indisponível', 'Folder unavailable')
      : qtdTerm > 1 ? qtdTerm + msgConfig(' terminais abertos', ' open terminals')
      : qtdTerm === 1 ? msgConfig('Terminal aberto', 'Terminal open')
      : p.trabalhandoQtd ? msgConfig('Em execução', 'Working') : '';
    btn.title = p.pasta;
    btn.innerHTML = icone('folder',16) + '<span><strong>' + esc(p.nome) + '</strong><small>' + esc(caminhoCurto(p.pasta)) + '</small></span>' +
      (estado ? '<small>'+estado+'</small>' : '') + (p.id === projetoAtivoId ? icone('check',15) : '');
    btn.onclick = () => {
      projetosMenu.hidePopover();
      abrirProjetoNaCidade(p.id);
    };
    itens.append(btn);
  }
  if (!lista.length && q) itens.textContent = msgConfig('Nenhum projeto encontrado.', 'No projects found.');
}
projetosMenu.addEventListener('beforetoggle', e => {
  if (e.newState !== 'open') return;
  filtroProjetos.hidden = projetos.length < 5;
  filtroProjetos.value = '';
  listarProjetos();
  projetosMenu.style.left = Math.max(6, Math.min(innerWidth - 390, botaoProjetos.getBoundingClientRect().left)) + 'px';
});
projetosMenu.addEventListener('toggle', () => {
  if (projetosMenu.matches(':popover-open')) projetosMenu.querySelector('input:not([hidden]), button')?.focus();
});
projetosMenu.addEventListener('keydown', e => {
  if (!['ArrowUp','ArrowDown'].includes(e.key)) return;
  e.preventDefault();
  const itens = [...projetosMenu.querySelectorAll('input:not([hidden]), button')];
  const index = itens.indexOf(document.activeElement);
  itens[(index + (e.key === 'ArrowUp' ? -1 : 1) + itens.length) % itens.length].focus();
});
filtroProjetos.oninput = listarProjetos;
filtroProjetos.onkeydown = e => {
  if (e.key === 'Enter') $('projetos-recentes').querySelector('button')?.click();
};
$('projeto-adicionar').onclick = () => { projetosMenu.hidePopover(); adicionarProjeto(); };
$('abrir-pasta-inicio').onclick = $('adicionar-pasta').onclick = adicionarProjeto;
$('projeto-gerenciar').onclick = () => { projetosMenu.hidePopover(); alternarSuperficie('config','pane-workspaces'); };
$('btn-visao-cidade').onclick = () => {
  if (!modoVisaoCidade) mostrarVisaoPanoramicaCidade(true);
  else voltarDaPanoramica();
};

function voltarDaPanoramica() {
  if (!modoVisaoCidade) return;
  if (projetoAtivoId) {
    focarPredio(projetoAtivoId, true);
  } else {
    definirPanoramica(false);
    enquadramento = 'inicial';
    medirAreaMapa();
    reenquadrarMapa();
  }
}

function escreverTextoChat(destino, texto) {
  const partes = texto.split(/^```[^\r\n]*\r?\n|^\s*```[ \t]*(?:\r?\n|$)/m);
  const blocos = partes.map((parte, indice) => {
    if (indice % 2 === 0) return document.createTextNode(parte);
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = parte.replace(/\r?\n$/, '');
    pre.append(code);
    return pre;
  });
  destino.replaceChildren(...blocos);
}

function marcaMotor(nome, id) {
  const agente = ag[id];
  const conta = Object.values(contas).find(c => c.nome === nome) || contas[agente?.conta];
  return aiIcon(conta || nome, 14, agente?.modeloProprio);
}

function criarItemChat({ tipo, nome, id, h, ts, msg, execucaoId }) {
  const item = document.createElement('div');
  const hora = document.createElement('time');
  hora.className = 'mono';
  hora.textContent = (h || new Date(ts).toLocaleTimeString('pt-BR')).slice(0, 5);
  if (ts) hora.dateTime = new Date(ts).toISOString();
  const voce = tipo === 'chat-pedido';
  const erro = tipo === 'chat-erro';
  if (voce || erro || tipo === 'chat-resposta') {
    item.className = 'chat-msg' + (voce ? ' voce' : erro ? ' erro' : '');
    const meta = document.createElement('div');
    meta.className = 'chat-msg-meta';
    const autor = document.createElement('strong');
    autor.textContent = voce ? 'Você' : nome || 'Equipe';
    if (!voce) {
      const marca = document.createElement('span');
      marca.innerHTML = marcaMotor(nome, id);
      meta.append(marca);
    }
    meta.append(autor, hora);
    const corpo = document.createElement('div');
    corpo.className = 'chat-msg-texto';
    escreverTextoChat(corpo, String(msg || ''));
    item.append(meta, corpo);
    if (execucaoId && !voce) {
      const detalhes = $('chat-detalhes').cloneNode(true);
      detalhes.removeAttribute('id');
      detalhes.dataset.execucao = execucaoId;
      detalhes.setAttribute('aria-label', 'Detalhes da execução de ' + autor.textContent + ' às ' + hora.textContent);
      item.append(detalhes);
    }
  } else {
    item.className = 'chat-timeline';
    const linha = document.createElement('span');
    const status = tipo === 'ok' && msg?.startsWith('Entregue ao Diretor (') ? 'Entregue ao Diretor' : msg || '';
    linha.textContent = nome && nome !== 'Sistema' && !status.startsWith(nome) ? `${nome} · ${status}` : status;
    item.append(hora, linha);
  }
  return item;
}

function atualizarRespostaChat() {
  const feed = $('chat-feed');
  const execucao = execucoesChat.get(projetoAtivoId)?.execucao;
  let resposta = $('chat-resposta-ativa');
  if (!execucao?.resposta) { resposta?.remove(); return; }
  const rolar = feed.scrollHeight - feed.clientHeight - feed.scrollTop < 50;
  if (!resposta) {
    resposta = criarItemChat({ tipo: 'chat-resposta', nome: execucao.motor, ts: execucao.inicio });
    resposta.id = 'chat-resposta-ativa';
    feed.append(resposta);
  }
  escreverTextoChat(resposta.querySelector('.chat-msg-texto'), execucao.resposta);
  if (rolar) feed.scrollTop = feed.scrollHeight;
}

function renderizarFeedChatDiretor() {
  if (usaTerminal) return;
  const feed = $('chat-feed');
  const p = projetoAtivo();
  const foco = feed.contains(document.activeElement) && document.activeElement.dataset.execucao;
  const rolar = projetoFeedChat !== projetoAtivoId || feed.scrollHeight - feed.clientHeight - feed.scrollTop < 50;
  const scroll = feed.scrollTop;
  projetoFeedChat = projetoAtivoId;
  // O registro completo continua em Atividade. A conversa já mostra o andamento ao vivo.
  const itens = (p?.logs || []).slice(-60).filter(log =>
    ['chat-pedido','chat-resposta','chat-erro','warn'].includes(log.tipo) ||
    (log.id === 'voce' && log.msg?.startsWith('Pedido recebido: ')));
  if (itens.length) {
    feed.replaceChildren(...itens.map(log => log.id === 'voce' && log.msg?.startsWith('Pedido recebido: ')
      ? criarItemChat({ ...log, tipo: 'chat-pedido', msg: log.msg.slice('Pedido recebido: '.length) })
      : criarItemChat(log)));
  } else {
    const vazio = document.createElement('div');
    vazio.className = 'chat-empty';
    const titulo = document.createElement('strong');
    titulo.textContent = p?.nome || 'Equipe';
    vazio.append(titulo, 'Faça uma pergunta ou peça à equipe para trabalhar nesta pasta.');
    const sugestoes = [
      ['Conhecer o projeto', 'Examine a estrutura do projeto e explique como rodar e testar a aplicação. Não altere arquivos.'],
      ['Revisar alterações locais', 'Revise as alterações locais, indique possíveis problemas e sugira o próximo passo. Não altere arquivos.']
    ];
    for (const [nome, pedido] of sugestoes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.innerHTML = esc(nome) + icone('chevronRight', 15);
      btn.onclick = () => {
        const campo = focarCompositorChat();
        if (campo.value.trim()) return;
        $('modo-pedido').value = 'tarefa';
        atualizarModoPedido();
        campo.value = pedido;
        campo.dispatchEvent(new Event('input'));
      };
      vazio.append(btn);
    }
    feed.replaceChildren(vazio);
  }
  const pendencia = !p ? ['Configurar projeto', 'pane-workspaces', 'Escolha a pasta em que sua equipe vai trabalhar.'] :
    !motorIaConfigurado() ? ['Conectar IA', 'pane-motores', 'Conecte uma IA para conversar com a equipe deste projeto.'] :
    !p.agentes?.length ? ['Configurar equipe', 'pane-agentes', 'Adicione agentes ao projeto para começar.'] : null;
  if (pendencia) {
    const acao = document.createElement('button');
    acao.className = 'chat-configurar';
    acao.textContent = pendencia[0];
    acao.onclick = () => alternarSuperficie('config', pendencia[1]);
    if (itens.length) feed.append(acao);
    else {
      const vazio = feed.querySelector('.chat-empty');
      vazio.textContent = pendencia[2];
      vazio.append(acao);
    }
  }
  atualizarRespostaChat();
  atualizarAcessosDetalhes();
  if (foco) botaoDaExecucao(foco)?.focus({ preventScroll: true });
  feed.scrollTop = rolar ? feed.scrollHeight : scroll;
  atualizarIndicadorChat();
  agendarSaidaChat();
}

function atualizarIndicadorChat() {
  if (usaTerminal) return;
  const estado = execucoesChat.get(projetoAtivoId);
  const execucao = estado?.execucao;
  const rodando = execucao?.estado === 'running';
  $('chat-live').hidden = !rodando;
  atualizarEstadoCaixaComando();
  const legenda = rodando ? `${execucao.etapa === 'Refinando escopo' ? 'Refinando' : 'Executando'} · ${execucao.motor}` : '';
  if ($('chat-live-motor').textContent !== legenda) {
    $('chat-live-motor').textContent = legenda;
    $('chat-live-motor').title = legenda;
  }
  if (rodando) $('chat-live-seg').textContent = `· ${Math.max(0, Math.floor((Date.now() - execucao.inicio) / 1000))}s`;
  const quantidade = estado?.memoriasTarefa?.ids.size || 0;
  $('chat-memorias-usadas').hidden = quantidade === 0;
  const rotulo = quantidade ? rotuloMemoriasUsadas(quantidade) : '';
  if ($('chat-memorias-usadas-texto').textContent !== rotulo) $('chat-memorias-usadas-texto').textContent = rotulo;
}

function statusExecucaoChat(execucao) {
  if (execucao.estado === 'running') return 'Em execução';
  if (execucao.estado === 'desconectado') return 'Conexão interrompida';
  if (execucao.estado === 'cancelado') return 'Interrompido';
  if (execucao.estado === 'ok') return execucao.codigo === 0 ? 'Concluído · exit 0' : 'Concluído';
  return Number.isInteger(execucao.codigo) && execucao.codigo !== 0 ? `Erro · exit ${execucao.codigo}` : 'Erro';
}

function botaoDaExecucao(id) {
  return $('chat-conversa').querySelector(`.chat-ver-execucao:not([hidden])[data-execucao="${CSS.escape(id)}"]`);
}

// A mesma saída limitada por projeto alimenta a resposta, o andamento e o histórico.
function atualizarAcessosDetalhes() {
  const entradas = execucoesChat.get(projetoAtivoId)?.saida || [];
  const historico = [...new Set(entradas.map(item => item.execucao))].reverse();
  const ultima = historico[0];
  const ids = new Set(historico.map(execucao => execucao.execucaoId));
  let naMensagem = false;
  for (const botao of $('chat-feed').querySelectorAll('.chat-ver-execucao')) {
    const id = botao.dataset.execucao;
    botao.hidden = !ids.has(id);
    botao.setAttribute('aria-expanded', String(id === execucaoDetalhes?.execucaoId));
    if (id === ultima?.execucaoId) naMensagem = true;
  }
  const botao = $('chat-detalhes');
  botao.hidden = !ultima || naMensagem;
  botao.dataset.execucao = ultima?.execucaoId || '';
  botao.setAttribute('aria-expanded', String(!!ultima && ultima === execucaoDetalhes));
  if (!execucaoDetalhes) return;
  const seletor = $('chat-terminal-historico');
  seletor.hidden = historico.length < 2;
  if (!seletor.hidden && (seletor.length !== historico.length || seletor.options[0].value !== ultima.execucaoId)) {
    seletor.replaceChildren(...historico.map(execucao => new Option(
      new Date(execucao.inicio).toLocaleTimeString('pt-BR') + ' · ' + execucao.agente, execucao.execucaoId
    )));
  }
  seletor.value = execucaoDetalhes.execucaoId;
}

function definirDetalhesExecucao(id, focar = true) {
  const anterior = execucaoDetalhes;
  const estado = execucoesChat.get(projetoAtivoId);
  const execucao = id && estado?.saida.find(item => item.execucao.execucaoId === id)?.execucao;
  const feed = $('chat-feed');
  const noFim = feed.scrollHeight - feed.clientHeight - feed.scrollTop < 50;
  execucaoDetalhes = execucao || null;
  ultimaEntradaTerminal = null;
  clearTimeout(tempoFeedbackDetalhes);
  $('chat-terminal').hidden = !execucao;
  $('chat-terminal-feedback').textContent = '';
  $('chat-terminal-saida').replaceChildren();
  atualizarAcessosDetalhes();
  if (execucao) {
    renderizarTerminalChat();
    if (focar) $('chat-terminal-voltar').focus();
  } else {
    $('chat-terminal-historico').replaceChildren();
    $('chat-terminal-status').textContent = '';
    if (focar && anterior) (botaoDaExecucao(anterior.execucaoId) || $('t')).focus();
  }
  if (noFim) feed.scrollTop = feed.scrollHeight;
}

function renderizarTerminalChat() {
  if (!execucaoDetalhes) return;
  const estado = execucoesChat.get(projetoAtivoId);
  const entradas = estado?.saida.filter(item => item.execucao === execucaoDetalhes);
  if (!entradas?.length) return definirDetalhesExecucao(null);
  const saida = $('chat-terminal-saida');
  const rolar = !ultimaEntradaTerminal || saida.scrollHeight - saida.clientHeight - saida.scrollTop < 50;
  const status = `${execucaoDetalhes.motor} · ${statusExecucaoChat(execucaoDetalhes)}`;
  if ($('chat-terminal-status').textContent !== status) $('chat-terminal-status').textContent = status;
  const indice = entradas.indexOf(ultimaEntradaTerminal);
  ultimaEntradaTerminal = entradas.at(-1);
  if (indice < 0) saida.replaceChildren();
  while (saida.childElementCount > indice + 1) saida.firstElementChild.remove();
  saida.append(...entradas.slice(indice + 1).map(({ tipo, texto }) => {
    const span = document.createElement('span');
    span.className = `chat-term-${tipo}`;
    span.textContent = texto;
    return span;
  }));
  if (rolar) saida.scrollTop = saida.scrollHeight;
}

function agendarSaidaChat() {
  if (saidaChatAgendada) return;
  saidaChatAgendada = true;
  queueMicrotask(() => {
    saidaChatAgendada = false;
    atualizarRespostaChat();
    renderizarTerminalChat();
  });
}

function receberExecucaoChat(evento) {
  const { projetoId, execucaoId, runId, tipo } = evento;
  let estado = execucoesChat.get(projetoId);
  if (!estado) {
    estado = { execucao: null, saida: [], tamanho: 0 };
    execucoesChat.set(projetoId, estado);
  }
  if (estado.execucao?.execucaoId !== execucaoId) {
    const { agente, motor, inicio, etapa } = evento;
    estado.execucao = { execucaoId, agente, motor, inicio, etapa, estado: 'running', resposta: '' };
    if (estado.memoriasTarefa?.runId !== runId) {
      estado.memoriasTarefa = runId ? { runId, ids: new Set() } : null;
    }
  }
  if (tipo === 'memorias' && estado.memoriasTarefa) {
    for (const memoria of evento.memorias) estado.memoriasTarefa.ids.add(memoria.id);
  }
  const execucao = estado.execucao;
  const reconectou = execucao.estado === 'desconectado';
  if (reconectou) execucao.estado = 'running';
  let textoSaida = '';
  let estilo = tipo;
  if (tipo === 'inicio') textoSaida = `[${evento.agente} · ${evento.motor}] Em execução\n`;
  if (tipo === 'comando') textoSaida = `$ ${evento.texto}\n`;
  if (tipo === 'stdout' || tipo === 'stderr') textoSaida = evento.texto;
  if (tipo === 'resposta') execucao.resposta += evento.texto;
  if (tipo === 'fim') {
    execucao.estado = evento.estado;
    execucao.codigo = evento.codigo;
    if (evento.estado !== 'ok') execucao.resposta = '';
    textoSaida = `\n[${statusExecucaoChat(execucao)}]${evento.estado === 'erro' ? '\n' + evento.texto : ''}\n`;
    estilo = evento.estado;
  }
  const primeira = estado.saida[0];
  const anterior = estado.saida.at(-1);
  if (textoSaida) {
    const separador = (tipo === 'stdout' || tipo === 'stderr') && anterior?.execucao === execucao &&
      anterior.tipo !== tipo && !anterior.texto.endsWith('\n') ? '\n' : '';
    const texto = separador + textoSaida.slice(-255_999);
    estado.saida.push({ tipo: estilo, texto, execucao });
    estado.tamanho += texto.length;
    while (estado.saida.length > 600 || estado.tamanho > 256_000) estado.tamanho -= estado.saida.shift().texto.length;
  }
  if (projetoAtivoId === projetoId) {
    const mudouHistorico = primeira?.execucao !== estado.saida[0]?.execucao || anterior?.execucao !== estado.saida.at(-1)?.execucao;
    if (mudouHistorico) atualizarAcessosDetalhes();
    if (mudouHistorico || tipo === 'fim' || tipo === 'memorias' || reconectou) atualizarIndicadorChat();
    agendarSaidaChat();
  }
}

function aplicarEstadoTerminaisNaCidade(renderizar = true) {
  if (!painelCli?.ativo()) return;
  for (const a of Object.values(ag)) {
    const baseEstado = a.estadoServidor ?? a.estado;
    const baseTexto = a.statusTextoServidor ?? a.statusTexto;
    const baseTipo = a.statusTipoServidor ?? a.statusTipo;
    const tarefa = painelCli.tarefaAgente(a.projetoId, a.id);
    if (baseEstado === 'dormindo') {
      a.estado = baseEstado;
      a.statusTipo = baseTipo;
      a.statusTexto = baseTexto;
    } else if (painelCli.trabalhandoAgente(a.id)) {
      a.estado = 'trabalhando';
      a.statusTipo = 'work';
      a.statusTexto = tarefa?.estado === 'em-curso' ? tarefa.titulo : 'Trabalhando no terminal';
    } else if (tarefa && baseEstado === 'ocioso') {
      a.estado = baseEstado;
      a.statusTipo = tarefa.estado === 'ok' ? 'ok' : 'warn';
      a.statusTexto = tarefa.resumo;
    } else if (painelCli.temSessaoAgente(a.id) && baseEstado === 'ocioso') {
      a.estado = baseEstado;
      a.statusTipo = '';
      a.statusTexto = 'Terminal ativo';
    } else {
      a.estado = baseEstado;
      a.statusTipo = baseTipo;
      a.statusTexto = baseTexto;
    }
  }
  for (const p of projetos) {
    const trabalhando = (p.agentes || []).filter(a => ag[a.id]?.estado === 'trabalhando').length;
    if (trabalhando !== p.trabalhandoQtd) rotulosMapa.invalidar();
    p.trabalhandoQtd = trabalhando;
  }
  if (renderizar) {
    atualizarTopbarCidade();
    renderizarSidebar();
  }
}

const painelCli = criarTerminal({
  configurar: (pane, agId) => alternarSuperficie('config', pane, agId),
  aoIsolar: dados => painelEntregas.isolar(dados),
  confirmar: pedirConfirmacao,
  esc,
  retrato: a => gerarRetratoDataURL(a.id, a.visual),
  aoMudarEstado: () => { aplicarEstadoTerminaisNaCidade(true); compartilhar?.sincronizar(); atlas.atualizar(); },
  aoSelecionarAgente: id => {
    selecionadoId = id;
    renderizarSidebar();
  },
  aoDefinirCliAgente: (agenteId, cliId) => {
    enviar({ t: 'definirCliAgente', projetoId: projetoAtivoId, agenteId, cliId });
  }
});
if (painelCli.ativo()) {
  document.body.classList.add('modo-desktop-terminal');
  $('ins-pedir').hidden = true;
  $('chat-conversa').hidden = true;
  $('chat-titulo').hidden = true;
  $('cli-panel').hidden = false;
}
$('cli-agent-info')?.addEventListener('click', () => {
  const id = painelCli.agenteAtivoId() || selecionadoId;
  if (!id || !ag[id]) return;
  if ($('inspetor').style.display === 'block' && selecionadoId === id) {
    $('inspetor').style.display = 'none';
  } else {
    selecionadoId = id;
    abrirInspetor(id);
    renderizarSidebar();
  }
});

function focarCompositorChat() {
  if ($('painel-cmd').classList.contains('recolhido')) definirChatDirRecolhido(false);
  if (painelCli.ativo()) return painelCli.focar();
  $('t').focus();
  return $('t');
}

$('chat-conversa').addEventListener('click', e => {
  const botao = e.target.closest('.chat-ver-execucao[data-execucao]');
  if (botao) definirDetalhesExecucao(botao.dataset.execucao === execucaoDetalhes?.execucaoId ? null : botao.dataset.execucao);
});
$('chat-terminal-voltar').onclick = () => definirDetalhesExecucao(null);
$('chat-terminal-historico').onchange = e => definirDetalhesExecucao(e.target.value, false);
function feedbackDetalhes(texto) {
  clearTimeout(tempoFeedbackDetalhes);
  $('chat-terminal-feedback').textContent = texto;
  tempoFeedbackDetalhes = setTimeout(() => { $('chat-terminal-feedback').textContent = ''; }, 2500);
}
$('chat-memorias-usadas').onclick = () => {
  const tarefa = execucoesChat.get(projetoAtivoId)?.memoriasTarefa;
  if (!tarefa) return;
  alternarSuperficie('config', 'pane-workspaces');
  abrirEditorInlineProjeto(projetoAtivoId, tarefa.runId);
};
$('chat-terminal-limpar').onclick = () => {
  const estado = execucoesChat.get(projetoAtivoId);
  if (!estado || !execucaoDetalhes) return;
  estado.saida = estado.saida.filter(item => item.execucao !== execucaoDetalhes);
  estado.tamanho = estado.saida.reduce((total, item) => total + item.texto.length, 0);
  definirDetalhesExecucao(null);
  atualizarEstadoCaixaComando();
  feedbackDetalhes('Saída limpa');
};
$('chat-terminal-copiar').onclick = async () => {
  const selecionada = execucaoDetalhes;
  try {
    await navigator.clipboard.writeText($('chat-terminal-saida').textContent);
    if (selecionada === execucaoDetalhes) feedbackDetalhes('Saída copiada');
  } catch {
    if (selecionada === execucaoDetalhes) feedbackDetalhes('Não foi possível copiar a saída.');
  }
};
if (!usaTerminal) setInterval(atualizarIndicadorChat, 1000);

// Os textos ainda não enviados só existem na memória desta janela.
const mensagensPendentes = new Map();
let projetoDoCompositor;

function sincronizarContextoProjetoUI() {
  const p = projetoAtivo();
  if (p && detalheSolicitado !== p.id && enviar({t:'selecionarProjeto', projetoId:p.id})) detalheSolicitado = p.id;
  if (p && !projetosLocais.includes(p)) atualizarMalhaCidade();
  else if (p) atlas.carregar(projetos, arquivados, p, recentes);
  painelEntregas.sincronizar(p);
  painelComunicacao.sincronizar(p);
  $('btn-fila').disabled = !p;
  filaPedidos?.sincronizar();
  $('btn-auditoria').disabled = $('btn-ativ-auditoria').disabled = !p;
  auditoria.sincronizar();
  painelCli.sincronizar(p, contas, agentProfiles, projetos);
  const mudou = projetoDoCompositor?.id !== p?.id || projetoDoCompositor?.pasta !== p?.pasta;
  if (mudou && projetoDoCompositor) {
    mensagensPendentes.set(projetoDoCompositor.id, {
      pasta: projetoDoCompositor.pasta, texto: $('t').value, modo: $('modo-pedido').value,
      sala: $('sala-alvo').value, agente: agenteAlvoDireto
    });
  }
  for (const [id, estado] of mensagensPendentes) {
    if (!projetos.some(pr => pr.id === id && pr.pasta === estado.pasta)) mensagensPendentes.delete(id);
  }
  const pendente = mensagensPendentes.get(p?.id);
  if (mudou) {
    if (p && projetoDoCompositor?.id === p.id) execucoesChat.delete(p.id);
    buscaSessoesAtual = null;
    entregaSelChave = '';
    $('inp-busca-sessoes').value = '';
    $('res-busca-sessoes').textContent = '';
    mostrarTrechoEntrega(msgConfig('Prévia', 'Preview'), msgConfig('Selecione um relatório.', 'Select a report.'));
    renderizarArtefatosPills();
    projetoDoCompositor = p && { id:p.id, pasta:p.pasta };
    agenteAlvoDireto = pendente?.agente || '';
    $('t').value = pendente?.texto || '';
    $('modo-pedido').value = pendente?.modo || 'auto';
    $('cmd-aviso-pronto').textContent = '';
    abrirOpcoesChat(false);
    termoBusca = $('busca').value = '';
    filtroAtivo = '';
    if (execucaoDetalhes) definirDetalhesExecucao(null, false);
    if (painelCli.ativo() && p) selecionadoId = painelCli.agenteAtivoId() || selecionadoId;
  }
  if (!p) {
    sincronizarSeletorProjetosTopbar();
    const selSala = $('sala-alvo');
    if (selSala) selSala.innerHTML = '<option value="auto">Sem projeto ativo</option>';
    atualizarFiltrosAgentes();
    renderizarSidebar();
    renderizarLogs();
    renderizarFeedChatDiretor();
    return;
  }
  sincronizarSeletorProjetosTopbar();
  $('painel-esq-titulo').textContent = 'Agentes';

  // Atualizar setores disponíveis no dropdown de comando
  const selSala = $('sala-alvo');
  const valAnt = mudou ? pendente?.sala : selSala.value;
  selSala.innerHTML = '<option value="auto">Roteamento automático</option>';
  for (const s of (p.salas || [])) {
    if (s.tipo !== 'trabalho') continue;
    const op = document.createElement('option');
    op.value = s.id;
    op.textContent = s.nome;
    if (s.id === valAnt) op.selected = true;
    selSala.append(op);
  }
  if (mudou) atualizarModoPedido();

  atualizarFiltrosAgentes();
  renderizarSidebar();
  renderizarLogs();
  renderizarFeedChatDiretor();
}

function motorIaConfigurado() {
  return Object.values(contas).some(conta => conta.adapter && conta.adapter !== 'demo');
}

function atualizarEstadoCaixaComando() {
  if (usaTerminal) return;
  const p = projetoAtivo();
  const estado = execucoesChat.get(p?.id);
  const rodando = Boolean(p && (p.trabalhandoQtd || p.pedidoEmExecucao || p.filaTamanho || p.revisaoAtiva ||
    estado?.execucao?.estado === 'running'));
  $('par').hidden = !rodando;
  $('chat-andamento').hidden = !rodando && $('chat-detalhes').hidden;
  const fila = p?.filaTamanho ? p.filaTamanho + msgConfig(' na fila', ' queued') : '';
  const abrirFila = $('chat-abrir-fila');
  abrirFila.hidden = !fila;
  if (abrirFila.textContent !== fila) abrirFila.textContent = fila;
  abrirFila.title = msgConfig('Organizar fila de pedidos', 'Manage request queue');
  $('chat-fila').hidden = Boolean(fila);
  const ultima = estado?.saida.at(-1)?.execucao;
  const resultado = ultima && !$('chat-detalhes').hidden ? statusExecucaoChat(ultima) : '';
  const andamento = p?.revisaoAtiva ? 'Aguardando revisão' : $('chat-live').hidden ? 'Em execução' : '';
  const status = rodando ? (fila ? '' : andamento) : resultado;
  if ($('chat-fila').textContent !== status) $('chat-fila').textContent = status;
  const acao = $('modo-pedido').value === 'isolada' ? 'Abrir ficha' : rodando ? 'Enfileirar' : 'Enviar';
  if ($('env').textContent !== acao) $('env').textContent = acao;
  $('env').disabled = !p || !motorIaConfigurado() || !p.agentes?.length;
  atualizarDestinoChat();
}

function atualizarTopbarCidade() {
  const todosAg = Object.values(ag);
  const trab = todosAg.filter(a => a.estado === 'trabalhando').length;
  const prec = projetos.reduce((s, p) => s + (p.precisamDeVoce || 0), 0);
  if ($('k-resumo-cidade')) {
    const predio = msgConfig('prédio', 'building');
    const agente = msgConfig('agente', 'agent');
    $('k-resumo-cidade').textContent = `${projetos.length} ${predio}${projetos.length === 1 ? '' : 's'} · ${todosAg.length} ${agente}${todosAg.length === 1 ? '' : 's'}`;
  }
  if ($('k-trab')) $('k-trab').textContent = trab;
  if ($('box-trab')) $('box-trab').style.display = trab > 0 ? 'inline-flex' : 'none';
  $('k-prec').textContent = prec;
  $('lbl-prec').textContent = prec === 1 ? msgConfig('revisão', 'review') : msgConfig('revisões', 'reviews');
  $('box-prec').hidden = prec === 0;
  if ($('btn-arqs')) $('btn-arqs').style.display = projetos.length > 0 ? 'inline-grid' : 'none';
  atualizarEstadoCaixaComando();
}

function vincularSeletorPastaProjeto(botaoId, inputId, erroId) {
  const botao = $(botaoId);
  const input = $(inputId);
  const erro = $(erroId);
  const bridge = window.aylluBridge;

  input.addEventListener('input', () => { erro.textContent = ''; });
  input.addEventListener('mouseenter', () => { input.title = input.value; });
  input.addEventListener('blur', () => { input.scrollLeft = input.scrollWidth; });
  if (!bridge?.isDesktop || typeof bridge.selecionarPastaProjeto !== 'function') return;

  botao.hidden = false;
  botao.addEventListener('click', async () => {
    botao.disabled = true;
    try {
      const resultado = await bridge.selecionarPastaProjeto();
      if (!resultado.canceled && resultado.path) {
        input.value = resultado.path;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        // Exiba o nome da pasta mesmo quando o caminho não couber no campo.
        input.scrollLeft = input.scrollWidth;
        erro.textContent = '';
      }
    } catch {
      erro.textContent = 'Não foi possível abrir o seletor de pastas. Digite o caminho da pasta.';
      input.focus();
    } finally {
      botao.disabled = false;
    }
  });
}

vincularSeletorPastaProjeto('btn-lote-escolher-pasta', 'lote-pasta', 'lote-erro');
vincularSeletorPastaProjeto('btn-prj-escolher-pasta', 'prj-det-pasta', 'prj-det-erro');

const onboarding = criarOnboarding({
  $, enviar, usaTerminal, vincularSeletorPasta: vincularSeletorPastaProjeto,
  conectarCli: item => alternarCliComoConta(item, true, { onboarding: true }),
  focarProjeto: abrirProjetoNaCidade
});

const modalLote = $('modal-lote');
const pastaLote = $('lote-pasta');
const nomeLote = $('lote-nome');
const confirmarLote = $('btn-confirmar-lote');
let nomeLoteEditado = false;

function abrirModalConstruirLote(regiao) {
  if (modalLote.open) return;
  $('lote-form').reset();
  $('lote-equipe').open = false;
  atlas.preparar(regiao);
  $('lote-erro').textContent = '';
  nomeLoteEditado = false;
  const lista = Object.values(contas);
  const conta = $('lote-conta');
  conta.replaceChildren(...lista.map(c => new Option(`${c.nome || c.id} · ${(c.adapter || 'cli').toUpperCase()}`, c.id)));
  if (lista.length > 1) conta.prepend(new Option('Escolher no primeiro pedido', '', true, true));
  if (!lista.length) conta.add(new Option('Nenhuma IA conectada', ''));
  conta.disabled = !lista.length;
  atualizarEquipeLote();
  atualizarPastaLote();
  modalLote.showModal();
  const escolher = $('btn-lote-escolher-pasta');
  (escolher.hidden ? pastaLote : escolher).focus();
}

function atualizarEquipeLote() {
  const vazia = $('lote-equipe-inicial').value === 'vazia';
  const porte = $('lote-porte').selectedOptions[0].textContent.split(' · ')[0];
  $('lote-resumo').textContent = `${vazia ? 'Sem agentes' : 'Equipe padrão'} · ${porte}`;
  $('lote-conta-campo').hidden = vazia;
}

function atualizarPastaLote() {
  const pasta = pastaLote.value.trim().replace(/[\\/]+$/, '');
  if (!nomeLoteEditado) nomeLote.value = pasta.split(/[\\/]/).pop().slice(0, nomeLote.maxLength);
  const existente = pasta && projetos.find(p => p.pasta === pasta || p.pastaFisica === pasta);
  $('lote-opcoes').hidden = Boolean(existente);
  $('lote-existente').textContent = existente ? `Esta pasta já pertence ao projeto “${existente.nome}”.` : '';
  confirmarLote.textContent = existente ? 'Abrir projeto' : 'Adicionar projeto';
  return existente;
}

function definirEnvioProjeto(enviando) {
  confirmarLote.disabled = enviando;
  if (enviando) confirmarLote.textContent = 'Adicionando…';
  else if (modalLote.open) atualizarPastaLote();
}

modalLote.querySelectorAll('[data-cancelar-lote]').forEach(btn => {
  btn.onclick = () => modalLote.close();
});
$('lote-equipe-inicial').addEventListener('change', atualizarEquipeLote);
$('lote-porte').addEventListener('change', atualizarEquipeLote);
pastaLote.addEventListener('input', atualizarPastaLote);
nomeLote.addEventListener('input', () => {
  nomeLoteEditado = Boolean(nomeLote.value.trim());
  $('lote-erro').textContent = '';
});

$('lote-form').addEventListener('submit', e => {
  e.preventDefault();
  if (confirmarLote.disabled) return;
  const pasta = pastaLote.value.trim();
  if (!pasta) {
    $('lote-erro').textContent = 'Escolha uma pasta existente ou informe o caminho.';
    pastaLote.focus();
    return;
  }
  const existente = atualizarPastaLote();
  if (existente) {
    modalLote.close();
    abrirProjetoNaCidade(existente.id);
    return;
  }
  const nome = nomeLote.value.trim();
  if (!nome) {
    $('lote-erro').textContent = 'Informe o nome do projeto.';
    nomeLote.focus();
    return;
  }
  $('lote-erro').textContent = '';
  if (enviar({
    t: 'criarProjetoLote',
    abrirExistente: true,
    nome,
    pasta,
    porte: $('lote-porte').value,
    equipeInicial: $('lote-equipe-inicial').value,
    contaPadrao: $('lote-conta').value
  })) definirEnvioProjeto(true);
  else $('lote-erro').textContent = 'A conexão com o Ayllu caiu. Tente novamente em instantes.';
});

function obterContasOficiais() {
  return Object.values(contas);
}

function contaCorrespondeCli(c, item, prefComando = '') {
  if (!c || !item) return false;
  if (item.id === 'ollama' && c.adapter === 'ollama') return true;
  if (c.adapter !== 'cli') return false;
  const cmd = String(c.comando || '').trim();
  return c.cliId === item.id || (item.comando && cmd === item.comando) || (prefComando && cmd === prefComando);
}

function persistirContasIaImediato(novaLista, agentePadrao = '', onboarding = false) {
  const payloadContas = (novaLista || []).map(({ tokensUsados, tokensEstimados, chaveDefinida, pronta, ...c }) => structuredClone(c));
  if (rascunho) {
    rascunho.contas = structuredClone(payloadContas);
    if (agentePadrao) (rascunho.agentesConfig ||= {}).agentePadrao = agentePadrao;
  }
  const msg = { t: 'salvarContasIa', contas: payloadContas, onboarding };
  if (agentePadrao) msg.agentePadrao = agentePadrao;
  return enviar(msg);
}

function renderizarContasTopbar() {
  const conectadas = obterContasOficiais().filter(c => c.pronta);
  const prontas = conectadas.length;
  $('ias-icons').innerHTML = aiGroup(conectadas);
  $('ias-label').textContent = prontas ? prontas + msgConfig(' IA', ' AI') + (prontas === 1 ? '' : 's') : msgConfig('Sem IA', 'No AI');
  if ($('pop-topbar-ias').classList.contains('aberto')) renderizarPopoverTopbarIas();
}

$('btn-topbar-ias').onclick = e => {
  e.stopPropagation();
  const pop = $('pop-topbar-ias');
  const abrir = !pop.classList.contains('aberto');
  fecharTodosPopovers();
  if (abrir) {
    renderizarPopoverTopbarIas();
    pop.classList.add('aberto');
    $('btn-topbar-ias').setAttribute('aria-expanded', 'true');
    pop.querySelector('button')?.focus();
  }
};

function renderizarPopoverTopbarIas() {
  const body = $('pop-topbar-ias-body'), cnt = $('pop-ias-count');
  if (!body) return;
  const lista = obterContasOficiais();
  if (cnt) cnt.textContent = `${lista.length} ${lista.length === 1 ? 'IA' : 'IAs'}`;

  const instaladas = (clisDetectadas || []).filter(c => c.categoria === 'agente-cli' && c.instalado);
  let html = '';

  if (!lista.length) {
    html += '<div style="padding:10px 6px 8px;font-size:12px;color:var(--cfg-muted);text-align:center">Nenhuma IA conectada ainda.</div>';
  } else {
    html += lista.map(c => {
      const statusBadge = c.pronta === false
        ? `<span class="st-tag warn" style="font-size:10px;padding:1px 5px">${c.adapter === 'cli' ? 'CLI ausente' : 'Sem chave'}</span>`
        : '';
      return `
      <div class="topbar-ias-item">
        <div style="display:flex;align-items:center;gap:9px;min-width:0">
          <span title="${esc(c.id)}">${aiIcon(c, 21)}</span>
          <div style="min-width:0">
            <div style="font-size:12.5px;font-weight:600;color:#fafafa;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.nome)} <span class="badge-beta">${esc((c.adapter || 'cli').toUpperCase())}</span> ${statusBadge}</div>
            <div class="mono" style="font-size:10.5px;color:var(--cfg-sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.modelo || c.comando || 'padrao')} · ${(c.tokensUsados || 0).toLocaleString('pt-BR')} tok</div>
          </div>
        </div>
        <button class="cfg-btn ghost-danger" type="button" data-action="desconectar-ia" data-ias-desconectar="${esc(c.id)}" style="padding:3px 8px;font-size:11px">Desconectar</button>
      </div>
    `;
    }).join('');
  }

  // Lista rápida apenas de CLIs de IA instaladas na máquina para ativar sem sair da Cidade
  if (instaladas.length) {
    const naoAtivas = instaladas.filter(it => {
      const pref = obterPrefAgenteCli(it);
      return !lista.some(c => contaCorrespondeCli(c, it, pref.comando));
    });
    if (naoAtivas.length) {
      html += `<div style="font-size:10.5px;color:var(--cfg-muted);padding:8px 6px 4px;border-top:1px solid rgba(255,255,255,0.06);margin-top:4px">CLIs de IA instaladas nesta máquina</div>`;
      html += naoAtivas.map(it => `
        <div class="topbar-ias-item">
          <div style="min-width:0">
            <div style="font-size:12px;font-weight:500;color:#e4e4e7">${aiIcon(it, 16)}${esc(it.nome)}</div>
            <div class="mono" style="font-size:10.5px;color:var(--cfg-muted)">${esc(it.comando)}</div>
          </div>
          <button class="cfg-btn" type="button" data-action="ativar-cli" data-ias-ativar-cli="${esc(it.id)}" style="padding:3px 9px;font-size:11px">Ativar</button>
        </div>
      `).join('');
    }
  }

  body.innerHTML = html;
}

$('pop-topbar-ias')?.addEventListener('click', e => {
  e.stopPropagation();
});

$('pop-topbar-ias-body')?.addEventListener('click', e => {
  const btnAtivar = e.target.closest('[data-action="ativar-cli"]');
  if (btnAtivar) {
    e.stopPropagation();
    const idCli = btnAtivar.dataset.iasAtivarCli;
    const it = (clisDetectadas || []).find(x => x.categoria === 'agente-cli' && x.instalado && x.id === idCli);
    if (it) alternarCliComoConta(it, true);
    return;
  }
  const btnDesc = e.target.closest('[data-action="desconectar-ia"]');
  if (btnDesc) {
    e.stopPropagation();
    fecharTodosPopovers();
    $('btn-topbar-ias').focus();
    desconectarIA(btnDesc.dataset.iasDesconectar);
  }
});

async function desconectarIA(id) {
  const conta = contas[id];
  if (!conta) return;
  if (configServidor.confirmacoes?.excluirAgenteOuConta !== false) {
    const confirmar = await pedirConfirmacao('Desconectar IA', `Remover a conexão “${conta.nome}” do Ayllu? Agentes vinculados a ela podem precisar de outra conta.`);
    if (!confirmar) {
      renderizarClisDetectadas();
      return;
    }
  }
  const atual = obterContasOficiais();
  if (atual.some(c => c.id === id && c.nome === conta.nome && c.adapter === conta.adapter)) {
    persistirContasIaImediato(atual.filter(c => c.id !== id));
  }
}

$('contas-api').addEventListener('click', event => {
  const botao = event.target.closest('[data-desconectar-api]');
  if (botao) desconectarIA(botao.dataset.desconectarApi);
});

$('btn-pop-ias-cfg')?.addEventListener('click', () => {
  fecharTodosPopovers();
  alternarSuperficie('config', 'pane-motores');
  document.querySelector('[data-sub="sub-mot-contas"]').click();
});
$('btn-pop-ias-add')?.addEventListener('click', () => {
  fecharTodosPopovers();
  abrirModalConectarIA('cli');
});

function atualizarFiltrosAgentes() {
  const filtro = $('filtros-bar');
  const grupo = $('ag-contas-filtro');
  const lista = Object.values(contas);
  // Preserva o seletor aberto durante atualizações de estado da cidade.
  if (grupo.children.length !== lista.length || lista.some((c, i) =>
    grupo.children[i].value !== `conta:${c.id}` || grupo.children[i].textContent !== (c.nome || c.id)
  )) grupo.replaceChildren(...lista.map(c => new Option(c.nome || c.id, `conta:${c.id}`)));
  grupo.hidden = !lista.length;
  filtro.value = filtroAtivo;
  if (filtro.selectedIndex < 0) filtroAtivo = filtro.value = '';
  const limpar = $('ag-limpar-filtro');
  limpar.hidden = !filtroAtivo;
  if (filtroAtivo) {
    const nome = filtro.selectedOptions[0].textContent;
    limpar.firstElementChild.textContent = nome;
    limpar.setAttribute('aria-label', `Remover filtro: ${nome}`);
  }
}

function formatarContagemAte(instante) {
  const segundos = Math.max(0, Math.ceil((instante - Date.now()) / 1000));
  const minutos = Math.floor(segundos / 60);
  const horas = Math.floor(minutos / 60);
  const mmss = `${String(minutos % 60).padStart(2, '0')}:${String(segundos % 60).padStart(2, '0')}`;
  return horas ? `${horas}:${mmss}` : mmss;
}

function formatarTempoRelativo(a) {
  if (a.estado === 'trabalhando') {
    const tarefa = painelCli.tarefaAgente(a.projetoId, a.id);
    if (tarefa?.estado !== 'em-curso' || !tarefa.inicio) return 'trabalhando';
    const segundos = Math.max(0, Math.floor((Date.now() - tarefa.inicio) / 1000));
    return Math.floor(segundos / 60) + ':' + String(segundos % 60).padStart(2, '0');
  }
  if (a.estado === 'dormindo' && a.descansoPorCota) {
    return a.acordaEm ? formatarContagemAte(a.acordaEm) : '';
  }
  if (a.estado === 'dormindo' && a.acordaEm) {
    return `dormindo ${formatarContagemAte(a.acordaEm)}`;
  }
  const seg = Math.max(0, Math.floor((Date.now() - (a.mudancaEm || Date.now())) / 1000));
  if (seg < 60) return `${a.estado} ${seg}s`;
  const min = Math.floor(seg / 60);
  if (min < 60) return `${a.estado} ${min}m`;
  return `${a.estado} ${Math.floor(min / 60)}h ${min % 60}m`;
}

function iconePorStatusTipo(tipo) {
  if (tipo === 'ok') return icone('check', 12);
  if (tipo === 'work') return icone('zap', 12);
  if (tipo === 'warn') return icone('coffee', 12);
  if (tipo === 'sleep') return icone('moon', 12);
  return icone('clock', 12);
}

function renderizarSidebar() {
  compartilhar?.atualizarMapa();
  const cont = $('lista-salas');
  const buscaBox = $('esq-busca-box');
  const agenteFocado = document.activeElement?.dataset.cardAgente;
  const setorFocado = document.activeElement?.dataset.setorAgentes;
  let rolagem = cont.scrollTop;
  let total = 0;
  cont.innerHTML = '';
  const p = projetoAtivo();
  if (!p) {
    if (buscaBox) buscaBox.style.display = 'none';
    return;
  }
  if (buscaBox) buscaBox.style.display = '';
  const q = termoBusca.toLowerCase().trim();
  const busca = JSON.stringify([p.id, q, filtroAtivo]);
  if (busca !== ultimaBuscaSetores) {
    setoresDaBusca.clear();
    ultimaBuscaSetores = busca;
    rolagem = 0;
  }
  const recolhidos = q || filtroAtivo ? setoresDaBusca : setoresRecolhidos;
  const salasOrd = [...(p.salas || [])].sort((a, b) => (a.id === 'presidencia' ? -1 : b.id === 'presidencia' ? 1 : 0));

  for (const s of salasOrd) {
    const membros = agentesLocais.map(s => ag[s.id]).filter(a => {
      if (a.projetoId !== p.id) return false;
      const salaVisual = a.estado === 'dormindo' ? 'lounge' : (a.estado === 'cansado' ? 'copa' : a.sala);
      if (salaVisual !== s.id) return false;
      if (filtroAtivo.startsWith('conta:') && a.conta !== filtroAtivo.slice(6)) return false;
      if (filtroAtivo === 'ativos' && a.estado !== 'trabalhando') return false;
      if (filtroAtivo === 'dormindo' && a.estado !== 'dormindo') return false;
      if (q && !`${a.nome} ${a.papel} ${s.nome} conta ${a.conta} ${contas[a.conta]?.nome || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
    if (!membros.length && (q || filtroAtivo || (s.tipo !== 'trabalho' && s.id !== 'presidencia'))) continue;

    const grupo = document.createElement('div');
    grupo.className = 'grupo-sala';

    total += membros.length;
    const chave = JSON.stringify([p.id, s.id]);
    const tit = document.createElement('button');
    tit.type = 'button';
    tit.dataset.setorAgentes = s.id;
    tit.disabled = !membros.length;
    tit.innerHTML = icone('chevronDown', 14);
    const aberto = !recolhidos.has(chave);
    tit.setAttribute('aria-expanded', String(aberto));
    tit.onclick = () => {
      const recolher = tit.getAttribute('aria-expanded') === 'true';
      tit.setAttribute('aria-expanded', String(!recolher));
      if (recolher) recolhidos.add(chave);
      else recolhidos.delete(chave);
    };
    tit.className = 'grupo-titulo' + (s.id === 'presidencia' ? ' vip' : '');
    tit.title = s.caminho || '';
    const nomeS = document.createElement('span');
    nomeS.textContent = s.nome;
    const qtd = document.createElement('span');
    qtd.className = 'grupo-qtd';
    qtd.textContent = membros.length;
    tit.append(nomeS, qtd);

    grupo.append(tit);

    for (const a of membros) {
      const card = document.createElement('button');
      card.type = 'button';
      card.dataset.cardAgente = a.id;
      const isSel = selecionadoId === a.id || (painelCli.ativo() && painelCli.agenteAtivoId() === a.id);
      card.className = 'card-agente' + (isSel ? ' selecionado' : '');
      if (painelCli.ativo()) {
        card.dataset.terminal = painelCli.trabalhandoAgente(a.id)
          ? 'trabalhando'
          : painelCli.temSessaoAgente(a.id) ? 'aberto' : '';
      }
      card.onclick = () => focarAgente(a.id);

      const rw = document.createElement('span');
      rw.className = 'retrato-wrap';
      const img = document.createElement('img');
      img.src = gerarRetratoDataURL(a.id, a.visual);
      img.alt = '';
      rw.append(img);

      if ((a.limiteEfetivo ?? a.limite) > 0) {
        const me = document.createElement('span');
        me.className = 'mini-energia';
        const bar = document.createElement('i');
        bar.style.width = `${a.energia}%`;
        bar.style.background = a.energia > 20 ? '#a9b4af' : '#ce9967';
        me.append(bar);
        rw.append(me);
      }

      const corpo = document.createElement('span');
      corpo.className = 'ag-corpo';

      const l1 = document.createElement('span');
      l1.className = 'ag-linha1';
      const nm = document.createElement('span');
      nm.className = 'ag-nome';
      nm.textContent = a.nome;
      const tarefa = painelCli.tarefaAgente(a.projetoId, a.id);
      card.title = [a.nome, contas[a.conta]?.nome || a.conta, tarefa?.estado === 'em-curso' ? tarefa.resumo : a.statusTexto].filter(Boolean).join(' · ');
      card.dataset.estado = a.estado;
      card.setAttribute('aria-pressed', String(isSel));
      const tmp = document.createElement('span');
      tmp.className = 'ag-tempo';
      tmp.dataset.agTempo = a.id;
      if (tarefa?.estado === 'em-curso') {
        tmp.setAttribute('aria-hidden', 'true');
        card.setAttribute('aria-label', card.title);
        card.dataset.tarefa = 'ativa';
      }
      tmp.textContent = formatarTempoRelativo(a);
      l1.append(nm);
      // O tempo ocioso continua disponível no inspetor.
      if (a.estado !== 'ocioso' && tmp.textContent) l1.append(tmp);

      const l2 = document.createElement('span');
      l2.className = `ag-linha2 ${a.statusTipo || ''}`;
      const stSpan = document.createElement('span');
      stSpan.style.cssText = 'overflow:hidden;text-overflow:ellipsis';
      stSpan.textContent = a.statusTexto && a.statusTexto !== 'Aguardando instruções'
        ? a.statusTexto : 'Disponível';
      if (a.estado === 'dormindo' && a.descansoPorCota) {
        const tipo = a.statusTexto?.startsWith('Orçamento') ? msgConfig('Orçamento esgotado','Budget exhausted') : msgConfig('Sem cota','Out of quota');
        stSpan.textContent = [tipo, contas[a.conta]?.nome].filter(Boolean).join(' · ');
      }
      if (contas[a.conta]) l2.insertAdjacentHTML('beforeend', aiIcon(contas[a.conta], 13, a.modeloProprio));
      l2.append(stSpan);

      corpo.append(l1, l2);
      card.append(rw, corpo);
      grupo.append(card);
    }
    cont.append(grupo);
  }
  if (!cont.childElementCount) {
    const vazio = document.createElement('div');
    vazio.className = 'esq-empty';
    vazio.textContent = q || filtroAtivo ? 'Nenhum agente corresponde à busca ou ao filtro.' : 'Nenhum agente configurado.';
    cont.append(vazio);
  }
  $('ag-total').textContent = String(total);
  cont.scrollTop = rolagem;
  if (setorFocado) cont.querySelector(`[data-setor-agentes="${CSS.escape(setorFocado)}"]`)?.focus({ preventScroll: true });
  if (agenteFocado) cont.querySelector(`[data-card-agente="${CSS.escape(agenteFocado)}"]`)?.focus();
}

setInterval(() => {
  document.querySelectorAll('[data-ag-tempo]').forEach(el => {
    const a = ag[el.dataset.agTempo];
    if (a) el.textContent = formatarTempoRelativo(a);
  });
  if (selecionadoId && ag[selecionadoId]) atualizarDadosInspetor(ag[selecionadoId]);
  if (Date.now() >= resumoUso.proxima) {
    atualizarIndicadorUso();
    if ($('pop-uso').classList.contains('aberto')) renderizarPopoverUso();
    if (ws?.readyState === WebSocket.OPEN) enviar({ t: 'consultarCotas' });
  }
  document.querySelectorAll('#pop-uso [data-renova-em]').forEach(el => {
    const texto = textoRenovacaoCota(Number(el.dataset.renovaEm));
    if (el.textContent !== texto) el.textContent = texto;
  });
}, 1000);

// Limpeza local do painel. A conversa e as entregas compartilham p.logs.
const atividadeLimpaAte = new Map();
function renderizarLogs() {
  const el = $('log');
  el.innerHTML = '';
  const p = projetoAtivo();
  const corte = atividadeLimpaAte.get(p?.id);
  const lista = (p?.logs || []).filter(item => corte == null || item.ts > corte);
  if ($('ativ-count-lbl')) $('ativ-count-lbl').textContent = lista.length ? `(${lista.length})` : '';
  if (!lista.length) {
    el.innerHTML = '<div style="padding:18px 12px;text-align:center;font-size:12px;color:var(--mt)">Nenhuma atividade registrada ainda.</div>';
    return;
  }
  lista.forEach(m => adicionarLinhaLog(m, false));
  el.scrollTop = el.scrollHeight;
}

function adicionarLinhaLog(m, rolar = true) {
  const temAgente = m.id && ag[m.id];
  const row = document.createElement(temAgente ? 'button' : 'div');
  row.className = 'log-row';
  if (temAgente) {
    row.type = 'button';
    row.onclick = () => focarAgente(m.id);
  }

  const h = document.createElement('span');
  h.className = 'log-hora';
  h.textContent = m.h || '';

  const quem = document.createElement('span');
  quem.className = 'log-quem';
  if (m.id && ag[m.id]) {
    const im = document.createElement('img');
    im.src = gerarRetratoDataURL(m.id, ag[m.id].visual);
    im.alt = '';
    quem.append(im);
  }
  const qTxt = document.createElement('span');
  qTxt.textContent = m.nome || m.id || 'Sistema';
  quem.append(qTxt);
  if (m.conta && contas[m.conta]) {
    const bc = document.createElement('span');
    bc.className = 'badge-sm';
    bc.style.background = contas[m.conta].cor;
    bc.textContent = m.conta;
    quem.append(bc);
  }

  const sala = document.createElement('span');
  sala.className = 'log-sala';
  sala.textContent = m.salaNome || 'Escritório';

  const msg = document.createElement('span');
  msg.className = `log-msg ${m.tipo || ''}`;
  msg.insertAdjacentHTML('beforeend', m.msg?.includes('Bastão') ? icone('flame', 12) : iconePorStatusTipo(m.tipo));
  const mSpan = document.createElement('span');
  mSpan.style.cssText = 'overflow:hidden;text-overflow:ellipsis';
  mSpan.textContent = m.msg || '';
  msg.append(mSpan);

  row.append(h, quem, sala, msg);
  const painel = $('log');
  if (rolar && !painel.firstElementChild?.classList.contains('log-row')) painel.replaceChildren();
  painel.append(row);
  if (rolar) {
    $('ativ-count-lbl').textContent = `(${painel.childElementCount})`;
    painel.scrollTop = painel.scrollHeight;
  }
}

function abrirInspetor(id) {
  const a = ag[id];
  if (!a) return;
  exibirAcoesAgente(false);
  $('ins-entrega').open = false;
  $('inspetor').style.display = 'block';
  atualizarDadosInspetor(a);
  painelPrune.abrirAgente();
}

function atualizarDadosInspetor(a) {
  $('ins-img').src = gerarRetratoDataURL(a.id, a.visual);
  $('ins-nome').textContent = a.nome;
  const contaAgente = contas[a.conta];
  const rotulo = contaAgente?.nome || a.conta || 'Sem conta';
  const assinatura = JSON.stringify([a.conta, rotulo, a.modeloProprio || contaAgente?.modelo]);
  if ($('ins-conta').dataset.assinatura !== assinatura) {
    $('ins-conta').dataset.assinatura = assinatura;
    $('ins-conta').innerHTML = (contaAgente ? aiIcon(contaAgente, 15, a.modeloProprio) : '') + esc(rotulo);
  }
  const papeis = { 'lider': 'Diretor Geral · Presidência', 'engenheiro-de-prompt': 'Engenheiro de Prompt', 'codador': 'Engenheiro de Software', 'revisor': 'Engenheiro de Qualidade' };
  $('ins-papel').textContent = `${papeis[a.papel] || a.papel} · ${formatarTempoRelativo(a)}`;
  const proj = projetos.find(p => p.id === a.projetoId);
  const sNome = proj?.salas?.find(s => s.id === a.sala)?.nome || a.sala;
  $('ins-sala').textContent = `${proj?.nome || ''} · ${sNome}`;
  const limEf = a.limiteEfetivo ?? a.limite ?? 0;
  $('ins-energia-lbl').textContent = limEf ? `Tokens usados · ${a.energia}% de energia` : 'Tokens usados';
  $('ins-tokens').textContent = `${formatarTokensUsados(a.usados, a.tokensEstimados)}${limEf ? ` / ${limEf.toLocaleString('pt-BR')}` : ''}`;
  const usoTerminal = $('ins-uso-terminal');
  usoTerminal.hidden = a.tokensConversa == null;
  if (!usoTerminal.hidden) usoTerminal.textContent = `${a.tokensConversa.toLocaleString('pt-BR')} tokens na conversa do Antigravity`;
  $('ins-barra').parentElement.hidden = !limEf;
  $('ins-barra').style.width = `${a.energia}%`;
  $('ins-barra').style.background = a.energia > 20 ? '#a9b4af' : '#ce9967';
  $('ins-entrega').hidden = !a.ultimaEntrega;
  $('ins-prev').textContent = a.ultimaEntrega || '';
  $('ins-dormir').style.display = a.papel === 'lider' || a.estado === 'dormindo' ? 'none' : 'inline-flex';
  $('ins-acordar').style.display = !a.descansoPorCota && (a.estado === 'dormindo' || a.usados > 0) && a.papel !== 'lider' ? 'inline-flex' : 'none';
}

function exibirAcoesAgente(aberto) {
  $('ins-acoes').hidden = !aberto;
  $('ins-mais').setAttribute('aria-expanded', String(aberto));
}
$('ins-mais').onclick = () => exibirAcoesAgente($('ins-acoes').hidden);
$('ins-acoes').onclick = () => exibirAcoesAgente(false);
$('inspetor').addEventListener('keydown', e => {
  if (e.key !== 'Escape' || $('ins-acoes').hidden) return;
  e.stopPropagation();
  exibirAcoesAgente(false);
  $('ins-mais').focus();
});
$('ins-fechar').onclick = () => { selecionadoId = null; $('inspetor').style.display = 'none'; renderizarSidebar(); };
$('ins-dormir').onclick = () => { if (selecionadoId) enviar({ t: 'dormir', id: selecionadoId }); };
$('ins-acordar').onclick = () => { if (selecionadoId) enviar({ t: 'acordar', id: selecionadoId }); };
$('ins-editar').onclick = () => { if (selecionadoId) alternarSuperficie('config', 'pane-agentes', selecionadoId); };
$('ins-pedir').onclick = () => {
  if (!selecionadoId || !ag[selecionadoId]) return;
  const a = ag[selecionadoId];
  if (a.projetoId && a.projetoId !== projetoAtivoId) {
    projetoAtivoId = a.projetoId;
    sincronizarContextoProjetoUI();
  }
  agenteAlvoDireto = a.papel === 'codador' ? a.id : '';
  if ([...$('sala-alvo').options].some(o => o.value === a.sala)) $('sala-alvo').value = a.sala;
  $('modo-pedido').value = 'tarefa';
  atualizarModoPedido();
  focarCompositorChat();
};

let automacoesLista = [];

function preencherAgentesFormAutomacao(projetoId) {
  const selAg = $('auto-agente');
  if (!selAg) return;
  const p = projetos.find(x => x.id === projetoId) || projetos[0];
  const ags = p?.agentes || [];
  const anterior=selAg.value;
  selAg.replaceChildren(...ags.map(a => new Option(a.nome, a.id)));
  if (ags.some(a=>a.id===anterior)) selAg.value=anterior;
}

function renderizarAutomacoesConfig() {
  const listaEl = $('auto-lista');
  if (!listaEl) return;
  const selPrj = $('auto-projeto');
  if (selPrj) {
    const atualPrj = selPrj.value || projetoAtivoId || projetos[0]?.id || '';
    selPrj.replaceChildren(...projetos.map(p => new Option(p.nome, p.id)));
    if (atualPrj && projetos.some(p => p.id === atualPrj)) selPrj.value = atualPrj;
    preencherAgentesFormAutomacao(selPrj.value);
  }
  listaEl.replaceChildren();
  if (!automacoesLista.length) {
    const row = document.createElement('div');
    row.className = 'cfg-row';
    row.innerHTML = '<div class="cfg-row-info"><div class="cfg-row-desc">Nenhuma automação agendada ainda. Clique em <b>Nova automação</b> ou peça ao Diretor no terminal.</div></div>';
    listaEl.append(row);
    return;
  }
  for (const item of automacoesLista) {
    const p = projetos.find(x => x.id === item.projetoId);
    const a = p?.agentes?.find(x => x.id === item.agenteId);
    const row = document.createElement('div');
    row.className = 'cfg-row';
    row.dataset.automacaoId = item.id;
    const partes = /^(\d{1,2}) (\d{1,2}) \* \* (\*|1-5|1)$/.exec(item.cron);
    const frequencia = partes ? [partes[3]==='*'?msgConfig('Todos os dias','Every day'):partes[3]==='1-5'?msgConfig('Seg–Sex','Mon–Fri'):msgConfig('Segunda','Monday'),
      partes[2].padStart(2,'0')+':'+partes[1].padStart(2,'0')].join(' · ') :
      [...$('auto-preset').options].find(o=>o.value===item.cron)?.textContent || item.cron;
    const statusTxt = item.ultimoStatus === 'executando' ? ' · Executando…'
      : item.ultimaExecucaoEm ? ` · Última: ${new Date(item.ultimaExecucaoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} (${item.ultimoStatus || 'ok'})` : '';
    const resumo = item.ultimoResumo ? `<div class="cfg-row-desc" style="margin-top:4px;opacity:.85">${esc(item.ultimoResumo)}</div>` : '';
    row.innerHTML = `
      <div class="cfg-row-info">
        <div class="cfg-row-title">${esc(item.titulo)} <span class="st-tag mono">${esc(frequencia)}</span></div>
        <div class="cfg-row-desc">${esc(p?.nome || item.projetoId)} · ${esc(a?.nome || item.agenteId)}${esc(statusTxt)}</div>
        ${resumo}
      </div>
      <div class="cfg-row-ctrl" style="display:flex;align-items:center;gap:8px">
        <button class="cfg-btn" type="button" data-auto-run="${esc(item.id)}" ${item.ultimoStatus === 'executando' ? 'disabled' : ''}>Executar agora</button>
        <label class="pill-switch"><input type="checkbox" data-auto-toggle="${esc(item.id)}" ${item.ativa ? 'checked' : ''} aria-label="Ativar automação"><i></i></label>
        <button class="cfg-btn ghost-danger" type="button" data-auto-del="${esc(item.id)}" aria-label="Excluir automação"><span data-ico="trash" data-sz="13"></span></button>
      </div>`;
    injetarIcones(row);
    row.querySelector('[data-auto-run]').onclick = () => enviar({ t: 'automacao', acao: 'executar', id: item.id });
    row.querySelector('[data-auto-toggle]').onchange = e => enviar({ t: 'automacao', acao: 'alternar', id: item.id, ativa: e.target.checked });
    row.querySelector('[data-auto-del]').onclick = () => enviar({ t: 'automacao', acao: 'remover', id: item.id });
    listaEl.append(row);
  }
}

$('btn-nova-automacao')?.addEventListener('click', () => {
  const form = $('auto-form');
  if (!form) return;
  form.hidden = !form.hidden;
  if (!form.hidden) {
    renderizarAutomacoesConfig();
    $('auto-erro').textContent = '';
    $('auto-titulo')?.focus();
  }
});
$('btn-auto-cancelar')?.addEventListener('click', () => {
  if ($('auto-form')) $('auto-form').hidden = true;
});
$('auto-projeto')?.addEventListener('change', e => preencherAgentesFormAutomacao(e.target.value));
function sincronizarHorario() {
  const preset=$('auto-preset').value;
  const hora=$('auto-horario'), cron=$('auto-cron');
  const diario=['0 9 * * 1-5','0 9 * * *','30 8 * * 1'].includes(preset);
  $('auto-horario-campo').hidden=hora.disabled=!diario;
  $('auto-cron-campo').hidden=cron.disabled=preset!=='custom';
  if (diario && hora.value) {
    const [h,m]=hora.value.split(':').map(Number);
    cron.value=[m,h,...preset.split(' ').slice(2)].join(' ');
  } else if (preset!=='custom') cron.value=preset;
}
$('auto-horario').addEventListener('input',sincronizarHorario);
$('auto-preset').addEventListener('change',sincronizarHorario);
$('auto-form')?.addEventListener('submit', e => {
  e.preventDefault();
  $('auto-erro').textContent = '';
  sincronizarHorario();
  enviar({
    t: 'automacao',
    acao: 'criar',
    dados: {
      titulo: $('auto-titulo').value.trim(),
      projetoId: $('auto-projeto').value,
      agenteId: $('auto-agente').value,
      cron: $('auto-cron').value.trim(),
      tarefa: $('auto-tarefa').value.trim()
    }
  });
});

// =========================================================================
// MOTOR DE CONFIGURAÇÕES OBSIDIANA + GESTÃO DOS LOTES DA CIDADE
// =========================================================================
function inicializarRascunhoConfig() {
  configAlterada = false;
  const p = projetoAtivo();
  rascunho = {
    projetoEditadoId: p?.id || '',
    porta: configServidor.porta || 4760,
    checkpointGit: Boolean(p?.checkpointGit ?? configServidor.checkpointGit),
    prefixoCommit: configServidor.prefixoCommit || 'ayllu: ',
    permitirEscritaApi: configServidor.permitirEscritaApi !== false,
    orquestracao: structuredClone(configServidor.orquestracao || {}),
    simulacao: structuredClone(configServidor.simulacao || {}),
    ambiente: structuredClone(configServidor.ambiente || {}),
    confirmacoes: structuredClone(configServidor.confirmacoes || {}),
    fluxos: structuredClone(configServidor.fluxos || {}),
    perfisCli: structuredClone(configServidor.perfisCli || {}),
    notificacoes: structuredClone(configServidor.notificacoes || { ativas: true, aoConcluir: true, aoPedirAprovacao: true, aoPassarBastao: true, som: 'triunfo' }),
    aparencia: structuredClone(configServidor.aparencia || { fonteLogPx: 12, statusBarUso: true, statusBarManterAtivo: true, statusBarClis: true, statusBarRecursos: true }),
    sistema: structuredClone(configServidor.sistema || { manterAtivo: 'agente', mobileModo: 'lan', mobileAoSair: 'notificar', experimentalDiagnostico: false }),
    comandosRapidos: structuredClone(configServidor.comandosRapidos || []),
    skills: structuredClone(configServidor.skills || []),
    mcps: structuredClone(configServidor.mcps || []),
    agentesConfig: structuredClone(configServidor.agentesConfig || { abrirComo: 'chat', permissoesPadrao: 'ask', hooksStatus: true, confiarPastaAuto: true, gerarTitulosAuto: true, cronometroCachePrompt: false, agentePadrao: '', preferencias: {} }),
    seguranca: structuredClone(configServidor.seguranca || { restringirPastaProjeto: true, bloquearDestrutivos: true, padroesBloqueados: ['rm -rf /', 'git push --force', 'drop database'], aprovarComandosTerminal: false }),
    contas: Object.values(contas).map(({ tokensUsados, tokensEstimados, chaveDefinida, ...c }) => structuredClone(c)),
    agentes: (p?.agentes || []).map(a => ({
      id: a.id,
      nome: a.nome,
      papel: a.papel,
      especializacao: a.especializacao || '',
      sala: a.sala,
      conta: a.conta,
      adapter: a.adapterProprio || '',
      modelo: a.modeloProprio || '',
      limite: a.limite || 0,
      resetMin: a.resetMin ?? 5,
      modoLimite: a.modoLimite === 'personalizado' ? 'personalizado' : 'herdar',
      descansoAutoRateLimit: a.descansoAutoRateLimit !== false,
      promptSistema: a.promptSistema || '',
      skills: Array.isArray(a.skills) ? [...a.skills] : [],
      visual: structuredClone(a.visual || { pele: '#f1c29b', cabelo: '#2c221e', camisa: '#3b82f6', estilo: 0, acessorio: 'nenhum' })
    }))
  };
  if (agEditIdx >= rascunho.agentes.length) agEditIdx = 0;
  $('btn-salvar-manual').style.display = rascunho.ambiente?.autoSalvarConfig !== false ? 'none' : 'inline-flex';
  atualizarIndicadorSave('');
}

$('cfg-novo-projeto').onclick = adicionarProjeto;

function renderizarLotesCidadeSettings() {
  const grp = $('cfg-lotes-cidade-group');
  grp.replaceChildren();
  $('cfg-novo-projeto').disabled = false;
  if (!projetos.length) {
    const vazio = document.createElement('p');
    vazio.className = 'cfg-row-desc';
    vazio.textContent = msgConfig('Escolha uma pasta para criar seu primeiro projeto.', 'Choose a folder to create your first project.');
    grp.append(vazio);
  }
  for (const p of projetos) {
    const r = document.createElement('div');
    r.className = 'cfg-row';
    r.innerHTML = `
      <div class="cfg-row-info">
        <div class="cfg-row-title">
          ${icone('folder', 16)} <strong>${esc(p.nome)}</strong>
          <span class="project-meta">${p.agentes.length} ${p.agentes.length === 1 ? msgConfig('agente','agent') : msgConfig('agentes','agents')}${p.id === projetoAtivoId ? msgConfig(' · Atual',' · Current') : ''}</span>
        </div>
        <div class="cfg-row-desc mono" title="${esc(p.pasta)}">${esc(caminhoCurto(p.pasta))}</div>
      </div>
      <div class="cfg-row-ctrl" style="display:flex;gap:6px">
        <button class="cfg-btn" type="button" data-editar-prj="${esc(p.id)}">${msgConfig('Editar', 'Edit')}</button>
        <button class="cfg-btn" type="button" data-memoria-prj="${esc(p.id)}">${msgConfig('Memória', 'Memory')}</button>
        <button class="cfg-btn" type="button" data-ir="${esc(p.id)}">${msgConfig('Visitar', 'Open in City')}</button>
      </div>
    `;
    r.querySelector('[data-editar-prj]').onclick = () => abrirEditorInlineProjeto(p.id);
    r.querySelector('[data-memoria-prj]').onclick = () => {
      abrirEditorInlineProjeto(p.id);
      $('prj-tab-memoria').click();
      $('prj-tab-memoria').focus({ preventScroll: true });
    };
    r.querySelector('[data-ir]').onclick = () => { alternarSuperficie('campus'); focarPredio(p.id, true); };
    grp.append(r);
  }
}

function atualizarStatusBarConfig() {
  const listaContas = Object.values(contas);
  const totalTok = listaContas.reduce((s, c) => s + (c.tokensUsados || 0), 0);
  if ($('sb-uso-contas')) {
    if (!iaConectada) {
      $('sb-uso-contas').innerHTML = '<i class="sb-dot-warn"></i> Sem IA conectada';
    } else {
      const prontas = listaContas.filter(c => c.pronta).length;
      $('sb-uso-contas').innerHTML = `${aiGroup(listaContas.filter(c => c.pronta))} ${prontas} ${prontas === 1 ? 'IA conectada' : 'IAs conectadas'} · ${totalTok.toLocaleString('pt-BR')} tok`;
    }
  }
  if ($('sb-clis-lbl')) $('sb-clis-lbl').textContent = `${clisDetectadas.filter(c => c.instalado).length} CLIs`;
  if ($('sb-agentes-lbl')) $('sb-agentes-lbl').textContent = `${projetos.length} ${projetos.length === 1 ? 'prédio' : 'prédios'} · ${Object.keys(ag).length} ${Object.keys(ag).length === 1 ? 'agente' : 'agentes'}`;
  if ($('sb-recursos-lbl')) $('sb-recursos-lbl').textContent = `Recursos · ${configServidor.porta || 4760}`;
  renderizarChecklist();
  atualizarPopoversAbertos();
}

function renderizarChecklist() {
  const p = projetoAtivo();
  const temAgentesMd = Boolean(p && (p.instrucoesDetectadas || []).some(i => (i.arquivo === 'AGENTS.md' || i.arquivo === 'CLAUDE.md') && i.existe));
  const temProjeto = projetos.length >= 1;
  const jaEntregou = Boolean((estatisticas.tarefasConcluidas || 0) > 0);

  const itens = [
    { ok: Boolean(iaConectada), tit: msgConfig('Conectar uma IA', 'Connect AI'), desc: msgConfig('Use uma conta, chave de API ou modelo local.', 'Use an account, API key or local model.'), pane: 'pane-motores', acao: msgConfig('Agentes', 'Agents') },
    { ok: temProjeto, tit: msgConfig('Criar um projeto', 'Create a project'), desc: msgConfig('Escolha a pasta onde a equipe vai trabalhar.', 'Choose the folder where the team will work.'), pane: 'pane-workspaces', acao: msgConfig('Projetos', 'Projects') },
    { ok: Boolean(p?.gitInicializado), tit: msgConfig('Inicializar o Git', 'Initialize Git'), desc: msgConfig('Registre as alterações para recuperar versões anteriores.', 'Track changes so you can restore earlier versions.'), pane: 'pane-git', acao: 'Git' },
    { ok: temAgentesMd, tit: msgConfig('Definir instruções para a equipe', 'Set team instructions'), desc: msgConfig('Descreva as regras do projeto em AGENTS.md ou CLAUDE.md.', 'Describe project rules in AGENTS.md or CLAUDE.md.'), pane: 'pane-skills', acao: 'Skills' },
    { ok: jaEntregou, tit: msgConfig('Concluir a primeira tarefa', 'Finish your first task'), desc: usaTerminal
      ? msgConfig('Peça ao Diretor que delegue uma tarefa pelo terminal.', 'Ask the Director to delegate a task in the terminal.')
      : msgConfig('Envie um pedido à equipe e acompanhe a entrega.', 'Send a request to the team and follow its progress.'),
      pane: null, acao: usaTerminal ? 'Terminal' : msgConfig('Equipe', 'Team') }
  ];

  const concluidos = itens.filter(i => i.ok).length;
  const pct = Math.round((concluidos / itens.length) * 100);
  if ($('chk-ring-slot')) $('chk-ring-slot').innerHTML = anelProgressoSVG(concluidos, itens.length, 15);
  if ($('chk-count-lbl')) $('chk-count-lbl').textContent = `${concluidos}/${itens.length}`;
  const inicioNav = $('chk-nav-wrap');
  if (inicioNav) {
    inicioNav.hidden = inicioOculto || (ocultarInicioConcluido && concluidos === itens.length);
    inicioNav.style.display = inicioNav.hidden ? 'none' : '';
    if (inicioNav.hidden && $('pane-checklist')?.classList.contains('ativa')) ativarPaneConfig('pane-geral');
  }

  const hero = $('inicio-hero'), grid = $('inicio-grid');
  if (!hero || !grid) return;
  hero.innerHTML = `
    <span>${msgConfig(`${concluidos} de ${itens.length} concluídos`, `${concluidos} of ${itens.length} complete`)}</span>
    <div class="inicio-bar"><i style="width:${pct}%"></i></div>
  `;
  grid.innerHTML = '';
  itens.forEach((it, idx) => {
    const card = document.createElement('div');
    card.className = 'inicio-card';
    const status = it.ok ? msgConfig('Concluído', 'Complete') : msgConfig('Pendente', 'Pending');
    const irParaPasso = () => {
      if (!it.pane) {
        alternarSuperficie('campus');
        if (p) focarCompositorChat();
        else adicionarProjeto();
      } else {
        ativarPaneConfig(it.pane);
      }
    };
    card.innerHTML = `
      <span class="inicio-card-ico" role="img" aria-label="${status}">${it.ok ? icone('check', 14) : idx + 1}</span>
      <div class="cfg-row-info">
        <div class="cfg-row-title">${esc(it.tit)}</div>
        <div class="cfg-row-desc">${esc(it.desc)}</div>
      </div>
      <button class="cfg-btn" type="button" data-ini-act>${esc(it.acao)} ${icone('chevronRight', 12)}</button>
    `;
    card.querySelector('[data-ini-act]').onclick = irParaPasso;
    grid.append(card);
  });
}

const autoOcultarInicio = $('chk-auto-ocultar');
if (autoOcultarInicio) {
  autoOcultarInicio.checked = ocultarInicioConcluido;
  autoOcultarInicio.addEventListener('change', () => {
    ocultarInicioConcluido = autoOcultarInicio.checked;
    localStorage.setItem('ayllu:inicio-auto-ocultar', ocultarInicioConcluido ? '1' : '0');
    renderizarChecklist();
  });
}

$('btn-ocultar-inicio')?.addEventListener('click', () => {
  inicioOculto = true;
  localStorage.setItem('ayllu:inicio-oculto', '1');
  renderizarChecklist();
  document.querySelector('.cfg-nav-item[data-pane="pane-geral"]')?.focus();
});

function renderizarTudoConfig() {
  if (!rascunho) return;
  preencherCamposFixos();
  renderizarLotesCidadeSettings();
  renderizarChecklist();
  renderizarClisDetectadas();
  renderizarAgentesPrefsUI();
  renderizarConfigAgentes();
  renderizarRegrasRoteamento();
  renderizarBibliotecaSkills();
  renderizarSkillsDetectadas();
  renderizarIntegracoesProvedores();
  renderizarMcps();
  renderizarSegurancaPadroes();
  renderizarArtefatosPills();
  renderizarGitStatus();
  renderizarComandosRapidosConfig();
  renderizarAtalhos($('inp-filtro-atalhos')?.value || '');
  renderizarInfoBancoLocal();
  atualizarPermissaoNotifUI();
}

function preencherCamposFixos() {
  const o = rascunho.orquestracao, s = rascunho.simulacao;
  const am = rascunho.ambiente, cf = rascunho.confirmacoes, fl = rascunho.fluxos;

  $('amb-aba-inicial').value = am.abaInicial || 'campus';
  $('amb-autosave').checked = am.autoSalvarConfig !== false;
  $('amb-editor').value = am.editorPadrao || 'vscode';
  $('amb-limpeza').value = am.limpezaAutoMin ?? 0;
  $('amb-extrapath').value = am.extraPathCli || '/opt/homebrew/bin:/usr/local/bin';

  $('conf-parar').checked = cf.pararExecucaoAtiva !== false;
  $('conf-descartar').checked = cf.descartarPromptEditado !== false;
  $('conf-limpar').checked = cf.limparEstadoProjeto !== false;
  $('conf-excluir').checked = cf.excluirAgenteOuConta !== false;

  $('sim-plaquetas').checked = s.mostrarPlaquetas !== false;
  $('sim-baloes').checked = s.mostrarBaloes !== false;
  $('sim-carros').checked = s.mostrarCarros !== false;
  $('sim-vel').value = s.velocidadeBonecos ?? 1;
  $('sim-vol').value = s.volumeSom ?? 50;

  const sg = rascunho.seguranca || {};
  if ($('seg-bloquear-destr')) $('seg-bloquear-destr').checked = sg.bloquearDestrutivos !== false;
  if ($('seg-aprovar-term')) $('seg-aprovar-term').checked = Boolean(sg.aprovarComandosTerminal);

  $('ws-escrita').checked = rascunho.permitirEscritaApi !== false;
  $('ws-git').checked = Boolean(rascunho.checkpointGit);
  $('ws-prefixo').value = rascunho.prefixoCommit || 'ayllu: ';

  $('orq-prompter').checked = o.usarPrompter !== false;
  $('orq-revisao').checked = Boolean(o.revisaoPadrao);
  $('orq-qa').checked = o.usarQA !== false;
  $('orq-fallback').checked = o.fallbackEntreSalas !== false;
  $('orq-ctxarqs').checked = o.incluirArquivosContexto !== false;
  $('orq-ctxkb').value = o.limiteContextoKb ?? 24;
  $('orq-bfestado').checked = o.incluirEstadoBriefing !== false;
  $('orq-bfgit').checked = o.incluirGitBriefing !== false;
  $('orq-commits').value = o.commitsBriefing ?? 5;
  $('orq-modo-regex').checked = Boolean(o.modoRegex);
  $('orq-timeout').value = o.timeoutExecucaoSeg ?? 180;
  $('orq-chamadas-dia').value = Number(o.chamadasDia || 0);
  $('orq-tokens-dia').value = Number(o.tokensDia || 0);
  $('orq-teto-padrao').value = Number(o.tetoTokensPadrao || 0);
  $('orq-cooldown-padrao').value = Number(o.cooldownMinPadrao ?? 5);
  $('orq-auto-429').checked = o.descansoAutoRateLimit !== false;
  sincronizarUiRitmoGlobal();

  $('flx-agentesmd').checked = fl.injetarAgentesMd !== false;
  $('flx-skillssetor').checked = fl.injetarSkillsSetor !== false;
  $('flx-artefatos').checked = fl.salvarArtefatosHistorico !== false;
  $('flx-verif').checked = Boolean(fl.verificacaoPosEntrega);
  $('flx-cmdpos').value = fl.comandoPosEntrega || 'npm test';

  const nt = rascunho.notificacoes || {}, ap = rascunho.aparencia || {};
  $('ntf-ativas').checked = nt.ativadas !== false;
  $('ntf-concluir').checked = nt.tarefaConcluida !== false;
  $('ntf-aprovacao').checked = nt.precisaAprovacao !== false;
  $('ntf-bastao').checked = nt.passagemBastao !== false;
  $('ntf-som').value = nt.som || 'triunfo';

  $('apr-fonte-log').value = ap.tamanhoFonteLog ?? 12;
  $('apr-sb-uso').checked = ap.mostrarUsoBarra !== false;
  $('apr-sb-clis').checked = ap.mostrarClisBarra !== false;
  $('apr-sb-recursos').checked = ap.mostrarRecursosBarra !== false;


  renderizarAgentesPrefsUI();
  camposFixosHidratados = true;
}

function coletarCamposFixosNoRascunho() {
  if (!rascunho || !camposFixosHidratados) return;
  const o = rascunho.orquestracao, s = rascunho.simulacao;
  const am = rascunho.ambiente, cf = rascunho.confirmacoes, fl = rascunho.fluxos;
  const nt = (rascunho.notificacoes ||= {}), ap = (rascunho.aparencia ||= {});

  am.abaInicial = $('amb-aba-inicial').value;
  am.autoSalvarConfig = $('amb-autosave').checked;
  am.editorPadrao = $('amb-editor').value;
  am.limpezaAutoMin = Number($('amb-limpeza').value) || 0;
  am.extraPathCli = $('amb-extrapath').value.trim() || '/opt/homebrew/bin:/usr/local/bin';

  cf.pararExecucaoAtiva = $('conf-parar').checked;
  cf.descartarPromptEditado = $('conf-descartar').checked;
  cf.limparEstadoProjeto = $('conf-limpar').checked;
  cf.excluirAgenteOuConta = $('conf-excluir').checked;

  s.mostrarPlaquetas = $('sim-plaquetas').checked;
  s.mostrarBaloes = $('sim-baloes').checked;
  s.mostrarCarros = $('sim-carros').checked;
  s.velocidadeBonecos = Number($('sim-vel').value) || 1;
  s.volumeSom = Number($('sim-vol').value);

  const sg = (rascunho.seguranca ||= {});
  if ($('seg-bloquear-destr')) sg.bloquearDestrutivos = $('seg-bloquear-destr').checked;
  if ($('seg-aprovar-term')) sg.aprovarComandosTerminal = $('seg-aprovar-term').checked;

  rascunho.permitirEscritaApi = $('ws-escrita').checked;
  rascunho.checkpointGit = $('ws-git').checked;
  rascunho.prefixoCommit = $('ws-prefixo').value || 'ayllu: ';

  o.usarPrompter = $('orq-prompter').checked;
  o.revisaoPadrao = $('orq-revisao').checked;
  o.usarQA = $('orq-qa').checked;
  o.fallbackEntreSalas = $('orq-fallback').checked;
  o.incluirArquivosContexto = $('orq-ctxarqs').checked;
  o.limiteContextoKb = Number($('orq-ctxkb').value) || 24;
  o.incluirEstadoBriefing = $('orq-bfestado').checked;
  o.incluirGitBriefing = $('orq-bfgit').checked;
  o.commitsBriefing = Number($('orq-commits').value) || 5;
  o.modoRegex = $('orq-modo-regex').checked;
  o.timeoutExecucaoSeg = Number($('orq-timeout').value) || 180;
  for (const [id, chave] of [['orq-chamadas-dia','chamadasDia'],['orq-tokens-dia','tokensDia']]) {
    const valor = $(id).valueAsNumber;
    if (Number.isSafeInteger(valor) && valor >= 0) o[chave] = valor;
    else $(id).value = o[chave] || 0;
  }
  o.tetoTokensPadrao = Math.max(0, Number($('orq-teto-padrao')?.value) || 0);
  o.cooldownMinPadrao = Math.max(1, Number($('orq-cooldown-padrao')?.value) || 5);
  o.descansoAutoRateLimit = $('orq-auto-429')?.checked !== false;

  fl.injetarAgentesMd = $('flx-agentesmd').checked;
  fl.injetarSkillsSetor = $('flx-skillssetor').checked;
  fl.salvarArtefatosHistorico = $('flx-artefatos').checked;
  fl.verificacaoPosEntrega = $('flx-verif').checked;
  fl.comandoPosEntrega = $('flx-cmdpos').value.trim() || 'npm test';

  nt.ativadas = $('ntf-ativas').checked;
  nt.tarefaConcluida = $('ntf-concluir').checked;
  nt.precisaAprovacao = $('ntf-aprovacao').checked;
  nt.passagemBastao = $('ntf-bastao').checked;
  nt.som = $('ntf-som').value || 'triunfo';

  ap.tamanhoFonteLog = Math.min(18, Math.max(10, Number($('apr-fonte-log').value) || 12));
  ap.mostrarUsoBarra = $('apr-sb-uso').checked;
  ap.mostrarClisBarra = $('apr-sb-clis').checked;
  ap.mostrarRecursosBarra = $('apr-sb-recursos').checked;
}

[
  'amb-aba-inicial', 'amb-autosave', 'amb-editor', 'amb-limpeza', 'amb-extrapath',
  'conf-parar', 'conf-descartar', 'conf-limpar', 'conf-excluir',
  'sim-plaquetas', 'sim-baloes', 'sim-carros', 'sim-vel', 'sim-vol',
  'ws-escrita', 'ws-git', 'ws-prefixo',
  'orq-prompter', 'orq-revisao', 'orq-qa', 'orq-fallback', 'orq-ctxarqs', 'orq-ctxkb', 'orq-bfestado', 'orq-bfgit', 'orq-commits', 'orq-timeout', 'orq-chamadas-dia', 'orq-tokens-dia', 'orq-teto-padrao', 'orq-cooldown-padrao', 'orq-auto-429',
  'seg-bloquear-destr', 'seg-aprovar-term',
  'flx-agentesmd', 'flx-skillssetor', 'flx-artefatos', 'flx-verif', 'flx-cmdpos',
  'ntf-ativas', 'ntf-concluir', 'ntf-aprovacao', 'ntf-bastao', 'ntf-som',
  'apr-fonte-log', 'apr-sb-uso', 'apr-sb-clis', 'apr-sb-recursos'
].forEach(id => { $(id)?.addEventListener('change', () => { marcarAlteracaoConfig(); aplicarAparenciaGlobal(); }); });

function formatarTetoTokens(v) {
  const n = Number(v || 0);
  if (n <= 0) return 'Ilimitado';
  if (n >= 1000 && n % 1000 === 0) return `${n / 1000}k tok`;
  return `${n.toLocaleString('pt-BR')} tok`;
}

function sincronizarUiRitmoGlobal() {
  const teto = Math.max(0, Number($('orq-teto-padrao')?.value) || 0);
  const cool = Math.max(1, Number($('orq-cooldown-padrao')?.value) || 5);
  const ilim = teto === 0;
  $('orq-teto-presets')?.querySelectorAll('[data-gteto]').forEach(b => b.classList.toggle('ativo', Number(b.dataset.gteto) === teto));
  $('orq-cooldown-presets')?.querySelectorAll('[data-gcool]').forEach(b => b.classList.toggle('ativo', Number(b.dataset.gcool) === cool));
  $('orq-cooldown-wrap')?.classList.toggle('ag-field-dimmed', ilim);
  $('orq-cooldown-presets')?.classList.toggle('ag-field-dimmed', ilim);
  if ($('orq-cooldown-desc')) {
    $('orq-cooldown-desc').textContent = ilim
      ? msgConfig('Defina um limite de tokens para programar uma pausa.', 'Set a token limit to schedule a pause.')
      : msgConfig(`Pausa de ${cool} min após atingir o limite de tokens.`, `Wait ${cool} min after reaching the token limit.`);
  }
}

$('orq-teto-padrao')?.addEventListener('input', sincronizarUiRitmoGlobal);
$('orq-cooldown-padrao')?.addEventListener('input', sincronizarUiRitmoGlobal);
$('orq-teto-presets')?.addEventListener('click', e => {
  const b = e.target.closest('[data-gteto]');
  if (!b) return;
  $('orq-teto-padrao').value = b.dataset.gteto;
  sincronizarUiRitmoGlobal();
  marcarAlteracaoConfig();
  renderizarConfigAgentes();
});
$('orq-cooldown-presets')?.addEventListener('click', e => {
  const b = e.target.closest('[data-gcool]');
  if (!b) return;
  $('orq-cooldown-padrao').value = b.dataset.gcool;
  sincronizarUiRitmoGlobal();
  marcarAlteracaoConfig();
  renderizarConfigAgentes();
});

let cliDispExpandidaId = '';
let cliMenuAbertoId = '';

function obterPerfilAgente(id) {
  return agentProfiles[id] || {
    id, nome: id, bin: id, promptFlag: ['-p'],
    permissionFlags: { ask: [], approve_for_me: [], full_access: [], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: [],
    authMethods: []
  };
}

function obterPrefAgenteCli(item) {
  const ac = (rascunho?.agentesConfig || configServidor?.agentesConfig || {});
  const prefs = (ac.preferencias ||= {});
  const cur = prefs[item.id] || {};
  return {
    modo: cur.modo || (ac.abrirComo === 'terminal' ? 'cli' : 'chat'),
    comando: cur.comando || item.comando,
    modelo: cur.modelo || '',
    effort: cur.effort || '',
    authMethod: cur.authMethod || 'cli',
    extraArgs: Array.isArray(cur.extraArgs) ? [...cur.extraArgs] : [],
    permissoes: cur.permissoes || 'herdar',
    env: cur.env && typeof cur.env === 'object' ? { ...cur.env } : {}
  };
}

function calcularComandoPreviewAgente(item, pref) {
  const profile = obterPerfilAgente(item.id);
  const ac = (rascunho?.agentesConfig || configServidor?.agentesConfig || {});
  const permGlobal = ac.permissoesPadrao || 'ask';
  const permEfetiva = (pref.permissoes && pref.permissoes !== 'herdar') ? pref.permissoes : permGlobal;
  const permFlags = [...(profile.permissionFlags?.[permEfetiva] || [])];
  const modelFlags = (profile.supportsModel && profile.modelFlag && pref.modelo) ? [profile.modelFlag, pref.modelo] : [];
  const effortFlags = (profile.supportsEffort && profile.effortFlag && pref.effort) ? [profile.effortFlag, pref.effort] : [];
  const extraArgs = Array.isArray(pref.extraArgs) ? [...pref.extraArgs] : [];
  const managedFlags = [...permFlags, ...modelFlags, ...effortFlags];
  const allPreviewArgs = [...managedFlags, ...extraArgs];
  const permEnv = profile.permissionEnv?.[permEfetiva] || {};
  const envEfetivo = { ...permEnv, ...(pref.env || {}) };
  const cmdDisplay = pref.comando || item.comando || profile.bin;
  const previewLine = allPreviewArgs.length
    ? `${cmdDisplay} ${allPreviewArgs.join(' ')}`
    : (Object.keys(permEnv).length ? `${Object.entries(permEnv).map(([k, v]) => `${k}=${v}`).join(' ')} ${cmdDisplay}` : cmdDisplay);
  return { profile, permGlobal, permEfetiva, permFlags, modelFlags, effortFlags, managedFlags, extraArgs, allPreviewArgs, permEnv, envEfetivo, previewLine };
}

function salvarPrefAgenteCli(item, patch) {
  if (!rascunho) inicializarRascunhoConfig();
  if (!rascunho) return;
  const ac = (rascunho.agentesConfig ||= { abrirComo: 'chat', permissoesPadrao: 'ask', hooksStatus: true, confiarPastaAuto: true, gerarTitulosAuto: true, cronometroCachePrompt: false, agentePadrao: '', preferencias: {} });
  const prefs = (ac.preferencias ||= {});
  const base = obterPrefAgenteCli(item);
  prefs[item.id] = { ...base, ...patch };
  const calc = calcularComandoPreviewAgente(item, prefs[item.id]);
  const contaVinc = rascunho.contas.find(c =>
    (item.id === 'ollama' && c.adapter === 'ollama') ||
    (c.adapter === 'cli' && (c.cliId === item.id || c.comando === item.comando || c.comando === base.comando))
  );
  if (contaVinc && contaVinc.adapter === 'cli') {
    contaVinc.comando = prefs[item.id].comando || item.comando;
    contaVinc.args = [...calc.allPreviewArgs, ...(calc.profile.promptFlag || ['-p'])];
    contaVinc.modelo = prefs[item.id].modelo || `${contaVinc.comando}-cli`;
  }
  marcarAlteracaoConfig();
}

const ICO_PERM = {
  hand: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.2v6M5.8 3.2v5M10.2 3.4v4.8M12.3 5.2v3.6a4.2 4.2 0 0 1-4.2 4.2H7a3.5 3.5 0 0 1-3-1.7L2.6 8.6a1 1 0 0 1 1.6-1.1l1.6 1.2"/></svg>',
  shieldAlert: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="#f59e0b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2 3 4v4c0 3.2 2.2 5.4 5 6.2 2.8-.8 5-3 5-6.2V4L8 2Z"/><path d="M8 5.6v2.8M8 10.6h.01"/></svg>',
  term: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 5 6.5 8l-3 3M8 11h4.5"/></svg>',
  check: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5 6.5 11.5 12.5 4.8"/></svg>'
};

function rotuloHtmlPerm(modo) {
  if (modo === 'full_access') return `<span class="perm-amber">${ICO_PERM.shieldAlert} Acesso total</span>`;
  if (modo === 'approve_for_me') return `<span style="display:inline-flex;align-items:center;gap:5px">${ICO_PERM.check} Aprovar por mim</span>`;
  if (modo === 'agent_own') return `<span style="display:inline-flex;align-items:center;gap:5px">${ICO_PERM.term} Configurações próprias</span>`;
  return `<span style="display:inline-flex;align-items:center;gap:5px">${ICO_PERM.hand} Pedir aprovação</span>`;
}

function montarDropdownPermissoes({ id, valor, incluirHerdar, permGlobal, onSelect }) {
  const wrap = document.createElement('div');
  wrap.className = 'perm-dd-wrap';
  const aberto = permDdAbertoId === id;

  const btnHtml = (incluirHerdar && valor === 'herdar')
    ? `<span>Igual a todos os agentes ·</span> ${rotuloHtmlPerm(permGlobal)} ${icone('chevronDown', 12)}`
    : `${rotuloHtmlPerm(valor === 'herdar' ? permGlobal : valor)} ${icone('chevronDown', 12)}`;

  let menuHtml = '';
  if (aberto) {
    if (incluirHerdar) {
      menuHtml = `
        <div class="perm-dd-menu" role="menu">
          <button type="button" class="perm-dd-item ${valor === 'herdar' ? 'sel' : ''}" data-p-val="herdar">
            <span>Igual a todos os agentes ·</span> ${rotuloHtmlPerm(permGlobal)}
            ${valor === 'herdar' ? '<i class="perm-dd-dot"></i>' : ''}
          </button>
          <div class="perm-dd-sep"></div>
          <button type="button" class="perm-dd-item ${valor === 'ask' ? 'sel' : ''}" data-p-val="ask">
            ${ICO_PERM.hand} <span>Pedir aprovação</span>
            ${valor === 'ask' ? '<i class="perm-dd-dot"></i>' : ''}
          </button>
          <button type="button" class="perm-dd-item ${valor === 'full_access' ? 'sel' : ''}" data-p-val="full_access">
            <span class="perm-amber">${ICO_PERM.shieldAlert} Acesso total</span>
            ${valor === 'full_access' ? '<i class="perm-dd-dot"></i>' : ''}
          </button>
          <div class="perm-dd-sep"></div>
          <button type="button" class="perm-dd-item ${valor === 'agent_own' ? 'sel' : ''}" data-p-val="agent_own">
            ${ICO_PERM.term} <span>Usar as configurações próprias de cada agente</span>
            ${valor === 'agent_own' ? '<i class="perm-dd-dot"></i>' : ''}
          </button>
        </div>
      `;
    } else {
      menuHtml = `
        <div class="perm-dd-menu" role="menu">
          <button type="button" class="perm-dd-item ${valor === 'ask' ? 'sel' : ''}" data-p-val="ask">
            ${ICO_PERM.hand} <span>Pedir aprovação</span>
            ${valor === 'ask' ? '<i class="perm-dd-dot"></i>' : ''}
          </button>
          <button type="button" class="perm-dd-item ${valor === 'approve_for_me' ? 'sel' : ''}" data-p-val="approve_for_me">
            ${ICO_PERM.check} <span>Aprovar por mim</span>
            ${valor === 'approve_for_me' ? '<i class="perm-dd-dot"></i>' : ''}
          </button>
          <button type="button" class="perm-dd-item ${valor === 'full_access' ? 'sel' : ''}" data-p-val="full_access">
            <span class="perm-amber">${ICO_PERM.shieldAlert} Acesso total</span>
            ${valor === 'full_access' ? '<i class="perm-dd-dot"></i>' : ''}
          </button>
          <div class="perm-dd-sep"></div>
          <button type="button" class="perm-dd-item ${valor === 'agent_own' ? 'sel' : ''}" data-p-val="agent_own">
            ${ICO_PERM.term} <span>Usar as configurações próprias de cada agente</span>
            ${valor === 'agent_own' ? '<i class="perm-dd-dot"></i>' : ''}
          </button>
        </div>
      `;
    }
  }

  wrap.innerHTML = `<button type="button" class="perm-dd-btn" data-p-trig>${btnHtml}</button>${menuHtml}`;
  wrap.querySelector('[data-p-trig]').onclick = e => {
    e.stopPropagation();
    cliMenuAbertoId = '';
    permDdAbertoId = aberto ? '' : id;
    renderizarAgentesPrefsUI();
    renderizarClisDetectadas();
  };
  wrap.querySelectorAll('[data-p-val]').forEach(btn => {
    btn.onclick = e => {
      e.stopPropagation();
      permDdAbertoId = '';
      onSelect(btn.dataset.pVal);
    };
  });
  return wrap;
}

function renderizarAgentesPrefsUI() {
  const ac = rascunho?.agentesConfig || configServidor?.agentesConfig || { abrirComo: 'chat', permissoesPadrao: 'ask' };
  const slot = $('ag-perm-padrao-dd');
  if (slot) {
    slot.innerHTML = '';
    slot.append(montarDropdownPermissoes({
      id: 'global',
      valor: ac.permissoesPadrao || 'ask',
      incluirHerdar: false,
      permGlobal: ac.permissoesPadrao || 'ask',
      onSelect: val => {
        if (!rascunho) inicializarRascunhoConfig();
        if (!rascunho) return;
        (rascunho.agentesConfig ||= {}).permissoesPadrao = val;
        renderizarAgentesPrefsUI();
        renderizarClisDetectadas();
        marcarAlteracaoConfig();
      }
    }));
  }
}

$('inp-filtro-clis')?.addEventListener('input', () => renderizarClisDetectadas());

function alternarCliComoConta(item, ativar, { onboarding = false } = {}) {
  if (!item || item.categoria !== 'agente-cli') return;
  const pref = obterPrefAgenteCli(item);
  if (onboarding) pref.comando = item.comando;
  const calc = calcularComandoPreviewAgente(item, pref);
  const novaLista = obterContasOficiais().map(({ tokensUsados, tokensEstimados, chaveDefinida, pronta, ...c }) => structuredClone(c));
  const idx = novaLista.findIndex(c => contaCorrespondeCli(c, item, pref.comando));
  let agentePadrao = '';

  if (ativar) {
    if (idx >= 0 && !onboarding) return;
    const idNovo = novaLista[idx]?.id || [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find(l => !novaLista.some(c => c.id === l)) || ('X' + novaLista.length);
    const cor = CORES_CONTAS_IA[novaLista.length % CORES_CONTAS_IA.length];
    if (item.id === 'ollama') {
      novaLista.push({
        id: idNovo, cliId: 'ollama', nome: 'Ollama Local', subtitulo: 'Ollama · OLLAMA (qwen2.5-coder:7b)', cor,
        adapter: 'ollama', modelo: pref.modelo || 'qwen2.5-coder:7b', chaveEnv: '', url: 'http://localhost:11434',
        comando: '', args: [], temperatura: 0.3, maxTokens: 8192, orcamentoTokens: 0
      });
    } else {
      novaLista.splice(idx < 0 ? novaLista.length : idx, idx < 0 ? 0 : 1, {
        id: idNovo, cliId: item.id, nome: item.nome, subtitulo: `${item.nome} · CLI (${pref.comando})`, cor,
        adapter: 'cli', modelo: pref.modelo || `${pref.comando}-cli`, chaveEnv: '', url: '',
        comando: pref.comando, args: [...calc.allPreviewArgs, ...(calc.profile.promptFlag || ['-p'])], temperatura: 0.3, maxTokens: 8192, orcamentoTokens: 0
      });
    }
    const padraoAtual = rascunho?.agentesConfig?.agentePadrao || configServidor?.agentesConfig?.agentePadrao || '';
    if (!padraoAtual) agentePadrao = item.id;
  } else if (idx >= 0) {
    return desconectarIA(novaLista[idx].id);
  } else {
    return;
  }

  return persistirContasIaImediato(novaLista, agentePadrao, onboarding);
}

function iniciarInstalacaoCli(item) {
  cliDispExpandidaId = item.id;
  cliMenuAbertoId = '';
  permDdAbertoId = '';
  instalacaoCliEstado[item.id] = enviar({ t: 'instalarAgenteCli', id: item.id })
    ? { estado: 'instalando', detalhe: `Instalando ${item.nome}…` }
    : { estado: 'erro', detalhe: 'Sem conexão com o Ayllu. Instalação não iniciada.' };
  renderizarClisDetectadas();
}

function renderizarClisDetectadas() {
  const grpIa = $('cli-ia-group'), grpSys = $('cli-sys-group');
  if (!grpIa || !grpSys) return;
  grpIa.innerHTML = '';
  grpSys.innerHTML = '';

  const termo = ($('inp-filtro-clis')?.value || '').trim().toLowerCase();
  const clisIa = clisDetectadas.filter(c => c.categoria === 'agente-cli' && (!termo || c.nome.toLowerCase().includes(termo) || c.comando.toLowerCase().includes(termo)));
  const clisSys = clisDetectadas.filter(c => c.categoria !== 'agente-cli');
  const instaladas = clisIa.filter(c => c.instalado);
  const disponiveis = clisIa.filter(c => !c.instalado);
  const contasLista = obterContasOficiais();
  const apis = contasLista.filter(c => c.adapter !== 'cli' && c.adapter !== 'demo');
  $('sec-contas-api').hidden = !apis.length;
  $('contas-api').innerHTML = apis.map(c => `
    <div class="cfg-row">
      ${aiIcon(c, 22)}
      <div class="cfg-row-info">
        <div class="cfg-row-title">${esc(c.nome)}</div>
        <div class="cfg-row-desc mono">${esc(c.modelo || c.adapter)}</div>
      </div>
      <button type="button" class="cfg-btn ghost-danger" data-desconectar-api="${esc(c.id)}">${msgConfig('Desconectar', 'Disconnect')}</button>
    </div>`).join('');
  const padraoId = (rascunho?.agentesConfig?.agentePadrao || configServidor?.agentesConfig?.agentePadrao || '') || instaladas[0]?.id || '';

  // =========================================================================
  // LAYOUT A: AGENTE EM "INSTALADO" (ENXUTO E FIEL À REFERÊNCIA)
  // =========================================================================
  const montarLinhaInstalado = (item) => {
    const pref = obterPrefAgenteCli(item);
    const calc = calcularComandoPreviewAgente(item, pref);
    const { profile, permGlobal, managedFlags, extraArgs, permEnv, envEfetivo, previewLine } = calc;

    const contaVinc = contasLista.find(c => contaCorrespondeCli(c, item, pref.comando));
    const ehPadrao = padraoId === item.id;
    const aberto = cliDispExpandidaId === item.id;
    const menuAb = cliMenuAbertoId === item.id;
    const envInline = Object.entries(envEfetivo).map(([k, v]) => `${k}=${v}`).join(' ');
    const modelosLista = profile.models || [];
    const ehModeloCustom = Boolean(pref.modelo && !modelosLista.includes(pref.modelo));

    const chipsHtml = [
      ...managedFlags.map((fl, fi) => `<span class="ag-flag-chip managed mono">${esc(fl)}<button type="button" data-rem-managed="${fi}" title="Remover">${icone('close', 10)}</button></span>`),
      ...extraArgs.map((fl, fi) => `<span class="ag-flag-chip mono">${esc(fl)}<button type="button" data-rem-extra="${fi}" title="Remover">${icone('close', 10)}</button></span>`)
    ].join('');

    const r = document.createElement('div');
    r.className = 'cfg-row stack';
    r.style.gap = '6px';
    r.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;flex-wrap:wrap">
        <div class="cfg-row-info" style="display:flex;align-items:center;gap:11px;cursor:pointer;min-width:200px;flex:1" data-cli-exp>
          ${aiIcon(item, 22)}
          <div style="min-width:0">
            <div class="cfg-row-title">
              <span>${esc(item.nome)}</span>
              ${ehPadrao ? `<span class="st-tag">${msgConfig('Padrão', 'Default')}</span>` : ''}
            </div>
            <div class="cfg-row-desc mono" ${aberto ? '' : 'hidden'} data-cli-preview="${esc(item.id)}" style="font-size:11px">${esc(previewLine)}</div>
          </div>
        </div>
        <div class="cfg-row-ctrl" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <label class="pill-switch">
            <input type="checkbox" aria-label="${msgConfig('Conectar', 'Connect')} ${esc(item.nome)}" data-cli-switch ${contaVinc ? 'checked' : ''}><i></i>
          </label>
          <div class="ag-cli-menu-wrap">
            <button class="cfg-btn" type="button" data-cli-menu-btn style="padding:3px 7px;font-size:12px" aria-label="Opções">…</button>
            ${menuAb ? `
            <div class="ag-cli-menu">
              <button type="button" data-menu-docs>Documentação <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="margin-left:auto"><path d="M5 11 11 5M6 5h5v5"/></svg></button>
              <button type="button" data-menu-padrao>Definir como padrão</button>
            </div>` : ''}
          </div>
          <button class="cfg-btn" type="button" data-cli-exp-btn style="padding:4px 7px" aria-expanded="${aberto}" aria-label="${msgConfig('Detalhes de', 'Details for')} ${esc(item.nome)}">${icone(aberto ? 'chevronDown' : 'chevronRight', 13)}</button>
        </div>
      </div>
      ${aberto ? `
      <div class="ag-cli-expand">
        <div class="ag-exp-row">
          <div class="ag-exp-lbl">
            <span>Runtime de chat</span>
            <small>Usa a sua própria cópia</small>
          </div>
        </div>

        <div class="ag-exp-row">
          <div class="ag-exp-lbl"><span>Comando</span></div>
          <div class="ag-exp-ctrl">
            <input class="cfg-input mono-in" data-exp-cmd value="${esc(pref.comando)}" style="width:220px">
          </div>
        </div>

        ${profile.supportsModel ? `
        <div class="ag-exp-row">
          <div class="ag-exp-lbl">${aiIcon(item, 15, pref.modelo)} <span>Modelo</span></div>
          <div class="ag-exp-ctrl">
            <select class="cfg-select mono-in" data-exp-modelo style="min-width:210px">
              <option value="" ${!pref.modelo ? 'selected' : ''}>Padrão do agente</option>
              ${modelosLista.map(m => `<option value="${esc(m)}" ${pref.modelo === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
              <option value="__custom__" ${ehModeloCustom ? 'selected' : ''}>Personalizado…</option>
            </select>
            ${ehModeloCustom ? `<input class="cfg-input mono-in" data-exp-modelo-custom value="${esc(pref.modelo)}" placeholder="nome-do-modelo" style="width:160px">` : ''}
          </div>
        </div>` : ''}

        ${profile.supportsEffort ? `
        <div class="ag-exp-row">
          <div class="ag-exp-lbl"><span>Reasoning effort</span></div>
          <div class="ag-exp-ctrl">
            <select class="cfg-select" data-exp-effort style="min-width:170px">
              <option value="" ${!pref.effort ? 'selected' : ''}>Padrão</option>
              <option value="low" ${pref.effort === 'low' ? 'selected' : ''}>Baixo</option>
              <option value="medium" ${pref.effort === 'medium' ? 'selected' : ''}>Médio</option>
              <option value="high" ${pref.effort === 'high' ? 'selected' : ''}>Alto</option>
              <option value="max" ${pref.effort === 'max' ? 'selected' : ''}>Máximo</option>
            </select>
          </div>
        </div>` : ''}

        <div class="ag-exp-row">
          <div class="ag-exp-lbl"><span>Permissões</span></div>
          <div class="ag-exp-ctrl" data-perm-slot></div>
        </div>

        <div class="ag-exp-row stack">
          <div class="ag-exp-lbl"><span>Argumentos</span></div>
          <div class="ag-flags-wrap" data-flags-box>
            ${chipsHtml}
            <input class="ag-flag-add mono" data-add-flag placeholder="+ Adicionar argumento (Enter)">
          </div>
        </div>

        <div class="ag-exp-row">
          <div class="ag-exp-lbl"><span>Ambiente</span></div>
          <div class="ag-exp-ctrl" style="flex:1;max-width:340px">
            <input class="cfg-input mono-in" data-exp-env value="${esc(envInline)}" placeholder="Nenhum ambiente padrão" style="width:100%">
          </div>
        </div>

        <div class="ag-exp-foot">Substitua o caminho ou nome do binário, e edite os argumentos de inicialização padrão ou o ambiente deste agente.</div>
      </div>` : ''}
    `;

    const toggleExp = () => { cliDispExpandidaId = aberto ? '' : item.id; cliMenuAbertoId = ''; permDdAbertoId = ''; renderizarClisDetectadas(); };
    r.querySelector('[data-cli-exp]')?.addEventListener('click', toggleExp);
    r.querySelector('[data-cli-exp-btn]')?.addEventListener('click', toggleExp);

    r.querySelector('[data-cli-switch]')?.addEventListener('change', e => alternarCliComoConta(item, e.target.checked));
    r.querySelector('[data-cli-menu-btn]')?.addEventListener('click', e => {
      e.stopPropagation();
      permDdAbertoId = '';
      cliMenuAbertoId = menuAb ? '' : item.id;
      renderizarClisDetectadas();
    });
    r.querySelector('[data-menu-docs]')?.addEventListener('click', e => {
      e.stopPropagation();
      cliMenuAbertoId = '';
      if (profile.docsUrl) window.open(profile.docsUrl, '_blank', 'noopener,noreferrer');
      renderizarClisDetectadas();
    });
    r.querySelector('[data-menu-padrao]')?.addEventListener('click', e => {
      e.stopPropagation();
      if (!rascunho) inicializarRascunhoConfig();
      if (rascunho) { (rascunho.agentesConfig ||= {}).agentePadrao = item.id; marcarAlteracaoConfig(); }
      cliMenuAbertoId = '';
      renderizarClisDetectadas();
    });

    if (aberto) {
      const pSlot = r.querySelector('[data-perm-slot]');
      if (pSlot) {
        pSlot.append(montarDropdownPermissoes({
          id: item.id,
          valor: pref.permissoes || 'herdar',
          incluirHerdar: true,
          permGlobal,
          onSelect: val => {
            salvarPrefAgenteCli(item, { permissoes: val });
            renderizarClisDetectadas();
          }
        }));
      }
      r.querySelector('[data-exp-cmd]')?.addEventListener('change', e => {
        salvarPrefAgenteCli(item, { comando: e.target.value.trim() || profile.bin });
        renderizarClisDetectadas();
      });
      r.querySelector('[data-exp-modelo]')?.addEventListener('change', e => {
        const v = e.target.value;
        salvarPrefAgenteCli(item, { modelo: v === '__custom__' ? 'modelo-customizado' : v });
        renderizarClisDetectadas();
      });
      r.querySelector('[data-exp-modelo-custom]')?.addEventListener('change', e => {
        salvarPrefAgenteCli(item, { modelo: e.target.value.trim() });
        renderizarClisDetectadas();
      });
      r.querySelector('[data-exp-effort]')?.addEventListener('change', e => {
        salvarPrefAgenteCli(item, { effort: e.target.value });
        renderizarClisDetectadas();
      });
      r.querySelectorAll('[data-rem-managed]').forEach(btn => {
        btn.onclick = () => {
          const idx = Number(btn.dataset.remManaged);
          if (idx < calc.permFlags.length) salvarPrefAgenteCli(item, { permissoes: 'agent_own' });
          else if (idx < calc.permFlags.length + calc.modelFlags.length) salvarPrefAgenteCli(item, { modelo: '' });
          else salvarPrefAgenteCli(item, { effort: '' });
          renderizarClisDetectadas();
        };
      });
      r.querySelectorAll('[data-rem-extra]').forEach(btn => {
        btn.onclick = () => {
          const novos = [...extraArgs];
          novos.splice(Number(btn.dataset.remExtra), 1);
          salvarPrefAgenteCli(item, { extraArgs: novos });
          renderizarClisDetectadas();
        };
      });
      r.querySelector('[data-add-flag]')?.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const val = e.target.value.trim();
        if (!val) return;
        salvarPrefAgenteCli(item, { extraArgs: [...extraArgs, ...val.split(/\s+/)] });
        renderizarClisDetectadas();
      });
      r.querySelector('[data-exp-env]')?.addEventListener('change', e => {
        const envObj = {};
        e.target.value.trim().split(/[\s,]+/).forEach(tok => {
          const idx = tok.indexOf('=');
          if (idx > 0) {
            const kk = tok.slice(0, idx).trim();
            const vv = tok.slice(idx + 1).trim();
            if (kk && permEnv[kk] !== vv) envObj[kk] = vv;
          }
        });
        salvarPrefAgenteCli(item, { env: envObj });
      });
    }
    return r;
  };

  // =========================================================================
  // LAYOUT B: AGENTE EM "DISPONÍVEL PARA INSTALAR" (SOMENTE 3 BLOCOS)
  // =========================================================================
  const montarLinhaDisponivel = (item) => {
    const pref = obterPrefAgenteCli(item);
    const calc = calcularComandoPreviewAgente(item, pref);
    const { profile, permGlobal, previewLine } = calc;
    const aberto = cliDispExpandidaId === item.id;
    const menuAb = cliMenuAbertoId === item.id;
    const stInst = instalacaoCliEstado[item.id] || { estado: 'idle', detalhe: '' };

    const tituloCli = item.id === 'grok' ? 'Grok CLI · Superagent · requer chave da xAI' : 'Instalação da CLI';
    let rtLeftHtml = `<span>${tituloCli}</span><small>${esc(item.installCmd || profile.installCmd || item.comando)}</small>`;
    let rtRightHtml = `<button class="cfg-btn-primary" type="button" data-inst-go style="padding:5px 12px;font-size:12px">Instalar</button>`;

    if (stInst.estado === 'instalando') {
      rtLeftHtml = `<span>${tituloCli}</span><small role="status" style="overflow-wrap:anywhere;display:inline-flex;align-items:center;gap:7px;color:#e4e4e7"><i class="spin-mini"></i> <span data-inst-progresso="${esc(item.id)}">${esc(stInst.detalhe || 'Instalando…')}</span></small>`;
      rtRightHtml = `<button class="cfg-btn" type="button" data-inst-cancel style="padding:5px 12px;font-size:12px">Cancelar</button>`;
    } else if (stInst.estado === 'cancelado' || stInst.estado === 'erro') {
      const msg = stInst.estado === 'cancelado' ? 'Cancelado' : (stInst.detalhe || 'Erro na instalação');
      rtLeftHtml = `<span>${tituloCli}</span><small role="status" style="overflow-wrap:anywhere;display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap"><span style="color:${stInst.estado === 'erro' ? '#f87171' : '#a1a1aa'}">${esc(msg)}</span><button type="button" class="ag-open-link" data-inst-retry style="color:#fafafa;text-decoration:underline;font-size:11.5px">Tentar novamente</button></small>`;
      rtRightHtml = '';
    }

    const r = document.createElement('div');
    r.className = 'cfg-row stack';
    r.style.gap = '6px';
    r.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;flex-wrap:wrap">
        <div class="cfg-row-info" style="display:flex;align-items:center;gap:11px;cursor:pointer;min-width:200px;flex:1" data-cli-exp>
          ${aiIcon(item, 22)}
          <div style="min-width:0">
            <div class="cfg-row-title"><span>${esc(item.nome)}</span></div>
            <div class="cfg-row-desc mono" ${aberto ? '' : 'hidden'} data-cli-preview="${esc(item.id)}" style="font-size:11px">${esc(previewLine)}</div>
          </div>
        </div>
        <div class="cfg-row-ctrl" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <label class="pill-switch"><input type="checkbox" disabled><i></i></label>
          <div class="ag-cli-menu-wrap">
            <button class="cfg-btn" type="button" data-cli-menu-btn style="padding:3px 7px;font-size:12px" aria-label="Opções">…</button>
            ${menuAb ? `
            <div class="ag-cli-menu">
              <button type="button" class="disabled" disabled>Definir como padrão</button>
              <button type="button" data-menu-instalar>Instalar</button>
            </div>` : ''}
          </div>
          <button class="cfg-btn" type="button" data-cli-exp-btn style="padding:4px 7px" aria-expanded="${aberto}" aria-label="${msgConfig('Detalhes de', 'Details for')} ${esc(item.nome)}">${icone(aberto ? 'chevronDown' : 'chevronRight', 13)}</button>
        </div>
      </div>
      ${aberto ? `
      <div class="ag-cli-expand">
        <!-- 1. Runtime de chat (Instalar / Cancelar / Tentar novamente) -->
        <div class="ag-exp-row">
          <div class="ag-exp-lbl">${rtLeftHtml}</div>
          <div class="ag-exp-ctrl">
            ${profile.docsUrl ? '<button type="button" class="ag-open-link" data-inst-doc>Guia</button>' : ''}
            ${rtRightHtml}
          </div>
        </div>

        <!-- 2. Permissões -->
        <div class="ag-exp-row">
          <div class="ag-exp-lbl"><span>Permissões</span></div>
          <div class="ag-exp-ctrl" data-perm-slot></div>
        </div>

        <!-- 3. Comando -->
        <div class="ag-exp-row stack">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
            <div class="ag-exp-lbl"><span>Comando</span></div>
            <input class="cfg-input mono-in" data-exp-cmd value="${esc(pref.comando)}" style="width:220px">
          </div>
          <small style="font-size:11px;color:var(--cfg-muted)">Se a CLI do ${esc(item.nome)} estiver instalada fora do PATH, informe o caminho completo do executável neste host.</small>
        </div>
      </div>` : ''}
    `;

    const toggleExp = () => { cliDispExpandidaId = aberto ? '' : item.id; cliMenuAbertoId = ''; permDdAbertoId = ''; renderizarClisDetectadas(); };
    r.querySelector('[data-cli-exp]')?.addEventListener('click', toggleExp);
    r.querySelector('[data-cli-exp-btn]')?.addEventListener('click', toggleExp);

    r.querySelector('[data-cli-menu-btn]')?.addEventListener('click', e => {
      e.stopPropagation();
      permDdAbertoId = '';
      cliMenuAbertoId = menuAb ? '' : item.id;
      renderizarClisDetectadas();
    });
    r.querySelector('[data-menu-instalar]')?.addEventListener('click', e => {
      e.stopPropagation();
      iniciarInstalacaoCli(item);
    });

    if (aberto) {
      r.querySelector('[data-inst-doc]')?.addEventListener('click', () => window.open(profile.docsUrl, '_blank', 'noopener,noreferrer'));
      r.querySelector('[data-inst-go]')?.addEventListener('click', () => iniciarInstalacaoCli(item));
      r.querySelector('[data-inst-retry]')?.addEventListener('click', () => iniciarInstalacaoCli(item));
      r.querySelector('[data-inst-cancel]')?.addEventListener('click', () => {
        enviar({ t: 'cancelarInstalacaoCli', id: item.id });
      });
      const pSlot = r.querySelector('[data-perm-slot]');
      if (pSlot) {
        pSlot.append(montarDropdownPermissoes({
          id: item.id,
          valor: pref.permissoes || 'herdar',
          incluirHerdar: true,
          permGlobal,
          onSelect: val => {
            salvarPrefAgenteCli(item, { permissoes: val });
            renderizarClisDetectadas();
          }
        }));
      }
      r.querySelector('[data-exp-cmd]')?.addEventListener('change', e => {
        salvarPrefAgenteCli(item, { comando: e.target.value.trim() || profile.bin });
        enviar({ t: 'escanearClis' });
      });
    }
    return r;
  };

  const boxInst = document.createElement('div');
  boxInst.className = 'cfg-group';
  if (instaladas.length) {
    instaladas.forEach(item => boxInst.append(montarLinhaInstalado(item)));
  } else if (!disponiveis.length || !termo) {
    const aviso = document.createElement('p');
    aviso.className = 'cfg-row-desc';
    aviso.textContent = termo
      ? msgConfig('Nenhuma ferramenta encontrada.', 'No matching tools.')
      : msgConfig('Nenhuma CLI instalada.', 'No CLIs installed.');
    boxInst.append(aviso);
  }
  grpIa.append(boxInst);

  const catalogo = $('cli-disponiveis');
  catalogo.hidden = !disponiveis.length;
  $('cli-disponiveis-total').textContent = `(${disponiveis.length})`;
  $('cli-disp-group').replaceChildren(...disponiveis.map(montarLinhaDisponivel));
  if (termo || !instaladas.length) catalogo.open = true;

  for (const item of clisSys) {
    const r = document.createElement('div');
    r.className = 'cfg-row';
    r.innerHTML = `
      <div class="cfg-row-info">
        <div class="cfg-row-title">
          <span>${esc(item.nome)}</span>
          <code class="mono" style="font-size:11px;color:var(--cfg-muted)">${esc(item.comando)}</code>
        </div>
        <div class="cfg-row-desc mono" style="font-size:11px">${esc(item.instalado ? `${item.caminho}${item.versao ? ' · ' + item.versao : ''}` : msgConfig('Não encontrada', 'Not found'))}</div>
      </div>
      <div class="cfg-row-ctrl">
        <span class="st-tag">${item.instalado ? msgConfig('Disponível', 'Available') : msgConfig('Ausente', 'Missing')}</span>
      </div>
    `;
    grpSys.append(r);
  }
}

document.addEventListener('click', () => {
  if (cliMenuAbertoId || permDdAbertoId) {
    cliMenuAbertoId = '';
    permDdAbertoId = '';
    renderizarAgentesPrefsUI();
    renderizarClisDetectadas();
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && (cliMenuAbertoId || permDdAbertoId)) {
    cliMenuAbertoId = '';
    permDdAbertoId = '';
    renderizarAgentesPrefsUI();
    renderizarClisDetectadas();
  }
});

$('btn-rescan-clis').onclick = () => enviar({ t: 'escanearClis' });
$('btn-cidade-term')?.addEventListener('click', () => alternarGavetaTerminal());

const CORES_CONTAS_IA = ['#06b6d4', '#3b82f6', '#a855f7', '#f59e0b', '#10b981', '#ec4899', '#eab308', '#ef4444'];

const PRESETS_API_MODAL = {
  openai: { adapter: 'openai', nome: 'OpenAI', modelo: 'gpt-4o-mini', env: 'OPENAI_API_KEY', url: 'https://api.openai.com/v1', exigeChave: true },
  anthropic: { adapter: 'anthropic', nome: 'Anthropic Claude', modelo: 'claude-sonnet-4-20250514', env: 'ANTHROPIC_API_KEY', url: 'https://api.anthropic.com/v1', exigeChave: true },
  gemini: { adapter: 'gemini', nome: 'Google Gemini', modelo: 'gemini-2.5-flash', env: 'GEMINI_API_KEY', url: 'https://generativelanguage.googleapis.com/v1beta', exigeChave: true },
  openrouter: { adapter: 'openai', nome: 'OpenRouter / API Compatível', modelo: 'openai/gpt-4o-mini', env: 'OPENROUTER_API_KEY', url: 'https://openrouter.ai/api/v1', exigeChave: true },
  ollama: { adapter: 'ollama', nome: 'Ollama Local', modelo: 'qwen2.5-coder:7b', env: '', url: 'http://localhost:11434', exigeChave: false }
};

function alternarAbaModalConectarIA(aba) {
  $('con-ia-tabs')?.querySelectorAll('[data-con-tab]').forEach(b => b.classList.toggle('ativo', b.dataset.conTab === aba));
  if ($('con-ia-pane-cli')) $('con-ia-pane-cli').style.display = aba === 'cli' ? 'flex' : 'none';
  if ($('con-ia-pane-api')) $('con-ia-pane-api').style.display = aba === 'api' ? 'flex' : 'none';
  if ($('btn-con-api-confirmar')) $('btn-con-api-confirmar').style.display = aba === 'api' ? 'inline-flex' : 'none';
}

function renderizarModalConectarIaClis() {
  const paneCli = $('con-ia-pane-cli');
  if (!paneCli) return;
  const instaladas = (clisDetectadas || []).filter(c => c.categoria === 'agente-cli' && c.instalado);
  const contasLista = obterContasOficiais();
  if (!instaladas.length) {
    paneCli.innerHTML = '<div class="cfg-group"><div class="cfg-row"><div class="cfg-row-desc">Nenhuma CLI de código foi detectada no PATH. Use a aba <b>Chave de API</b> ou instale uma CLI do catálogo.</div></div></div>';
    return;
  }
  const rowsHtml = instaladas.map(item => {
    const pref = obterPrefAgenteCli(item);
    const ativa = contasLista.some(c => contaCorrespondeCli(c, item, pref.comando));
    return `
      <div class="cfg-row">
        <div class="cfg-row-info">
          <div class="cfg-row-title">${aiIcon(item, 18)}<span>${esc(item.nome)}</span> <code class="mono" style="font-size:11px;color:var(--cfg-muted)">${esc(item.comando)}</code></div>
          <div class="cfg-row-desc mono" style="font-size:11px">${esc(item.caminho)}${item.versao ? ' · ' + esc(item.versao) : ''}</div>
        </div>
        <div class="cfg-row-ctrl" style="display:flex;align-items:center;gap:6px">
          ${ativa
            ? `<span class="st-tag ok">Conectado</span><button class="cfg-btn ghost-danger" type="button" data-action="desconectar-modal-cli" data-cli-id="${esc(item.id)}" style="padding:4px 9px;font-size:11px">Desconectar</button>`
            : `<button class="cfg-btn-primary" type="button" data-action="conectar-modal-cli" data-cli-id="${esc(item.id)}" style="padding:4px 11px;font-size:11.5px">Conectar</button>`}
        </div>
      </div>
    `;
  }).join('');
  paneCli.innerHTML = `<div class="cfg-group">${rowsHtml}</div>`;
}

$('con-ia-pane-cli')?.addEventListener('click', e => {
  const btnCon = e.target.closest('[data-action="conectar-modal-cli"]');
  if (btnCon) {
    const item = (clisDetectadas || []).find(x => x.categoria === 'agente-cli' && x.instalado && x.id === btnCon.dataset.cliId);
    if (item) {
      alternarCliComoConta(item, true);
      if ($('modal-conectar-ia')) $('modal-conectar-ia').style.display = 'none';
    }
    return;
  }
  const btnDesc = e.target.closest('[data-action="desconectar-modal-cli"]');
  if (btnDesc) {
    const item = (clisDetectadas || []).find(x => x.categoria === 'agente-cli' && x.id === btnDesc.dataset.cliId);
    if (item) alternarCliComoConta(item, false);
  }
});

function atualizarMarcasApi() {
  const provedor = $('con-api-provedor').value;
  const modelo = $('con-api-modelo').value.trim();
  $('con-api-marca').innerHTML = provedor ? aiIcon(provedor) : '';
  $('con-modelo-marca').innerHTML = provedor ? aiIcon({ modelo, adapter: provedor }) : '';
}
$('con-api-modelo').addEventListener('input', atualizarMarcasApi);

function abrirModalConectarIA(abaInicial = 'cli') {
  renderizarModalConectarIaClis();
  if ($('con-api-provedor')) $('con-api-provedor').value = '';
  if ($('con-api-nome')) $('con-api-nome').value = '';
  if ($('con-api-modelo')) $('con-api-modelo').value = '';
  if ($('con-api-key')) $('con-api-key').value = '';
  if ($('con-api-env')) $('con-api-env').value = '';
  if ($('con-api-url')) $('con-api-url').value = '';
  if ($('con-api-erro')) $('con-api-erro').textContent = '';
  atualizarMarcasApi();
  alternarAbaModalConectarIA(abaInicial);
  if ($('modal-conectar-ia')) $('modal-conectar-ia').style.display = 'grid';
}

$('con-ia-tabs')?.addEventListener('click', e => {
  const b = e.target.closest('[data-con-tab]');
  if (b) alternarAbaModalConectarIA(b.dataset.conTab);
});

$('con-api-provedor')?.addEventListener('change', e => {
  // A chave digitada só pode acompanhar o provedor para o qual foi informada.
  $('con-api-key').value = '';
  const pr = PRESETS_API_MODAL[e.target.value];
  if ($('con-api-erro')) $('con-api-erro').textContent = '';
  if (!pr) return atualizarMarcasApi();
  if ($('con-api-nome')) $('con-api-nome').value = pr.nome;
  if ($('con-api-modelo')) $('con-api-modelo').value = pr.modelo;
  atualizarMarcasApi();
  if ($('con-api-env')) $('con-api-env').value = pr.env;
  if ($('con-api-url')) $('con-api-url').value = pr.url;
  if ($('con-api-key-wrap')) $('con-api-key-wrap').style.display = pr.exigeChave ? '' : 'none';
  if ($('con-api-env-wrap')) $('con-api-env-wrap').style.display = pr.exigeChave ? '' : 'none';
});

$('btn-con-api-confirmar')?.addEventListener('click', () => {
  const provKey = $('con-api-provedor')?.value || '';
  const pr = PRESETS_API_MODAL[provKey];
  if (!pr) {
    if ($('con-api-erro')) $('con-api-erro').textContent = 'Selecione um provedor antes de continuar.';
    return;
  }
  const novaLista = obterContasOficiais().map(({ tokensUsados, tokensEstimados, chaveDefinida, pronta, ...c }) => structuredClone(c));
  const idNovo = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find(l => !novaLista.some(c => c.id === l)) || ('X' + novaLista.length);
  const cor = CORES_CONTAS_IA[novaLista.length % CORES_CONTAS_IA.length];
  const nome = $('con-api-nome')?.value.trim() || pr.nome;
  const modelo = $('con-api-modelo')?.value.trim() || pr.modelo;
  const apiKey = pr.exigeChave ? $('con-api-key').value.trim() : '';
  const chaveEnv = $('con-api-env')?.value.trim() || pr.env;
  const url = $('con-api-url')?.value.trim() || pr.url;
  novaLista.push({
    id: idNovo,
    nome,
    subtitulo: `${nome} · ${pr.adapter.toUpperCase()} (${modelo})`,
    cor,
    adapter: pr.adapter,
    modelo,
    chaveEnv,
    apiKey,
    temApiKeyLocal: Boolean(apiKey),
    url,
    comando: '',
    args: [],
    temperatura: 0.3,
    maxTokens: 8192,
    orcamentoTokens: 0
  });
  if ($('modal-conectar-ia')) $('modal-conectar-ia').style.display = 'none';
  persistirContasIaImediato(novaLista);
});

$('btn-nova-conta').onclick = () => abrirModalConectarIA('cli');

const PALETAS_PIXEL = {
  pele: ['#f6d2b8', '#f1c29b', '#e0ac82', '#c6865c', '#9c623e', '#6f4228'],
  cabelo: ['#181516', '#2c221e', '#5c3824', '#8c4a27', '#b4532a', '#d49b38', '#cbd5e1'],
  camisa: ['#2563eb', '#0284c7', '#059669', '#0f766e', '#7c3aed', '#db2777', '#e11d48', '#d97724', '#334155']
};
const MODELOS_SUGERIDOS = [
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'claude-sonnet-4-5',
  'claude-opus-4-5',
  'gpt-5-codex',
  'qwen2.5-coder:7b',
  'deepseek-r1:14b'
];
const ORDEM_SETORES = ['presidencia', 'prompt', 'core', 'frontend', 'qa', 'dados', 'entrega', 'devops'];
const ROTULO_PAPEL = {
  'lider': msgConfig('Líder de orquestração', 'Orchestration lead'),
  'engenheiro-de-prompt': 'Eng. de Prompt',
  'codador': 'Desenvolvedor',
  'revisor': 'Qualidade / QA'
};

function renderizarSidebarAgentes() {
  const roster = $('cfg-ag-roster'), filtro = $('ag-conta-filtro');
  if (!roster || !rascunho) return;
  const selProj = $('ag-sel-projeto');
  if (selProj) {
    selProj.innerHTML = '';
    for (const p of projetos) {
      const op = document.createElement('option');
      op.value = p.id;
      const total = p.id === projetoAtivoId ? rascunho.agentes.length : (p.agentes || []).length;
      op.textContent = `${p.nome} (${total} ${total === 1 ? msgConfig('agente', 'agent') : msgConfig('agentes', 'agents')})`;
      if (p.id === projetoAtivoId) op.selected = true;
      selProj.append(op);
    }
  }
  filtro.replaceChildren(new Option(msgConfig('Todas as contas', 'All accounts'), ''),
    ...rascunho.contas.map(c => new Option(c.nome, c.id)));
  if (!rascunho.contas.some(c => c.id === agFiltroConta)) agFiltroConta = '';
  filtro.value = agFiltroConta;
  filtro.onchange = () => { agFiltroConta = filtro.value; renderizarSidebarAgentes(); };

  const q = agFiltroTexto.toLowerCase().trim();
  const mapaSalas = Object.fromEntries(salasAtivas().map(s => [s.id, s.nome]));
  const mapaContas = Object.fromEntries(rascunho.contas.map(c => [c.id, c]));

  const filtrados = rascunho.agentes
    .map((a, idx) => ({ a, idx, salaId: a.papel === 'lider' ? 'presidencia' : (a.sala || 'core') }))
    .filter(({ a, salaId }) => {
      if (agFiltroConta && a.conta !== agFiltroConta) return false;
      if (!q) return true;
      const sNome = mapaSalas[salaId] || salaId;
      const pNome = a.especializacao || ROTULO_PAPEL[a.papel] || a.papel;
      return `${a.nome} ${pNome} ${ROTULO_PAPEL[a.papel] || ''} ${sNome} conta ${a.conta}`.toLowerCase().includes(q);
    });

  roster.innerHTML = '';
  if (!filtrados.length) {
    roster.innerHTML = `<div style="padding:20px 12px;text-align:center;font-size:12px;color:var(--cfg-muted)">Nenhum integrante corresponde ao filtro.</div>`;
    return;
  }

  const grupos = new Map();
  for (const item of filtrados) {
    if (!grupos.has(item.salaId)) grupos.set(item.salaId, []);
    grupos.get(item.salaId).push(item);
  }

  const chavesOrd = [...grupos.keys()].sort((a, b) => {
    const ia = ORDEM_SETORES.indexOf(a), ib = ORDEM_SETORES.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  for (const salaId of chavesOrd) {
    const itens = grupos.get(salaId);
    const grp = document.createElement('div');
    grp.className = 'ag-grp';
    const nomeSala = salaId === 'presidencia' ? msgConfig('Orquestração', 'Orchestration') : (mapaSalas[salaId] || salaId);
    grp.innerHTML = `<div class="ag-grp-head"><span>${esc(nomeSala)}</span><span>${itens.length}</span></div>`;

    for (const { a, idx } of itens) {
      const cObj = mapaContas[a.conta];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ag-item-btn' + (idx === agEditIdx ? ' ativo' : '');
      b.dataset.agIdx = String(idx);
      b.setAttribute('aria-current', String(idx === agEditIdx));
      b.innerHTML = `
        <img class="ag-item-av" src="${gerarRetratoDataURL(a.id, a.visual)}" alt="">
        <div class="ag-item-info">
          <div class="ag-item-nome">${esc(a.nome)}</div>
          <div class="ag-item-sub">
            <span>${esc(a.especializacao || ROTULO_PAPEL[a.papel] || a.papel)}</span>
            <span class="ag-conta-pill">${aiIcon(cObj, 13, a.modelo)}${esc(cObj?.nome || (a.conta ? 'Conta ' + a.conta : 'IA automática ou a escolher'))}</span>
          </div>
        </div>
      `;
      b.onclick = () => {
        agEditIdx = idx;
        $('ag-split-sidebar').classList.add('recolhida-mob');
        $('btn-ag-mobile-list').setAttribute('aria-expanded', 'false');
        $('cfg-ag-editor').scrollTop = 0;
        renderizarConfigAgentes();
      };
      grp.append(b);
    }
    roster.append(grp);
  }
}

function trocarProjetoEmEdicao(novoProjId) {
  if (!novoProjId || novoProjId === projetoAtivoId) return;
  if (autoSaveTimer) enviarRascunhoConfig();
  if (configAlterada || configSalvando) {
    $('ag-sel-projeto').value = projetoAtivoId;
    atualizarIndicadorSave(msgConfig('Salve as alterações antes de trocar de projeto.', 'Save your changes before switching projects.'), 'pendente', true);
    return;
  }
  projetoAtivoId = novoProjId;
  agEditIdx = 0;
  agFiltroTexto = '';
  agFiltroConta = '';
  if ($('ag-busca-input')) $('ag-busca-input').value = '';
  sincronizarSeletorProjetosTopbar();
  sincronizarContextoProjetoUI();
  inicializarRascunhoConfig();
  renderizarTudoConfig();
}

$('ag-sel-projeto')?.addEventListener('change', e => trocarProjetoEmEdicao(e.target.value));

$('ag-busca-input')?.addEventListener('input', e => {
  agFiltroTexto = e.target.value;
  renderizarSidebarAgentes();
});
$('btn-ag-mobile-list')?.addEventListener('click', () => {
  const collapsed = $('ag-split-sidebar').classList.toggle('recolhida-mob');
  $('btn-ag-mobile-list').setAttribute('aria-expanded', String(!collapsed));
});

function renderizarConfigAgentes() {
  if (!rascunho) return;
  if (agEditIdx >= rascunho.agentes.length) agEditIdx = Math.max(0, rascunho.agentes.length - 1);
  renderizarSidebarAgentes();

  const editor = $('cfg-ag-editor');
  const a = rascunho.agentes[agEditIdx];
  if (!editor) return;
  const mesmoAgente = editor.dataset.agente === a?.id;
  const abertos = new Set(mesmoAgente ? [...editor.querySelectorAll('details[open]')].map(el => el.id) : []);
  editor.dataset.agente = a?.id || '';
  if (!mesmoAgente) editor.scrollTop = 0;
  $('ag-mob-atual-lbl').textContent = a?.nome || '';
  if (!projetos.length) {
    editor.innerHTML = `<div style="padding:48px 24px;text-align:center;color:var(--cfg-muted)">Abra uma pasta na aba <b>Projetos</b> para configurar a equipe.</div>`;
    return;
  }
  if (!a) {
    editor.innerHTML = `<div style="padding:48px 24px;text-align:center;color:var(--cfg-muted)">Nenhum agente neste projeto ainda. Clique em <b>+ Novo agente</b> para montar sua equipe.</div>`;
    return;
  }

  const ehLider = a.papel === 'lider';
  const podeExcluir = !ehLider;
  const salasTrab = salasAtivas().filter(s => s.tipo === 'trabalho');
  if (ehLider) a.sala = 'presidencia';
  else if (a.sala === 'presidencia' || !salasTrab.some(s => s.id === a.sala)) a.sala = salasTrab[0]?.id || 'core';

  const contaAtual = rascunho.contas.find(c => c.id === a.conta) || (rascunho.contas.length === 1 ? rascunho.contas[0] : undefined);


  const opcoesContas = rascunho.contas.length
    ? '<option value="">Escolher ao iniciar · automática se houver só uma IA</option>' +
      rascunho.contas.map(c => `<option value="${esc(c.id)}" ${a.conta === c.id ? 'selected' : ''}>${esc(c.id)} — ${esc(c.nome)} (${esc((c.adapter || 'cli').toUpperCase())})</option>`).join('')
    : '<option value="">Nenhuma IA conectada</option>';
  const opcoesSalas = ehLider
    ? `<option value="presidencia" selected>${msgConfig("Orquestração", "Orchestration")}</option>`
    : salasTrab.map(s => `<option value="${esc(s.id)}" ${a.sala === s.id ? 'selected' : ''}>${esc(s.nome)}</option>`).join('');

  const modVal = (a.modelo || '').trim();
  const ehModCustom = Boolean(modVal && !MODELOS_SUGERIDOS.includes(modVal));
  const opcoesModelos = [
    `<option value="" ${!modVal ? 'selected' : ''}>Herdar da conta (${esc(contaAtual?.modelo || 'padrão')})</option>`,
    ...MODELOS_SUGERIDOS.map(m => `<option value="${esc(m)}" ${modVal === m ? 'selected' : ''}>${esc(m)}</option>`),
    `<option value="__custom__" ${ehModCustom ? 'selected' : ''}>Personalizado…</option>`
  ].join('');

  const promptTxt = a.promptSistema || '';
  const estTok = Math.ceil(promptTxt.length / 4);
  const avatarUrl = gerarRetratoDataURL(a.id, a.visual);

  const renderSwatches = (campo, label, paleta, atual) => {
    const cur = (atual || paleta[0]).toLowerCase();
    const btns = paleta.map(hex =>
      `<button type="button" class="ag-swatch ${cur === hex.toLowerCase() ? 'ativo' : ''}" data-sw-campo="${campo}" data-sw-cor="${hex}" style="background:${hex}" title="${hex}"></button>`
    ).join('');
    return `
      <div class="ag-swatch-group">
        <label>${label}</label>
        <div class="ag-swatch-strip">
          ${btns}
          <label class="ag-swatch-custom" title="Escolher cor personalizada">
            ${icone('plus', 13)}
            <input type="color" data-vk="${campo}" value="${esc(atual || paleta[0])}">
          </label>
        </div>
      </div>
    `;
  };

  editor.innerHTML = `
    <!-- Cabeçalho Sticky do Agente -->
    <div class="ag-ws-header">
      <div class="ag-ws-id">
        <img class="ag-ws-av" id="prev-av-img" src="${avatarUrl}" alt="Retrato de ${esc(a.nome)}">
        <div style="min-width:0">
          <div class="ag-ws-name-row">
            <h2 id="ag-ws-nome-h2">${esc(a.nome)}</h2>
          </div>
          <p class="ag-ws-sub">${ehLider ? msgConfig("Líder da equipe", "Team lead") : esc(ROTULO_PAPEL[a.papel] || a.papel)}</p>
        </div>
      </div>
      <div class="ag-ws-actions">
        <span class="ag-save-pill ${esc(ultimoStatusSave.cls)} ${ultimoStatusSave.visivel ? 'visivel' : ''}" id="ag-save-pill">${esc(ultimoStatusSave.txt)}</span>
        <button class="cfg-btn" id="btn-dup-ag" type="button" title="${msgConfig('Duplicar agente neste projeto', 'Duplicate agent in this project')}">${icone('copy', 13)} Duplicar</button>
        <button class="cfg-btn ghost-danger" id="btn-rem-ag" type="button" ${podeExcluir ? '' : 'disabled'} title="${podeExcluir ? msgConfig('Remover agente do projeto', 'Remove agent from project') : msgConfig('O líder é obrigatório para a equipe', 'The team requires a lead')}">${icone('trash', 13)} Excluir</button>
      </div>
    </div>

    <div class="ag-ws-body">
      <!-- Bloco A: Perfil -->
      <section class="ag-card">
        <div class="ag-card-head">
          <h4>${icone('users', 14)} Perfil</h4>
          <small>${msgConfig('Especialização, função e setor no projeto', 'Project specialization, role, and team')}</small>
        </div>
        <div class="ag-grid-2">
          <div class="cfg-field">
            <label for="ag-campo-nome">Nome</label>
            <input class="cfg-input" id="ag-campo-nome" data-ak="nome" value="${esc(a.nome)}">
          </div>
          <div class="cfg-field">
            <label for="ag-campo-especializacao">Especialização</label>
            <input class="cfg-input" list="dl-especializacoes" id="ag-campo-especializacao" data-ak="especializacao" placeholder="${esc(ROTULO_PAPEL[a.papel] || a.papel)}" value="${esc(a.especializacao || '')}">
            <datalist id="dl-especializacoes">
              <option value="Arquiteto de Software"></option>
              <option value="Engenheiro Frontend / UI"></option>
              <option value="Engenheiro Backend / API"></option>
              <option value="Especialista em Banco de Dados"></option>
              <option value="Caçador de Bugs & QA"></option>
              <option value="Auditor de Segurança"></option>
              <option value="DevOps & Infraestrutura"></option>
              <option value="Engenheiro de Prompt"></option>
              <option value="Product Manager"></option>
              <option value="Tech Writer & Docs"></option>
              <option value="Especialista em Performance"></option>
            </datalist>
          </div>
        </div>
        <div class="ag-grid-2">
          <div class="cfg-field">
            <label for="ag-campo-papel">Papel</label>
            <select class="cfg-select" id="ag-campo-papel" data-ak="papel" ${ehLider ? 'disabled' : ''}>
              ${ehLider ? `<option value="lider" selected>${msgConfig('Líder de orquestração', 'Orchestration lead')}</option>` : ''}
              <option value="engenheiro-de-prompt" ${a.papel === 'engenheiro-de-prompt' ? 'selected' : ''}>Engenheiro de Prompt</option>
              <option value="codador" ${a.papel === 'codador' ? 'selected' : ''}>Desenvolvedor (Codador)</option>
              <option value="revisor" ${a.papel === 'revisor' ? 'selected' : ''}>Qualidade & Verificação (QA)</option>
            </select>
          </div>
          <div class="cfg-field">
            <label for="ag-campo-sala">${msgConfig('Setor no projeto', 'Project team')}</label>
            <select class="cfg-select" id="ag-campo-sala" data-ak="sala" ${ehLider ? 'disabled' : ''}>${opcoesSalas}</select>
          </div>
        </div>
      </section>

      <!-- Bloco B: Conta e modelo -->
      <section class="ag-card">
        <div class="ag-card-head">
          <h4>${icone('zap', 14)} Conta e modelo</h4>
          <small>Provedor vinculado, modelo e proteção de cota</small>
        </div>
        <div class="ag-grid-2">
          <div class="cfg-field">
            <label for="ag-campo-conta" style="display:flex;align-items:center;gap:6px">
              ${aiIcon(contaAtual, 15)}
              <span>Conta vinculada</span>
            </label>
            <select class="cfg-select" id="ag-campo-conta" data-ak="conta">${opcoesContas}</select>
          </div>
          <div class="cfg-field">
            <label for="ag-modelo-sel"><span id="ag-modelo-marca">${aiIcon(contaAtual, 15, modVal)}</span>Modelo específico</label>
            <select class="cfg-select mono-in" id="ag-modelo-sel">${opcoesModelos}</select>
            <input class="cfg-input mono-in" id="ag-modelo-custom" style="margin-top:6px;display:${ehModCustom ? 'block' : 'none'}" placeholder="Ex.: openrouter/anthropic/claude-3.7-sonnet" value="${esc(modVal)}">
          </div>
        </div>

        <details id="ag-limites" ${abertos.has('ag-limites') ? 'open' : ''}>
          <summary>${msgConfig('Cota e descanso', 'Quota and cooldown')} · ${a.modoLimite === 'personalizado' ? msgConfig('Personalizado', 'Custom') : msgConfig('Padrão', 'Default')}</summary>
        ${(() => {
          const modoLim = a.modoLimite === 'personalizado' ? 'personalizado' : 'herdar';
          const gTeto = Number(rascunho.orquestracao?.tetoTokensPadrao || 0);
          const gCool = Number(rascunho.orquestracao?.cooldownMinPadrao ?? 5);
          const gAuto = rascunho.orquestracao?.descansoAutoRateLimit !== false;
          const resumoHerdar = `Teto: ${formatarTetoTokens(gTeto)}${gTeto > 0 ? ` · Descanso: ${gCool} min` : ''} · ${gAuto ? 'Cooldown automático em rate limit (429)' : 'Sem cooldown automático em 429'}`;
          const limAg = Number(a.limite || 0);
          const coolAg = Math.max(1, Number(a.resetMin ?? 5));
          const autoAg = a.descansoAutoRateLimit !== false;

          if (modoLim !== 'personalizado') {
            return `
              <div class="ag-quota-box">
                <div class="ag-quota-head">
                  <span class="ag-quota-title">${icone('shield', 13)} Proteção de Cota & Descanso</span>
                  <div class="seg-ctrl" id="ag-seg-modo-lim">
                    <button type="button" class="seg-btn ativo" data-mlim="herdar">Herdar de Ritmo & Descanso</button>
                    <button type="button" class="seg-btn" data-mlim="personalizado">Personalizado</button>
                  </div>
                </div>
                <div class="ag-herdar-bar">
                  <span>${esc(resumoHerdar)}</span>
                  <button class="cfg-btn" id="btn-ag-personalizar-lim" type="button">Personalizar neste agente</button>
                </div>
              </div>
            `;
          }
          return `
            <div class="ag-quota-box">
              <div class="ag-quota-head">
                <span class="ag-quota-title">${icone('shield', 13)} Proteção de Cota & Descanso</span>
                <div class="seg-ctrl" id="ag-seg-modo-lim">
                  <button type="button" class="seg-btn" data-mlim="herdar">Herdar de Ritmo & Descanso</button>
                  <button type="button" class="seg-btn ativo" data-mlim="personalizado">Personalizado</button>
                </div>
              </div>
              <div class="ag-grid-2">
                <div class="cfg-field">
                  <label for="ag-limite-inp">Teto de energia (proteção por ciclo)</label>
                  <div class="ag-suffix-wrap">
                    <input type="number" class="cfg-input mono-in" min="0" step="5000" data-ak="limite" id="ag-limite-inp" value="${limAg}">
                    <span class="ag-suffix-tag">tok</span>
                  </div>
                  <div class="ag-helper">Teto de segurança para evitar loops infinitos ou gasto excessivo de tokens por ciclo. 0 = sem teto.</div>
                  <div class="ag-presets">
                    ${[0, 25000, 100000, 250000].map(v => `<button type="button" class="ag-preset-btn ${limAg === v ? 'ativo' : ''}" data-preset-lim="${v}">${v === 0 ? 'Ilimitado (0)' : (v / 1000) + 'k tok'}</button>`).join('')}
                  </div>
                </div>
                <div class="cfg-field">
                  <label for="ag-campo-resetMin">Tempo de descanso / Cooldown</label>
                  <div class="ag-suffix-wrap ${limAg === 0 ? 'ag-field-dimmed' : ''}">
                    <input type="number" class="cfg-input mono-in" min="1" max="1440" id="ag-campo-resetMin" data-ak="resetMin" value="${coolAg}" ${limAg === 0 ? 'disabled' : ''}>
                    <span class="ag-suffix-tag">min</span>
                  </div>
                  <div class="ag-helper">${limAg === 0 ? 'Sem pausa manual — descansa apenas em caso de rate limit da CLI.' : msgConfig('Intervalo antes de retomar a execução.', 'Wait time before resuming execution.')}</div>
                  ${limAg > 0 ? `<div class="ag-presets">${[1, 5, 15].map(m => `<button type="button" class="ag-preset-btn ${coolAg === m ? 'ativo' : ''}" data-preset-cool="${m}">${m} min</button>`).join('')}</div>` : ''}
                </div>
              </div>
              <div class="ag-rate-row">
                <div>
                  <div style="font-size:12.5px;font-weight:600;color:var(--cfg-tx)">Descanso automático em rate limit / cota (429)</div>
                  <div class="ag-helper" style="margin-top:2px">${msgConfig('Pausa o agente após atingir o limite da CLI ou da API.', 'Pauses the agent after reaching the CLI or API rate limit.')}</div>
                </div>
                <label class="pill-switch"><input type="checkbox" id="ag-auto-429" ${autoAg ? 'checked' : ''}><i></i></label>
              </div>
            </div>
          `;
        })()}
        </details>
      </section>

      <!-- Bloco C: System Prompt (Destaque Principal) -->
      <section class="ag-card">
        <div class="ag-card-head">
          <h4>${icone('book', 14)} System Prompt</h4>
          <div class="ag-prompt-meta">
            <span class="ag-prompt-count" id="ag-prompt-count">${promptTxt.length} caracteres · ~${estTok} tok</span>
            <button class="cfg-btn" id="btn-copiar-prompt" type="button">${icone('copy', 12)} Copiar</button>
            <button class="cfg-btn" id="btn-expandir-prompt" type="button">${icone('maximize', 12)} Expandir</button>
          </div>
        </div>
        <textarea class="ag-prompt-area" id="ag-prompt-textarea" data-ak="promptSistema" placeholder="Defina diretrizes técnicas, tom e responsabilidades deste agente…">${esc(promptTxt)}</textarea>
      </section>

      <!-- Bloco C2: Skills Acopladas ao Agente -->
      <section class="ag-card">
        <div class="ag-card-head">
          <h4>${icone('sparkles', 14)} Skills acopladas</h4>
          <button class="cfg-btn" id="btn-ag-gerenciar-skills" type="button">${icone('plus', 12)} Gerenciar skills</button>
        </div>
        <div class="skill-chips-wrap" id="ag-skills-acopladas"></div>
      </section>

      <details id="ag-aparencia" ${abertos.has('ag-aparencia') ? 'open' : ''}>
        <summary>${msgConfig('Aparência do agente', 'Agent appearance')}</summary>
        <div class="ag-pixel-studio">
          <div class="ag-pixel-preview-col">
            <div class="ag-pixel-stage">
              <img id="prev-av-stage" src="${avatarUrl}" alt="Prévia pixel art">
            </div>
            <button class="cfg-btn" id="btn-random-av" type="button" style="width:140px;justify-content:center">${icone('sparkles', 12)} Aleatorizar</button>
          </div>
          <div class="ag-pixel-ctrls">
            ${renderSwatches('pele', 'Pele', PALETAS_PIXEL.pele, a.visual?.pele)}
            ${renderSwatches('cabelo', 'Cabelo', PALETAS_PIXEL.cabelo, a.visual?.cabelo)}
            ${renderSwatches('camisa', 'Traje', PALETAS_PIXEL.camisa, a.visual?.camisa)}
            <div class="ag-grid-2">
              <div class="cfg-field">
                <label>Penteado</label>
                <select class="cfg-select" data-vk="estilo">
                  <option value="0" ${Number(a.visual?.estilo) === 0 ? 'selected' : ''}>Clássico</option>
                  <option value="1" ${Number(a.visual?.estilo) === 1 ? 'selected' : ''}>Curto</option>
                  <option value="2" ${Number(a.visual?.estilo) === 2 ? 'selected' : ''}>Longo</option>
                  <option value="3" ${Number(a.visual?.estilo) === 3 ? 'selected' : ''}>Topete</option>
                </select>
              </div>
              <div class="cfg-field">
                <label>Acessório</label>
                <select class="cfg-select" data-vk="acessorio">
                  <option value="nenhum" ${a.visual?.acessorio === 'nenhum' ? 'selected' : ''}>Sem acessório</option>
                  <option value="oculos" ${a.visual?.acessorio === 'oculos' ? 'selected' : ''}>Óculos</option>
                  <option value="headset" ${a.visual?.acessorio === 'headset' ? 'selected' : ''}>Headset</option>
                  <option value="gravata" ${a.visual?.acessorio === 'gravata' ? 'selected' : ''}>Gravata</option>
                  <option value="bigode" ${a.visual?.acessorio === 'bigode' ? 'selected' : ''}>Bigode</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      </details>
    </div>
  `;

  const atualizarPreviewAvatar = () => {
    const novaUrl = gerarRetratoDataURL(a.id, a.visual);
    if ($('prev-av-img')) $('prev-av-img').src = novaUrl;
    if ($('prev-av-stage')) $('prev-av-stage').src = novaUrl;
    const itemImg = document.querySelector(`.ag-item-btn[data-ag-idx="${agEditIdx}"] img`);
    if (itemImg) itemImg.src = novaUrl;
  };

  editor.querySelectorAll('[data-ak]').forEach(inp => {
    const k = inp.dataset.ak;
    if (k === 'promptSistema') {
      inp.oninput = () => {
        a.promptSistema = inp.value;
        if ($('ag-prompt-count')) $('ag-prompt-count').textContent = `${inp.value.length} caracteres · ~${Math.ceil(inp.value.length / 4)} tok`;
      };
      inp.onchange = () => marcarAlteracaoConfig();
      return;
    }
    if (k === 'nome') {
      inp.oninput = () => {
        a.nome = inp.value;
        $('ag-mob-atual-lbl').textContent = inp.value;
        if ($('ag-ws-nome-h2')) $('ag-ws-nome-h2').textContent = inp.value || 'Sem nome';
        const nmEl = document.querySelector(`.ag-item-btn[data-ag-idx="${agEditIdx}"] .ag-item-nome`);
        if (nmEl) nmEl.textContent = inp.value || 'Sem nome';
      };
      inp.onchange = () => { marcarAlteracaoConfig(); renderizarSidebarAgentes(); };
      return;
    }
    if (k === 'especializacao') {
      inp.oninput = () => { a.especializacao = inp.value; };
      inp.onchange = () => { marcarAlteracaoConfig(); renderizarSidebarAgentes(); };
      return;
    }
    inp.onchange = () => {
      a[k] = (k === 'limite' || k === 'resetMin') ? Number(inp.value) : inp.value;
      renderizarConfigAgentes();
      marcarAlteracaoConfig();
    };
  });

  // Renderizar Skills acopladas do agente (Globais + Específicas)
  const skBox = $('ag-skills-acopladas');
  if (skBox) {
    const todasSk = rascunho.skills || [];
    const globais = todasSk.filter(s => s.ativa && s.global);
    const idsGlob = new Set(globais.map(s => s.id));
    a.skills = Array.isArray(a.skills) ? a.skills : [];
    const esp = todasSk.filter(s => s.ativa && a.skills.includes(s.id) && !idsGlob.has(s.id));
    skBox.innerHTML = '';
    for (const s of globais) {
      const chip = document.createElement('span');
      chip.className = 'skill-chip global';
      chip.title = 'Skill Global ativa para todos os agentes';
      chip.innerHTML = `<i class="ag-chip-dot" style="background:#71717a"></i><span>${esc(s.titulo)}</span><span style="font-size:9.5px;color:var(--cfg-muted)">Global</span>`;
      skBox.append(chip);
    }
    for (const s of esp) {
      const chip = document.createElement('span');
      chip.className = 'skill-chip';
      chip.innerHTML = `<i class="ag-chip-dot" style="background:#71717a"></i><span>${esc(s.titulo)}</span><button type="button" title="Remover skill deste agente">${icone('close', 11)}</button>`;
      chip.querySelector('button').onclick = () => {
        a.skills = a.skills.filter(id => id !== s.id);
        renderizarConfigAgentes();
        marcarAlteracaoConfig();
      };
      skBox.append(chip);
    }
    if (!globais.length && !esp.length) {
      skBox.innerHTML = '<span style="font-size:12px;color:var(--cfg-muted)">Nenhuma skill acoplada. Clique em "+ Gerenciar skills" para adicionar.</span>';
    }
  }
  $('btn-ag-gerenciar-skills')?.addEventListener('click', () => abrirModalSkillsDoAgente(a));

  // Modelo Combobox + Custom
  const modSel = $('ag-modelo-sel'), modCus = $('ag-modelo-custom');
  if (modSel && modCus) {
    const mostrarMarca = () => {
      const modelo = modSel.value === '__custom__' ? modCus.value : modSel.value;
      $('ag-modelo-marca').innerHTML = aiIcon(contaAtual, 15, modelo);
    };
    modSel.addEventListener('change', mostrarMarca);
    modCus.addEventListener('input', mostrarMarca);
    modSel.onchange = () => {
      if (modSel.value === '__custom__') {
        modCus.style.display = 'block';
        modCus.focus();
      } else {
        modCus.style.display = 'none';
        a.modelo = modSel.value;
        marcarAlteracaoConfig();
      }
    };
    modCus.onchange = () => { a.modelo = modCus.value.trim(); marcarAlteracaoConfig(); };
  }

  // Presets de energia, cooldown, modo Herdar/Personalizado e toggle 429
  editor.querySelectorAll('[data-preset-lim]').forEach(b => {
    b.onclick = () => {
      a.limite = Number(b.dataset.presetLim);
      renderizarConfigAgentes();
      marcarAlteracaoConfig();
    };
  });
  editor.querySelectorAll('[data-preset-cool]').forEach(b => {
    b.onclick = () => {
      a.resetMin = Number(b.dataset.presetCool);
      renderizarConfigAgentes();
      marcarAlteracaoConfig();
    };
  });
  $('ag-seg-modo-lim')?.addEventListener('click', e => {
    const b = e.target.closest('[data-mlim]');
    if (!b) return;
    a.modoLimite = b.dataset.mlim;
    renderizarConfigAgentes();
    marcarAlteracaoConfig();
  });
  $('btn-ag-personalizar-lim')?.addEventListener('click', () => {
    a.modoLimite = 'personalizado';
    renderizarConfigAgentes();
    marcarAlteracaoConfig();
  });
  $('ag-auto-429')?.addEventListener('change', e => {
    a.descansoAutoRateLimit = e.target.checked;
    marcarAlteracaoConfig();
  });

  // Copiar & Expandir System Prompt
  $('btn-copiar-prompt')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(a.promptSistema || '');
      const bt = $('btn-copiar-prompt');
      if (bt) { bt.innerHTML = `${icone('check', 12)} Copiado`; setTimeout(() => { bt.innerHTML = `${icone('copy', 12)} Copiar`; }, 1400); }
    } catch {}
  });
  $('btn-expandir-prompt')?.addEventListener('click', () => {
    $('prompt-full-title').innerHTML = `${icone('book', 16)} System Prompt · ${esc(a.nome)}`;
    $('prompt-full-sub').textContent = `${projetoAtivo()?.nome || ''} · ${ROTULO_PAPEL[a.papel] || a.papel}`;
    const ta = $('prompt-full-textarea');
    ta.value = a.promptSistema || '';
    $('prompt-full-count').textContent = `${ta.value.length} caracteres · ~${Math.ceil(ta.value.length / 4)} tok`;
    $('modal-prompt-full').style.display = 'grid';
    ta.focus();
  });

  // Swatches de cor + pickers customizados + selects de penteado/acessório
  editor.querySelectorAll('[data-sw-campo]').forEach(b => {
    b.onclick = () => {
      a.visual = a.visual || {};
      const campo = b.dataset.swCampo, cor = b.dataset.swCor;
      a.visual[campo] = cor;
      editor.querySelectorAll(`[data-sw-campo="${campo}"]`).forEach(x => x.classList.toggle('ativo', x === b));
      const cInp = editor.querySelector(`input[data-vk="${campo}"]`);
      if (cInp) cInp.value = cor;
      atualizarPreviewAvatar();
      marcarAlteracaoConfig();
    };
  });
  editor.querySelectorAll('[data-vk]').forEach(inp => {
    inp.oninput = () => {
      a.visual = a.visual || {};
      const k = inp.dataset.vk;
      a.visual[k] = k === 'estilo' ? Number(inp.value) : inp.value;
      if (['pele', 'cabelo', 'camisa'].includes(k)) {
        editor.querySelectorAll(`[data-sw-campo="${k}"]`).forEach(x => x.classList.toggle('ativo', x.dataset.swCor.toLowerCase() === String(inp.value).toLowerCase()));
      }
      atualizarPreviewAvatar();
    };
    inp.onchange = () => marcarAlteracaoConfig();
  });

  // Aleatorizar visual pixel art
  $('btn-random-av')?.addEventListener('click', () => {
    const pick = arr => arr[Math.floor(Math.random() * arr.length)];
    a.visual = {
      pele: pick(PALETAS_PIXEL.pele),
      cabelo: pick(PALETAS_PIXEL.cabelo),
      camisa: pick(PALETAS_PIXEL.camisa),
      estilo: Math.floor(Math.random() * 4),
      acessorio: pick(['nenhum', 'oculos', 'headset', 'gravata', 'bigode'])
    };
    renderizarConfigAgentes();
    marcarAlteracaoConfig();
  });

  // Duplicar agente
  $('btn-dup-ag')?.addEventListener('click', () => {
    const p = projetoAtivo();
    const copia = structuredClone(a);
    copia.id = `${p?.id || 'p'}_ag_${Math.random().toString(36).slice(2, 6)}`;
    copia.nome = `${a.nome} (Cópia)`;
    if (copia.papel === 'lider') {
      copia.papel = 'codador';
      copia.sala = salasTrab[0]?.id || 'core';
      copia.limite = 1800;
    }
    rascunho.agentes.push(copia);
    agEditIdx = rascunho.agentes.length - 1;
    renderizarConfigAgentes();
    marcarAlteracaoConfig();
  });

  // Excluir agente
  const btnRem = $('btn-rem-ag');
  if (btnRem && podeExcluir) btnRem.onclick = async () => {
    if (rascunho.confirmacoes?.excluirAgenteOuConta !== false) {
      if (!(await pedirConfirmacao('Excluir agente', `Deseja remover ${a.nome} deste projeto?`))) return;
    }
    rascunho.agentes.splice(agEditIdx, 1);
    agEditIdx = Math.max(0, agEditIdx - 1);
    renderizarConfigAgentes();
    marcarAlteracaoConfig();
  };
}

// Modal de System Prompt Expandido
$('prompt-full-textarea')?.addEventListener('input', e => {
  const v = e.target.value;
  if ($('prompt-full-count')) $('prompt-full-count').textContent = `${v.length} caracteres · ~${Math.ceil(v.length / 4)} tok`;
});
$('btn-prompt-full-copiar')?.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('prompt-full-textarea')?.value || ''); } catch {}
});
$('btn-prompt-full-aplicar')?.addEventListener('click', () => {
  const a = rascunho?.agentes?.[agEditIdx];
  if (a && $('prompt-full-textarea')) {
    a.promptSistema = $('prompt-full-textarea').value;
    if ($('ag-prompt-textarea')) $('ag-prompt-textarea').value = a.promptSistema;
    if ($('ag-prompt-count')) $('ag-prompt-count').textContent = `${a.promptSistema.length} caracteres · ~${Math.ceil(a.promptSistema.length / 4)} tok`;
    marcarAlteracaoConfig();
  }
  $('modal-prompt-full').style.display = 'none';
});

// =========================================================================
// MODAL + NOVO AGENTE (CATÁLOGO, AUTO-DEFINIR / LACUNA E PERSONALIZADA)
// =========================================================================
const PRESETS_ESPECIALIZACOES = [
  {
    id: 'arquiteto', nome: 'Arquiteto de Software', esp: 'Arquiteto de Software', papel: 'codador', sala: 'dados',
    desc: 'Desenha contratos, módulos escaláveis e decisões arquiteturais sólidas.',
    prompt: 'Atue como Arquiteto de Software Sênior. Defina fronteiras limpas entre módulos, contratos claros e decisões sustentáveis sem complexidade acidental.',
    skills: ['planejar-antes', 'codigo-limpo', 'diff-cirurgico'],
    visual: { pele: '#e0ac82', cabelo: '#2c221e', camisa: '#4f46e5', estilo: 1, acessorio: 'oculos' }
  },
  {
    id: 'frontend', nome: 'Eng. Frontend / UI', esp: 'Engenheiro Frontend / UI', papel: 'codador', sala: 'frontend',
    desc: 'Interfaces dark premium, responsivas, acessíveis e microinterações fluidas.',
    prompt: 'Construa interfaces refinadas, responsivas e acessíveis. Priorize hierarquia visual clara, contraste preciso e interações sem travamentos.',
    skills: ['ui-ux-dark', 'performance-fluidez', 'diff-cirurgico'],
    visual: { pele: '#f6d2b8', cabelo: '#b4532a', camisa: '#db2777', estilo: 2, acessorio: 'oculos' }
  },
  {
    id: 'backend', nome: 'Eng. Backend / API', esp: 'Engenheiro Backend / API', papel: 'codador', sala: 'core',
    desc: 'Rotas HTTP/WS seguras, regras de negócio, persistência e tratamento de erros.',
    prompt: 'Implemente APIs idempotentes, validação rigorosa de entradas, tratamento explícito de falhas e persistência consistente.',
    skills: ['seguranca-boas-praticas', 'codigo-limpo', 'diff-cirurgico'],
    visual: { pele: '#c6865c', cabelo: '#181516', camisa: '#2563eb', estilo: 0, acessorio: 'headset' }
  },
  {
    id: 'banco', nome: 'Especialista em Dados', esp: 'Especialista em Banco de Dados', papel: 'codador', sala: 'dados',
    desc: 'Modelagem de schemas, consultas rápidas, migrações seguras e integridade.',
    prompt: 'Modele esquemas coerentes, índices eficientes e consultas seguras evitando gargalos N+1 e perda de integridade.',
    skills: ['performance-fluidez', 'seguranca-boas-praticas'],
    visual: { pele: '#f1c29b', cabelo: '#3b2820', camisa: '#0d9488', estilo: 3, acessorio: 'bigode' }
  },
  {
    id: 'qa', nome: 'Caçador de Bugs & QA', esp: 'Caçador de Bugs & QA', papel: 'revisor', sala: 'qa',
    desc: 'Testa cenários extremos, valida regressões e rastreia bugs até a causa raiz.',
    prompt: 'Inspecione cada entrega em busca de casos de borda, vazamentos de estado, falhas silenciosas e regressões. Sempre aponte a causa raiz.',
    skills: ['debug-causa-raiz', 'diff-cirurgico'],
    visual: { pele: '#9c623e', cabelo: '#1a1718', camisa: '#16a34a', estilo: 2, acessorio: 'oculos' }
  },
  {
    id: 'seguranca', nome: 'Auditor de Segurança', esp: 'Auditor de Segurança', papel: 'revisor', sala: 'devops',
    desc: 'Audita exposição de segredos, injeções, XSS, traversal e permissões.',
    prompt: 'Realize revisão de segurança rigorosa: bloqueie vazamento de credenciais, sanitize saídas HTML, valide paths e restrinja privilégios.',
    skills: ['seguranca-boas-praticas', 'debug-causa-raiz'],
    visual: { pele: '#e0ac82', cabelo: '#181516', camisa: '#dc2626', estilo: 1, acessorio: 'headset' }
  },
  {
    id: 'devops', nome: 'DevOps & Infraestrutura', esp: 'DevOps & Infraestrutura', papel: 'codador', sala: 'devops',
    desc: 'Automação de builds, scripts, observabilidade local, CI e resiliência.',
    prompt: 'Estruture scripts reprodutíveis, automações confiáveis, logs claros e diagnósticos rápidos de processos e portas.',
    skills: ['seguranca-boas-praticas', 'performance-fluidez'],
    visual: { pele: '#f1c29b', cabelo: '#5c3824', camisa: '#0f766e', estilo: 0, acessorio: 'headset' }
  },
  {
    id: 'prompter', nome: 'Engenheiro de Prompt', esp: 'Engenheiro de Prompt', papel: 'engenheiro-de-prompt', sala: 'prompt',
    desc: 'Refina pedidos abertos em especificações técnicas inequívocas.',
    prompt: 'Converta pedidos abertos em especificações técnicas curtas, verificáveis e sem ambiguidades. Liste explicitamente o que preservar.',
    skills: ['revisao-prompt-escopo', 'planejar-antes'],
    visual: { pele: '#e0ac82', cabelo: '#4a2e1b', camisa: '#7c3aed', estilo: 1, acessorio: 'oculos' }
  },
  {
    id: 'pm', nome: 'Product Manager', esp: 'Product Manager', papel: 'engenheiro-de-prompt', sala: 'prompt',
    desc: 'Define prioridade, critérios de aceite e fluxos centrados no usuário.',
    prompt: 'Estruture entregas orientadas ao usuário final com critérios de aceite mensuráveis, prioridades claras e escopo bem delimitado.',
    skills: ['revisao-prompt-escopo', 'ui-ux-dark'],
    visual: { pele: '#f6d2b8', cabelo: '#8c4a27', camisa: '#d97724', estilo: 2, acessorio: 'gravata' }
  },
  {
    id: 'writer', nome: 'Tech Writer & Docs', esp: 'Tech Writer & Docs', papel: 'codador', sala: 'entrega',
    desc: 'Documentação clara, changelogs, guias de uso e comentários úteis.',
    prompt: 'Escreva documentação técnica concisa, precisa e fácil de escanear, alinhada com a implementação real do código.',
    skills: ['codigo-limpo', 'diff-cirurgico'],
    visual: { pele: '#c6865c', cabelo: '#2c221e', camisa: '#0284c7', estilo: 3, acessorio: 'oculos' }
  },
  {
    id: 'perf', nome: 'Especialista em Performance', esp: 'Especialista em Performance', papel: 'codador', sala: 'core',
    desc: 'Elimina gargalos de renderização, latência, memória e loops lentos.',
    prompt: 'Meça e elimine gargalos reais de CPU, memória, renderização e I/O preservando simplicidade e legibilidade do código.',
    skills: ['performance-fluidez', 'debug-causa-raiz'],
    visual: { pele: '#f1c29b', cabelo: '#d49b38', camisa: '#ca8a04', estilo: 1, acessorio: 'nenhum' }
  }
];

let naPresetSelId = '', naSkillsSel = new Set(), naVisualSel = null;

function resolverSalaCompativel(salaPreferida) {
  const trab = salasAtivas().filter(s => s.tipo === 'trabalho');
  if (trab.some(s => s.id === salaPreferida)) return salaPreferida;
  return trab[0]?.id || 'core';
}

function renderizarChipsSkillsNovoAgente() {
  const box = $('na-skills-chips');
  if (!box || !rascunho) return;
  box.innerHTML = '';
  for (const s of (rascunho.skills || [])) {
    if (!s.ativa) continue;
    const bt = document.createElement('button');
    bt.type = 'button';
    const ativa = s.global || naSkillsSel.has(s.id);
    bt.className = 'ag-chip' + (ativa ? ' ativo' : '');
    bt.disabled = Boolean(s.global);
    bt.title = s.global ? 'Skill Global já aplicada automaticamente' : s.descricao;
    bt.innerHTML = `<i class="ag-chip-dot" style="background:#71717a"></i><span>${esc(s.titulo)}${s.global ? ' (Global)' : ''}</span>`;
    if (!s.global) {
      bt.onclick = () => {
        if (naSkillsSel.has(s.id)) naSkillsSel.delete(s.id);
        else naSkillsSel.add(s.id);
        renderizarChipsSkillsNovoAgente();
      };
    }
    box.append(bt);
  }
}

function aplicarPresetNoModal(preset) {
  naPresetSelId = preset.id;
  naVisualSel = structuredClone(preset.visual);
  $('na-nome').value = preset.nome;
  $('na-esp').value = preset.esp;
  $('na-papel').value = preset.papel;
  $('na-sala').value = resolverSalaCompativel(preset.sala);
  $('na-prompt').value = preset.prompt;
  naSkillsSel = new Set(preset.skills || []);
  renderizarChipsSkillsNovoAgente();
  renderizarGradePresets($('na-busca-preset')?.value || '');
}

function renderizarGradePresets(filtro = '') {
  const grid = $('na-preset-grid');
  if (!grid) return;
  const q = filtro.toLowerCase().trim();
  const lista = PRESETS_ESPECIALIZACOES.filter(p => !q || `${p.nome} ${p.esp} ${p.desc}`.toLowerCase().includes(q));
  grid.innerHTML = '';
  for (const p of lista) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'preset-card' + (naPresetSelId === p.id ? ' ativo' : '');
    b.innerHTML = `
      <div class="preset-card-head">
        <img src="${gerarRetratoDataURL('pre_' + p.id, p.visual)}" alt="">
        <b>${esc(p.esp)}</b>
      </div>
      <small>${esc(p.desc)}</small>
    `;
    b.onclick = () => aplicarPresetNoModal(p);
    grid.append(b);
  }
}

function sugerirEspecializacaoPorTexto(texto) {
  const t = texto.toLowerCase();
  const regras = [
    { re: /ui|ux|css|anima|responsiv|design|tela|layout|front|visual/, preset: 'frontend', motivo: 'Foco visual, layout responsivo e interações fluidas.' },
    { re: /segur|auth|jwt|xss|vulnerab|cripto|permiss/, preset: 'seguranca', motivo: 'Foco em defesa, autenticação e auditoria de vulnerabilidades.' },
    { re: /bug|test|qa|qualidade|regress|debug|erro/, preset: 'qa', motivo: 'Foco em depuração na causa raiz e prevenção de regressões.' },
    { re: /banco|sql|schema|dados|migra|query|db/, preset: 'banco', motivo: 'Foco em modelagem de dados e consultas eficientes.' },
    { re: /perf|lent|otimiz|fps|cache|mem[oó]ria|veloc/, preset: 'perf', motivo: 'Foco em desempenho, fluidez e eliminação de gargalos.' },
    { re: /devops|ci|cd|deploy|infra|porta|log/, preset: 'devops', motivo: 'Foco em automação, infraestrutura e observabilidade.' },
    { re: /doc|readme|manual|guia|escrev|changelog/, preset: 'writer', motivo: 'Foco em documentação técnica clara e precisa.' },
    { re: /produt|requisit|escopo|hist[oó]ria|roadmap|priorid/, preset: 'pm', motivo: 'Foco em produto, escopo e critérios de aceite.' },
    { re: /prompt|especif|orquestr/, preset: 'prompter', motivo: 'Foco em engenharia de prompt e redução de ambiguidade.' },
    { re: /arquitet|modular|refactor|escala|sistema/, preset: 'arquiteto', motivo: 'Foco em arquitetura modular e decisões sustentáveis.' }
  ];
  const m = regras.find(r => r.re.test(t));
  const base = PRESETS_ESPECIALIZACOES.find(p => p.id === (m?.preset || 'backend')) || PRESETS_ESPECIALIZACOES[0];
  return {
    ...structuredClone(base),
    prompt: `${base.prompt}\nObjetivo específico solicitado: ${texto.trim()}`,
    motivo: m ? m.motivo : 'Perfil de engenharia geral adaptado ao objetivo descrito.'
  };
}

function detectarLacunaEquipeAtual() {
  const atual = rascunho?.agentes || [];
  const txtEquipe = atual.map(a => `${a.nome} ${a.especializacao || ''} ${a.papel} ${a.sala}`).join(' ').toLowerCase();
  const candidatos = [
    { teste: () => !atual.some(a => a.papel === 'revisor'), preset: 'qa', motivo: 'O projeto ainda não possui um agente de QA para validar as entregas.' },
    { teste: () => !/segur|audit|sec/.test(txtEquipe), preset: 'seguranca', motivo: 'A equipe atual não tem um Auditor de Segurança focado em validação de entradas, permissões e segredos.' },
    { teste: () => !/front|ui|ux|design/.test(txtEquipe), preset: 'frontend', motivo: 'Falta um Engenheiro Frontend / UI dedicado para acabamento visual, contraste e responsividade.' },
    { teste: () => !atual.some(a => a.papel === 'engenheiro-de-prompt'), preset: 'prompter', motivo: 'Sem um Engenheiro de Prompt, pedidos abertos chegam sem especificação refinada aos desenvolvedores.' },
    { teste: () => !/perf|otimiz/.test(txtEquipe), preset: 'perf', motivo: 'A equipe já cobre entrega base — um Especialista em Performance elimina gargalos e garante fluidez.' },
    { teste: () => !/arquitet/.test(txtEquipe), preset: 'arquiteto', motivo: 'Um Arquiteto de Software ajuda a manter contratos limpos e evitar acoplamento entre módulos.' },
    { teste: () => !/doc|writer/.test(txtEquipe), preset: 'writer', motivo: 'Um Tech Writer mantém documentação, README e guias sempre alinhados ao código entregue.' }
  ];
  const achado = candidatos.find(c => c.teste()) || candidatos[4];
  const base = PRESETS_ESPECIALIZACOES.find(p => p.id === achado.preset) || PRESETS_ESPECIALIZACOES[0];
  return { ...structuredClone(base), motivo: achado.motivo };
}

function alternarModoModalNovoAgente(modo) {
  $('na-modo-tabs')?.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('ativo', b.dataset.modo === modo));
  if ($('na-sec-catalogo')) $('na-sec-catalogo').style.display = modo === 'catalogo' ? 'flex' : 'none';
  if ($('na-sec-auto')) $('na-sec-auto').style.display = modo === 'auto' ? 'flex' : 'none';
  if (modo === 'custom') {
    naPresetSelId = '';
    $('na-esp').focus();
  }
}

function abrirModalNovoAgente() {
  if (!rascunho) inicializarRascunhoConfig();
  const p = projetoAtivo();
  if ($('na-predio-badge')) $('na-predio-badge').textContent = p?.nome || msgConfig('Projeto atual', 'Current project');

  const selSala = $('na-sala'), selConta = $('na-conta');
  if (selSala) {
    selSala.innerHTML = salasAtivas().filter(s => s.tipo === 'trabalho')
      .map(s => `<option value="${esc(s.id)}">${esc(s.nome)}</option>`).join('');
  }
  if (selConta) {
    selConta.innerHTML = '<option value="">Escolher ao iniciar · automática se houver só uma IA</option>' + rascunho.contas
      .map(c => `<option value="${esc(c.id)}">${esc(c.id)} — ${esc(c.nome)} (${esc((c.adapter || 'cli').toUpperCase())})</option>`).join('');
  }
  if ($('na-busca-preset')) $('na-busca-preset').value = '';
  if ($('na-auto-objetivo')) $('na-auto-objetivo').value = '';
  if ($('na-auto-banner')) $('na-auto-banner').style.display = 'none';

  alternarModoModalNovoAgente('catalogo');
  aplicarPresetNoModal(PRESETS_ESPECIALIZACOES[0]);
  $('modal-novo-agente').style.display = 'grid';
}

$('btn-novo-agente').onclick = abrirModalNovoAgente;
$('na-modo-tabs')?.addEventListener('click', e => {
  const b = e.target.closest('.seg-btn');
  if (b) alternarModoModalNovoAgente(b.dataset.modo);
});
$('na-busca-preset')?.addEventListener('input', e => renderizarGradePresets(e.target.value));

$('btn-na-gerar-auto')?.addEventListener('click', () => {
  const txt = $('na-auto-objetivo')?.value.trim() || '';
  if (!txt) { $('na-auto-objetivo')?.focus(); return; }
  const sug = sugerirEspecializacaoPorTexto(txt);
  aplicarPresetNoModal(sug);
  const ban = $('na-auto-banner');
  if (ban) {
    ban.style.display = 'block';
    ban.textContent = `Sugestão gerada: ${sug.esp} — ${sug.motivo} Revise os campos abaixo se quiser personalizar.`;
  }
});

$('btn-na-sugerir-lacuna')?.addEventListener('click', () => {
  const sug = detectarLacunaEquipeAtual();
  aplicarPresetNoModal(sug);
  const ban = $('na-auto-banner');
  if (ban) {
    ban.style.display = 'block';
    ban.textContent = `Lacuna detectada na equipe de ${projetoAtivo()?.nome || 'projeto'}: ${sug.motivo}`;
  }
});

$('btn-na-confirmar')?.addEventListener('click', () => {
  if (!rascunho) return;
  const p = projetoAtivo();
  const nome = $('na-nome')?.value.trim() || 'Novo Especialista';
  const esp = $('na-esp')?.value.trim() || '';
  const papel = $('na-papel')?.value || 'codador';
  const sala = $('na-sala')?.value || resolverSalaCompativel('core');
  const conta = $('na-conta')?.value || '';
  const promptSistema = $('na-prompt')?.value.trim() || 'Escreva código limpo, seguro e aderente à arquitetura do projeto.';
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const visual = naVisualSel ? structuredClone(naVisualSel) : {
    pele: pick(PALETAS_PIXEL.pele), cabelo: pick(PALETAS_PIXEL.cabelo),
    camisa: pick(PALETAS_PIXEL.camisa), estilo: Math.floor(Math.random() * 4), acessorio: 'headset'
  };

  rascunho.agentes.push({
    id: `${p?.id || 'p'}_ag_${Math.random().toString(36).slice(2, 6)}`,
    nome,
    papel,
    especializacao: esp,
    sala,
    conta,
    adapter: '',
    modelo: '',
    limite: 0,
    resetMin: 5,
    modoLimite: 'herdar',
    descansoAutoRateLimit: true,
    promptSistema,
    skills: [...naSkillsSel],
    visual
  });
  agEditIdx = rascunho.agentes.length - 1;
  $('modal-novo-agente').style.display = 'none';
  renderizarConfigAgentes();
  marcarAlteracaoConfig();
});

// =========================================================================
// SISTEMA NATIVO DE SKILLS PARA VIBE CODING (BIBLIOTECA + CRUD + AGENTE)
// =========================================================================
let skillFiltroCat = 'todas', skillEditId = null;

function renderizarBibliotecaSkills() {
  const grid = $('skills-lib-grid'), filtro = $('skill-categoria');
  if (!grid || !rascunho) return;
  const lista = (rascunho.skills ||= []);
  const cats = ['todas', 'globais', ...new Set(lista.map(s => s.categoria).filter(Boolean))];

  if (!cats.includes(skillFiltroCat)) skillFiltroCat = 'todas';
  filtro.replaceChildren(...cats.map(c => new Option(
    c === 'todas' ? msgConfig('Todas as categorias', 'All categories') : c === 'globais' ? msgConfig('Globais', 'Global') : c, c)));
  filtro.value = skillFiltroCat;
  filtro.onchange = () => { skillFiltroCat = filtro.value; renderizarBibliotecaSkills(); };

  const q = ($('inp-busca-skills')?.value || '').toLowerCase().trim();
  const filtradas = lista.filter(s => {
    if (skillFiltroCat === 'globais' && !s.global) return false;
    if (!['todas', 'globais'].includes(skillFiltroCat) && s.categoria !== skillFiltroCat) return false;
    if (q && !`${s.titulo} ${s.categoria} ${s.descricao} ${s.conteudo}`.toLowerCase().includes(q)) return false;
    return true;
  });

  $('skill-count').textContent = `${filtradas.length} ${msgConfig('de', 'of')} ${lista.length} skills`;
  grid.innerHTML = '';
  if (!filtradas.length) {
    grid.textContent = lista.length ? msgConfig('Nenhum resultado. Tente outro termo ou categoria.', 'Try another search or category.') : msgConfig('Crie sua primeira skill.', 'Create your first skill.');
    return;
  }

  for (const s of filtradas) {
    const card = document.createElement('div');
    card.className = 'skill-card' + (s.ativa ? '' : ' inativa');
    card.innerHTML = `
      <div class="skill-copy">
        <div class="skill-card-title">${esc(s.titulo)}</div>
        <p class="skill-card-desc">${esc(s.descricao || (s.conteudo || '').slice(0, 140))}</p>
        <div class="skill-meta">${esc(s.categoria || msgConfig('Sem categoria', 'Uncategorized'))} · ~${Math.ceil((s.conteudo || '').length / 4)} tokens</div>
      </div>
      <div class="skill-controls">
        <label><input type="checkbox" data-sk-global ${s.global ? 'checked' : ''}> ${msgConfig('Todos os agentes', 'All agents')}</label>
        <label class="pill-switch"><input type="checkbox" aria-label="${msgConfig('Ativar', 'Enable')} ${esc(s.titulo)}" data-sk-ativa ${s.ativa ? 'checked' : ''}><i></i></label>
        <button class="cfg-btn" type="button" data-sk-edit>${msgConfig('Editar', 'Edit')}</button>
        <button class="cfg-btn" type="button" data-sk-dup title="${msgConfig('Duplicar', 'Duplicate')}">${icone('copy', 16)}</button>
        <button class="cfg-btn ghost-danger" type="button" data-sk-del title="${msgConfig('Excluir', 'Delete')}">${icone('trash', 16)}</button>
      </div>
    `;
    card.querySelector('[data-sk-ativa]').onchange = e => {
      s.ativa = e.target.checked;
      renderizarBibliotecaSkills();
      renderizarConfigAgentes();
      marcarAlteracaoConfig();
    };
    card.querySelector('[data-sk-global]').onclick = () => {
      s.global = !s.global;
      renderizarBibliotecaSkills();
      renderizarConfigAgentes();
      marcarAlteracaoConfig();
    };
    card.querySelector('[data-sk-edit]').onclick = () => abrirModalEditorSkill(s);
    card.querySelector('[data-sk-dup]').onclick = () => {
      const copia = structuredClone(s);
      copia.id = 'sk_' + Math.random().toString(36).slice(2, 7);
      copia.titulo = `${s.titulo} (Cópia)`;
      copia.nativa = false;
      lista.push(copia);
      renderizarBibliotecaSkills();
      marcarAlteracaoConfig();
    };
    card.querySelector('[data-sk-del]').onclick = async () => {
      if (rascunho.confirmacoes?.excluirAgenteOuConta !== false) {
        if (!(await pedirConfirmacao('Excluir Skill', `Deseja excluir a skill "${s.titulo}"?`))) return;
      }
      const idx = lista.findIndex(x => x.id === s.id);
      if (idx >= 0) lista.splice(idx, 1);
      rascunho.agentes.forEach(agItem => { if (Array.isArray(agItem.skills)) agItem.skills = agItem.skills.filter(id => id !== s.id); });
      renderizarBibliotecaSkills();
      renderizarConfigAgentes();
      marcarAlteracaoConfig();
    };
    grid.append(card);
  }
}

function abrirModalEditorSkill(skill = null) {
  skillEditId = skill ? skill.id : null;
  $('sk-modal-title').innerHTML = `${icone('book', 16)} ${skill ? 'Editar Skill' : 'Nova Skill de Vibe Coding'}`;
  $('sk-ed-titulo').value = skill?.titulo || '';
  const selCat = $('sk-ed-cat');
  const catVal = skill?.categoria || 'Fluxo';
  if (selCat && ![...selCat.options].some(o => o.value === catVal)) {
    const op = document.createElement('option');
    op.value = catVal;
    op.textContent = catVal;
    selCat.append(op);
  }
  if (selCat) selCat.value = catVal;
  $('sk-ed-desc').value = skill?.descricao || '';
  $('sk-ed-global').checked = Boolean(skill?.global);
  $('sk-ed-conteudo').value = skill?.conteudo || '';
  $('modal-skill-editor').style.display = 'grid';
  $('sk-ed-titulo').focus();
}

$('btn-nova-skill')?.addEventListener('click', () => abrirModalEditorSkill(null));
$('inp-busca-skills')?.addEventListener('input', () => renderizarBibliotecaSkills());
$('btn-sk-ed-salvar')?.addEventListener('click', () => {
  if (!rascunho) return;
  const lista = (rascunho.skills ||= []);
  const titulo = $('sk-ed-titulo').value.trim();
  if (!titulo) { $('sk-ed-titulo').focus(); return; }
  const dados = {
    titulo,
    categoria: $('sk-ed-cat')?.value?.trim() || 'Geral',
    descricao: $('sk-ed-desc').value.trim() || 'Instrução personalizada para agentes.',
    cor: '#71717a',
    global: $('sk-ed-global').checked,
    conteudo: $('sk-ed-conteudo').value.trim()
  };
  if (skillEditId) {
    const alvo = lista.find(x => x.id === skillEditId);
    if (alvo) Object.assign(alvo, dados);
  } else {
    lista.push({ id: 'sk_' + Math.random().toString(36).slice(2, 7), ...dados, ativa: true, nativa: false });
  }
  $('modal-skill-editor').style.display = 'none';
  renderizarBibliotecaSkills();
  renderizarConfigAgentes();
  marcarAlteracaoConfig();
});

function abrirModalSkillsDoAgente(a) {
  const list = $('ag-sk-picker-list');
  if (!list || !rascunho) return;
  $('ag-sk-modal-title').innerHTML = `${icone('book', 16)} Skills acopladas · ${esc(a.nome)}`;
  a.skills = Array.isArray(a.skills) ? a.skills : [];
  list.innerHTML = '';
  for (const s of (rascunho.skills || [])) {
    if (!s.ativa) continue;
    const row = document.createElement('div');
    row.className = 'skill-picker-row';
    const marcada = s.global || a.skills.includes(s.id);
    row.innerHTML = `
      <div style="min-width:0">
        <div style="display:flex;align-items:center;gap:7px;font-size:12.5px;font-weight:600;color:#fafafa">
          <i class="ag-chip-dot" style="background:#71717a"></i>
          <span>${esc(s.titulo)}</span>
          <span class="badge-beta">${esc(s.categoria)}</span>
          ${s.global ? '<span class="st-tag ok" style="font-size:10px">Global</span>' : ''}
        </div>
        <div style="font-size:11px;color:var(--cfg-sub);margin-top:2px">${esc(s.descricao)}</div>
      </div>
      <label class="pill-switch"><input type="checkbox" ${marcada ? 'checked' : ''} ${s.global ? 'disabled' : ''}><i></i></label>
    `;
    const chk = row.querySelector('input');
    if (!s.global) {
      chk.onchange = () => {
        if (chk.checked) { if (!a.skills.includes(s.id)) a.skills.push(s.id); }
        else a.skills = a.skills.filter(id => id !== s.id);
        renderizarConfigAgentes();
        marcarAlteracaoConfig();
      };
    }
    list.append(row);
  }
  $('modal-ag-skills').style.display = 'grid';
}

const normalizarPalavraRoteamento = palavra => palavra.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function palavrasRoteamentoUnicas(palavras) {
  const vistas = new Set();
  return String(palavras || '').split('|').map(palavra => palavra.trim()).filter(palavra => {
    const chave = normalizarPalavraRoteamento(palavra);
    if (!chave || vistas.has(chave)) return false;
    vistas.add(chave);
    return true;
  });
}

function renderizarRegrasRoteamento() {
  const grp = $('orq-regras-lista');
  if (!grp || !rascunho) return;
  grp.innerHTML = '';
  const modoRegex = Boolean($('orq-modo-regex')?.checked);
  const regras = rascunho.orquestracao.regrasRoteamento || (rascunho.orquestracao.regrasRoteamento = []);
  const nomesSala = { frontend: 'Frontend / UI', dados: 'Dados / API', devops: 'Infra / Sec', entrega: 'Releases', core: 'Engenharia Core' };
  const todasSalas = ['frontend', 'dados', 'devops', 'entrega', 'core'];

  regras.forEach((reg, idx) => {
    const r = document.createElement('div');
    r.className = 'cfg-row';
    const opts = todasSalas.map(sid => `<option value="${sid}" ${reg.sala === sid ? 'selected' : ''}>${nomesSala[sid] || sid}</option>`).join('');

    if (modoRegex) {
      r.innerHTML = `
        <div style="display:flex;gap:10px;flex:1;align-items:center;flex-wrap:wrap">
          <select class="cfg-select" data-rk="sala" style="width:165px">${opts}</select>
          <input class="cfg-input mono-in" data-rk="palavras" style="flex:1;min-width:180px" value="${esc(reg.palavras || '')}">
        </div>
        <div class="cfg-row-ctrl"><button class="cfg-btn ghost-danger" type="button" data-del-regra>${icone('trash', 13)}</button></div>
      `;
      r.querySelector('[data-rk="palavras"]').onchange = e => { reg.palavras = e.target.value; marcarAlteracaoConfig(); };
    } else {
      const chips = palavrasRoteamentoUnicas(reg.palavras);
      r.innerHTML = `
        <div style="display:flex;gap:10px;flex:1;align-items:center;flex-wrap:wrap">
          <select class="cfg-select" data-rk="sala" style="width:165px">${opts}</select>
          <div class="kw-chips-box" data-kw-box>
            ${chips.map((kw, ki) => `<span class="skill-chip" style="padding:2px 7px;font-size:11px"><span>${esc(kw)}</span><button type="button" data-rm-kw="${ki}">${icone('close', 10)}</button></span>`).join('')}
            <input type="text" data-add-kw placeholder="+ palavra-chave (Enter)">
          </div>
        </div>
        <div class="cfg-row-ctrl"><button class="cfg-btn ghost-danger" type="button" data-del-regra>${icone('trash', 13)}</button></div>
      `;
      r.querySelectorAll('[data-rm-kw]').forEach(btn => {
        btn.onclick = () => {
          chips.splice(Number(btn.dataset.rmKw), 1);
          reg.palavras = chips.join('|');
          renderizarRegrasRoteamento();
          marcarAlteracaoConfig();
        };
      });
      const inpKw = r.querySelector('[data-add-kw]');
      inpKw.onkeydown = e => {
        if (e.key !== 'Enter' && e.key !== ',') return;
        e.preventDefault();
        const v = inpKw.value.trim().replace(/[|,]/g, '');
        if (!v) return;
        reg.palavras = palavrasRoteamentoUnicas([...chips, v].join('|')).join('|');
        renderizarRegrasRoteamento();
        marcarAlteracaoConfig();
      };
    }

    r.querySelector('[data-rk="sala"]').onchange = e => { reg.sala = e.target.value; marcarAlteracaoConfig(); };
    r.querySelector('[data-del-regra]').onclick = () => { regras.splice(idx, 1); renderizarRegrasRoteamento(); marcarAlteracaoConfig(); };
    grp.append(r);
  });
}
$('orq-modo-regex')?.addEventListener('change', () => {
  if (!rascunho) return;
  if (!$('orq-modo-regex').checked) {
    for (const regra of rascunho.orquestracao.regrasRoteamento || []) {
      regra.palavras = palavrasRoteamentoUnicas(regra.palavras).join('|');
    }
  }
  marcarAlteracaoConfig();
  renderizarRegrasRoteamento();
});
$('btn-nova-regra').onclick = () => {
  (rascunho.orquestracao.regrasRoteamento ||= []).push({ sala: 'core', palavras: 'algoritmo|servico' });
  renderizarRegrasRoteamento(); marcarAlteracaoConfig();
};

function renderizarSkillsDetectadas() {
  const grp = $('skills-detectadas-group');
  if (!grp) return;
  grp.innerHTML = '';
  for (const it of (projetoAtivo()?.instrucoesDetectadas || [])) {
    const r = document.createElement('div');
    r.className = 'cfg-row';
    r.innerHTML = `
      <div class="cfg-row-info">
        <div class="cfg-row-title mono">${esc(it.arquivo)}</div>
        <div class="cfg-row-desc">${it.existe ? `${it.bytes} bytes · ${esc(projetoAtivo()?.pasta)}` : msgConfig('Ausente neste projeto', 'Missing in this project')}</div>
      </div>
      <div class="cfg-row-ctrl">
        ${it.existe ? `<button class="cfg-btn" type="button">${msgConfig('Inspecionar', 'Inspect')}</button>` : ''}
        <span class="st-tag ${it.existe ? 'ok' : ''}"><i class="st-dot"></i> ${it.existe ? msgConfig('Ativo', 'Active') : msgConfig('Ausente', 'Missing')}</span>
      </div>
    `;
    const btn = r.querySelector('button');
    if (btn) btn.onclick = () => abrirArquivosProjeto(it.arquivo);
    grp.append(r);
  }
}
$('btn-criar-agentesmd').onclick = () => enviar({ t: 'criarAgentesMd', projetoId: projetoAtivoId });

function renderizarMarkdownSeguro(md) {
  let s = esc(String(md || ''));
  // Blocos de código cercados ```
  s = s.replace(/```[\w-]*\n([\s\S]*?)```/g, (_, code) => `<pre><code>${code}</code></pre>`);
  // Inline code
  s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  // Headings
  s = s.replace(/^### (.+)$/gm, '<h3>$1</h3>');
  s = s.replace(/^## (.+)$/gm, '<h2>$1</h2>');
  s = s.replace(/^# (.+)$/gm, '<h1>$1</h1>');
  // Bold
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Lists & paragraphs
  const linhas = s.split('\n');
  let out = '', emLista = false;
  for (const l of linhas) {
    if (/^\s*[-*] /.test(l)) {
      if (!emLista) { out += '<ul>'; emLista = true; }
      out += `<li>${l.replace(/^\s*[-*] /, '')}</li>`;
    } else {
      if (emLista) { out += '</ul>'; emLista = false; }
      if (/^<(h[1-3]|pre)/.test(l) || !l.trim()) out += l + '\n';
      else out += `<p>${l}</p>`;
    }
  }
  if (emLista) out += '</ul>';
  return out || '<p style="color:var(--cfg-muted)">(vazio)</p>';
}

function preencherVisualizador(destino, titulo, conteudo, erro = false) {
  if (destino === 'arquivos') {
    $('arqs-path-head').textContent = titulo;
    $('arqs-conteudo').textContent = conteudo;
    return;
  }
  $('cfg-viewer-path').textContent = titulo;
  const visor = $('cfg-viewer-md');
  if (erro) visor.textContent = conteudo;
  else visor.innerHTML = renderizarMarkdownSeguro(conteudo);
}

function solicitarLeitura(destino, acao, projetoId, nome) {
  const requisicaoId = String(++sequenciaLeitura);
  leiturasPendentes.set(destino, { requisicaoId, nome });
  preencherVisualizador(destino, nome, msgConfig('Carregando…', 'Loading…'));
  const campo = acao === 'lerArquivo' ? 'caminho' : 'nome';
  if (!enviar({ t: acao, projetoId, [campo]: nome, requisicaoId })) {
    finalizarLeituraArquivo(requisicaoId, nome, msgConfig('Conexão indisponível.', 'Connection unavailable.'), true);
  }
}

function finalizarLeituraArquivo(requisicaoId, caminho, conteudo, erro = false) {
  for (const [destino, leitura] of leiturasPendentes) {
    if (leitura.requisicaoId !== requisicaoId) continue;
    leiturasPendentes.delete(destino);
    preencherVisualizador(destino, caminho || leitura.nome, conteudo, erro);
    return;
  }
}

function mostrarTrechoEntrega(titulo, conteudo) {
  leiturasPendentes.delete('entregas');
  preencherVisualizador('entregas', titulo, conteudo);
}

let entregaSelChave = '';
let buscaSessoesAtual = null;

function renderizarArtefatosPills() {
  const itensBusca = buscaSessoesAtual?.resultados;
  const cont = $('cfg-artefatos-pills');
  if (!cont) return;
  cont.innerHTML = '';
  const q = ($('inp-busca-sessoes')?.value || '').toLowerCase().trim();
  const p = projetoAtivo();

  if (!q && !itensBusca && !p?.artefatosRecentes?.length) {
    cont.innerHTML = '<p class="cfg-row-desc">' + msgConfig('Nenhum relatório salvo neste projeto.', 'No saved reports for this project.') + '</p>';
    return;
  }
  const lista = [];
  if (Array.isArray(itensBusca)) {
    for (const r of itensBusca) {
      lista.push({
        chave: `${r.origem}:${r.projetoId}:${r.titulo}`,
        tipo: r.origem,
        titulo: r.titulo,
        sub: `${r.projetoNome} · ${r.trecho}`,
        onClick: () => {
          if (r.origem === 'Artefato') solicitarLeitura('entregas', 'lerArtefato', r.projetoId, r.titulo);
          else mostrarTrechoEntrega(`${r.projetoNome} · ${r.titulo}`, `### ${r.titulo}\n\n${r.trecho}`);
        }
      });
    }
  } else {
    (p?.artefatosRecentes || []).forEach(art => {
      if (q && !art.nome.toLowerCase().includes(q)) return;
      lista.push({
        chave: `art:${art.nome}`,
        tipo: 'Artefato',
        titulo: art.nome,
        sub: `${p?.nome || ''} · entrega salva`,
        onClick: () => solicitarLeitura('entregas', 'lerArtefato', p.id, art.nome)
      });
    });
  }

  if (!lista.length) {
    cont.innerHTML = `<div class="cfg-row-desc">${msgConfig('Nenhum resultado encontrado.', 'No results found.')}</div>`;
    return;
  }

  for (const it of lista) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ent-item' + (entregaSelChave === it.chave ? ' ativo' : '');
    b.setAttribute('aria-pressed', String(entregaSelChave === it.chave));
    b.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
        <b>${esc(it.titulo)}</b>
        <span class="badge-beta">${esc(it.tipo)}</span>
      </div>
      <small>${esc(it.sub)}</small>
    `;
    b.onclick = () => {
      entregaSelChave = it.chave;
      cont.querySelectorAll('.ent-item').forEach(x => {
        x.classList.toggle('ativo', x === b);
        x.setAttribute('aria-pressed', String(x === b));
      });
      it.onClick();
    };
    cont.append(b);
  }
}

$('inp-busca-sessoes')?.addEventListener('input', () => {
  buscaSessoesAtual = null;
  $('res-busca-sessoes').textContent = '';
  renderizarArtefatosPills();
});

function renderizarGitStatus() {
  const p = projetoAtivo();
  if (!p) {
    if ($('git-status-badge')) {
      $('git-status-badge').className = 'st-tag';
      $('git-status-badge').textContent = 'Sem projeto';
    }
    if ($('git-branch-badge')) $('git-branch-badge').style.display = 'none';
    if ($('git-status-desc')) $('git-status-desc').textContent = 'Funde um projeto local primeiro para gerenciar checkpoints Git.';
    if ($('btn-git-init')) $('btn-git-init').style.display = 'none';
    if ($('btn-git-reverter')) $('btn-git-reverter').disabled = true;
    if ($('btn-git-refresh')) $('btn-git-refresh').disabled = true;
    if ($('git-commits-list')) $('git-commits-list').innerHTML = '<div class="cfg-row"><div class="cfg-row-desc">Nenhum projeto vinculado ainda.</div></div>';
    return;
  }
  if ($('btn-git-refresh')) $('btn-git-refresh').disabled = false;
  const gi = p.gitInfo || { inicializado: Boolean(p.gitInicializado), branch: '', alterados: [], commits: [] };
  const gitOk = Boolean(gi.inicializado);
  if ($('git-status-badge')) {
    $('git-status-badge').className = 'st-tag ' + (gitOk ? 'ok' : 'warn');
    $('git-status-badge').textContent = gitOk ? `${gi.alterados.length} alterado(s)` : 'Sem .git';
  }
  if ($('git-branch-badge')) {
    $('git-branch-badge').style.display = gitOk ? 'inline-flex' : 'none';
    $('git-branch-badge').textContent = gi.branch || 'main';
  }
  if ($('git-status-desc')) {
    $('git-status-desc').textContent = gitOk
      ? `${p.nome} (${p.pasta}) · ${gi.alterados.length ? gi.alterados.slice(0, 3).join(', ') : 'Árvore de trabalho limpa'}`
      : `${p.nome} (${p.pasta}) · Nenhum repositório Git inicializado`;
  }
  if ($('btn-git-init')) $('btn-git-init').style.display = gitOk ? 'none' : 'inline-flex';
  if ($('btn-git-reverter')) $('btn-git-reverter').disabled = !gitOk || (gi.commits || []).length < 2;

  const listCommits = $('git-commits-list');
  if (listCommits) {
    const commits = gi.commits || [];
    listCommits.innerHTML = commits.length
      ? commits.map((c, i) => `
        <div class="git-commit-row">
          <div style="display:flex;align-items:center;gap:9px;min-width:0">
            <code class="mono" style="color:${i === 0 ? '#34d399' : 'var(--cfg-sub)'}">${esc(c.hash)}</code>
            <span style="color:var(--cfg-tx);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.msg)}</span>
            ${i === 0 ? '<span class="badge-beta">HEAD</span>' : ''}
          </div>
          <span style="color:var(--cfg-muted);font-size:11px;white-space:nowrap">${esc(c.tempo)}</span>
        </div>`).join('')
      : '<div class="cfg-row"><div class="cfg-row-desc">Nenhum checkpoint registrado neste projeto.</div></div>';
  }

}

$('btn-git-refresh')?.addEventListener('click', () => enviar({ t: 'atualizarGit', projetoId: projetoAtivoId }));
$('btn-git-reverter')?.addEventListener('click', async () => {
  const p = projetoAtivo();
  const head = p?.gitInfo?.commits?.[0];
  const ok = await pedirConfirmacao(
    'Reverter último checkpoint',
    `Deseja reverter o commit ${head?.hash || 'HEAD'} ("${head?.msg || ''}") em "${p?.nome || ''}"? A branch voltará ao commit anterior. Alterações locais impedem a reversão.`
  );
  if (ok && p && head) enviar({ t: 'reverterCheckpoint', projetoId: p.id, commit: head.hash });
});

function renderizarSegurancaPadroes() {
  const box = $('seg-padroes-chips');
  if (!box || !rascunho) return;
  const lista = ((rascunho.seguranca ||= {}).padroesBloqueados ||= ['rm -rf /', 'git push --force', 'drop database']);
  box.innerHTML = '';
  lista.forEach((pad, idx) => {
    const sp = document.createElement('span');
    sp.className = 'skill-chip mono';
    sp.innerHTML = `<span>${esc(pad)}</span><button type="button" title="Remover padrão">${icone('close', 11)}</button>`;
    sp.querySelector('button').onclick = () => {
      lista.splice(idx, 1);
      renderizarSegurancaPadroes();
      marcarAlteracaoConfig();
    };
    box.append(sp);
  });
}

$('btn-seg-add-padrao')?.addEventListener('click', () => {
  const inp = $('seg-novo-padrao');
  const val = inp?.value.trim();
  if (!val || !rascunho) return;
  const lista = ((rascunho.seguranca ||= {}).padroesBloqueados ||= []);
  if (!lista.includes(val)) lista.push(val);
  inp.value = '';
  renderizarSegurancaPadroes();
  marcarAlteracaoConfig();
});
$('seg-novo-padrao')?.addEventListener('keydown', e => { if (e.key === 'Enter') $('btn-seg-add-padrao')?.click(); });
$('btn-git-init').onclick = () => enviar({ t: 'gitInit', projetoId: projetoAtivoId });

$('btn-reset-energia').onclick = async () => {
  if (configServidor.confirmacoes?.resetarEnergiaGlobal) {
    if (!(await pedirConfirmacao('Restaurar energia', 'Restaurar 100% de energia em todos os edifícios?'))) return;
  }
  enviar({ t: 'resetarContadores' });
};

$('btn-limpar-estado').onclick = async () => {
  if (configServidor.confirmacoes?.limparEstadoProjeto !== false) {
    if (!(await pedirConfirmacao('Limpar estado.md', `Apagar memória acumulada de ${projetoAtivo()?.nome || 'projeto'}?`))) return;
  }
  enviar({ t: 'limparEstadoProjeto', projetoId: projetoAtivoId });
};

function baixarJson(dados, nome) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' }));
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

$('btn-export-json')?.addEventListener('click', async () => {
  try {
    const res = await fetchApi('/api/backup/export');
    const dados = await res.json();
    if (!res.ok || !dados.ok) throw new Error(dados.erro || `HTTP ${res.status}`);
    baixarJson(dados, 'ayllu-backup.json');
  } catch (err) {
    atualizarIndicadorSave('Erro ao exportar backup: ' + err.message, 'erro');
  }
});
$('btn-export-diagnostics')?.addEventListener('click', async e => {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    const res = await fetchApi('/api/diagnostics/export');
    const dados = await res.json();
    if (!res.ok || !dados.ok) throw new Error(dados.erro || `HTTP ${res.status}`);
    baixarJson(dados, `ayllu-diagnostico-${dados.exportedAt.slice(0, 10)}.json`);
  } catch (err) {
    atualizarIndicadorSave('Erro ao exportar diagnóstico: ' + err.message, 'erro');
  } finally {
    btn.disabled = false;
  }
});
$('inp-import-json')?.addEventListener('change', async e => {
  const f = e.target.files?.[0];
  if (!f) return;
  try {
    const texto = await f.text();
    JSON.parse(texto);
    const res = await fetchApi('/api/backup/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: texto
    });
    const dados = await res.json().catch(() => ({}));
    if (!res.ok || !dados.ok) throw new Error(dados.erro || `HTTP ${res.status}`);
    rascunho = null;
    if ($('aba-config')?.classList.contains('aberta')) {
      inicializarRascunhoConfig();
      renderizarTudoConfig();
    }
    atualizarIndicadorSave('Backup importado com sucesso', 'salvo');
  } catch (err) {
    atualizarIndicadorSave('Erro JSON: ' + err.message, 'erro');
  } finally {
    e.target.value = '';
  }
});

// =========================================================================
// MÓDULOS v0.6.0: PROJETOS, COMANDOS RÁPIDOS, APARÊNCIA, NOTIFICAÇÕES,
// =========================================================================
const CORES_PROJETO = ['#3b82f6', '#10b981', '#f59e0b', '#a855f7', '#ec4899', '#ef4444', '#14b8a6', '#eab308'];

function aplicarAparenciaGlobal() {
  const ap = (rascunho?.aparencia) || configServidor.aparencia || {};
  const px = Math.min(18, Math.max(10, Number(ap.tamanhoFonteLog ?? 12)));
  document.documentElement.style.setProperty('--log-font-size', `${px}px`);
  if ($('log')) $('log').style.fontSize = `${px}px`;

  const vis = (id, sepId, show) => {
    if ($(id)) $(id).style.display = show === false ? 'none' : '';
    if (sepId && $(sepId)) $(sepId).style.display = show === false ? 'none' : '';
  };
  vis('sb-btn-uso', 'sb-sep-uso', ap.mostrarUsoBarra);
  vis('sb-btn-clis', 'sb-sep-clis', ap.mostrarClisBarra);
  vis('sb-btn-recursos', 'sb-sep-recursos', ap.mostrarRecursosBarra);
}

$('apr-fonte-log')?.addEventListener('input', e => {
  const px = Math.min(18, Math.max(10, Number(e.target.value) || 12));
  if ($('log')) $('log').style.fontSize = `${px}px`;
});

function atualizarPermissaoNotifUI() {
  const el = $('notif-perm-desc');
  if (!el) return;
  if (typeof Notification === 'undefined') { el.textContent = 'Este ambiente não suporta notificações nativas do sistema.'; return; }
  const map = {
    granted: 'Permissão ativa. Alertas nativos do sistema operacional serão exibidos quando a janela estiver em segundo plano.',
    denied: 'Permissão bloqueada pelo sistema. Libere nas permissões do site para receber alertas nativos.',
    default: 'Clique em "Enviar notificação de teste" para autorizar notificações nativas do sistema.'
  };
  el.textContent = map[Notification.permission] || map.default;
}

$('btn-ouvir-som')?.addEventListener('click', () => tocarChime($('ntf-som')?.value || 'triunfo', true));
$('btn-testar-notif')?.addEventListener('click', () => {
  dispararNotificacao('Ayllu · Notificação de Teste', 'Os alertas da Cidade e o timbre sonoro selecionado estão ativos.', true);
});

// Comandos Rápidos (Settings + Campus Dock)
function aplicarDestinoComando(c) {
  if (c.salaAlvo && [...$('sala-alvo').options].some(o => o.value === c.salaAlvo)) {
    $('sala-alvo').value = c.salaAlvo;
    $('sala-alvo').onchange();
  }
}
function renderizarComandosRapidosCampus() {
  const bar = $('campus-quick-cmds');
  if (!bar) return;
  atualizarModoPedido();
  const cmds = configServidor.comandosRapidos || [];
  bar.innerHTML = '';
  if (!cmds.length) { bar.style.display = 'none'; return; }
  bar.style.display = 'flex';
  for (const c of cmds) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'quick-cmd-pill';
    b.title = c.prompt || '';
    b.innerHTML = `${icone('command', 11)} <span>${esc(c.titulo)}</span>`;
    b.onclick = () => {
      aplicarDestinoComando(c);
      $('t').value = c.prompt || '';
      $('t').focus();
      ajustarAlturaPromptDiretor();
    };
    bar.append(b);
  }
}

function renderizarComandosRapidosConfig() {
  const grp = $('cfg-lista-comandos');
  if (!grp || !rascunho) return;
  const cmds = (rascunho.comandosRapidos ||= []);
  grp.innerHTML = '';
  if (!cmds.length) {
    grp.innerHTML = '<div class="cfg-row"><div class="cfg-row-info"><div class="cfg-row-desc">Nenhum comando rápido cadastrado. Clique em "Novo comando" para criar macros de 1 clique.</div></div></div>';
    return;
  }
  const salasOpts = ['auto', 'core', 'frontend', 'dados', 'entrega', 'devops'];
  cmds.forEach((c, idx) => {
    const r = document.createElement('div');
    r.className = 'cfg-row stack';
    const opts = salasOpts.map(s => `<option value="${s}" ${(c.salaAlvo || 'auto') === s ? 'selected' : ''}>${s === 'auto' ? 'Roteamento automático' : s}</option>`).join('');
    r.innerHTML = `
      <div style="display:flex;gap:8px;width:100%;align-items:center;flex-wrap:wrap">
        <input class="cfg-input" data-ck="titulo" style="width:190px" placeholder="Título curto" value="${esc(c.titulo || '')}">
        <select class="cfg-select" data-ck="salaAlvo" style="width:180px">${opts}</select>
        <div style="flex:1"></div>
        <button class="cfg-btn cfg-btn-danger" type="button">${icone('trash', 13)}</button>
      </div>
      <input class="cfg-input" data-ck="prompt" style="width:100%" placeholder="${msgConfig("Instrução enviada à orquestração…", "Instruction sent to orchestration…")}" value="${esc(c.prompt || '')}">
    `;
    r.querySelector('[data-ck="titulo"]').onchange = e => { c.titulo = e.target.value.trim() || 'Comando'; marcarAlteracaoConfig(); renderizarComandosRapidosCampus(); };
    r.querySelector('[data-ck="salaAlvo"]').onchange = e => { c.salaAlvo = e.target.value; marcarAlteracaoConfig(); };
    r.querySelector('[data-ck="prompt"]').onchange = e => { c.prompt = e.target.value; marcarAlteracaoConfig(); };
    r.querySelector('button').onclick = () => { cmds.splice(idx, 1); renderizarComandosRapidosConfig(); marcarAlteracaoConfig(); };
    grp.append(r);
  });
}

$('btn-novo-cmd')?.addEventListener('click', () => {
  if (!rascunho) return;
  (rascunho.comandosRapidos ||= []).push({
    id: 'cmd_' + Math.random().toString(36).slice(2, 6),
    titulo: 'Novo Comando',
    salaAlvo: 'auto',
    prompt: 'Analise o projeto atual e proponha melhorias de qualidade e desempenho.'
  });
  renderizarComandosRapidosConfig();
  marcarAlteracaoConfig();
});

// Busca de Sessões (Full-text em toda a cidade)
function dispararBuscaSessoes() {
  const termo = $('inp-busca-sessoes')?.value.trim() || '';
  const status = $('res-busca-sessoes');
  if (!termo) {
    status.textContent = msgConfig('Digite um termo para pesquisar em todos os projetos.', 'Enter a term to search all projects.');
    $('inp-busca-sessoes')?.focus();
    return;
  }
  if (!enviar({ t: 'buscarSessoes', termo })) {
    status.textContent = msgConfig('Não foi possível iniciar a pesquisa.', 'Could not start the search.');
    return;
  }
  buscaSessoesAtual = { termo, resultados: null };
  status.textContent = msgConfig('Pesquisando em todos os projetos…', 'Searching all projects…');
}

function renderizarResultadoBuscaSessoes(termo, resultados) {
  if (buscaSessoesAtual?.termo !== termo) return;
  buscaSessoesAtual.resultados = resultados;
  $('res-busca-sessoes').textContent = msgConfig(`${resultados.length} resultado(s) em todos os projetos`, `${resultados.length} result(s) across all projects`);
  renderizarArtefatosPills();
}

$('btn-buscar-sessoes')?.addEventListener('click', dispararBuscaSessoes);
$('inp-busca-sessoes')?.addEventListener('keydown', e => { if (e.key === 'Enter') dispararBuscaSessoes(); });

// Atalhos (Pesquisável — adapta ⌘/⌥ no macOS vs Ctrl/Alt no Windows e Linux)
const EH_MAC = window.aylluBridge?.platform
  ? window.aylluBridge.platform === 'darwin'
  : /Mac|iPhone|iPad|iPod/i.test(navigator.userAgentData?.platform || navigator.platform || navigator.userAgent);
const MOD_KEY = EH_MAC ? '⌘' : 'Ctrl';
const ALT_KEY = EH_MAC ? '⌥' : 'Alt';
document.querySelectorAll('[data-mod-key]').forEach(el => { el.textContent = MOD_KEY; });

const LISTA_ATALHOS = [
  { id: 'ajuda', tecla: '/', keys: [MOD_KEY, '/'], alias: '?', desc: msgConfig('Abrir ou fechar atalhos', 'Toggle shortcuts'), cat: 'Global', alvos: ['btn-ajuda'] },
  { id: 'panoramica', tecla: 'p', keys: [MOD_KEY, ALT_KEY, 'P'], desc: msgConfig('Alternar Panorâmica', 'Toggle overview'), cat: 'Cidade', alvos: ['btn-visao-cidade'] },
  { id: 'agentes', tecla: 'a', keys: [MOD_KEY, ALT_KEY, 'A'], desc: msgConfig('Buscar agentes', 'Find agents'), cat: 'Cidade', alvos: ['busca', 'btn-reabrir-esq'] },
  { id: 'diretor', tecla: 'm', keys: [MOD_KEY, ALT_KEY, 'M'], desc: usaTerminal ? msgConfig('Focar o terminal do agente', 'Focus agent terminal') : msgConfig('Escrever para a equipe', 'Write to the team'), cat: 'Cidade', alvos: ['t', 'btn-reabrir-chat'] },
  { id: 'abrir-pasta', tecla: 'o', keys: [MOD_KEY, 'O'], desc: msgConfig('Abrir pasta de projeto', 'Open project folder'), cat: 'Cidade', alvos: ['adicionar-pasta','projeto-adicionar'] },
  { id: 'projeto', tecla: 'o', keys: [MOD_KEY, ALT_KEY, 'O'], desc: msgConfig('Trocar de projeto', 'Switch project'), cat: 'Cidade', alvos: ['sel-projeto-hud'] },
  ...(usaTerminal ? [] : [{ id: 'enviar', tecla: 'Enter', keys: [MOD_KEY, 'Enter'], desc: msgConfig('Enviar pedido à equipe', 'Send request to team'), cat: 'Cidade', alvos: ['env', 'onboarding-texto'] }]),
  { id: 'paleta', tecla: 'k', keys: [MOD_KEY, 'K'], desc: msgConfig('Abrir paleta de comandos', 'Open command palette'), cat: 'Global', alvos: ['comandos-hud', 'btn-comandos'] },
  { id: 'config', tecla: 'f', keys: [MOD_KEY, 'F'], desc: msgConfig('Buscar nas Configurações', 'Search settings'), cat: 'Configurações', alvos: ['cfg-busca-input'] },
  { id: 'fechar', keys: ['Esc'], desc: msgConfig('Fechar o modal ou voltar à Cidade', 'Close dialog or return to city'), cat: 'Global', alvos: ['ajuda-fechar', 'btn-voltar-app'] }
];

function correspondeAtalho(e, atalho) {
  const semMod = !e.metaKey && !e.ctrlKey && !e.altKey;
  if (atalho.alias && e.key === atalho.alias && semMod) return true;
  const mod = EH_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  const usaAlt = atalho.keys.includes(ALT_KEY);
  // Option muda o caractere digitado em alguns layouts do macOS.
  const tecla = usaAlt && EH_MAC && e.code.startsWith('Key') ? e.code[3].toLowerCase() : e.key;
  return mod && !e.shiftKey && e.altKey === usaAlt && tecla.toLowerCase() === atalho.tecla?.toLowerCase();
}

function emCampoEditavel(e) {
  return e.composedPath().some(el => el instanceof HTMLElement &&
    (el.matches('input, textarea, select') || el.isContentEditable));
}

function rotuloAtalho({ keys, alias }) {
  return alias ? `${alias} ou ${keys.join('+')}` : keys.join('+');
}

function configurarAjudaAtalhos() {
  const lista = $('ajuda-atalhos');
  for (const atalho of LISTA_ATALHOS) {
    const rotulo = rotuloAtalho(atalho);
    const termo = document.createElement('dt');
    termo.textContent = atalho.desc;
    const definicao = document.createElement('dd');
    const teclas = document.createElement('kbd');
    teclas.textContent = rotulo;
    definicao.append(teclas);
    lista.append(termo, definicao);
    const teclaAcessivel = atalho.keys.map(k => k === MOD_KEY ? (EH_MAC ? 'Meta' : 'Control') : k === ALT_KEY ? 'Alt' : k === 'Esc' ? 'Escape' : k).join('+');
    for (const id of atalho.alvos || []) {
      $(id).title = `${atalho.desc} (${rotulo})`;
      $(id).setAttribute('aria-keyshortcuts', atalho.alias ? `${atalho.alias} ${teclaAcessivel}` : teclaAcessivel);
    }
  }
}

function renderizarAtalhos(filtro = '') {
  const grp = $('cfg-lista-atalhos');
  if (!grp) return;
  const q = filtro.toLowerCase().trim();
  const lista = LISTA_ATALHOS.filter(a => !q || `${a.desc} ${a.cat} ${rotuloAtalho(a)}`.toLowerCase().includes(q));
  grp.innerHTML = '';
  if (!lista.length) {
    grp.innerHTML = '<div class="cfg-row"><div class="cfg-row-info"><div class="cfg-row-desc">Nenhum atalho corresponde ao filtro.</div></div></div>';
    return;
  }
  for (const a of lista) {
    const r = document.createElement('div');
    r.className = 'cfg-row';
    r.innerHTML = `
      <div class="cfg-row-info">
        <div class="cfg-row-title">${esc(a.desc)}</div>
        <div class="cfg-row-desc">${esc(a.cat)}</div>
      </div>
      <div class="cfg-row-ctrl">
        <kbd class="kbd-badge">${esc(rotuloAtalho(a))}</kbd>
      </div>
    `;
    grp.append(r);
  }
}
$('inp-filtro-atalhos')?.addEventListener('input', e => renderizarAtalhos(e.target.value));

// Editor Inline de Projeto dentro da aba Projetos (zero redirecionamento)
const painelMemoriaProjeto = criarPainelMemoriaProjeto({ $, enviar, pedirConfirmacao, esc });

const estiloPredio = $('prj-det-estilo');
estilos.forEach(({ nome }, indice) => estiloPredio.add(new Option(nome, String(indice))));
estiloPredio.onchange = () => {
  const projeto = projetos.find(p => p.id === projetoDetalheId);
  escolherEstilo(projeto, Number(estiloPredio.value));
};

function abrirEditorInlineProjeto(projId, runId = '') {
  const p = projetos.find(x => x.id === projId);
  const box = $('prj-inline-editor');
  if (!p || !box) return;
  projetoDetalheId = p.id;
  box.style.display = 'flex';
  $('prj-det-titulo').textContent = `${p.nome} · Lote ${p.lote + 1}`;
  $('prj-det-nome').value = p.nome || '';
  estiloPredio.value = String(estiloProjeto(p));
  $('prj-det-pasta').value = p.pasta || '';
  $('prj-det-erro').textContent = '';
  $('prj-det-setup').value = p.comandoSetup || '';
  $('prj-det-pos').value = p.comandoPosEntrega || '';
  $('prj-det-git').checked = Boolean(p.checkpointGit);

  const sw = $('prj-det-swatches');
  sw.innerHTML = '';
  for (const cor of CORES_PROJETO) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch-btn' + ((p.cor || '#3b82f6') === cor ? ' ativo' : '');
    b.style.background = cor;
    b.dataset.cor = cor;
    b.onclick = () => {
      sw.querySelectorAll('.swatch-btn').forEach(x => x.classList.remove('ativo'));
      b.classList.add('ativo');
    };
    sw.append(b);
  }
  $('btn-prj-remover').style.display = 'inline-flex';
  painelMemoriaProjeto.abrir(p.id, runId);
  box.scrollIntoView({ behavior: movimentoReduzido.matches ? 'instant' : 'smooth', block: 'nearest' });
}

function fecharEditorInlineProjeto() {
  projetoDetalheId = '';
  $('prj-inline-editor').style.display = 'none';
  painelMemoriaProjeto.abrir('');
}

$('btn-prj-fechar-ed')?.addEventListener('click', fecharEditorInlineProjeto);
$('btn-prj-abrir-editor').addEventListener('click', () => {
  if (projetoDetalheId) enviar({ t: 'abrirExterno', projetoId: projetoDetalheId });
});

$('btn-prj-salvar')?.addEventListener('click', () => {
  if (!projetoDetalheId) return;
  $('prj-det-erro').textContent = '';
  const corSel = $('prj-det-swatches')?.querySelector('.swatch-btn.ativo')?.dataset.cor || '#3b82f6';
  enviar({
    t: 'atualizarProjeto',
    projetoId: projetoDetalheId,
    nome: $('prj-det-nome').value.trim(),
    pasta: $('prj-det-pasta').value.trim(),
    cor: corSel,
    comandoSetup: $('prj-det-setup').value.trim(),
    comandoPosEntrega: $('prj-det-pos').value.trim(),
    checkpointGit: $('prj-det-git').checked
  });
});

$('btn-prj-remover')?.addEventListener('click', async () => {
  const p = projetos.find(x => x.id === projetoDetalheId);
  if (!p) return;
  const ok = await pedirConfirmacao(msgConfig('Desvincular projeto', 'Unlink project'), msgConfig(`Desvincular “${p.nome}”? Os arquivos em ${p.pasta} permanecerão no disco.`, `Unlink “${p.nome}”? Files in ${p.pasta} will remain on disk.`));
  if (ok) {
    enviar({ t: 'removerProjeto', projetoId: p.id });
  }
});

// =========================================================================
// SERVIDORES MCP (CATÁLOGO RÁPIDO + PERSONALIZADO + PERSISTÊNCIA + TESTE)
// =========================================================================
const CATALOGO_PROVEDORES = [
  {
    id: 'github', nome: 'GitHub', ico: 'gitBranch',
    desc: 'Pull requests, issues, status de checks e repositórios via gh CLI ou Personal Access Token.',
    sub: 'Para publicar PRs em Entregas, autentique o GitHub CLI e configure o remoto origin do projeto para github.com.',
    tabs: [
      { id: 'cli', label: 'CLI Local (gh)' },
      { id: 'token', label: 'Token de acesso (PAT)' }
    ]
  },
  {
    id: 'gitlab', nome: 'GitLab', ico: 'gitBranch',
    desc: 'Merge requests, pipelines e issues via glab CLI ou Personal Access Token.',
    sub: 'Use o GitLab CLI (glab) autenticado localmente ou informe um Personal Access Token com escopo api.',
    tabs: [
      { id: 'cli', label: 'CLI Local (glab)' },
      { id: 'token', label: 'Token de acesso (PAT)' }
    ]
  },
  {
    id: 'bitbucket', nome: 'Bitbucket', ico: 'gitBranch',
    desc: 'Repositórios, pull requests e revisões em workspaces Bitbucket Cloud.',
    sub: 'Conecte com seu e-mail Atlassian + token de API ou usando um token de acesso do repositório/workspace.',
    tabs: [
      { id: 'email-token', label: 'E-mail e token de API' },
      { id: 'token-acesso', label: 'Token de acesso' }
    ]
  },
  {
    id: 'azure', nome: 'Azure DevOps', ico: 'layers',
    desc: 'Repositórios Git, work items e pull requests na sua organização Azure DevOps.',
    sub: 'Informe o nome da sua organização (dev.azure.com/<org>) e um Personal Access Token (PAT).',
    tabs: [{ id: 'pat', label: 'Organização e PAT' }]
  },
  {
    id: 'linear', nome: 'Linear', ico: 'workflow',
    desc: 'Issues, ciclos e prioridades sincronizados como contexto para os agentes.',
    sub: 'Gere uma Personal API Key em Linear → Settings → Security & access → Personal API keys.',
    tabs: [{ id: 'apikey', label: 'Chave de API' }]
  }
];

let integModalAtual = null;
let integModalMetodo = '';

function renderizarIntegracoesProvedores() {
  const box = $('integ-provedores-box');
  if (!box) return;
  box.innerHTML = '';

  for (const prov of CATALOGO_PROVEDORES) {
    const st = integracoesStatus[prov.id] || { status: 'nao-configurado', detalhe: 'Não configurado' };
    const conectado = st.status === 'conectado';
    const naoInst = st.status === 'nao-instalado';
    const badgeCls = conectado ? 'ok' : (naoInst ? 'warn' : '');
    const badgeTxt = st.status === 'salvo' ? 'Token salvo' : st.status === 'falha' ? 'Falha na conexão' : conectado ? 'Conectado' : (naoInst ? 'Não instalado' : 'Não configurado');

    const r = document.createElement('div');
    r.className = 'cfg-row';
    r.innerHTML = `
      <div class="cfg-row-info" style="display:flex;align-items:center;gap:11px">
        <span style="width:30px;height:30px;border-radius:8px;background:#16161a;border:1px solid rgba(255,255,255,0.09);display:grid;place-items:center;color:${conectado ? '#fafafa' : '#a1a1aa'};flex-shrink:0">${icone(prov.ico, 14)}</span>
        <div style="min-width:0">
          <div class="cfg-row-title">
            <span>${esc(prov.nome)}</span>
            <span class="st-tag ${badgeCls}">${badgeTxt}</span>
          </div>
          <div class="cfg-row-desc">${esc(conectado || prov.id === 'github' ? (st.detalhe || prov.desc) : prov.desc)}</div>
        </div>
      </div>
      <div class="cfg-row-ctrl" style="display:flex;align-items:center;gap:6px">
        <button class="cfg-btn" type="button" data-prov-recheck title="Verificar novamente" style="padding:5px 8px">${icone('refresh', 12)}</button>
        <button class="${conectado ? 'cfg-btn' : 'cfg-btn-primary'}" type="button" data-prov-conectar style="padding:5px 12px;font-size:12px">${conectado ? 'Configurar' : 'Conectar'}</button>
      </div>
    `;
    r.querySelector('[data-prov-recheck]').onclick = () => enviar({ t: 'verificarIntegracoes', provedor: prov.id });
    r.querySelector('[data-prov-conectar]').onclick = () => abrirModalIntegracao(prov.id);
    box.append(r);
  }
}

function renderizarCamposModalIntegracao() {
  const prov = integModalAtual;
  const fields = $('integ-modal-fields');
  const tabsEl = $('integ-auth-tabs');
  if (!prov || !fields || !tabsEl) return;
  const st = integracoesStatus[prov.id] || {};

  if (prov.tabs.length > 1) {
    tabsEl.style.display = 'flex';
    tabsEl.innerHTML = prov.tabs.map(t => `<button type="button" class="modal-auth-tab ${integModalMetodo === t.id ? 'ativo' : ''}" data-auth-tab="${t.id}">${esc(t.label)}</button>`).join('');
    tabsEl.querySelectorAll('[data-auth-tab]').forEach(b => {
      b.onclick = () => { integModalMetodo = b.dataset.authTab; $('integ-modal-teste-res').style.display = 'none'; renderizarCamposModalIntegracao(); };
    });
  } else {
    tabsEl.style.display = 'none';
  }

  const phTok = st.temToken ? '•••••••••••• (salvo localmente — digite para substituir)' : 'Cole o token aqui';

  const extIco = '<svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px"><path d="M6 3h7v7M13 3 5 11"/></svg>';
  const linkCriar = (url, label = 'Criar um') => `<a href="${url}" target="_blank" rel="noopener noreferrer" style="color:#d4d4d8;text-decoration:none;font-size:11.5px;display:inline-flex;align-items:center;gap:4px">${label} ${extIco}</a>`;
  const escoposHint = (texto) => `<div style="font-size:11.5px;color:var(--cfg-muted);margin-top:4px"><strong style="color:#a1a1aa;font-weight:500">Escopos necessários:</strong> ${texto}</div>`;

  if ((prov.id === 'github' || prov.id === 'gitlab') && integModalMetodo === 'cli') {
    const cliNome = prov.id === 'github' ? 'gh' : 'glab';
    const ajuda = prov.id === 'github'
      ? (st.cliAutenticada ? 'Conta ativa em github.com. Clique em Testar conexão para conferir a conta.'
        : `${st.cliInstalada ? '' : linkCriar('https://cli.github.com/', 'Instalar o GitHub CLI') + '<br>'}No terminal, execute <code>gh auth login --hostname github.com --web</code>. Conclua o login no navegador e clique em Testar conexão.`)
      : esc(st.detalhe || 'Execute glab auth login no terminal e clique em Testar conexão.');
    fields.innerHTML = `
      <div class="cfg-group">
        <div class="cfg-row">
          <div class="cfg-row-info">
            <div class="cfg-row-title">${cliNome} CLI ${st.cliInstalada ? '<span class="st-tag ok">Instalado</span>' : '<span class="st-tag warn">Não instalado</span>'}</div>
            <div class="cfg-row-desc">${ajuda}</div>
          </div>
        </div>
      </div>
    `;
  } else if (prov.id === 'github') {
    fields.innerHTML = `
      <div class="cfg-field">
        <label style="display:flex;justify-content:space-between;align-items:center"><span>Personal Access Token (PAT)</span>${linkCriar('https://github.com/settings/tokens')}</label>
        <input type="password" autocomplete="off" class="cfg-input mono-in" id="integ-in-token" placeholder="${esc(phTok)}">
        <div class="cfg-row-desc">O token verifica sua conta pela API. A publicação em Entregas usa a conta do GitHub CLI.</div>
      </div>
    `;
  } else if (prov.id === 'gitlab') {
    fields.innerHTML = `
      <div class="cfg-field">
        <label>URL base / Host GitLab</label>
        <input class="cfg-input mono-in" id="integ-in-host" value="${esc(st.host || 'gitlab.com')}" placeholder="gitlab.com">
      </div>
      <div class="cfg-field">
        <label style="display:flex;justify-content:space-between;align-items:center"><span>Personal Access Token</span>${linkCriar('https://gitlab.com/-/user_settings/personal_access_tokens')}</label>
        <input type="password" autocomplete="off" class="cfg-input mono-in" id="integ-in-token" placeholder="${esc(phTok)}">
        ${escoposHint('api, read_user, read_repository')}
      </div>
    `;
  } else if (prov.id === 'bitbucket' && integModalMetodo === 'email-token') {
    fields.innerHTML = `
      <div class="cfg-field">
        <label>E-mail da conta Atlassian</label>
        <input type="email" class="cfg-input" id="integ-in-email" value="${esc(st.email || '')}" placeholder="voce@empresa.com">
      </div>
      <div class="cfg-field">
        <label style="display:flex;justify-content:space-between;align-items:center"><span>Token de API (App Password / API Token)</span>${linkCriar('https://id.atlassian.com/manage-profile/security/api-tokens')}</label>
        <input type="password" autocomplete="off" class="cfg-input mono-in" id="integ-in-token" placeholder="${esc(phTok)}">
        ${escoposHint('repository:read, pullrequest:write')}
      </div>
    `;
  } else if (prov.id === 'bitbucket') {
    fields.innerHTML = `
      <div class="cfg-field">
        <label style="display:flex;justify-content:space-between;align-items:center"><span>Token de acesso (Workspace / Repository)</span>${linkCriar('https://bitbucket.org/account/settings/app-passwords/')}</label>
        <input type="password" autocomplete="off" class="cfg-input mono-in" id="integ-in-token" placeholder="${esc(phTok)}">
        ${escoposHint('repository:read, pullrequest:write')}
      </div>
    `;
  } else if (prov.id === 'azure') {
    fields.innerHTML = `
      <div class="cfg-field">
        <label>Organização / URL base (dev.azure.com/&lt;org&gt;)</label>
        <input class="cfg-input mono-in" id="integ-in-org" value="${esc(st.org || '')}" placeholder="minha-organizacao">
      </div>
      <div class="cfg-field">
        <label style="display:flex;justify-content:space-between;align-items:center"><span>Personal Access Token (PAT)</span>${linkCriar('https://dev.azure.com/_usersSettings/tokens')}</label>
        <input type="password" autocomplete="off" class="cfg-input mono-in" id="integ-in-token" placeholder="${esc(phTok)}">
        ${escoposHint('Code (Read & Write), Work Items (Read)')}
      </div>
    `;
  } else if (prov.id === 'linear') {
    fields.innerHTML = `
      <div class="cfg-field">
        <label style="display:flex;justify-content:space-between;align-items:center"><span>Chave de API Linear</span>${linkCriar('https://linear.app/settings/api')}</label>
        <input type="password" autocomplete="off" class="cfg-input mono-in" id="integ-in-token" placeholder="${esc(phTok)}">
        ${escoposHint('read, write (Issues e Projetos)')}
      </div>
    `;
  }
}

function abrirModalIntegracao(provedorId) {
  const prov = CATALOGO_PROVEDORES.find(p => p.id === provedorId);
  if (!prov) return;
  integModalAtual = prov;
  const st = integracoesStatus[prov.id] || {};
  integModalMetodo = st.metodo && prov.tabs.some(t => t.id === st.metodo) ? st.metodo : prov.tabs[0].id;
  if ($('integ-modal-title')) $('integ-modal-title').innerHTML = `${icone(prov.ico, 15)} Conectar ${esc(prov.nome)}`;
  if ($('integ-modal-sub')) $('integ-modal-sub').textContent = prov.sub;
  if ($('integ-modal-teste-res')) { $('integ-modal-teste-res').style.display = 'none'; $('integ-modal-teste-res').innerHTML = ''; }
  if ($('btn-integ-desconectar')) $('btn-integ-desconectar').textContent = prov.id === 'github' ? 'Remover token' : 'Desconectar';
  if ($('btn-integ-desconectar')) $('btn-integ-desconectar').style.display = st.temToken ? 'inline-flex' : 'none';
  renderizarCamposModalIntegracao();
  if ($('modal-integracao')) $('modal-integracao').style.display = 'grid';
}

function coletarPayloadModalIntegracao() {
  if (!integModalAtual) return null;
  return {
    provedor: integModalAtual.id,
    metodo: integModalMetodo,
    email: $('integ-in-email')?.value.trim() || '',
    org: $('integ-in-org')?.value.trim() || '',
    host: $('integ-in-host')?.value.trim() || '',
    token: $('integ-in-token')?.value.trim() || ''
  };
}

$('btn-integ-recheck')?.addEventListener('click', () => enviar({ t: 'verificarIntegracoes' }));
$('btn-integ-testar')?.addEventListener('click', () => {
  const pay = coletarPayloadModalIntegracao();
  if (!pay) return;
  const box = $('integ-modal-teste-res');
  if (box) { box.style.display = 'block'; box.innerHTML = '<span class="st-tag">Verificando conexão real…</span>'; }
  enviar({ t: 'testarIntegracao', ...pay });
});
$('btn-integ-salvar')?.addEventListener('click', () => {
  const pay = coletarPayloadModalIntegracao();
  if (!pay) return;
  const box = $('integ-modal-teste-res');
  if (pay.provedor === 'github' && box) {
    box.style.display = 'block';
    box.textContent = 'Validando a conta antes de salvar…';
  }
  if (!enviar({ t: 'salvarIntegracao', ...pay }) && box) {
    box.style.display = 'block';
    box.textContent = 'Sem conexão com o Ayllu. Tente novamente.';
  }
});
$('btn-integ-desconectar')?.addEventListener('click', () => {
  if (!integModalAtual) return;
  enviar({ t: 'desconectarIntegracao', provedor: integModalAtual.id });
});

$('integ-subtabs')?.addEventListener('click', e => {
  const b = e.target.closest('[data-integ-tab]');
  if (!b) return;
  const v = b.dataset.integTab;
  $('integ-subtabs').querySelectorAll('[data-integ-tab]').forEach(x => x.classList.toggle('ativa', x === b));
  if ($('sec-int-prov')) $('sec-int-prov').style.display = (v === 'todas' || v === 'provedores') ? '' : 'none';
  if ($('sec-int-mcp')) $('sec-int-mcp').style.display = (v === 'todas' || v === 'mcps') ? '' : 'none';
});

const TEMPLATES_MCP = [
  { id: 'context7', nome: 'Context7', desc: 'Documentação atualizada de bibliotecas e frameworks direto no contexto.', transporte: 'stdio', comando: 'npx', args: ['-y', '@upstash/context7-mcp'], env: {}, exigeConfig: false },
  { id: 'github', nome: 'GitHub', desc: 'Issues, PRs, branches e leitura de repositórios no GitHub.', transporte: 'http', url: 'https://api.githubcopilot.com/mcp/', comando: '', args: [], env: { MCP_BEARER_TOKEN: '' }, exigeConfig: true, dicaConfig: 'Requer token do GitHub' },
  { id: 'playwright', nome: 'Playwright', desc: 'Automação de navegador. Cada chamada inicia uma nova sessão.', transporte: 'stdio', comando: 'npx', args: ['-y', '@playwright/mcp@latest'], env: {}, exigeConfig: false },
  { id: 'filesystem', nome: 'Filesystem', desc: 'Leitura e manipulação estruturada de diretórios locais autorizados.', transporte: 'stdio', comando: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '/caminho/da/pasta'], env: {}, exigeConfig: true, dicaConfig: 'Informe a pasta autorizada' },
  { id: 'supabase', nome: 'Supabase', desc: 'Consultas SQL, migrações, edge functions e gestão do projeto Supabase.', transporte: 'stdio', comando: 'npx', args: ['-y', '@supabase/mcp-server-supabase@latest'], env: { SUPABASE_ACCESS_TOKEN: '' }, exigeConfig: true, dicaConfig: 'Requer token do Supabase' },
];

let mcpEditId = null, mcpPresetSel = '', listaMcpDesenhada, contextoMcpDesenhado = '';

function renderizarMcps(forcar = false) {
  const box = $('mcp-lista-box'), catBox = $('mcp-catalogo-box'), qtdAtivos = $('mcp-ativos-qtd');
  if (!box || !rascunho) return;
  const lista = (rascunho.mcps ||= []);
  // Snapshots frequentes do mapa não devem apagar um filtro, foco ou seletor aberto.
  const contexto = JSON.stringify([idiomaIngles, projetos.map(p => [p.id, p.nome])]);
  if (!forcar && listaMcpDesenhada === lista && contextoMcpDesenhado === contexto) return;
  listaMcpDesenhada = lista;
  contextoMcpDesenhado = contexto;
  if (qtdAtivos) qtdAtivos.textContent = String(lista.filter(m => m.ativo).length);
  box.innerHTML = '';

  if (!lista.length) {
    box.innerHTML = `
      <div class="cfg-group">
        <div class="cfg-row">
          <div class="cfg-row-desc">Escolha um servidor do catálogo ou adicione um servidor personalizado.</div>
        </div>
      </div>
    `;
  } else {
    for (const m of lista) {
      const pNome = m.escopo === 'global' ? 'Global' : (projetos.find(p => p.id === m.escopo)?.nome || m.escopo);
      const card = document.createElement('div');
      card.className = 'mcp-card';
      card.innerHTML = `
        <div class="mcp-card-top">
          <div class="mcp-identidade">
            <label class="pill-switch"><input type="checkbox" data-mcp-toggle aria-label="${esc(msgConfig('Ativar ', 'Enable ') + m.nome)}" ${m.ativo ? 'checked' : ''}><i></i></label>
            <div><b>${esc(m.nome)}</b><p class="mcp-nota">${esc(m.transporte.toUpperCase())} · ${esc(pNome)} · ${m.ativo ? msgConfig('Ativo','Active') : msgConfig('Inativo','Inactive')}</p></div>
          </div>
          <div class="mcp-acoes">
            <button class="cfg-btn" type="button" data-mcp-test></button>
            <button class="cfg-btn" type="button" data-mcp-edit>${msgConfig('Configurar', 'Configure')}</button>
            <button class="cfg-btn ghost-danger" type="button" data-mcp-del aria-label="${esc(msgConfig('Excluir ', 'Remove ') + m.nome)}">${icone('trash', 13)}</button>
          </div>
        </div>
        ${m.descricao ? `<p class="mcp-nota">${esc(m.descricao)}</p>` : ''}
        <p class="mcp-resultado" data-mcp-res="${esc(m.id)}" role="status" hidden></p>
        <div class="mcp-acessos"></div>
      `;
      card.querySelector('[data-mcp-toggle]').onchange = e => {
        m.ativo = e.target.checked;
        renderizarMcps(true);
        marcarAlteracaoConfig();
      };
      card.querySelector('[data-mcp-edit]').onclick = () => abrirModalMcp(m);
      card.querySelector('[data-mcp-del]').onclick = async () => {
        if (rascunho.confirmacoes?.excluirAgenteOuConta !== false) {
          if (!(await pedirConfirmacao('Excluir MCP', `Deseja remover o servidor "${m.nome}"?`))) return;
        }
        const idx = lista.findIndex(x => x.id === m.id);
        if (idx >= 0) { painelMcp.invalidar(m); lista.splice(idx, 1); }
        renderizarMcps(true);
        marcarAlteracaoConfig();
      };
      box.append(card);
      painelMcp.montar(m, card);
    }
  }

  // Seção 2: Catálogo disponível para ativar (sempre visível direto na tela)
  if (catBox) {
    catBox.innerHTML = '';
    for (const tpl of TEMPLATES_MCP) {
      const ja = lista.find(m => m.template === tpl.id || m.id === tpl.id || m.nome.toLowerCase() === tpl.nome.toLowerCase());
      const card = document.createElement('div');
      card.className = 'mcp-card';
      card.innerHTML = `
        <div class="mcp-card-top">
          <div style="display:flex;align-items:center;gap:9px;min-width:0;flex-wrap:wrap">
            <b style="font-size:13.5px;color:#fafafa">${esc(tpl.nome)}</b>
            <span class="badge-beta">${esc(tpl.transporte.toUpperCase())}</span>
            ${tpl.exigeConfig ? `<span style="font-size:11px;color:var(--cfg-muted)">${esc(tpl.dicaConfig)}</span>` : '<span class="st-tag ok" style="font-size:10px;padding:1px 6px">Sem chave</span>'}
          </div>
          <div style="display:flex;align-items:center;gap:7px">
            ${ja
              ? `<span class="st-tag ${ja.ativo ? 'ok' : ''}">${ja.ativo ? 'Ativo' : 'Adicionado'}</span><button class="cfg-btn" type="button" data-cat-cfg style="padding:4px 9px;font-size:11.5px">Configurar</button>`
              : `<button class="cfg-btn-primary" type="button" data-cat-ativar style="padding:4px 11px;font-size:11.5px">Adicionar</button>`}
          </div>
        </div>
        <div style="font-size:12px;color:var(--cfg-sub)">${esc(tpl.desc)}</div>
      `;
      card.querySelector('[data-cat-cfg]')?.addEventListener('click', () => abrirModalMcp(ja));
      card.querySelector('[data-cat-ativar]')?.addEventListener('click', () => {
        if (tpl.exigeConfig) {
          abrirModalMcp(null);
          mcpPresetSel = tpl.id;
          const argsCopy = [...tpl.args];
          if (tpl.id === 'filesystem' && projetoAtivo()?.pasta) argsCopy[argsCopy.length - 1] = projetoAtivo().pasta;
          preencherFormMcp({ ...tpl, args: argsCopy, escopo: projetoAtivo()?.id || 'global' });
          renderizarPresetsMcp();
        } else {
          lista.push({
            id: tpl.id,
            nome: tpl.nome,
            descricao: tpl.desc,
            transporte: tpl.transporte,
            comando: tpl.comando,
            args: [...tpl.args],
            url: '',
            env: { ...tpl.env },
            escopo: projetoAtivo()?.id || 'global',
            ativo: true,
            template: tpl.id
          });
          renderizarMcps(true);
          marcarAlteracaoConfig();
        }
      });
      catBox.append(card);
    }
  }
}

function alternarTransporteMcpUI(t) {
  $('mcp-http-token').hidden = t !== 'http';
  if ($('mcp-campos-stdio')) $('mcp-campos-stdio').style.display = t === 'http' ? 'none' : 'grid';
  if ($('mcp-campos-http')) $('mcp-campos-http').style.display = t === 'http' ? 'flex' : 'none';
}

function preencherFormMcp(m) {
  $('mcp-ed-nome').value = m.nome || '';
  $('mcp-ed-desc').value = m.desc || m.descricao || '';
  $('mcp-ed-transporte').value = m.transporte || 'stdio';
  $('mcp-ed-cmd').value = m.comando ?? 'npx';
  const args = Array.isArray(m.args) ? m.args : [];
  $('mcp-ed-args').value = args.some(a => !a || /\s/.test(a)) || args[0]?.startsWith('[') ? JSON.stringify(args) : args.join(' ');
  $('mcp-ed-args').setCustomValidity('');
  $('mcp-ed-url').value = m.url || '';
  $('mcp-ed-escopo').value = m.escopo || projetoAtivo()?.id || 'global';
  const envObj = m.env || {};
  $('mcp-ed-env').value = Object.entries(envObj).map(([k, v]) => `${k}=${v}`).join('\n');
  alternarTransporteMcpUI(m.transporte || 'stdio');
}

function renderizarPresetsMcp() {
  const grid = $('mcp-preset-grid');
  if (!grid) return;
  grid.innerHTML = '';
  for (const t of TEMPLATES_MCP) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'preset-card' + (mcpPresetSel === t.id ? ' ativo' : '');
    b.innerHTML = `<b>${esc(t.nome)}</b><small>${esc(t.desc)}</small>`;
    b.onclick = () => {
      mcpPresetSel = t.id;
      preencherFormMcp(t);
      renderizarPresetsMcp();
    };
    grid.append(b);
  }
}

function abrirModalMcp(mcp = null, personalizado = false) {
  mcpEditId = mcp ? mcp.id : null;
  mcpPresetSel = mcp?.template || '';
  $('mcp-modal-title').innerHTML = `${icone('plug', 16)} ${mcp ? 'Editar Servidor MCP' : 'Adicionar Servidor MCP'}`;
  const selEsc = $('mcp-ed-escopo');
  if (selEsc) {
    selEsc.innerHTML = `<option value="global">Global (todos os projetos)</option>` +
      projetos.map(p => `<option value="${esc(p.id)}">Projeto: ${esc(p.nome)}</option>`).join('');
  }
  const modoInicial = mcp || personalizado ? 'custom' : 'catalogo';
  $('mcp-modo-tabs')?.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('ativo', b.dataset.mmodo === modoInicial));
  if ($('mcp-sec-catalogo')) $('mcp-sec-catalogo').style.display = modoInicial === 'catalogo' ? 'block' : 'none';

  if (mcp) {
    preencherFormMcp(mcp);
  } else if (personalizado) {
    preencherFormMcp({});
    renderizarPresetsMcp();
  } else {
    mcpPresetSel = TEMPLATES_MCP[0].id;
    preencherFormMcp(TEMPLATES_MCP[0]);
    renderizarPresetsMcp();
  }
  $('modal-mcp-editor').style.display = 'grid';
}

$('btn-novo-mcp')?.addEventListener('click', () => abrirModalMcp(null, true));
$('mcp-modo-tabs')?.addEventListener('click', e => {
  const b = e.target.closest('.seg-btn');
  if (!b) return;
  const modo = b.dataset.mmodo;
  $('mcp-modo-tabs').querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('ativo', x === b));
  if ($('mcp-sec-catalogo')) $('mcp-sec-catalogo').style.display = modo === 'catalogo' ? 'block' : 'none';
  if (modo === 'custom' && !mcpEditId && mcpPresetSel) {
    mcpPresetSel = '';
    preencherFormMcp({});
    renderizarPresetsMcp();
  }
});
$('mcp-ed-transporte')?.addEventListener('change', e => alternarTransporteMcpUI(e.target.value));
$('btn-mcp-salvar')?.addEventListener('click', () => {
  if (!rascunho) return;
  const nome = $('mcp-ed-nome').value.trim();
  const campo = $('mcp-ed-args');
  const raw = campo.value.trim();
  let args;
  campo.setCustomValidity('');
  try {
    args = raw.startsWith('[') ? JSON.parse(raw) : raw ? raw.split(/\s+/) : [];
    if (!Array.isArray(args) || args.length > 24 || args.some(a => typeof a !== 'string' || a.length > 200)) throw new Error();
  } catch {
    campo.setCustomValidity('Use até 24 argumentos de até 200 caracteres ou uma lista JSON de textos.');
    campo.reportValidity();
    return;
  }
  if (!nome) { $('mcp-ed-nome').focus(); return; }
  const env = {};
  ($('mcp-ed-env').value || '').split(/\r?\n/).forEach(l => {
    const idx = l.indexOf('=');
    if (idx > 0) env[l.slice(0, idx).trim()] = l.slice(idx + 1).trim();
  });
  const dados = {
    nome,
    descricao: $('mcp-ed-desc').value.trim(),
    transporte: $('mcp-ed-transporte').value === 'http' ? 'http' : 'stdio',
    comando: $('mcp-ed-cmd').value.trim(),
    args,
    url: $('mcp-ed-url').value.trim(),
    env,
    escopo: $('mcp-ed-escopo').value || 'global',
    template: mcpPresetSel
  };
  const lista = (rascunho.mcps ||= []);
  if (mcpEditId) {
    const alvo = lista.find(x => x.id === mcpEditId);
    if (alvo) {
      if (mudouConexao(alvo, dados)) {
        if (mudouConexao({ ...alvo, env: {} }, { ...dados, env: {} }) && Object.values(env).includes('[REDACTED]')) {
          const campoEnv = $('mcp-ed-env');
          campoEnv.setCustomValidity(msgConfig('Conexão alterada. Informe novamente as credenciais.', 'Connection changed. Enter credentials again.'));
          campoEnv.reportValidity();
          campoEnv.setCustomValidity('');
          return;
        }
        painelMcp.invalidar(alvo);
      }
      Object.assign(alvo, dados);
    }
  } else {
    lista.push({ id: 'mcp_' + Math.random().toString(36).slice(2, 7), ...dados, ativo: true });
  }
  $('modal-mcp-editor').style.display = 'none';
  renderizarMcps(true);
  marcarAlteracaoConfig();
});

// 4 Popovers Flutuantes da Barra de Status
function fecharTodosPopovers() {
  $('btn-topbar-ias').setAttribute('aria-expanded', 'false');
  $('btn-topbar-uso').setAttribute('aria-expanded', 'false');
  $('btn-topbar-prune').setAttribute('aria-expanded', 'false');
  $('sb-btn-uso').setAttribute('aria-expanded', 'false');
  document.querySelectorAll('.sb-popover.aberto, .topbar-ias-pop.aberto').forEach(p => p.classList.remove('aberto'));
}

function alternarPopover(popId, gatilho) {
  const el = $(popId);
  if (!el) return;
  const estava = el.classList.contains('aberto');
  fecharTodosPopovers();
  if (!estava) {
    el.classList.add('aberto');
    if (popId === 'pop-uso') {
      el.classList.toggle('no-campus', gatilho?.id === 'btn-topbar-uso');
      gatilho?.setAttribute('aria-expanded', 'true');
      renderizarPopoverUso();
      enviar({ t: 'consultarCotas' });
      $('pop-uso-fechar').focus();
    }
    else if (popId === 'pop-prune') {
      gatilho?.setAttribute('aria-expanded', 'true');
      painelPrune.abrirResumo();
      $('pop-prune-fechar').focus();
    } else if (popId === 'pop-clis') renderizarPopoverClis();
    else if (popId === 'pop-recursos') { enviar({ t: 'lerRecursos' }); renderizarPopoverRecursos(); }
  }
}

function atualizarPopoversAbertos() {
  if ($('pop-uso')?.classList.contains('aberto')) renderizarPopoverUso();
  if ($('pop-clis')?.classList.contains('aberto')) renderizarPopoverClis();
  if ($('pop-recursos')?.classList.contains('aberto')) renderizarPopoverRecursos();
}

function formatarTokensUsados(tokens, estimados) {
  return `${estimados > 0 ? '≈ ' : ''}${(tokens || 0).toLocaleString('pt-BR')}`;
}

const nomeJanela = c => ({ '5h': msgConfig('5 horas', '5 hours'), weekly: msgConfig('Semanal', 'Weekly') })[c.janela] || c.nome;
const nomeGrupoCota = nome => nome === 'Gemini Models' ? 'Gemini'
  : nome === 'Claude and GPT models' ? msgConfig('Claude e GPT','Claude and GPT') : nome;
const percentualUso = saldo => saldo > 0 && saldo < .01 ? '<1%'
  : (saldo * 100).toLocaleString(idiomaIngles ? 'en-US' : 'pt-BR', { maximumFractionDigits: 1 }) + '%';
const tituloSaldo = ({conta, janela}) => [conta.nome || conta.id,
  janela && nomeGrupoCota(janela.grupo), janela ? nomeJanela(janela) : msgConfig('Orçamento local', 'Local budget')
].filter(Boolean).join(' · ');
function descreverSaldo(item) {
  const nivel = { normal: msgConfig('Cota boa','Healthy quota'), media: msgConfig('Cota moderada','Moderate quota'),
    baixa: msgConfig('Cota baixa','Low quota'), esgotada: msgConfig('Cota esgotada','Quota exhausted') };
  return [nivel[item.nivel], tituloSaldo(item), percentualUso(item.saldo)].join(' · ');
}
let resumoUso = resumirCotas([], {});
function atualizarIndicadorUso() {
  const anterior = resumoUso;
  resumoUso = resumirCotas(Object.values(contas), cotasProvedores);
  const { menor, alertas } = resumoUso;
  const botao = $('btn-topbar-uso'), saldo = $('uso-saldo');
  botao.dataset.cota = menor?.nivel || 'desconhecida';
  saldo.hidden = !menor;
  saldo.textContent = menor ? percentualUso(menor.saldo) : '';
  botao.title = msgConfig('Consumo e cotas de IA', 'AI usage and quotas') + (menor ? ' · ' + descreverSaldo(menor) : '');
  botao.setAttribute('aria-label', botao.title);
  const novos = [...alertas.values()].filter(item => anterior.alertas.get(item.conta.id)?.nivel !== item.nivel)
    .sort((a,b) => a.saldo - b.saldo);
  if (novos.length) {
    const extras = novos.length > 1 ? ' (+' + (novos.length - 1) + ')' : '';
    exibirFeedbackAcao(descreverSaldo(novos[0]) + extras, 'erro');
  }
}

function textoRenovacaoCota(instante) {
  const diferenca = instante - Date.now();
  if (diferenca <= 0) return msgConfig('Aguardando atualização', 'Awaiting update');
  const minutos = Math.floor(diferenca / 60000);
  if (!minutos) return msgConfig('Renova em menos de 1 min', 'Resets in less than 1 min');
  const horas = Math.floor(minutos / 60);
  const dias = Math.floor(horas / 24);
  const tempo = dias ? dias+'d '+horas%24+'h' : horas ? horas+'h '+minutos%60+'min' : minutos+' min';
  return msgConfig('Renova em ', 'Resets in ') + tempo;
}

function renderizarCotasConta(conta, nome) {
  if (!conta.pronta) return '';
  const cota = cotasProvedores[conta.id];
  if (!cota?.cotas.length) {
    const estado = cota?.estado === 'aguardando' ? msgConfig('Consultando a cota…','Checking quota…')
      : msgConfig('Cota da conta indisponível','Account quota unavailable');
    return `<small class="uso-conta-cota uso-renovacao">${estado}</small>`;
  }
  const grupos = new Map();
  for (const janela of cota.cotas) {
    if (!grupos.has(janela.grupo)) grupos.set(janela.grupo, []);
    grupos.get(janela.grupo).push(janela);
  }
  const gruposHtml = Array.from(grupos, ([grupo, cotas]) => {
    const nomeGrupo = nomeGrupoCota(grupo);
    const linhas = cotas.sort((a, b) => Number(b.janela === '5h') - Number(a.janela === '5h')).map(c => {
      const janela = nomeJanela(c);
      const agora = Date.now(), saldo = saldoJanela(c, agora);
      const restante = saldo != null ? percentualUso(saldo)
        : c.renovaEm && c.renovaEm <= agora ? '—' : c.restantes?.toLocaleString() ?? '—';
      const renovaEm = c.renovaEm && new Date(c.renovaEm);
      return `<div class="uso-janela" data-cota="${nivelCota(saldo)}">
        <div>
          <span class="uso-janela-nome">${esc(janela)}</span>
          ${renovaEm ? `<time class="uso-renovacao" datetime="${renovaEm.toISOString()}" data-renova-em="${c.renovaEm}">${textoRenovacaoCota(c.renovaEm)}</time>` : ''}
        </div>
        ${saldo != null ? `<progress class="uso-medidor" max="100" value="${saldo * 100}" aria-label="${esc([nomeGrupo || nome, janela, msgConfig('cota disponível','available quota')].join(' · '))}"></progress>` : ''}
        <span class="uso-janela-valor">${esc(restante)}</span>
      </div>`;
    }).join('');
    return `<div class="uso-grupo">${nomeGrupo ? `<h4>${esc(nomeGrupo)}</h4>` : ''}${linhas}</div>`;
  }).join('');
  return `<section class="uso-conta-cota" aria-label="${esc(msgConfig('Cota de ','Quota for ') + nome)}">
    <div class="uso-cota-legenda">${msgConfig('Cota disponível', 'Available quota')}</div>${gruposHtml}
  </section>`;
}

function renderizarPopoverUso() {
  const body = $('pop-uso-body');
  if (!body) return;
  const lista = Object.values(contas);
  const totalTok = lista.reduce((s, c) => s + (c.tokensUsados || 0), 0);
  const estimados = lista.reduce((s, c) => s + (c.tokensEstimados || 0), 0);

  const { menor } = resumoUso;
  const contasHtml = lista.map(c => {
    const saldo = saldoLocal(c);
    const nome = c.nome || c.id;
    const status = c.adapter === 'cli' ? 'CLI ausente' : !c.chaveDefinida && ['gemini', 'openai'].includes(c.adapter) ? 'Sem chave de API' : 'Configuração incompleta';
    return `<li class="uso-conta">
      <span aria-hidden="true">${aiIcon(c, 16)}</span>
      <span><b class="uso-conta-nome">${esc(nome)}</b>${c.pronta ? '' : `<small class="uso-conta-status">${status}</small>`}</span>
      <b class="uso-conta-tokens">${formatarTokensUsados(c.tokensUsados, c.tokensEstimados)}</b>
      ${renderizarCotasConta(c, nome)}
      ${saldo != null ? `<div class="uso-conta-orcamento" data-cota="${nivelCota(saldo)}">
        <span>${msgConfig('Orçamento local','Local budget')} · ${c.orcamentoTokens.toLocaleString()} tokens</span>
        <span>${percentualUso(saldo)} ${msgConfig('livres','left')}</span>
        <progress class="uso-medidor" max="100" value="${saldo * 100}" aria-label="${esc(msgConfig('Orçamento disponível de ','Available budget for ') + nome)}"></progress>
      </div>` : ''}
    </li>`;
  }).join('');

  body.innerHTML = `<div class="uso-total">
      <b class="uso-total-valor">${formatarTokensUsados(totalTok, estimados)}</b>
      <span class="uso-total-legenda">${msgConfig('Tokens nesta sessão do Ayllu','Tokens this session')}${estimados > 0 ? msgConfig(' · inclui estimativas',' · includes estimates') : ''}</span>
    </div>
    ${menor ? `<div class="uso-reserva" data-cota="${menor.nivel}">
      <strong>${esc(descreverSaldo(menor))}</strong>
      <span>${msgConfig('Menor saldo conhecido entre as contas conectadas.', 'Lowest known balance across connected accounts.')}</span>
    </div>` : ''}
    <section class="uso-secao" aria-labelledby="uso-provedores-titulo">
      <div class="uso-secao-cabecalho"><h3 id="uso-provedores-titulo">${msgConfig('Uso e cotas por conta', 'Usage and quotas by account')}</h3>${contasHtml ? '<span>Tokens</span>' : ''}</div>
      ${contasHtml ? `<ul class="uso-contas">${contasHtml}</ul>` : '<p class="uso-vazio">Conecte um provedor para acompanhar o consumo.</p>'}
    </section>`;
}

function renderizarPopoverClis() {
  const body = $('pop-clis-body');
  if (!body) return;
  const clisIa = clisDetectadas.filter(c => c.categoria === 'agente-cli');
  const clisSys = clisDetectadas.filter(c => c.categoria !== 'agente-cli');

  const iaHtml = clisIa.map(c => `
    <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 4px;border-bottom:1px solid rgba(255,255,255,0.05)" title="${esc(c.instalado ? (c.caminho || c.comando) : (c.installCmd ? 'Instalar: ' + c.installCmd : c.comando))}">
      <div style="min-width:0">
        <div style="font-size:12px;font-weight:600;color:var(--cfg-ink)">${aiIcon(c, 16)}${esc(c.nome)}</div>
        <div class="mono" style="font-size:10px;color:var(--cfg-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.instalado ? (c.versao || c.comando) : (c.installCmd || c.comando))}</div>
      </div>
      <span class="st-tag ${c.instalado ? 'ok' : ''}" style="font-size:10px">${c.instalado ? 'Instalado' : 'Não instalado'}</span>
    </div>
  `).join('');

  const sysHtml = clisSys.map(c => `
    <span class="st-tag ${c.instalado ? 'ok' : ''}" style="font-size:10.5px" title="${esc(c.caminho || c.comando)}">${esc(c.nome)}</span>
  `).join('');

  body.innerHTML = `
    <div style="font-size:10px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:var(--cfg-muted);padding:2px 4px 4px">Motores de IA</div>
    ${iaHtml || '<div style="font-size:11.5px;color:var(--cfg-muted);padding:4px">Nenhuma CLI de IA escaneada.</div>'}
    <div style="font-size:10px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:var(--cfg-muted);padding:10px 4px 4px">Ambiente & Editores</div>
    <div class="pop-sys-pills">${sysHtml}</div>
  `;
}

function renderizarPopoverRecursos() {
  const body = $('pop-rec-body');
  if (!body) return;
  const d = recursosSistema;
  if (!d) { body.innerHTML = '<div style="font-size:12px;color:var(--cfg-muted);padding:8px 4px">Coletando telemetria do host…</div>'; return; }
  if (popRecTab === 'portas') {
    const p0 = (d.portas && d.portas[0]) || { porta: configServidor.porta || 4760, bind: '127.0.0.1' };
    const lanStr = `${d.ipLan || ipLan}:${p0.porta}`;
    body.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:7px 4px;font-size:12px">
        <span>Ayllu Server</span>
        <span class="st-tag ok mono">:${esc(p0.porta)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;padding:7px 4px;font-size:12px;color:var(--cfg-sub)">
        <span>Bind de Segurança</span>
        <span class="mono">${esc(p0.bind || '127.0.0.1')}</span>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 4px;font-size:12px;color:var(--cfg-sub)">
        <span>IP LAN</span>
        <div style="display:flex;align-items:center;gap:6px">
          <span class="mono" style="color:var(--cfg-tx)">${esc(lanStr)}</span>
          <button class="cfg-btn" id="btn-copiar-ip-lan" type="button" style="padding:2px 7px;font-size:10.5px">${icone('copy', 11)} Copiar</button>
        </div>
      </div>
    `;
    $('btn-copiar-ip-lan')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(`http://${lanStr}`);
        const bt = $('btn-copiar-ip-lan');
        if (bt) { bt.innerHTML = `${icone('check', 11)} Copiado`; setTimeout(() => { bt.innerHTML = `${icone('copy', 11)} Copiar`; }, 1400); }
      } catch {}
    });
  } else {
    const cpuPct = d.cpuPct ?? 0;
    const ramPct = d.ramTotalMb ? Math.round((d.ramUsadaMb / d.ramTotalMb) * 100) : 0;
    const clsPct = v => v > 92 ? 'val-crit' : (v > 80 ? 'val-warn' : '');
    body.innerHTML = `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:4px 0">
        <div class="stat-box"><span>CPU Load</span><b class="${clsPct(cpuPct)}">${cpuPct}%</b><small>${d.cpus ?? 1} núcleos</small></div>
        <div class="stat-box"><span>Memória RAM</span><b class="${clsPct(ramPct)}">${ramPct}%</b><small>${d.ramUsadaMb ?? 0}/${d.ramTotalMb ?? 0} MB</small></div>
        <div class="stat-box"><span>Processo Node</span><b>${d.procMb ?? 0} MB</b><small>Uptime ${d.uptimeSeg ?? 0}s</small></div>
        <div class="stat-box"><span>Subprocessos CLI</span><b>${d.filhosAtivos ?? 0}</b><small>${projetos.length} prédios</small></div>
      </div>
    `;
  }
}

for (const id of ['sb-btn-uso', 'btn-topbar-uso']) {
  $(id).addEventListener('click', e => { e.stopPropagation(); alternarPopover('pop-uso', e.currentTarget); });
}
$('btn-topbar-prune').addEventListener('click', e => { e.stopPropagation(); alternarPopover('pop-prune', e.currentTarget); });
function fecharPopoverPrune() {
  fecharTodosPopovers();
  $('btn-topbar-prune').focus();
}
$('pop-prune-fechar').onclick = fecharPopoverPrune;
$('pop-prune-config').onclick = () => alternarSuperficie('config', 'pane-prune');
$('sb-btn-clis')?.addEventListener('click', e => { e.stopPropagation(); alternarPopover('pop-clis'); });
$('sb-btn-recursos')?.addEventListener('click', e => { e.stopPropagation(); alternarPopover('pop-recursos'); });

function fecharPopoverUso() {
  const gatilho = $('pop-uso').classList.contains('no-campus') ? $('btn-topbar-uso') : $('sb-btn-uso');
  fecharTodosPopovers();
  gatilho.focus();
}
$('pop-uso-fechar').addEventListener('click', fecharPopoverUso);
$('pop-rec-tabs')?.addEventListener('click', e => {
  const b = e.target.closest('.seg-btn');
  if (!b) return;
  popRecTab = b.dataset.tab;
  $('pop-rec-tabs').querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('ativo', x.dataset.tab === popRecTab));
  renderizarPopoverRecursos();
});

document.addEventListener('click', e => {
  if (!e.target.closest('.sb-popover') && !e.target.closest('#cfg-statusbar') && !e.target.closest('.topbar-ias-pop') && !e.target.closest('#btn-topbar-ias')) fecharTodosPopovers();
});

// =========================================================================
// CONSOLE & TERMINAL INTEGRADO + GAVETA INFERIOR + SESSÕES (Fiel aos frames f03/f05)
// =========================================================================
const termHistorico = {
  console: [
    `Ayllu Console · conectado em ${location.host}`,
    'Digite "help" para listar comandos locais ou "run <pedido>" para despachar ao Diretor Geral.'
  ]
};

function ansiParaHtmlSeguro(txt) {
  const cores = { 30: '#71717a', 31: '#f87171', 32: '#34d399', 33: '#fbbf24', 34: '#60a5fa', 35: '#c084fc', 36: '#22d3ee', 37: '#f4f4f5', 90: '#71717a', 91: '#fca5a5', 92: '#6ee7b7', 93: '#fde68a', 94: '#93c5fd', 96: '#67e8f9' };
  let aberto = false;
  const html = esc(String(txt || '')).replace(/\x1b\[([0-9;]*)m/g, (_, seq) => {
    const codes = seq.split(';').map(Number);
    if (codes.includes(0) || seq === '') {
      if (aberto) { aberto = false; return '</span>'; }
      return '';
    }
    const cor = codes.map(c => cores[c]).find(Boolean);
    const bold = codes.includes(1);
    const st = [cor ? `color:${cor}` : '', bold ? 'font-weight:600' : ''].filter(Boolean).join(';');
    if (!st) return '';
    const pref = aberto ? '</span>' : '';
    aberto = true;
    return `${pref}<span style="${st}">`;
  });
  return aberto ? html + '</span>' : html;
}

// =========================================================================
// JANELA FLUTUANTE PERSISTENTE (TERMINAL, NOTAS MARKDOWN, NAVEGADOR)
// =========================================================================
const fwState = {
  aberta: false,
  expandida: false,
  posInit: false,
  x: 160,
  y: 96,
  w: 680,
  h: 460,
  seq: 0,
  ativaId: null,
  tabs: [] // { id, tipo: 'launcher'|'terminal'|'markdown'|'abrir-md'|'browser', titulo, ... }
};

function fwAplicarGeometria() {
  const win = $('fw-window');
  if (!win) return;
  if (!fwState.posInit) {
    fwState.w = Math.min(680, Math.max(400, window.innerWidth - 80));
    fwState.h = Math.min(460, Math.max(280, window.innerHeight - 120));
    fwState.x = Math.max(16, Math.round((window.innerWidth - fwState.w) / 2));
    fwState.y = Math.max(54, Math.round((window.innerHeight - fwState.h) / 2));
    fwState.posInit = true;
  }
  const largura = Math.min(fwState.w, Math.max(1, window.innerWidth - 16));
  const altura = Math.min(fwState.h, Math.max(1, window.innerHeight - 56));
  const maxX = Math.max(8, window.innerWidth - largura - 8);
  const maxY = Math.max(48, window.innerHeight - altura - 8);
  fwState.x = Math.min(maxX, Math.max(8, fwState.x));
  fwState.y = Math.min(maxY, Math.max(48, fwState.y));
  win.style.left = `${fwState.x}px`;
  win.style.top = `${fwState.y}px`;
  win.style.width = `${largura}px`;
  win.style.height = `${altura}px`;
}

window.addEventListener('resize', () => {
  if (fwState.aberta) fwAplicarGeometria();
});

function fwAbrirJanela(forcar = null) {
  const win = $('fw-window');
  if (!win) return;
  const abrir = forcar === null ? !fwState.aberta : Boolean(forcar);
  const devolverFoco = !abrir && win.contains(document.activeElement);
  fwState.aberta = abrir;
  win.classList.toggle('aberta', abrir);
  win.setAttribute('aria-hidden', String(!abrir));
  $('btn-cidade-term')?.setAttribute('aria-expanded', String(abrir));
  if (devolverFoco) ($('aba-config').classList.contains('aberta') ? $('btn-voltar-app') : $('btn-cidade-term'))?.focus();
  if (abrir) {
    fwAplicarGeometria();
    if (!fwState.tabs.length) fwCriarAbaLauncher();
    else fwRenderizarTudo();
  }
}

function fwIconeAba(tipo) {
  if (tipo === 'terminal') return 'terminal';
  if (tipo === 'markdown' || tipo === 'abrir-md') return 'fileCode';
  if (tipo === 'browser') return 'globe';
  return 'plus';
}

function fwCriarAbaLauncher() {
  const existente = fwState.tabs.find(t => t.tipo === 'launcher');
  if (existente) { fwState.ativaId = existente.id; fwRenderizarTudo(); return existente; }
  fwState.seq++;
  const tab = { id: `fw_${fwState.seq}`, tipo: 'launcher', titulo: 'Nova aba' };
  fwState.tabs.push(tab);
  fwState.ativaId = tab.id;
  fwRenderizarTudo();
  return tab;
}

// Cada aba permanece vinculada ao projeto onde foi aberta, inclusive durante respostas assíncronas.
function fwContexto() {
  const projeto = projetoAtivo();
  return { id: projeto?.id || '', nome: projeto?.nome || 'Local', pasta: projeto?.pasta || '' };
}

function fwEnviar(tab, dados) {
  const { id, pasta } = tab.projeto;
  const valido = id ? projetos.some(p => p.id === id && p.pasta === pasta) : !projetos.length;
  if (valido && enviar({ ...dados, projetoId: id })) return;
  const aviso = $('fw-aviso');
  aviso.textContent = valido ? 'Sem conexão. Tente novamente.' : 'Projeto indisponível. Abra outra aba para o projeto atual.';
  aviso.hidden = false;
}

function fwCriarAbaTerminal(substituirLauncher = true) {
  fwState.seq++;
  const num = fwState.tabs.filter(t => t.tipo === 'terminal').length + 1;
  const sid = `fw_term_${fwState.seq}`;
  termHistorico[sid] = [`Sessão Terminal ${num} em ${projetoAtivo()?.pasta || 'workspace local'}`];
  const tab = { id: sid, projeto: fwContexto(), tipo: 'terminal', titulo: `Terminal ${num}`, hist: [], histIdx: -1 };
  const idxL = substituirLauncher ? fwState.tabs.findIndex(t => t.id === fwState.ativaId && t.tipo === 'launcher') : -1;
  if (idxL >= 0) fwState.tabs[idxL] = tab;
  else fwState.tabs.push(tab);
  fwState.ativaId = tab.id;
  fwRenderizarTudo();
  setTimeout(() => $('fw-term-input')?.focus(), 20);
  return tab;
}

function fwCriarAbaMarkdown(opts = {}) {
  fwState.seq++;
  const tab = {
    id: `fw_md_${fwState.seq}`,
    tipo: 'markdown',
    projeto: opts.origem?.projeto || fwContexto(),
    titulo: opts.nome || `nota-${fwState.seq}.md`,
    caminho: opts.caminho || '',
    nome: opts.nome || `nota-${fwState.seq}.md`,
    conteudo: opts.conteudo ?? `# Nova Nota\n\n`,
    modo: 'editar',
    status: ''
  };
  const idxL = opts.origem ? fwState.tabs.indexOf(opts.origem)
    : fwState.tabs.findIndex(t => t.id === fwState.ativaId && t.tipo === 'launcher');
  if (idxL >= 0) fwState.tabs[idxL] = tab;
  else fwState.tabs.push(tab);
  fwState.ativaId = tab.id;
  fwRenderizarTudo();
  $('fw-md-textarea')?.focus();
  return tab;
}

function fwCriarAbaAbrirMd() {
  fwState.seq++;
  const tab = { id: `fw_openmd_${fwState.seq}`, tipo: 'abrir-md', projeto: fwContexto(), titulo: 'Abrir Markdown', itens: null, base: '' };
  const idxL = fwState.tabs.findIndex(t => t.id === fwState.ativaId && t.tipo === 'launcher');
  if (idxL >= 0) fwState.tabs[idxL] = tab;
  else fwState.tabs.push(tab);
  fwState.ativaId = tab.id;
  fwRenderizarTudo();
  fwEnviar(tab, { t: 'listarNotasMd', tabId: tab.id });
  return tab;
}

function validarUrlBrowserFlutuante(urlBruta) {
  const raw = String(urlBruta || '').trim();
  if (!raw) return { ok: false, motivo: 'Informe uma URL externa http:// ou https://.' };
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw) && !/^https?:/i.test(raw)) {
    return { ok: false, motivo: 'Esquema bloqueado por seguranca (permitido apenas http:// ou https://).' };
  }
  const normalizada = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  let parsed;
  try {
    parsed = new URL(normalizada);
  } catch {
    return { ok: false, motivo: 'URL invalida.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, motivo: 'Apenas URLs http:// ou https:// sao permitidas.' };
  }
  if (parsed.origin === window.location.origin) {
    return { ok: false, motivo: 'Navegacao para a propria origem do Ayllu bloqueada por seguranca.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '127.0.0.1' ||
    host.startsWith('127.') ||
    host === '::1' ||
    host === '0:0:0:0:0:0:0:1' ||
    host === '0.0.0.0'
  ) {
    return { ok: false, motivo: `Acesso a endereco local (${host}) bloqueado no navegador flutuante por seguranca.` };
  }
  return { ok: true, url: parsed.href, host: parsed.host };
}

function fwCriarAbaBrowser(urlInicial = '') {
  fwState.seq++;
  const valid = urlInicial ? validarUrlBrowserFlutuante(urlInicial) : { ok: false, motivo: '' };
  const tab = {
    id: `fw_web_${fwState.seq}`,
    tipo: 'browser',
    titulo: valid.ok ? valid.host : 'Navegador',
    url: valid.ok ? valid.url : '',
    erroSeguranca: urlInicial && !valid.ok ? valid.motivo : ''
  };
  const idxL = fwState.tabs.findIndex(t => t.id === fwState.ativaId && t.tipo === 'launcher');
  if (idxL >= 0) fwState.tabs[idxL] = tab;
  else fwState.tabs.push(tab);
  fwState.ativaId = tab.id;
  fwRenderizarTudo();
  return tab;
}

function fwFecharAba(tabId) {
  const idx = fwState.tabs.findIndex(t => t.id === tabId);
  if (idx < 0) return;
  fwState.tabs.splice(idx, 1);
  if (!fwState.tabs.length) {
    fwState.ativaId = null;
    fwAbrirJanela(false);
    return;
  }
  if (fwState.ativaId === tabId) {
    fwState.ativaId = fwState.tabs[Math.max(0, idx - 1)].id;
  }
  fwRenderizarTudo();
}

function fwAtualizarTerminalSaida(sid) {
  const aba = fwState.tabs.find(t => t.id === fwState.ativaId && t.tipo === 'terminal');
  if (!aba || aba.id !== sid) return;
  const out = $('fw-term-out');
  if (!out) return;
  out.innerHTML = ansiParaHtmlSeguro((termHistorico[sid] || []).join('\n'));
  out.scrollTop = out.scrollHeight;
}

function fwReceberListaNotas(m) {
  const tab = fwState.tabs.find(t => t.id === m.tabId && t.tipo === 'abrir-md');
  if (!tab) return;
  if (m.ok === false) {
    $('fw-aviso').textContent = m.erro || 'Erro ao listar notas';
    $('fw-aviso').hidden = false;
    return;
  }
  tab.itens = m.itens || [];
  tab.base = m.base || 'Ayllu';
  if (fwState.ativaId === tab.id) fwRenderizarCorpo();
}

function fwReceberConteudoNota(m) {
  const origem = fwState.tabs.find(t => t.id === m.tabId && t.tipo === 'abrir-md');
  if (!origem) return;
  if (!m.ok) {
    $('fw-aviso').textContent = m.erro || 'Erro ao abrir nota';
    $('fw-aviso').hidden = false;
    return;
  }
  fwCriarAbaMarkdown({ origem, caminho: m.caminho, nome: m.nome, conteudo: m.conteudo || '' });
}

function fwReceberNotaSalva(m) {
  const tab = fwState.tabs.find(t => t.id === m.tabId && t.tipo === 'markdown');
  if (!tab) return;
  if (m.ok) {
    tab.caminho = m.caminho;
    tab.nome = m.nome;
    tab.titulo = m.nome;
    tab.status = `Salvo em ${m.caminho}`;
  } else {
    tab.status = `Erro: ${m.erro || 'falha ao salvar'}`;
  }
  if (fwState.ativaId === tab.id) fwRenderizarTudo();
}

function fwRenderizarAbas() {
  const cont = $('fw-tabs');
  if (!cont) return;
  const foco = cont.contains(document.activeElement) ? document.activeElement : null;
  const idFocado = foco?.closest('[data-fw-tab]')?.dataset.fwTab;
  const seletorFoco = foco?.classList.contains('fw-tab-x') ? '.fw-tab-x' : '.fw-tab';
  cont.innerHTML = '';
  for (const t of fwState.tabs) {
    const ativa = t.id === fwState.ativaId;
    const grupo = document.createElement('div');
    grupo.className = 'fw-tab-group' + (ativa ? ' ativa' : '');
    grupo.dataset.fwTab = t.id;

    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'fw-tab';
    b.setAttribute('aria-pressed', String(ativa));
    if (t.projeto) b.title = t.projeto.nome + ' · ' + t.titulo;
    b.innerHTML = `${icone(fwIconeAba(t.tipo), 12)}<span class="fw-tab-lbl">${esc(t.titulo)}</span>`;
    b.onclick = () => {
      fwState.ativaId = t.id;
      fwRenderizarTudo();
    };

    const fechar = document.createElement('button');
    fechar.type = 'button';
    fechar.className = 'fw-tab-x';
    fechar.title = 'Fechar aba';
    fechar.setAttribute('aria-label', `Fechar aba ${t.titulo}`);
    fechar.innerHTML = icone('close', 11);
    fechar.onclick = () => fwFecharAba(t.id);
    grupo.append(b, fechar);
    cont.append(grupo);
  }
  if (idFocado) {
    const mesmoControle = cont.querySelector(`[data-fw-tab="${CSS.escape(idFocado)}"] ${seletorFoco}`);
    (mesmoControle || cont.querySelector('.ativa .fw-tab'))?.focus();
  }
}

function fwRenderizarCorpo() {
  const body = $('fw-body');
  if (!body) return;
  $('fw-aviso').hidden = true;
  const tab = fwState.tabs.find(t => t.id === fwState.ativaId);
  if (!tab) { body.innerHTML = ''; return; }

  if (tab.tipo === 'launcher') {
    body.innerHTML = `
      <div class="fw-launcher">
        <div class="fw-launcher-head"><span>Abrir ferramenta</span><span>${esc(projetoAtivo()?.nome || 'Workspace local')}</span></div>
        <button type="button" class="fw-launcher-item" data-fw-act="terminal">
          <span class="fw-launcher-left">${icone('terminal', 14)}<span>Novo Terminal</span></span>
          <span class="fw-launcher-kbd">${MOD_KEY} T</span>
        </button>
        <button type="button" class="fw-launcher-item" data-fw-act="new-md">
          <span class="fw-launcher-left">${icone('fileCode', 14)}<span>Nova Nota Markdown</span></span>
          <span class="fw-launcher-kbd">${MOD_KEY} M</span>
        </button>
        <button type="button" class="fw-launcher-item" data-fw-act="open-md">
          <span class="fw-launcher-left">${icone('folder', 14)}<span>Abrir Nota Markdown</span></span>
          <span class="fw-launcher-kbd">${MOD_KEY} O</span>
        </button>
        <button type="button" class="fw-launcher-item" data-fw-act="browser">
          <span class="fw-launcher-left">${icone('globe', 14)}<span>Novo Navegador</span></span>
          <span class="fw-launcher-kbd">${MOD_KEY} B</span>
        </button>
        <button type="button" class="fw-launcher-item" data-fw-act="minimize">
          <span class="fw-launcher-left">${icone('minus', 14)}<span>Minimizar</span></span>
          <span class="fw-launcher-kbd">${MOD_KEY} W</span>
        </button>
      </div>
    `;
    body.querySelectorAll('[data-fw-act]').forEach(btn => {
      btn.onclick = () => {
        const a = btn.dataset.fwAct;
        if (a === 'terminal') fwCriarAbaTerminal();
        else if (a === 'new-md') fwCriarAbaMarkdown();
        else if (a === 'open-md') fwCriarAbaAbrirMd();
        else if (a === 'browser') fwCriarAbaBrowser();
        else if (a === 'minimize') fwAbrirJanela(false);
      };
    });
    return;
  }

  if (tab.tipo === 'terminal') {
    const promptLbl = `ayllu@${tab.projeto.id || 'cidade'} $`;
    body.innerHTML = `
      <div class="fw-subbar">
        <span class="mono" style="font-size:11px;color:#8e8e98;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(tab.projeto.pasta || 'Diretório local')}</span>
        <button type="button" class="fw-quick-chip" id="fw-term-limpar">Limpar</button>
        <button type="button" class="fw-quick-chip" id="fw-term-sys">Terminal externo</button>
      </div>
      <div class="fw-term-out" id="fw-term-out"></div>
      <div class="fw-term-in">
        <span class="fw-term-prompt">${esc(promptLbl)}</span>
        <input id="fw-term-input" type="text" placeholder="Digite um comando (ex.: ls, git status, npm test) ou help…" autocomplete="off">
      </div>
    `;
    fwAtualizarTerminalSaida(tab.id);
    $('fw-term-limpar').onclick = () => { termHistorico[tab.id] = []; fwAtualizarTerminalSaida(tab.id); };
    $('fw-term-sys').onclick = () => fwEnviar(tab, { t: 'abrirExterno', app: 'terminal' });
    const inp = $('fw-term-input');
    inp.addEventListener('keydown', e => {
      if (e.key === 'ArrowUp') {
        if (!tab.hist.length) return;
        e.preventDefault();
        tab.histIdx = tab.histIdx <= 0 ? tab.hist.length - 1 : tab.histIdx - 1;
        inp.value = tab.hist[tab.histIdx] || '';
        return;
      }
      if (e.key === 'ArrowDown') {
        if (!tab.hist.length) return;
        e.preventDefault();
        tab.histIdx = tab.histIdx >= tab.hist.length - 1 ? -1 : tab.histIdx + 1;
        inp.value = tab.histIdx < 0 ? '' : (tab.hist[tab.histIdx] || '');
        return;
      }
      if (e.key !== 'Enter') return;
      const cmd = inp.value.trim();
      inp.value = '';
      if (!cmd) return;
      tab.hist.push(cmd);
      tab.histIdx = -1;
      const buf = (termHistorico[tab.id] ||= []);
      buf.push(`$ ${cmd}`);
      const low = cmd.toLowerCase();
      if (low === 'clear') {
        termHistorico[tab.id] = [];
      } else if (low === 'help') {
        buf.push('Comandos internos: status · projetos · clis · clear · ou qualquer comando real do sistema.');
      } else if (low === 'status') {
        buf.push(`Ayllu: ${projetos.length} projetos · ${Object.keys(ag).length} agentes · http://127.0.0.1:${configServidor.porta || 4760}`);
      } else if (low === 'projetos') {
        projetos.forEach(p => buf.push(`  [Lote ${p.lote + 1}] ${p.nome} -> ${p.pasta}`));
      } else if (low === 'clis') {
        clisDetectadas.forEach(c => buf.push(`  ${c.instalado ? '[OK]' : '[--]'} ${c.nome} (${c.comando})`));
      } else {
        fwEnviar(tab, { t: 'executarTerminal', sessaoId: tab.id, comando: cmd });
      }
      fwAtualizarTerminalSaida(tab.id);
    });
    return;
  }

  if (tab.tipo === 'markdown') {
    body.innerHTML = `
      <div class="fw-subbar">
        <span class="fw-md-project">${esc(tab.projeto.nome)}</span>
        <input type="text" class="fw-url-in" id="fw-md-nome" value="${esc(tab.caminho || tab.nome)}" placeholder="nota.md" style="max-width:240px">
        <button type="button" class="fw-quick-chip" id="fw-md-modo">${tab.modo === 'editar' ? 'Visualizar' : 'Editar'}</button>
        <button type="button" class="btn-primario-white" id="fw-md-salvar" style="height:24px;padding:0 10px;font-size:11px">Salvar</button>
        <span class="mono" style="font-size:10.5px;color:#8e8e98;margin-left:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(tab.status || '')}</span>
      </div>
      ${tab.modo === 'editar'
        ? `<textarea class="fw-md-editor" id="fw-md-textarea" placeholder="Escreva sua nota em Markdown…"></textarea>`
        : `<div class="fw-md-preview">${renderizarMarkdownSeguro(tab.conteudo || '')}</div>`}
    `;
    const ta = $('fw-md-textarea');
    if (ta) {
      ta.value = tab.conteudo || '';
      ta.oninput = () => { tab.conteudo = ta.value; };
    }
    $('fw-md-nome').oninput = e => {
      tab.nome = e.target.value.trim();
      tab.caminho = tab.nome.includes('/') ? tab.nome : '';
      tab.titulo = tab.nome.split('/').pop() || 'nota.md';
      fwRenderizarAbas();
    };
    $('fw-md-modo').onclick = () => {
      tab.modo = tab.modo === 'editar' ? 'preview' : 'editar';
      fwRenderizarCorpo();
    };
    $('fw-md-salvar').onclick = () => {
      fwEnviar(tab, { t: 'salvarNotaMd', tabId: tab.id, caminho: tab.caminho, nome: tab.nome, conteudo: tab.conteudo });
    };
    return;
  }

  if (tab.tipo === 'abrir-md') {
    if (tab.itens === null) {
      body.innerHTML = '<div class="chat-empty" style="margin:auto;text-align:center">Listando arquivos Markdown…</div>';
      return;
    }
    if (!tab.itens.length) {
      body.innerHTML = `
        <div class="chat-empty" style="margin:auto;text-align:center;max-width:300px">
          <b>Nenhum arquivo .md encontrado</b>
          <span>Crie sua primeira nota em ${esc(tab.base || 'Ayllu')}.</span>
          <button type="button" class="btn-primario-white" id="fw-openmd-criar" style="margin:6px auto 0">Nova Nota Markdown</button>
        </div>
      `;
      $('fw-openmd-criar')?.addEventListener('click', () => fwCriarAbaMarkdown({ origem: tab }));
      return;
    }
    body.innerHTML = `
      <div class="fw-subbar">
        <span style="font-size:11.5px;color:#a1a1aa;flex:1">Arquivos Markdown em ${esc(tab.base || 'workspace')}</span>
        <button type="button" class="fw-quick-chip" id="fw-openmd-refresh">Atualizar</button>
      </div>
      <div class="fw-md-list">
        ${tab.itens.map((it, i) => `
          <button type="button" class="fw-md-row" data-md-idx="${i}">
            <span style="display:inline-flex;align-items:center;gap:8px">${icone('fileCode', 13)}<span>${esc(it.caminho)}</span></span>
            <span class="mono" style="font-size:10.5px;color:#71717a">${esc(it.origem)}</span>
          </button>
        `).join('')}
      </div>
    `;
    $('fw-openmd-refresh').onclick = () => fwEnviar(tab, { t: 'listarNotasMd', tabId: tab.id });
    body.querySelectorAll('[data-md-idx]').forEach(b => {
      b.onclick = () => {
        const it = tab.itens[Number(b.dataset.mdIdx)];
        if (it) fwEnviar(tab, { t: 'lerNotaMd', tabId: tab.id, caminho: it.caminho });
      };
    });
    return;
  }

  if (tab.tipo === 'browser') {
    const srcInicial = tab.url ? validarUrlBrowserFlutuante(tab.url) : { ok: false };
    const iframeSrc = srcInicial.ok ? srcInicial.url : 'about:blank';
    const avisoVisivel = tab.erroSeguranca ? 'block' : 'none';
    body.innerHTML = `
      <div class="fw-subbar">
        <input type="text" class="fw-url-in" id="fw-web-url" value="${esc(tab.url || '')}" placeholder="https://github.com/bieuzl/ayllu">
        <button type="button" class="fw-icon-btn" id="fw-web-reload" title="Recarregar">${icone('refresh', 12)}</button>
        <button type="button" class="fw-icon-btn" id="fw-web-ext" title="Abrir fora">${icone('external', 12)}</button>
      </div>
      <div id="fw-web-aviso" style="display:${avisoVisivel};padding:8px 12px;font-size:11.5px;color:#fcd34d;background:rgba(245,158,11,0.1);border-bottom:1px solid rgba(245,158,11,0.28)">${esc(tab.erroSeguranca || '')}</div>
      <iframe class="fw-iframe" id="fw-web-frame" src="${esc(iframeSrc)}" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer"></iframe>
    `;
    const irUrl = (u) => {
      const check = validarUrlBrowserFlutuante(u);
      const fr = $('fw-web-frame');
      const aviso = $('fw-web-aviso');
      if (!check.ok) {
        tab.erroSeguranca = check.motivo;
        tab.url = '';
        tab.titulo = 'Navegador';
        if (aviso) {
          aviso.textContent = check.motivo;
          aviso.style.display = 'block';
        }
        if (fr) fr.src = 'about:blank';
        fwRenderizarAbas();
        return;
      }
      tab.erroSeguranca = '';
      tab.url = check.url;
      tab.titulo = check.host || 'Navegador';
      if (aviso) {
        aviso.textContent = '';
        aviso.style.display = 'none';
      }
      fwRenderizarAbas();
      if (fr) fr.src = check.url;
      if ($('fw-web-url')) $('fw-web-url').value = check.url;
    };
    $('fw-web-url').addEventListener('keydown', e => { if (e.key === 'Enter') irUrl(e.target.value); });
    $('fw-web-reload').onclick = () => irUrl($('fw-web-url').value);
    $('fw-web-ext').onclick = () => {
      const check = validarUrlBrowserFlutuante($('fw-web-url').value);
      if (!check.ok) {
        $('fw-web-aviso').textContent = check.motivo;
        $('fw-web-aviso').style.display = 'block';
        return;
      }
      $('fw-web-aviso').style.display = 'none';
      window.open(check.url, '_blank', 'noopener,noreferrer');
    };
  }
}

function fwRenderizarTudo() {
  fwRenderizarAbas();
  fwRenderizarCorpo();
}

function alternarGavetaTerminal(forcar = null) {
  const abrir = forcar === null ? !fwState.aberta : Boolean(forcar);
  if (!abrir) { fwAbrirJanela(false); return; }
  fwAbrirJanela(true);
  const abaTerm = fwState.tabs.find(t => t.tipo === 'terminal' && t.projeto.id === fwContexto().id);
  if (abaTerm) { fwState.ativaId = abaTerm.id; fwRenderizarTudo(); setTimeout(() => $('fw-term-input')?.focus(), 20); }
  else fwCriarAbaTerminal();
}

$('fw-btn-add')?.addEventListener('click', () => fwCriarAbaLauncher());
$('fw-btn-min')?.addEventListener('click', () => fwAbrirJanela(false));
$('fw-btn-max')?.addEventListener('click', () => {
  fwState.expandida = !fwState.expandida;
  $('fw-window')?.classList.toggle('expandida', fwState.expandida);
});
// Arrastar pela barra superior da Janela Flutuante
let fwDrag = null;
$('fw-titlebar')?.addEventListener('mousedown', e => {
  if (e.target.closest('button')) return;
  if (fwState.expandida) return;
  e.preventDefault();
  fwDrag = { sx: e.clientX, sy: e.clientY, ox: fwState.x, oy: fwState.y };
});
// Redimensionar pelas 8 bordas/cantos
let fwResize = null;
$('fw-window')?.querySelectorAll('.fw-resize').forEach(h => {
  h.addEventListener('mousedown', e => {
    if (fwState.expandida) return;
    e.preventDefault();
    e.stopPropagation();
    fwResize = { dir: h.dataset.r, sx: e.clientX, sy: e.clientY, ox: fwState.x, oy: fwState.y, ow: fwState.w, oh: fwState.h };
  });
});
window.addEventListener('mousemove', e => {
  if (fwDrag) {
    fwState.x = fwDrag.ox + (e.clientX - fwDrag.sx);
    fwState.y = fwDrag.oy + (e.clientY - fwDrag.sy);
    fwAplicarGeometria();
  } else if (fwResize) {
    const dx = e.clientX - fwResize.sx, dy = e.clientY - fwResize.sy;
    const d = fwResize.dir;
    let nx = fwResize.ox, ny = fwResize.oy, nw = fwResize.ow, nh = fwResize.oh;
    if (d.includes('e')) nw = Math.max(400, fwResize.ow + dx);
    if (d.includes('s')) nh = Math.max(280, fwResize.oh + dy);
    if (d.includes('w')) { nw = Math.max(400, fwResize.ow - dx); nx = fwResize.ox + (fwResize.ow - nw); }
    if (d.includes('n')) { nh = Math.max(280, fwResize.oh - dy); ny = fwResize.oy + (fwResize.oh - nh); }
    fwState.x = nx; fwState.y = ny; fwState.w = nw; fwState.h = nh;
    fwAplicarGeometria();
  }
});
window.addEventListener('mouseup', () => { fwDrag = null; fwResize = null; });

// Atalhos de teclado da Janela Flutuante quando aberta (⌘ no macOS / Ctrl no Windows/Linux)
document.addEventListener('keydown', e => {
  if (!fwState.aberta || e.defaultPrevented || e.isComposing || emCampoEditavel(e) ||
      document.querySelector('dialog[open]') || obterModalLegadoAberto()) return;
  const mod = EH_MAC ? e.metaKey : e.ctrlKey;
  if (!mod || e.shiftKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 't') { e.preventDefault(); fwCriarAbaTerminal(); }
  else if (k === 'm') { e.preventDefault(); fwCriarAbaMarkdown(); }
  else if (k === 'o') { e.preventDefault(); fwCriarAbaAbrirMd(); }
  else if (k === 'b') { e.preventDefault(); fwCriarAbaBrowser(); }
  else if (k === 'w') { e.preventDefault(); fwAbrirJanela(false); }
});

// =========================================================================
// COMMAND PALETTE (Cmd+K / Ctrl+K)
// =========================================================================
let cmdkItens = [], cmdkIdx = 0;

function montarItensCommandPalette(filtro = '') {
  const q = filtro.toLowerCase().trim();
  const itens = [];

  // Ações rápidas
  itens.push({
    grp: 'Ações Rápidas', ico: 'terminal', titulo: 'Focar Painel de Terminal',
    sub: 'Abrir ou focar o terminal do agente ativo',
    run: () => {
      alternarSuperficie('campus');
      if ($('painel-cmd').classList.contains('recolhido')) definirChatDirRecolhido(false);
      if (painelCli.ativo()) painelCli.focar();
      else focarCompositorChat();
    }
  });
  itens.push({ grp: 'Ações Rápidas', ico: 'map', titulo: 'Visão Panorâmica da Cidade', sub: 'Atalho P', run: () => { alternarSuperficie('campus'); mostrarVisaoPanoramicaCidade(true); } });

  // Agentes do projeto ativo
  const prjAtual = projetoAtivo();
  if (compartilhar) itens.push({ grp: 'Ações Rápidas', ico: 'users', titulo: msgConfig('Salas da equipe', 'Team rooms'),
    sub: msgConfig('Convidar pessoas ou aceitar um convite', 'Invite people or accept an invitation'),
    run: () => compartilhar.abrir(projetoAtivo()) });
  if (prjAtual && filaPedidos) itens.push({ grp: 'Ações Rápidas', ico: 'clock', titulo: msgConfig('Fila de pedidos', 'Request queue'),
    sub: msgConfig('Reordenar ou cancelar pedidos pendentes', 'Reorder or cancel queued requests'),
    run: () => filaPedidos.abrir() });
  if (prjAtual) itens.push({ grp: 'Ações Rápidas', ico: 'shield', titulo: msgConfig('Auditoria dos agentes', 'Agent audit'),
    sub: msgConfig('Execuções, permissões MCP, arquivos e tokens', 'Runs, MCP permissions, files and tokens'),
    run: () => auditoria.abrir() });
  for (const a of (prjAtual?.agentes || [])) {
    const salaNome = prjAtual?.salas?.find(s => s.id === a.sala)?.nome || a.sala;
    itens.push({
      grp: 'Terminais de Agentes', ico: 'bot', titulo: a.nome,
      sub: `${prjAtual.nome} · ${salaNome}`,
      run: () => focarAgente(a.id)
    });
  }

  // Projetos / Edifícios
  for (const p of projetos) {
    itens.push({ grp: 'Projetos & Edifícios', ico: 'building', titulo: p.nome, sub: `Lote ${p.lote + 1} · ${p.pasta}`, run: () => { alternarSuperficie('campus'); focarPredio(p.id, true); } });
  }

  // Seções de Configuração
  document.querySelectorAll('.cfg-nav-item[data-pane]').forEach(b => {
    const tit = b.querySelector('.nav-lbl')?.textContent?.trim();
    if (!tit || b.closest('[hidden]')) return;
    itens.push({ grp: 'Configurações', ico: 'sliders', titulo: tit, sub: 'Central / ' + tit, run: () => alternarSuperficie('config', b.dataset.pane) });
  });

  // Os atalhos preenchem apenas o compositor web.
  const atalhos = usaTerminal ? [] : configServidor.comandosRapidos || [];
  for (const c of atalhos) {
    itens.push({
      grp: 'Atalhos de Prompt', ico: 'command', titulo: c.titulo, sub: (c.prompt || '').slice(0, 60),
      run: () => {
        alternarSuperficie('campus');
        aplicarDestinoComando(c);
        $('t').value = c.prompt || '';
        focarCompositorChat();
      }
    });
  }

  return itens.filter(it => !q || `${it.titulo} ${it.sub} ${it.grp}`.toLowerCase().includes(q));
}

function renderizarCommandPalette() {
  const list = $('cmdk-list');
  if (!list) return;
  cmdkItens = montarItensCommandPalette($('cmdk-input')?.value || '');
  if (cmdkIdx < 0 || cmdkIdx >= cmdkItens.length) cmdkIdx = 0;
  list.innerHTML = '';
  if (!cmdkItens.length) {
    list.innerHTML = '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--cfg-muted)">Nenhum comando encontrado.</div>';
    return;
  }
  let ultGrp = '';
  cmdkItens.forEach((it, idx) => {
    if (it.grp !== ultGrp) {
      ultGrp = it.grp;
      const g = document.createElement('div');
      g.className = 'cmdk-grp';
      g.textContent = it.grp;
      list.append(g);
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cmdk-item' + (idx === cmdkIdx ? ' ativo' : '');
    b.innerHTML = `<span class="cmdk-item-l">${icone(it.ico, 14)} <span>${esc(it.titulo)}</span></span><small>${esc(it.sub)}</small>`;
    b.onclick = () => { $('modal-cmdk').close(); it.run(); };
    list.append(b);
  });
  if (cmdkIdx === 0) list.scrollTop = 0;
  else list.querySelector('.ativo')?.scrollIntoView({ block: 'nearest' });
}

function abrirCommandPalette() {
  $('opcoes-app').hidePopover();
  const m = $('modal-cmdk');
  if (!m) return;
  m.showModal();
  cmdkIdx = 0;
  $('cmdk-input').value = '';
  renderizarCommandPalette();
}

$('cmdk-input')?.addEventListener('input', () => { cmdkIdx = 0; renderizarCommandPalette(); });
$('cmdk-input')?.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { e.preventDefault(); cmdkIdx = Math.min(cmdkItens.length - 1, cmdkIdx + 1); renderizarCommandPalette(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); cmdkIdx = Math.max(0, cmdkIdx - 1); renderizarCommandPalette(); }
  else if (e.key === 'Enter' && cmdkItens[cmdkIdx]) { e.preventDefault(); $('modal-cmdk').close(); cmdkItens[cmdkIdx].run(); }
});
$('modal-cmdk')?.addEventListener('click', e => { if (e.target === $('modal-cmdk')) $('modal-cmdk').close(); });

// =========================================================================
// RENDERIZAÇÃO 60 FPS DA CIDADE, TELHADOS INTELIGENTES E MINIMAPA URBANO
// =========================================================================
function destinoIdeal(a) {
  if (a.estado === 'dormindo' && a.cama) return a.cama;
  if (a.estado === 'cansado' && a.postoCopa) return a.postoCopa;
  return a.mesa;
}

function passoAgente(a, t, reduzirMovimento) {
  const indoDormir = a.estado === 'dormindo';
  if (indoDormir !== Boolean(a.indoDormir)) {
    a.voltandoDaCama = !indoDormir;
    a.indoDormir = indoDormir;
    a.q = [];
    a.wait = 0;
    a.carry = 0;
    if (indoDormir) a.visitas = [];
  }
  if (!indoDormir && a.encontro && !a.q.length) { a.walk = 0; return; }
  if (a.wait && t < a.wait) { a.walk = 0; return; }
  a.wait = 0;
  let p = a.q[0];
  if (!p) {
    let d = destinoIdeal(a);
    while (!indoDormir && a.visitas?.length) {
      const visita = a.visitas.shift();
      const alvo = ag[visita.agenteId];
      if (!alvo || alvo.projetoId !== a.projetoId) continue;
      d = alvo.pontoVisita || [alvo.mesa[0] + (a.x < alvo.mesa[0] ? -24 : 24), alvo.mesa[1] + 4];
      a.carry = visita.bastao ? 2 : 1;
      break;
    }
    if (d && Math.hypot(d[0] - a.x, d[1] - a.y) > 4) {
      const proj = projetos.find(x => x.id === a.projetoId);
      const geom = proj ? geometriasPorLote.get(proj.lote) : null;
      a.q = calcularRotaNoPredio(a.x, a.y, d[0], d[1], geom);
    }
    if (a.carry) a.q.push({ w: 750 });
    p = a.q[0];
  }
  if (!p) { a.walk = 0; a.voltandoDaCama = false; return; }
  if (p.w) { a.wait = t + p.w; a.q.shift(); a.carry = 0; return; }
  if (reduzirMovimento) {
    // Salta os pontos intermediários e mantém as pausas e o estado da tarefa.
    while (a.q[1] && !a.q[1].w) a.q.shift();
    [a.x, a.y] = a.q.shift();
    a.walk = 0;
    return;
  }
  const multVel = Math.max(0.4, Number(configServidor.simulacao?.velocidadeBonecos ?? 1));
  const dx = p[0] - a.x, dy = p[1] - a.y, dist = Math.hypot(dx, dy);
  const vel = (a.carry === 2 ? 3.5 : 2.8) * multVel;
  if (dist <= vel) { a.x = p[0]; a.y = p[1]; a.q.shift(); }
  else { a.x += (dx / dist) * vel; a.y += (dy / dist) * vel; a.walk = 1; }
}

function desenharCoroaPixel(c2d, x, y) {
  c2d.fillStyle = '#facc15';
  c2d.fillRect(x, y + 4, 9, 3);
  c2d.fillRect(x, y + 1, 2, 3);
  c2d.fillRect(x + 3.5, y, 2, 4);
  c2d.fillRect(x + 7, y + 1, 2, 3);
}

function desenharPlacasSalasPredio(proj, geom) {
  ctx.font = '500 12px system-ui, sans-serif';
  for (const s of (proj.salas || [])) {
    const r = geom.salasMundo[s.id];
    if (!r) continue;
    if (planta.destaque() === r) {
      ctx.strokeStyle = '#ffca70';
      ctx.lineWidth = 3 / cam.z;
      ctx.strokeRect(r.x, r.y, r.w, r.h);
    }
    const vip = s.id === 'presidencia';
    const membros = agentesLocais.map(s => ag[s.id]).filter(a => {
      if (a.projetoId !== proj.id) return false;
      const sv = a.estado === 'dormindo' ? 'lounge' : (a.estado === 'cansado' ? 'copa' : a.sala);
      return sv === s.id;
    });
    const ativo = membros.some(a => a.estado === 'trabalhando' || a.statusTipo === 'work');
    const padCoroa = vip ? 13 : 0;
    // Preserve o tamanho de leitura ao afastar a câmera, respeitando a largura da sala.
    const escala = Math.min(3.125, Math.max(.85, 1 / cam.z));
    const nome = cam.z < .65 || ctx.measureText(s.nome).width + 48 > (r.w - 6) / escala
      ? siglasSalas[s.id] || s.nome.split(/ [·&-] /)[0] : s.nome;
    const wTxt = Math.min((r.w - 6) / escala - 28 - padCoroa, Math.ceil(ctx.measureText(`${nome}  ${membros.length}`).width));
    const w = wTxt + 28 + padCoroa;
    ctx.save();
    ctx.translate(r.x + r.w / 2, r.y);
    ctx.scale(escala, escala);
    const bx = -w / 2, by = -13;

    ctx.fillStyle = vip ? 'rgba(24, 20, 14, 0.95)' : 'rgba(18, 21, 28, 0.92)';
    ctx.beginPath(); ctx.roundRect(bx, by, w, 21, 6); ctx.fill();
    ctx.strokeStyle = vip ? '#f5bf74' : (ativo ? 'rgba(52, 211, 153, 0.65)' : 'rgba(255,255,255,0.16)');
    ctx.lineWidth = vip ? 1.4 : 1.1; ctx.stroke();

    ctx.fillStyle = ativo ? '#34d399' : (vip ? '#f5bf74' : '#89919b');
    ctx.beginPath(); ctx.arc(bx + 11, by + 10.5, 3.2, 0, Math.PI * 2); ctx.fill();

    let tx = bx + 19;
    if (vip) { desenharCoroaPixel(ctx, tx, by + 6.5); tx += 13; }
    ctx.fillStyle = vip ? '#ffdaaa' : '#f0f0ef';
    ctx.textAlign = 'left';
    ctx.fillText(nome, tx, by + 14.5, Math.max(1, wTxt - 10));
    ctx.fillStyle = vip ? '#f5bf74' : '#b6b8bc';
    ctx.textAlign = 'right';
    ctx.fillText(String(membros.length), bx + w - 9, by + 14.5);
    ctx.restore();
  }
  ctx.textAlign = 'left';
}

function desenharAgenteNoMundo(a, t) {
  const deitado = agenteDeitado(a);
  const X = a.x, Y = a.y;

  if (selecionadoId === a.id) {
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(X, Y + 2, 16, 7, 0, 0, Math.PI * 2); ctx.stroke();
  }

  desenharSpritePersonagem(ctx, X, Y, a.visual, {
    dormindo: deitado, escalaCama: a.escalaCama,
    andando: Boolean(a.walk),
    trabalhando: (a.estado === 'trabalhando' || a.statusTipo === 'work') && !a.walk,
    lider: a.papel === 'lider',
    t
  });

  if (a.carry) {
    ctx.fillStyle = a.carry === 2 ? '#eab308' : '#f8fafc';
    ctx.fillRect(X + 9, Y - 19, 9, 11);
  }

}

function desenharPlaquetaAgente(a, t) {
  const X = a.x, Y = a.y;
  const deitado = agenteDeitado(a);
  // Na visão geral, identifique quem está em foco sem cobrir as outras mesas.
  const destaque = agenteSobCursor === a.id || (!agenteSobCursor && selecionadoId === a.id);
  // Durante a troca de turno a equipe atravessa a mesma porta.
  if (!destaque && (deitado || (a.walk && !a.carry && (a.indoDormir || a.voltandoDaCama)))) return;
  const mostrarNome = configServidor.simulacao?.mostrarPlaquetas !== false && (cam.z >= .8 || destaque);
  const escala = Math.min(3, Math.max(1, 1 / cam.z));
  const py = Y - (deitado ? 12 : 40) - 16 * escala;
  if (!mostrarNome && (configServidor.simulacao?.mostrarBaloes === false ||
      (!a.carry && a.estado !== 'trabalhando' && !deitado && a.estado !== 'exausto'))) return;
  ctx.save();
  ctx.translate(X, py);
  ctx.scale(escala, escala);
  ctx.translate(-X, -py);
  if (mostrarNome) {
    ctx.font = '600 10px "Plus Jakarta Sans", system-ui, sans-serif';
    const padLider = a.papel === 'lider' ? 12 : 0;
    const pw = Math.ceil(ctx.measureText(a.nome).width) + 24 + padLider, ph = 16, px = X - pw / 2;

    ctx.fillStyle = destaque ? '#29241e' : 'rgba(21, 22, 24, 0.92)';
    ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 5); ctx.fill();
    ctx.strokeStyle = destaque || a.papel === 'lider' ? '#f5bf74' : (a.estado === 'trabalhando' ? 'rgba(52,211,153,0.75)' : 'rgba(255,255,255,0.14)');
    ctx.lineWidth = 1; ctx.stroke();

    ctx.fillStyle = contas[a.conta]?.cor || '#e07a38';
    ctx.fillRect(px + 2, py + 3, 2, 10);
    ctx.fillStyle = '#f1f5f9';
    ctx.font = '700 8px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(a.conta || '–', px + 8.5, py + 10.8);

    let nx = px + 17;
    if (a.papel === 'lider') { desenharCoroaPixel(ctx, nx, py + 4); nx += 12; }
    ctx.fillStyle = destaque ? '#ffdaaa' : '#f0f0ef';
    ctx.font = '600 10px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(a.nome, nx, py + 11.5);
  }

  if (configServidor.simulacao?.mostrarBaloes !== false) {
    let balao = '';
    if (a.carry) balao = a.carry === 2 ? 'BASTÃO' : 'DELEGANDO';
    else if (a.estado === 'trabalhando') balao = 'ATUAÇÃO ' + '.'.repeat(1 + ((t / 280 | 0) % 3));
    else if (deitado) {
      balao = a.acordaEm ? `Zzz ${formatarContagemAte(a.acordaEm)}` : 'Zzz';
    } else if (a.estado === 'exausto') balao = `${a.energia}%`;

    if (balao) {
      if (!mostrarNome) ctx.translate(0, 16);
      ctx.font = '600 9px "JetBrains Mono", monospace';
      const bw = Math.ceil(ctx.measureText(balao).width) + 10;
      ctx.fillStyle = a.carry === 2 ? '#fef08a' : 'rgba(244, 244, 246, 0.95)';
      ctx.beginPath(); ctx.roundRect(X - bw / 2, py - 17, bw, 13.5, 4); ctx.fill();
      ctx.fillStyle = '#09090b';
      ctx.textAlign = 'center';
      ctx.fillText(balao, X, py - 7.5);
      ctx.textAlign = 'left';
    }
  }
  ctx.restore();
}

const planta = criarPlanta($('minimapa-card'), sala => {
  medirAreaMapa();
  enquadramento = null;
  enquadrarMapa({ x: sala.x - 30, y: sala.y - 42, w: sala.w + 60, h: sala.h + 84 }, 1.65, true);
  canvas.focus({ preventScroll: true });
}, () => {
  medirAreaMapa();
  ajustarMinimapa();
  reenquadrarMapa();
});

function obterProjecaoMinimapa() {
  const w = miniCanvas.width / dprMapa, h = miniCanvas.height / dprMapa;
  const escala = Math.min(w / cidade.largura, h / cidade.altura);
  return { w, h, escala, x: (w - cidade.largura * escala) / 2, y: (h - cidade.altura * escala) / 2 };
}

let ultimaPorcentagemZoom;
function renderizarMinimapa() {
  // A animação da cidade não suja o minimapa enquanto a vista e os projetos não mudam.
  if (estadoMinimapa && estadoMinimapa.x === cam.x && estadoMinimapa.y === cam.y &&
      estadoMinimapa.z === cam.z && estadoMinimapa.area === areaMapa &&
      estadoMinimapa.projetos === projetos && estadoMinimapa.ativo === projetoAtivoId) return;
  estadoMinimapa = { ...cam, area: areaMapa, projetos, ativo: projetoAtivoId };

  const { w, h, escala, x, y } = obterProjecaoMinimapa();
  miniCtx.setTransform(dprMapa, 0, 0, dprMapa, 0, 0);
  miniCtx.fillStyle = '#181a1c';
  miniCtx.fillRect(0, 0, w, h);
  miniCtx.save();
  miniCtx.translate(x, y);
  miniCtx.beginPath();
  miniCtx.rect(0, 0, cidade.largura * escala, cidade.altura * escala);
  miniCtx.clip();
  pintarMiniArquipelago(miniCtx, cidade, escala);
  miniCtx.strokeStyle = 'rgba(203, 213, 225, 0.55)';
  miniCtx.lineWidth = 1;
  miniCtx.setLineDash([2, 2]);
  for (const lt of cidade.visiveis) {
    if (projetosPorLote.has(lt.idx)) continue;
    const terreno = cidade.parcelas.get(lt.idx);
    miniCtx.strokeRect(terreno.x * escala, terreno.y * escala, terreno.w * escala, terreno.h * escala);
  }
  miniCtx.setLineDash([]);

  // Interseção da área visível da câmera com os limites do minimapa.
  const vx = ((areaMapa.x - cam.x) / cam.z) * escala;
  const vy = ((areaMapa.y - cam.y) / cam.z) * escala;
  const vw = (areaMapa.w / cam.z) * escala, vh = (areaMapa.h / cam.z) * escala;
  const inicioX = Math.max(0.6, vx), inicioY = Math.max(0.6, vy);
  const fimX = Math.min(cidade.largura * escala - 0.6, vx + vw);
  const fimY = Math.min(cidade.altura * escala - 0.6, vy + vh);
  miniCtx.strokeStyle = '#e5e9dd';
  miniCtx.lineWidth = 1.2;
  if (fimX > inicioX && fimY > inicioY) miniCtx.strokeRect(inicioX, inicioY, fimX - inicioX, fimY - inicioY);
  // Os marcadores ficam acima do contorno da câmera e mantêm o tamanho em pixels CSS.
  for (const p of projetosLocais) {
    if (p.id !== projetoAtivoId) desenharMarcadorProjeto(p, escala);
  }
  const ativo = projetoAtivo();
  if (ativo) desenharMarcadorProjeto(ativo, escala);
  miniCtx.restore();
}

function atualizarControlesMapa() {
  rotulosMapa.atualizar(projetosLocais, geometriasPorLote, projetoAtivoId, areaMapa, cam, modoVisaoCidade);
  const pctZoom = Math.round(cam.z * 100) + '%';
  if (pctZoom !== ultimaPorcentagemZoom) {
    $('mapa-zoom').textContent = pctZoom;
    ultimaPorcentagemZoom = pctZoom;
  }
}

function posicaoMarcadorProjeto(lote, escala) {
  return { x: (lote.x + lote.w / 2) * escala, y: (lote.y + lote.h / 2) * escala };
}

function desenharMarcadorProjeto(projeto, escala) {
  const ativo = projeto.id === projetoAtivoId;
  const { x, y } = posicaoMarcadorProjeto(cidade.lotes[atlas.posicao(projeto)], escala);
  miniCtx.beginPath();
  miniCtx.arc(x, y, ativo ? 5.5 : 4.5, 0, Math.PI * 2);
  miniCtx.fillStyle = projeto.precisamDeVoce > 0 ? '#fbbf24' : projeto.trabalhandoQtd > 0 ? '#34d399' : '#bae6fd';
  miniCtx.fill();
  miniCtx.strokeStyle = '#172332';
  miniCtx.lineWidth = 2;
  miniCtx.stroke();
  if (ativo) {
    miniCtx.beginPath();
    miniCtx.arc(x, y, 7, 0, Math.PI * 2);
    miniCtx.strokeStyle = '#fff';
    miniCtx.lineWidth = 1.4;
    miniCtx.stroke();
  }
}

function loteNoMinimapa(e) {
  const r = miniCanvas.getBoundingClientRect();
  const { x, y, escala } = obterProjecaoMinimapa();
  if (escala <= 0) return;
  const mx = e.clientX - r.left - miniCanvas.clientLeft - x;
  const my = e.clientY - r.top - miniCanvas.clientTop - y;
  let maisProximo, distancia = 11;
  for (const projeto of projetosLocais) {
    const lote = cidade.lotes[atlas.posicao(projeto)];
    const marcador = posicaoMarcadorProjeto(lote, escala);
    const d = Math.hypot(mx - marcador.x, my - marcador.y);
    if (d < distancia) {
      maisProximo = lote;
      distancia = d;
    }
  }
  return maisProximo || obterLoteNoPonto(mx / escala, my / escala);
}

miniCanvas.addEventListener('pointermove', e => {
  const lt = loteNoMinimapa(e);
  miniCanvas.title = lt ? projetosPorLote.get(lt.idx)?.nome || `Adicionar projeto ao lote ${lt.idx + 1}` : '';
});
miniCanvas.addEventListener('click', e => {
  const lt = loteNoMinimapa(e);
  if (!lt) return;
  const p = projetosPorLote.get(lt.idx);
  if (p) focarPredio(p.id, true);
  else abrirModalConstruirLote();
});

function obterLoteNoPonto(x, y, incluirPlaca = false) {
  const livre = cidade.livre;
  if (livre && incluirPlaca && Math.abs(x - livre.x - livre.w/2) * cam.z <= 39 &&
    Math.abs(y - livre.y - livre.h/2) * cam.z <= 16) return livre;
  for (const terreno of cidade.parcelas.values()) {
    if (x >= terreno.x && x <= terreno.x + terreno.w && y >= terreno.y && y <= terreno.y + terreno.h)
      return cidade.lotes[terreno.idx];
  }
}

let ultimaPinturaMapa = -Infinity;
function tick(t) {
  const reduzirMovimento = movimentoReduzido.matches;
  const tempoAnimacao = reduzirMovimento ? 0 : t;
  encontros.atualizar(t);
  for (const s of agentesLocais) passoAgente(ag[s.id], t, reduzirMovimento);

  // Preserve a simulação. Reduza apenas a pintura quando o mapa fica em segundo plano.
  const foco = document.body.classList.contains('modo-foco') && !modoVisaoCidade &&
    !document.body.classList.contains('chat-recolhido') && innerWidth >= 860 && projetoAtivo();
  const coberto = $('historico-uso').open || $('equipe').open || $('atlas').open || $('abertura').open || $('modal-comunicacao').open || $('modal-fichas-entrega').open
    || $('modal-onboarding').open || $('modal-ajuda').open || $('modal-lote').open;
  const intervalo = coberto || !document.hasFocus() ? 250 : transicaoCamera || arrastando ? 0 : 1000 / 30 - 1;
  if (!foco && !$('aba-config').classList.contains('aberta') && t - ultimaPinturaMapa >= intervalo) {
    ultimaPinturaMapa = t;
    if ((window.devicePixelRatio || 1) !== dprMapa) ajustarCanvas();
    atualizarTransicaoCamera(t);
    limitarCamera();

    const centroMundoX = (areaMapa.x + areaMapa.w / 2 - cam.x) / cam.z;
    const centroMundoY = (areaMapa.y + areaMapa.h / 2 - cam.y) / cam.z;
    const loteSobCamera = obterLoteNoPonto(centroMundoX, centroMundoY);
    const vista = { x: -cam.x / cam.z, y: -cam.y / cam.z, w: telaMapa.width / cam.z, h: telaMapa.height / cam.z };

    const dpr = dprMapa;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#186884';
    ctx.fillRect(0, 0, canvas.width / dpr, canvas.height / dpr);

    ctx.save();
    ctx.translate(cam.x, cam.y);
    ctx.scale(cam.z, cam.z);

    const segundoSolar = Math.floor(Date.now() / 1000);
    if (segundoSolar !== ultimoSegundoSolar) {
      estadoSolar = obterEstadoSolar(modoIluminacao, new Date(segundoSolar * 1000));
      ultimoSegundoSolar = segundoSolar;
    }
    const solar = estadoSolar;
    const tema = document.documentElement.dataset.tema || 'ayllu';
    const camadas = cacheMapa.obterCamadas(cidade, vista, cam.z * dpr, solar.night > 0.04, tema, solar.night > .7);

    for (const tile of camadas.base) desenharCamadaMapa(ctx, tile, vista);
    desenharSombrasDinamicasCidade(ctx, solar, geometriasPorLote, vista);
    animarArquipelago(ctx, cidade, vista, camadas, tempoAnimacao, configServidor.simulacao?.mostrarCarros !== false);
    const prediosVisiveis = [];

    for (const lt of cidade.visiveis) {
      const proj = projetosPorLote.get(lt.idx);
      const visivel = lt.x <= vista.x + vista.w && lt.x + lt.w >= vista.x &&
        lt.y <= vista.y + vista.h && lt.y + lt.h >= vista.y;
      if (!proj) continue;

      const cameraSobreEsteLote = loteSobCamera === lt;

      // A câmera pode revelar outro prédio, mas só um clique troca o destino dos comandos.
      const deveAbrirTelhado = !modoVisaoCidade && cam.z >= ZOOM_ABRIR_TELHADO && (proj.id === projetoAtivoId || (cam.z >= 0.38 && cameraSobreEsteLote));
      const alvoAlpha = deveAbrirTelhado ? 0 : 1;
      const atualAlpha = alphaTelhado[proj.id] ?? (proj.id === projetoAtivoId ? 0 : 1);
      alphaTelhado[proj.id] = reduzirMovimento ? alvoAlpha : atualAlpha + (alvoAlpha - atualAlpha) * 0.16;

      if (!visivel) continue;
      const geom = geometriasPorLote.get(proj.lote);
      const visivelAgora = { proj, geom, agentes: [] };
      prediosVisiveis.push(visivelAgora);
      // Desenhar interior se o telhado não estiver 100% fechado
      if (alphaTelhado[proj.id] < 0.99) {
        ctx.drawImage(obterCanvasInteriorPredio(proj.porte, estiloProjeto(proj), proj.agentes?.length), lt.x, lt.y);
        const agPredio = (proj.agentes || []).map(s => ag[s.id]);
        desenharDetalhesDinamicosPredio(ctx, tempoAnimacao, geom, agPredio);
        agPredio.sort((a, b) => a.y - b.y).forEach(a => desenharAgenteNoMundo(a, tempoAnimacao));
        visivelAgora.agentes = agPredio;
      }

      // Sobrepor Telhado Inteligente quando fechado ou em transição
      if (alphaTelhado[proj.id] > 0.02) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, alphaTelhado[proj.id]);
        ctx.drawImage(obterCanvasTelhadoPredio(proj.porte, estiloProjeto(proj)), lt.x, lt.y);
        ctx.restore();
      }
    }

    desenharIluminacaoEAnimacoesCidade(ctx, tempoAnimacao, solar, camadas, vista);
    // Sinalização e fontes emissivas são compostas após a atmosfera.
    if (cidade.livre) cacheMapa.desenharTerrenoDisponivel(ctx, cidade.livre, loteHoverIdx === cidade.livre.idx, cam.z);
    for (const { proj, geom, agentes } of prediosVisiveis) {
      const telhado = alphaTelhado[proj.id];
      if (telhado > .02 && solar.night > .04) {
        ctx.save();
        ctx.globalAlpha = telhado * solar.night * .86;
        desenharJanelasAcesasFachada(ctx, geom, proj.trabalhandoQtd || 0, solar);
        ctx.restore();
      }
      if (!modoVisaoCidade && telhado <= .35) {
        desenharPlacasSalasPredio(proj, geom);
        const encontro = encontros.ativos.get(proj.id);
        for (const agente of agentes) {
          if (encontro && Math.abs(agente.x - encontro.x) * cam.z < 190 && Math.abs(agente.y - encontro.y) * cam.z < 66) continue;
          desenharPlaquetaAgente(agente, tempoAnimacao);
        }
        if (encontro) desenharEncontro(ctx, encontro, tempoAnimacao, cam.z, estilos[estiloProjeto(proj)]);
      }
    }
    ctx.restore();
    atualizarControlesMapa();
    if (!modoVisaoCidade) {
      const projeto = projetoAtivo();
      if ($('minimapa-card').dataset.modo === 'cidade') {
        if (!$('mini-conteudo').hidden) renderizarMinimapa();
      } else if (projeto) {
        planta.atualizar(projeto, geometriasPorLote.get(projeto.lote), ag, t,
          () => obterCanvasInteriorPredio(projeto.porte, estiloProjeto(projeto), projeto.agentes?.length));
      }
    }
  }
  requestAnimationFrame(tick);
}

// Em caso de sobreposição, prevalece o personagem mais à frente.
function agenteNoPonto(wx, wy) {
  let alvo = null;
  for (const { id } of agentesLocais) {
    const a = ag[id];
    if (!a || (alphaTelhado[a.projetoId] ?? 0) >= .5 || (alvo && a.y <= alvo.y)) continue;
    if (atingeAgente(a, wx, wy)) alvo = a;
  }
  return alvo;
}

// Mouse Pan, Zoom, Hover de Terreno e Clique em Prédio/Agente
canvas.addEventListener('pointerleave', () => { agenteSobCursor = null; });
palco.addEventListener('pointerdown', e => {
  if (e.target !== canvas || e.button !== 0 || !e.isPrimary) return;
  canvas.setPointerCapture(e.pointerId);
  arrastando = { id: e.pointerId, x: e.clientX, y: e.clientY, camX: cam.x, camY: cam.y };
  moveuDrag = false;
  transicaoCamera = null;
  palco.classList.add('arrastando');
});
window.addEventListener('pointermove', e => {
  if (!e.isPrimary) return;
  if (!arrastando && e.target !== canvas) {
    loteHoverIdx = -1;
    return;
  }
  const r = palco.getBoundingClientRect();
  const wx = (e.clientX - r.left - cam.x) / cam.z;
  const wy = (e.clientY - r.top - cam.y) / cam.z;
  const lt = obterLoteNoPonto(wx, wy, true);
  loteHoverIdx = lt ? lt.idx : -1;
  agenteSobCursor = !arrastando && !modoVisaoCidade ? agenteNoPonto(wx, wy)?.id : null;
  const loteClicavel = lt && (!projetosPorLote.has(lt.idx) || (alphaTelhado[projetosPorLote.get(lt.idx)?.id] ?? 1) > .45);
  canvas.style.cursor = agenteSobCursor || loteClicavel ? 'pointer' : '';

  if (!arrastando) return;
  const dx = e.clientX - arrastando.x, dy = e.clientY - arrastando.y;
  if (!moveuDrag && Math.hypot(dx, dy) <= 4) return;
  moveuDrag = true;
  enquadramento = null;
  cam.x = arrastando.camX + dx;
  cam.y = arrastando.camY + dy;
  limitarCamera();
});
canvas.addEventListener('pointercancel', () => {
  arrastando = null;
  palco.classList.remove('arrastando');
});
canvas.addEventListener('pointerup', e => {
  if (arrastando?.id !== e.pointerId) return;
  arrastando = null;
  palco.classList.remove('arrastando');
  if (moveuDrag) return;

  const r = palco.getBoundingClientRect();
  const wx = (e.clientX - r.left - cam.x) / cam.z;
  const wy = (e.clientY - r.top - cam.y) / cam.z;

  // 1. Verificar se clicou num lote
  const lt = obterLoteNoPonto(wx, wy, true);
  if (lt) {
    const proj = projetosPorLote.get(lt.idx);
    if (!proj) {
      abrirModalConstruirLote();
      return;
    }
    // Se o telhado estava fechado, clicar no prédio voa até ele e abre o telhado!
    if (proj.id !== projetoAtivoId || (alphaTelhado[proj.id] ?? 0) > 0.45) {
      focarPredio(proj.id, true);
      return;
    }
  }

  // 2. Verificar clique num agente de prédio aberto
  const clicado = agenteNoPonto(wx, wy);
  if (clicado) {
    focarAgente(clicado.id, { centralizar: false });
  } else {
    selecionadoId = null;
    $('inspetor').style.display = 'none';
    renderizarSidebar();
  }
});

function ajustarZoomMapa(fator, x = areaMapa.x + areaMapa.w / 2, y = areaMapa.y + areaMapa.h / 2) {
  enquadramento = null;
  transicaoCamera = null;
  const z = Math.max(obterMinZoom(), Math.min(ZOOM_MAX, cam.z * fator));
  cam.x = x - (x - cam.x) * z / cam.z;
  cam.y = y - (y - cam.y) * z / cam.z;
  cam.z = z;
  limitarCamera();
}

$('mapa-menos').onclick = () => ajustarZoomMapa(1 / 1.25);
$('mapa-mais').onclick = () => ajustarZoomMapa(1.25);
$('mapa-focar').onclick = () => {
  focarPredio(projetoAtivoId);
  canvas.focus({ preventScroll: true });
};
canvas.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const passos = { ArrowLeft: [72,0], ArrowRight: [-72,0], ArrowUp: [0,72], ArrowDown: [0,-72] };
  if (Object.hasOwn(passos, e.key)) {
    const [dx, dy] = passos[e.key];
    enquadramento = null;
    transicaoCamera = null;
    cam.x += dx;
    cam.y += dy;
    limitarCamera();
  } else if (e.key === '+' || e.key === '=') ajustarZoomMapa(1.25);
  else if (e.key === '-') ajustarZoomMapa(1 / 1.25);
  else if (e.key === 'Home') focarPredio(projetoAtivoId);
  else if (e.key === '0') mostrarVisaoPanoramicaCidade();
  else return;
  e.preventDefault();
});
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  const r = palco.getBoundingClientRect();
  const dy = e.deltaMode === 1 ? e.deltaY * 16 : (e.deltaMode === 2 ? e.deltaY * 120 : e.deltaY);
  const delta = Math.max(-90, Math.min(90, dy));
  ajustarZoomMapa(Math.exp(-delta * (e.ctrlKey ? 0.0045 : 0.0014)), e.clientX - r.left, e.clientY - r.top);
}, { passive: false });

$('btn-som').onclick = () => {
  somAtivo = !somAtivo;
  $('som-icone').innerHTML = icone(somAtivo ? 'volumeOn' : 'volumeOff', 16);
  $('btn-som').setAttribute('aria-pressed', String(somAtivo));
  $('som-estado').textContent = somAtivo ? msgConfig('Ligado', 'On') : msgConfig('Desligado', 'Off');
  if (somAtivo) beep(660, 0.08, 'triangle');
};
function definirSidebarEsqRecolhida(recolher) {
  const p = $('painel-esq');
  const btnReabrir = $('btn-reabrir-esq');
  if (!p) return;
  p.classList.toggle('recolhido', Boolean(recolher));
  document.body.classList.toggle('esq-recolhido', Boolean(recolher));
  if (btnReabrir) btnReabrir.style.display = recolher ? 'grid' : 'none';
  medirAreaMapa();
  reenquadrarMapa();
}
$('btn-toggle-esq').onclick = e => {
  const porTeclado = e.currentTarget.matches(':focus-visible');
  definirSidebarEsqRecolhida(true);
  if (porTeclado) $('btn-reabrir-esq')?.focus();
};
$('btn-reabrir-esq')?.addEventListener('click', e => {
  const porTeclado = e.currentTarget.matches(':focus-visible');
  definirSidebarEsqRecolhida(false);
  if (porTeclado) $('btn-toggle-esq')?.focus();
});

function definirChatDirRecolhido(recolher) {
  const p = $('painel-cmd');
  const btnReabrir = $('btn-reabrir-chat');
  if (!p) return;
  if (recolher && p.classList.contains('expandido')) alternarExpandirPrompt(false);
  p.classList.toggle('recolhido', Boolean(recolher));
  document.body.classList.toggle('chat-recolhido', Boolean(recolher));
  if (btnReabrir) btnReabrir.style.display = recolher ? 'grid' : 'none';
  medirAreaMapa();
  reenquadrarMapa();
}
$('btn-toggle-chat')?.addEventListener('click', e => {
  const porTeclado = e.currentTarget.matches(':focus-visible');
  definirChatDirRecolhido(true);
  if (porTeclado) $('btn-reabrir-chat')?.focus();
});
$('btn-reabrir-chat')?.addEventListener('click', e => {
  const porTeclado = e.currentTarget.matches(':focus-visible');
  definirChatDirRecolhido(false);
  if (porTeclado) $('btn-toggle-chat')?.focus();
});

function modoFoco(ativo) {
  document.body.classList.toggle('modo-foco', ativo);
  $('btn-foco').setAttribute('aria-pressed',String(ativo));
  localStorage.setItem('ayllu.foco',ativo?'1':'0');
  if (ativo && projetoAtivo()) {
    definirPanoramica(false);
    definirSidebarEsqRecolhida(false);
    definirChatDirRecolhido(false);
  }
  window.dispatchEvent(new Event('resize'));
}
$('btn-foco').onclick=()=>{
  $('opcoes-app').hidePopover();
  modoFoco(!document.body.classList.contains('modo-foco'));
  $('btn-opcoes').focus();
};
if (localStorage.getItem('ayllu.foco')==='1') modoFoco(true);

function ajustarAlturaPromptDiretor() {
  const ta = $('t');
  const card = $('painel-cmd');
  if (!ta || !card) return;
  ta.style.height = '48px';
  const nova = Math.min(280, Math.max(48, ta.scrollHeight));
  ta.style.height = `${nova}px`;
}

function alternarExpandirPrompt(forcar = null) {
  const card = $('painel-cmd');
  const bg = $('cmd-backdrop');
  const btn = $('btn-cmd-expandir');
  if (!card) return;
  const abrir = forcar !== null ? Boolean(forcar) : !card.classList.contains('expandido');
  card.classList.toggle('expandido', abrir);
  document.body.classList.toggle('cmd-expandido', abrir);
  bg?.classList.toggle('aberto', abrir);
  if (btn) {
    btn.setAttribute('aria-label', abrir ? 'Restaurar tamanho' : 'Expandir painel');
    btn.title = abrir ? 'Restaurar tamanho' : 'Expandir painel';
    btn.innerHTML = abrir
      ? '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10 6h4V2M6 10H2v4M14 2l-4 4M2 14l4-4"/></svg>'
      : '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9"/></svg>';
  }
  ajustarAlturaPromptDiretor();
  if (painelCli.ativo()) painelCli.focar();
  else {
    $('chat-feed').scrollTop = $('chat-feed').scrollHeight;
    if (abrir) $('t')?.focus();
  }
}

$('t')?.addEventListener('input', ajustarAlturaPromptDiretor);
$('btn-cmd-expandir')?.addEventListener('click', () => alternarExpandirPrompt());
$('cmd-backdrop')?.addEventListener('click', () => alternarExpandirPrompt(false));
$('ativ-toggle').onclick = () => {
  const p = $('painel-ativ');
  const minimizado = p.classList.toggle('minimizado');
  $('ativ-toggle').setAttribute('aria-expanded', String(!minimizado));
  $('ativ-seta').innerHTML = icone(minimizado ? 'chevronUp' : 'chevronDown', 14);
  medirAreaMapa();
  reenquadrarMapa();
};
$('btn-ativ-limpar')?.addEventListener('click', e => {
  e.stopPropagation();
  const p = projetoAtivo();
  if (p?.logs?.length) atividadeLimpaAte.set(p.id, p.logs.at(-1).ts);
  renderizarLogs();
});
$('box-prec').onclick = () => {
  const pComRev = projetos.find(x => x.revisaoAtiva);
  if (pComRev) {
    focarPredio(pComRev.id, true);
    revId = pComRev.revisaoAtiva.id;
    revisaoPendente = pComRev.revisaoAtiva;
    promptOriginalRevisao = revisaoPendente.prompt || '';
    $('rp').value = promptOriginalRevisao;
    $('modal-rev').style.display = 'grid';
  }
};

$('busca').oninput = e => { termoBusca = e.target.value; renderizarSidebar(); };
$('filtros-bar').onchange = e => {
  filtroAtivo = e.target.value;
  atualizarFiltrosAgentes();
  renderizarSidebar();
};
$('ag-limpar-filtro').onclick = () => {
  filtroAtivo = '';
  atualizarFiltrosAgentes();
  renderizarSidebar();
  $('filtros-bar').focus();
};

function abrirOpcoesChat(abrir) {
  if ($('chat-opcoes-btn').hidden) abrir = false;
  $('chat-opcoes').hidden = !abrir;
  $('chat-opcoes-btn').setAttribute('aria-expanded', String(abrir));
}
$('chat-opcoes-btn').onclick = () => abrirOpcoesChat($('chat-opcoes').hidden);
function fecharOpcoesFora(e) {
  if (!e.target.closest('#chat-opcoes, #chat-opcoes-btn')) abrirOpcoesChat(false);
}
document.addEventListener('pointerdown', fecharOpcoesFora);
document.addEventListener('focusin', fecharOpcoesFora);
$('painel-cmd').addEventListener('keydown', e => {
  if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented || obterModalLegadoAberto()) return;
  if (!$('chat-opcoes').hidden) {
    e.preventDefault();
    abrirOpcoesChat(false);
    $('t').focus();
  } else if (execucaoDetalhes) {
    e.preventDefault();
    definirDetalhesExecucao(null, $('chat-terminal').contains(e.target));
  }
});
$('t').addEventListener('input', () => abrirOpcoesChat($('t').value === '/'));

function atualizarDestinoChat() {
  const destino = $('chat-destino');
  const setor = $('sala-alvo');
  if (agenteAlvoDireto && !projetoAtivo()?.agentes?.some(a => a.id === agenteAlvoDireto)) agenteAlvoDireto = '';
  const nome = ag[agenteAlvoDireto]?.nome || (setor.value !== 'auto' && setor.selectedOptions[0]?.textContent);
  const diretoIsolado = $('modo-pedido').value === 'isolada' && agenteAlvoDireto;
  destino.hidden = !nome || (setor.disabled && !diretoIsolado);
  if (!destino.hidden) {
    const texto = 'Para ' + nome + '  ×';
    if (destino.textContent !== texto) destino.textContent = texto;
    destino.setAttribute('aria-label', 'Remover destino ' + nome);
  }
}
$('chat-destino').onclick = () => {
  agenteAlvoDireto = '';
  $('sala-alvo').value = 'auto';
  atualizarDestinoChat();
  $('t').focus();
};
$('sala-alvo').onchange = () => {
  agenteAlvoDireto = '';
  atualizarDestinoChat();
};
function atualizarModoPedido() {
  const modo = $('modo-pedido').value;
  const semSetor = modo === 'chat' || modo === 'isolada';
  $('chat-revisao').hidden = semSetor;
  $('rev').disabled = semSetor;
  $('sala-alvo').disabled = semSetor;
  $('sala-alvo').hidden = semSetor;
  $('sala-alvo').labels[0].hidden = semSetor;
  $('chat-opcoes-btn').hidden = semSetor && !configServidor.comandosRapidos?.length;
  if ($('chat-opcoes-btn').hidden) abrirOpcoesChat(false);
  $('t').placeholder = modo === 'chat' ? 'Faça uma pergunta…' :
    modo === 'isolada' ? 'Descreva a tarefa para uma nova branch…' :
    modo === 'tarefa' ? 'Descreva a tarefa…' : 'Pergunte ou descreva uma tarefa…';
  atualizarEstadoCaixaComando();
}
$('modo-pedido').addEventListener('change', () => {
  $('cmd-aviso-pronto').textContent = '';
  atualizarModoPedido();
});

$('rev').addEventListener('change', () => {
  const valor = $('rev').checked;
  if (enviar({ t: 'definirRevisaoPadrao', valor })) {
    if (rascunho?.orquestracao) rascunho.orquestracao.revisaoPadrao = valor;
    $('orq-revisao').checked = valor;
  } else {
    $('rev').checked = !valor;
    $('cmd-aviso-pronto').textContent = 'Reconectando ao servidor local. Tente novamente em instantes.';
  }
});

const enviarPedido = async () => {
  if (usaTerminal) return;
  const texto = $('t').value.trim();
  if ($('modo-pedido').value === 'isolada') {
    if (!projetoAtivo()) return adicionarProjeto();
    if (!projetoAtivo().pastaValida) {
      $('cmd-aviso-pronto').textContent = 'Revise a pasta do projeto antes de abrir a ficha.';
      return;
    }
    if (texto.length > $('ficha-pedido').maxLength) {
      $('cmd-aviso-pronto').textContent = 'Reduza o pedido para até ' + $('ficha-pedido').maxLength + ' caracteres.';
      return;
    }
    $('cmd-aviso-pronto').textContent = '';
    abrirOpcoesChat(false);
    painelEntregas.isolar({ agenteId: agenteAlvoDireto, pedido: texto });
    return;
  }
  if (!texto) return;
  if (/^\/model(?:\s|$)/i.test(texto)) {
    alternarSuperficie('config', 'pane-agentes');
    return;
  }
  if (!projetoAtivo()) {
    adicionarProjeto();
    return;
  }
  if (!motorIaConfigurado()) {
    const ir = await pedirConfirmacao('Nenhuma IA conectada', 'Conecte pelo menos uma IA real (CLI local, chave de API ou Ollama) antes de enviar pedidos ao Diretor Geral.\n\nAbrir Provedores e CLIs?');
    if (ir) alternarSuperficie('config', 'pane-motores');
    return;
  }
  if (!projetoAtivo().agentes?.length) {
    alternarSuperficie('config', 'pane-agentes');
    return;
  }
  if (!enviar({
    t: 'comando',
    projetoId: projetoAtivoId,
    texto,
    modo: $('modo-pedido').value,
    revisarPrompt: !$('rev').disabled && $('rev').checked,
    salaAlvo: $('sala-alvo').disabled ? 'auto' : $('sala-alvo').value,
    agenteAlvo: $('sala-alvo').disabled ? '' : agenteAlvoDireto
  })) {
    $('cmd-aviso-pronto').textContent = 'Reconectando ao servidor local. Tente novamente em instantes.';
    return;
  }
  $('cmd-aviso-pronto').textContent = '';
  $('t').value = '';
  ajustarAlturaPromptDiretor();
  if ($('painel-cmd')?.classList.contains('expandido')) alternarExpandirPrompt(false);
  agenteAlvoDireto = '';
  atualizarDestinoChat();
  abrirOpcoesChat(false);
  $('t').focus();
};
$('env').onclick = enviarPedido;

$('btn-resetar-estado-limpo')?.addEventListener('click', async () => {
  const ok = await pedirConfirmacao(
    'Resetar para estado limpo',
    'Esta ação limpa todos os projetos, agentes, contas e históricos salvos no banco SQLite local (ayllu.db). Os arquivos reais das suas pastas no disco não serão alterados. Continuar?'
  );
  if (ok) enviar({ t: 'resetarEstadoLimpo' });
});

// ============================================================================
// BANCO LOCAL (SQLITE)
// ============================================================================

function renderizarInfoBancoLocal() {
  const pill = $('cfg-db-info-pill');
  const desc = $('cfg-db-info-desc');
  if (!pill || !desc || !dbInfoServidor) return;
  const modo = String(dbInfoServidor.journalMode || 'wal').toUpperCase();
  const t = dbInfoServidor.tabelas || {};
  pill.textContent = `SQLite · ${modo} · v${dbInfoServidor.schemaVersion || 1}`;
  desc.innerHTML = `<code>${esc(dbInfoServidor.path || 'ayllu.db')}</code> · ${t.projects || 0} projeto(s), ${t.agents || 0} agente(s), ${t.chat_messages || 0} mensagem(ns) e ${t.tasks_runs || 0} execução(ões).`;
}

$('par').onclick = async () => {
  const p = projetoAtivo();
  const haAtivo = p?.pedidoEmExecucao || p?.trabalhandoQtd || p?.filaTamanho || p?.revisaoAtiva || execucoesChat.get(p?.id)?.execucao?.estado === 'running';
  if (haAtivo && configServidor.confirmacoes?.pararExecucaoAtiva !== false) {
    if (!(await pedirConfirmacao('Parar execução', `Interromper a execução em “${p.nome}” e cancelar todos os pedidos na fila deste projeto? Os outros projetos continuarão funcionando.`))) return;
  }
  if (p) enviar({ t: 'parar', projetoId: p.id });
};

$('ok').onclick = () => {
  if (!enviar({ t: 'aprovar', id: revId, prompt: $('rp').value })) return;
  revisaoPendente = null;
  $('modal-rev').style.display = 'none';
};

const tentarDescartarRevisao = async () => {
  const editou = $('rp').value.trim() !== promptOriginalRevisao.trim();
  if (editou && configServidor.confirmacoes?.descartarPromptEditado !== false) {
    if (!(await pedirConfirmacao('Descartar prompt editado', 'Você editou a especificação. Deseja descartar mesmo assim?'))) return;
  }
  if (!enviar({ t: 'descartar', id: revId })) return;
  revisaoPendente = null;
  $('modal-rev').style.display = 'none';
};
$('no').onclick = tentarDescartarRevisao;

function abrirArquivosProjeto(selecionado = '') {
  const lista = $('arqs-lista');
  lista.replaceChildren();
  leiturasPendentes.delete('arquivos');
  const p = projetoAtivo();
  const arquivos = new Set([...(p?.arquivos || []), ...(p?.instrucoesDetectadas || []).filter(it => it.existe).map(it => it.arquivo)]);
  const artefatos = new Set((p?.artefatosRecentes || []).map(it => it.nome));
  const titulo = p ? `${p.nome} · ${p.pasta}` : msgConfig('Nenhum projeto ativo', 'No active project');
  const conteudo = arquivos.size || artefatos.size
    ? msgConfig('Selecione um item para visualizar.', 'Select an item to view it.')
    : msgConfig('Nenhum arquivo ou artefato disponível neste projeto.', 'No files or artifacts are available in this project.');
  preencherVisualizador('arquivos', titulo, conteudo);
  $('modal-arqs').showModal();
  $('arqs-notas').hidden=true;
  if (p) abrirArvoreLocal({$,p,arquivos,artefatos,selecionado,cancelar:()=>leiturasPendentes.delete('arquivos'),ler:(nome,acao)=>{
    solicitarLeitura('arquivos',acao,p.id,nome);
  }});
  lista.querySelector('input')?.focus();
}

$('btn-arqs').onclick = () => abrirArquivosProjeto();

const ajudaAtalhos = $('modal-ajuda');
function alternarAjudaAtalhos() {
  $('opcoes-app').hidePopover();
  if (ajudaAtalhos.open) ajudaAtalhos.close();
  else ajudaAtalhos.showModal();
}

$('btn-ajuda').onclick = alternarAjudaAtalhos;
$('btn-comandos').onclick = abrirCommandPalette;
$('comandos-hud').onclick = abrirCommandPalette;
$('comandos-hud').querySelector('kbd').textContent = MOD_KEY + ' K';
$('ajuda-fechar').onclick = () => ajudaAtalhos.close();
$('ajuda-onboarding').onclick = () => {
  ajudaAtalhos.close();
  onboarding.abrir();
};
configurarAjudaAtalhos();

document.querySelectorAll('[data-close]').forEach(b => {
  b.onclick = () => {
    const modal = $(b.dataset.close);
    if (modal instanceof HTMLDialogElement) modal.close();
    else modal.style.display = 'none';
  };
});

function obterModalLegadoAberto() {
  if ($('modal-confirm').style.display === 'grid') return $('modal-confirm');
  return [...document.querySelectorAll('.modal-bg')].findLast(m => m.style.display === 'grid');
}

function focarControleCidade(id) {
  alternarSuperficie('campus');
  voltarDaPanoramica();
  if (id === 'busca') definirSidebarEsqRecolhida(false);
  if (id === 't') return focarCompositorChat();
  const controle = $(id);
  controle.focus();
  return controle;
}

window.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.isComposing || e.repeat) return;
  const dialog = document.querySelector('dialog[open]');
  const modal = obterModalLegadoAberto();
  const configAberta = $('aba-config').classList.contains('aberta');
  if (e.key === 'Escape') {
    if (dialog || document.querySelector(':popover-open')) return; // O navegador fecha o dialog nativo ou envia o evento cancel.
    if (modal?.id === 'modal-confirm') $('confirm-cancel').click();
    else if (modal?.id === 'modal-rev') tentarDescartarRevisao();
    else if (modal) modal.style.display = 'none';
    else if ($('pop-topbar-ias').classList.contains('aberto')) {
      fecharTodosPopovers();
      $('btn-topbar-ias').focus();
    } else if ($('pop-uso').classList.contains('aberto')) {
      fecharPopoverUso();
    } else if ($('pop-prune').classList.contains('aberto')) {
      fecharPopoverPrune();
    } else if (document.querySelector('.sb-popover.aberto')) fecharTodosPopovers();
    else if ($('painel-cmd').classList.contains('expandido')) alternarExpandirPrompt(false);
    else if (configAberta && $('cfg-busca-input').value.trim()) {
      $('cfg-busca-input').value = '';
      aplicarFiltroBuscaConfig('');
      $('cfg-busca-input').focus();
    } else if (configAberta) alternarSuperficie('campus');
    else return;
    e.preventDefault();
    return;
  }
  if (e.key === 'Enter' && e.target === $('t') && !e.shiftKey && !e.altKey && !dialog && !modal) {
    e.preventDefault();
    enviarPedido();
    return;
  }
  const atalho = LISTA_ATALHOS.find(a => correspondeAtalho(e, a));
  if (!atalho) return;
  if (atalho.id === 'enviar') {
    if (e.target === $('onboarding-texto') && dialog?.id === 'modal-onboarding') {
      e.preventDefault();
      $('onboarding-avancar').click();
    }
    return;
  }
  const trocaNoCompositor = e.target === $('t') && ['projeto','abrir-pasta'].includes(atalho.id);
  if ((emCampoEditavel(e) && !trocaNoCompositor) || modal || (dialog && (dialog !== ajudaAtalhos || atalho.id !== 'ajuda'))) return;
  if ((atalho.id === 'config' && !configAberta) || (configAberta && atalho.id === 'abrir-pasta')) return;
  e.preventDefault();
  switch (atalho.id) {
    case 'ajuda': alternarAjudaAtalhos(); break;
    case 'paleta': abrirCommandPalette(); break;
    case 'config':
      $('cfg-busca-input').focus();
      $('cfg-busca-input').select();
      break;
    case 'panoramica':
      alternarSuperficie('campus');
      $('btn-visao-cidade').click();
      break;
    case 'agentes': focarControleCidade('busca'); break;
    case 'diretor': focarControleCidade('t'); break;
    case 'abrir-pasta':
      projetosMenu.hidePopover();
      adicionarProjeto();
      break;
    case 'projeto': {
      focarControleCidade('sel-projeto-hud').click();
      break;
    }
  }
});

atlas.restaurar().then(conecta);
requestAnimationFrame(tick);
