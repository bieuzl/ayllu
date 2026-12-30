import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { gerarEquipePorPorte } from '../config/project-presets.js';
import type { BancoAyllu } from '../db/database.js';
import type { GitInfo } from './git.js';
import { carregarEstadoProjeto, criarPastaProjeto, resolverPastaReal, validarPastaExistente } from './project-files.js';
import { cancelarFilaProjeto, type EstadoFilaProjeto } from './project-queue.js';

interface ConfigMotor {
  adapter?: string;
  modelo?: string;
  chaveEnv?: string;
  apiKey?: string;
  url?: string;
  comando?: string;
  args?: string[];
  temperatura?: number;
  maxTokens?: number;
}

export interface ContaConfig extends ConfigMotor {
  id: string;
  nome?: string;
  cliId?: string;
  orcamentoTokens?: number;
}

export interface ContaRuntime extends ContaConfig {
  tokensUsados: number;
  tokensEstimados?: number;
}

interface AgenteConfig extends ConfigMotor {
  id: string;
  nome: string;
  papel: string;
  sala: string;
  conta: string;
  especializacao?: string;
  limite?: number;
  resetMin?: number;
  modoLimite?: string;
  descansoAutoRateLimit?: boolean;
  promptSistema?: string;
  skills?: string[];
  visual?: unknown;
}

export interface AgenteRuntime extends AgenteConfig {
  projetoId: string;
  usados: number;
  tokensEstimados?: number;
  estado: string;
  acordaEm: number | null;
  descansoPorCota?: boolean;
  origemDescanso?: { conta: string; modelo: string; tipo: 'provedor' | 'orcamento' | '429' };
  ctrl: AbortController | null;
  cancelarEscolhaIa?: () => void;
  mudancaEm: number;
  duracaoUltimaMs: number;
  statusTipo: string;
  statusTexto: string;
  ultimaEntrega: string;
  fichaEntregaId?: string;
}

interface Sala {
  id: string;
  nome: string;
}

export interface LogProjeto {
  execucaoId?: string;
  projetoId: string;
  projetoNome: string;
  h: string;
  ts: number;
  id: string;
  nome: string;
  conta: string;
  salaNome: string;
  tipo: string;
  msg: string;
}

interface RevisaoProjeto {
  id: number;
  projetoId: string;
  projetoNome: string;
  prompt: string;
  pedidoOriginal: string;
}

export interface ProjetoRuntime extends EstadoFilaProjeto {
  id: string;
  lote: number;
  nome: string;
  cor: string | undefined;
  pasta: string;
  pastaFisica?: string;
  pastaValida: boolean;
  porte: string;
  comandoSetup: string;
  comandoPosEntrega: string;
  checkpointGit: boolean;
  WD: string;
  HB: string;
  ARQ_ESTADO: string;
  ARQ_ARTEFATOS: string;
  DIR_WORKTREES: string;
  A: Record<string, AgenteRuntime>;
  SALAS: Record<string, Sala>;
  estado: { objetivo: string; feitos: string[]; ultimo: string };
  logs: LogProjeto[];
  revisaoAtiva: RevisaoProjeto | null;
  ultimoDev: AgenteRuntime | null;
  gitInfo?: GitInfo;
  worktreesCache: unknown[];
  terminaisAbertos?: number;
  operacoesPendentes?: number;
}

export interface Skill {
  id: string;
  titulo: string;
  conteudo: string;
  categoria?: string;
  cor?: string;
  descricao?: string;
  nativa?: boolean;
  ativa: boolean;
  global: boolean;
}

export interface McpConfig {
  id: string;
  nome: string;
  descricao: string;
  transporte: 'http' | 'stdio';
  comando: string;
  args: string[];
  url: string;
  env: Record<string, string>;
  escopo: string;
  ativo: boolean;
  template?: string;
  permissoes?: Record<string, 'bloquear' | 'perguntar' | 'permitir'>;
  ferramentas?: { name: string; description: string; esquema: string }[];
}

export interface EstatisticasProjetos {
  tarefasConcluidas: number;
  tempoTotalMs: number;
  tokensTotais: number;
  passagensBastao: number;
}

export interface ProjetoConfig {
  arquivado?: boolean;
  id?: string;
  lote?: number;
  nome?: string;
  pasta?: string;
  porte?: string;
  cor?: string;
  salas?: Sala[];
  agentes?: AgenteConfig[];
  comandoSetup?: string;
  comandoPosEntrega?: string;
  checkpointGit?: boolean;
}

export interface ConfigCidade {
  contas?: ContaConfig[];
  projetos: ProjetoConfig[];
  skills?: Skill[];
  mcps?: McpConfig[];
  estatisticas?: EstatisticasProjetos;
  checkpointGit?: boolean;
}

interface DependenciasRuntime {
  vincularFila?: (rt: ProjetoRuntime) => void;
  obterConfig: () => ConfigCidade;
  db: Pick<BancoAyllu, 'listarMensagensChat' | 'salvarConfigCompleta'>;
  estatisticas: EstatisticasProjetos;
  skillsLista: () => Skill[];
  mcpsLista: () => McpConfig[];
  gerarSalasPorPorte: (porte: string) => Sala[];
  portesValidos: ReadonlySet<string>;
  motoresBloqueados: ReadonlySet<string>;
  homeDir: string;
  dataDir: string;
}

const CORES_PROJETOS = ['#eab308', '#3b82f6', '#10b981', '#f97316', '#ec4899', '#8b5cf6'];

function normalizarSalaNoProjeto(a: AgenteConfig, salasMap: Record<string, Sala>) {
  if (a.papel === 'lider') return 'presidencia';
  if (a.sala === 'presidencia' || !salasMap[a.sala]) {
    if (a.papel === 'engenheiro-de-prompt' && salasMap.prompt) return 'prompt';
    if (a.papel === 'engenheiro-de-prompt' && salasMap.frontend) return 'frontend';
    if (a.papel === 'revisor' && salasMap.qa) return 'qa';
    return 'core';
  }
  return a.sala;
}

export function cancelarExecucoesProjeto(rt: ProjetoRuntime, { preservarFila = false } = {}) {
  try { cancelarFilaProjeto(rt, preservarFila); }
  finally {
    for (const a of Object.values(rt.A)) {
      a.cancelarEscolhaIa?.();
      a.ctrl?.abort();
    }
  }
}

export function criarRuntimeProjetos({
  obterConfig, db, vincularFila, estatisticas, skillsLista, mcpsLista, gerarSalasPorPorte,
  portesValidos, motoresBloqueados, homeDir, dataDir
}: DependenciasRuntime) {
  const PROJETOS = new Map<string, ProjetoRuntime>();
  const CONTAS: Record<string, ContaRuntime> = {};
  // Enquanto o app estiver aberto, restaurar não reinicia a cota local
  // nem interrompe o descanso de um agente. O arquivo não retém processos.
  const usoArquivado = new WeakMap<AgenteConfig, Pick<AgenteRuntime,
    'usados' | 'tokensEstimados' | 'estado' | 'acordaEm' | 'descansoPorCota' | 'origemDescanso' | 'mudancaEm' | 'statusTipo' | 'statusTexto'>>();

  function sincronizarCidade(apenasProjeto?: string) {
    const cfg = obterConfig();
    // 1. Contas globais da cidade (nunca permite git/gh/node como motor de IA)
    const idsContas = new Set();
    for (const c of (cfg.contas || [])) {
      if (!c || !c.adapter || c.adapter === 'demo') continue;
      if (c.adapter === 'cli' && motoresBloqueados.has(String(c.comando || '').trim())) {
        continue;
      }
      idsContas.add(c.id);
      const ant = CONTAS[c.id];
      if (apenasProjeto && ant) continue;
      CONTAS[c.id] = { temperatura: 0.3, maxTokens: 8192, orcamentoTokens: 0, ...c, tokensUsados: ant?.tokensUsados ?? 0, tokensEstimados: ant?.tokensEstimados ?? 0 };
    }
    for (const id of Object.keys(CONTAS)) if (!idsContas.has(id)) delete CONTAS[id];

    // 2. Preserva os endereços explícitos ao atribuir lotes aos projetos legados.
    const lotesDeclarados = new Set(cfg.projetos.flatMap(p => p.lote == null ? [] : [Number(p.lote)]));
    const lotesOcupados = new Set<number>();
    const idsVivos = new Set();

    for (const [i, pCfg] of cfg.projetos.entries()) {
      const id = String(pCfg.id || `proj-${i}`).replace(/[^a-zA-Z0-9_-]/g, '');
      pCfg.id = id;
      let lote = Number(pCfg.lote);
      if (pCfg.lote == null || !Number.isSafeInteger(lote) || lote < 0 || lotesOcupados.has(lote)) {
        lote = i;
        while (lotesDeclarados.has(lote) || lotesOcupados.has(lote)) lote++;
      }
      lotesOcupados.add(lote);
      pCfg.lote = lote;
      if (pCfg.arquivado) continue;
      // Um cadastro/arquivamento não pode trocar a referência de uma conta ou
      // cancelar uma escolha de IA pendente nos outros projetos.
      if (apenasProjeto && id !== apenasProjeto && PROJETOS.has(id)) {
        idsVivos.add(id);
        continue;
      }

      const porte = pCfg.porte && portesValidos.has(pCfg.porte) ? pCfg.porte : 'sede';
      pCfg.porte = porte;
      pCfg.nome = String(pCfg.nome || `Projeto ${lote + 1}`).slice(0, 60);
      pCfg.pasta = String(pCfg.pasta || '').trim();

      const salasArr = gerarSalasPorPorte(porte);
      pCfg.salas = salasArr;
      if (!Array.isArray(pCfg.agentes)) pCfg.agentes = [];

      const WD = resolverPastaReal(pCfg.pasta, homeDir, dataDir);
      // Projetos antigos podem usar um atalho ou um caminho com ~. Preserve a escolha
      // original para edição e compare o destino físico com o seletor do sistema.
      let pastaFisica: string | undefined;
      try {
        if (WD && fs.statSync(WD).isDirectory()) pastaFisica = fs.realpathSync(WD);
      } catch { /* O usuário ainda pode corrigir um caminho indisponível. */ }
      const pastaValida = Boolean(pastaFisica);
      const HB = WD ? path.join(WD, '.ayllu') : '';
      const ARQ_ESTADO = HB ? path.join(HB, 'estado.md') : '';
      const ARQ_ARTEFATOS = HB ? path.join(HB, 'artefatos') : '';
      const DIR_WORKTREES = HB ? path.join(HB, 'worktrees') : '';
      if (pastaValida && ARQ_ARTEFATOS) {
        try {
          if (!fs.lstatSync(HB, { throwIfNoEntry: false })?.isSymbolicLink()) {
            fs.mkdirSync(ARQ_ARTEFATOS, { recursive: true });
          }
        } catch {}
      }

      const dadosProjeto = {
        lote,
        nome: pCfg.nome,
        cor: pCfg.cor || CORES_PROJETOS[lote % CORES_PROJETOS.length],
        pasta: pCfg.pasta,
        pastaFisica,
        pastaValida,
        porte,
        comandoSetup: String(pCfg.comandoSetup || '').slice(0, 200),
        comandoPosEntrega: String(pCfg.comandoPosEntrega || '').slice(0, 200),
        checkpointGit: Boolean(pCfg.checkpointGit ?? cfg.checkpointGit),
        WD,
        HB,
        ARQ_ESTADO,
        ARQ_ARTEFATOS,
        DIR_WORKTREES
      };
      const anterior = PROJETOS.get(id);
      const mudouPasta = !anterior || anterior.WD !== WD;
      const rt: ProjetoRuntime = anterior ?? {
        ...dadosProjeto,
        id,
        A: {},
        SALAS: {},
        estado: { objetivo: '', feitos: [], ultimo: '' },
        logs: db.listarMensagensChat(id, pCfg.nome, 80),
        fila: [],
        filaVersao: 0,
        pedidoAtual: null,
        rodando: false,
        abortAtual: null,
        revisaoAtiva: null,
        ultimoDev: null,
        worktreesCache: []
      };
      const novoDestino = mudouPasta || anterior?.pastaFisica !== pastaFisica;
      if (anterior && novoDestino) cancelarExecucoesProjeto(anterior, { preservarFila: true });
      if (anterior) Object.assign(rt, dadosProjeto);
      else PROJETOS.set(id, rt);

      rt.SALAS = {};
      for (const s of salasArr) rt.SALAS[s.id] = s;

      const idsAgVivos = new Set();
      let jaLider = false;
      for (const a of pCfg.agentes) {
        if (!String(a.id).startsWith(id + '_')) a.id = `${id}_${a.id}`;
        if (a.papel === 'lider') {
          if (jaLider) a.papel = 'codador';
          else jaLider = true;
        }
        a.sala = normalizarSalaNoProjeto(a, rt.SALAS);
        idsAgVivos.add(a.id);
        const ant = rt.A[a.id];
        ant?.cancelarEscolhaIa?.();
        rt.A[a.id] = {
          usados: ant ? ant.usados : 0,
          tokensEstimados: ant?.tokensEstimados ?? 0,
          estado: ant ? ant.estado : 'ocioso',
          acordaEm: ant ? ant.acordaEm : null,
          descansoPorCota: ant?.descansoPorCota,
          origemDescanso: ant?.origemDescanso,
          ctrl: ant ? ant.ctrl : null,
          mudancaEm: ant ? ant.mudancaEm : Date.now(),
          duracaoUltimaMs: ant ? ant.duracaoUltimaMs : 0,
          statusTipo: ant ? ant.statusTipo : 'idle',
          statusTexto: ant ? ant.statusTexto : 'Aguardando instruções',
          ultimaEntrega: ant ? ant.ultimaEntrega : '',
          ...a,
          ...usoArquivado.get(a),
          projetoId: id,
          sala: normalizarSalaNoProjeto(a, rt.SALAS)
        };
        usoArquivado.delete(a);
      }
      for (const aid of Object.keys(rt.A)) {
        if (!idsAgVivos.has(aid)) {
          rt.A[aid]?.cancelarEscolhaIa?.();
          rt.A[aid]?.ctrl?.abort();
          delete rt.A[aid];
        }
      }

      if (novoDestino) vincularFila?.(rt);
      if (mudouPasta) carregarEstadoProjeto(rt);
      idsVivos.add(id);
    }

    for (const [id, rt] of PROJETOS.entries()) {
      if (!idsVivos.has(id)) {
        cancelarExecucoesProjeto(rt, { preservarFila: true });
        PROJETOS.delete(id);
      }
    }
  }

  function persistirConfigDisco() {
    const cfg = obterConfig();
    for (const pCfg of cfg.projetos) {
      const rt = PROJETOS.get(pCfg.id ?? '');
      if (!rt) continue;
      const agentesConfigurados = new Map(pCfg.agentes?.map(agente => [agente.id, agente]));
      pCfg.agentes = Object.values(rt.A).map(a => ({
        ...agentesConfigurados.get(a.id),
        id: a.id,
        nome: a.nome,
        papel: a.papel,
        especializacao: a.especializacao || '',
        sala: a.sala,
        conta: a.conta,
        adapter: a.adapter || '',
        modelo: a.modelo || '',
        limite: a.limite || 0,
        resetMin: a.resetMin ?? 5,
        modoLimite: a.modoLimite === 'personalizado' ? 'personalizado' : 'herdar',
        descansoAutoRateLimit: a.descansoAutoRateLimit !== false,
        promptSistema: a.promptSistema || '',
        skills: Array.isArray(a.skills) ? [...a.skills] : [],
        visual: a.visual
      }));
    }
    cfg.skills = skillsLista();
    cfg.mcps = mcpsLista();
    cfg.contas = Object.values(CONTAS).map(({ tokensUsados, tokensEstimados, ...c }) => c);
    cfg.estatisticas = {
      tarefasConcluidas: estatisticas.tarefasConcluidas,
      tempoTotalMs: estatisticas.tempoTotalMs,
      tokensTotais: estatisticas.tokensTotais,
      passagensBastao: estatisticas.passagensBastao
    };
    db.salvarConfigCompleta(cfg);
  }

  function localizarProjeto(projetoId: string | undefined) {
    // Uma aba desatualizada nunca deve delegar ao primeiro projeto por engano.
    return projetoId ? PROJETOS.get(projetoId) : PROJETOS.values().next().value;
  }

  function localizarAgenteGlobal(agId: string) {
    for (const rt of PROJETOS.values()) {
      const ag = rt.A[agId];
      if (ag) return { rt, ag };
    }
    return null;
  }

  function validarPasta(pasta: unknown) {
    return validarPastaExistente(pasta, homeDir, dataDir);
  }

  function projetoDaPasta(destino: string, exceto?: unknown) {
    // A pasta pode ter sido registrada com um atalho, caixa diferente ou ~.
    const { ino, dev } = fs.statSync(destino, { bigint: true });
    return obterConfig().projetos.find(p => {
      if (!p.id || p.id === exceto || !p.pasta) return false;
      const atual = resolverPastaReal(p.pasta, homeDir, dataDir);
      if (atual === destino) return true;
      try {
        const origem = fs.statSync(atual, { bigint: true });
        return ino !== 0n && origem.ino === ino && origem.dev === dev;
      } catch { return false; } // Volume desconectado
    });
  }

  function validarMudancaDePasta(pasta: unknown, projetoId: unknown) {
    const nova = validarPasta(pasta);
    const rt = typeof projetoId === 'string' && PROJETOS.get(projetoId);
    if (rt && rt.WD !== nova && (rt.fila.length || rt.pedidoAtual)) {
      throw new Error('Aguarde ou pare os pedidos antes de trocar a pasta do projeto.');
    }
    const projeto = projetoDaPasta(nova, projetoId);
    if (projeto) throw new Error('Esta pasta já pertence a outro projeto.');
    return nova;
  }

  function criarProjetoLote(d: { lote?: unknown; nome?: unknown; pasta?: unknown; porte?: unknown; contaPadrao?: unknown; equipeInicial?: unknown; criarPasta?: boolean; abrirExistente?: unknown }) {
    const cfg = obterConfig();
    // A reserva é síncrona e considera inclusive os cadastros ainda sem runtime.
    const reservados = new Set(cfg.projetos.map(p => p.lote));
    let livre = 0;
    while (reservados.has(livre)) livre++;
    const lote = d.lote == null ? livre : Number(d.lote);
    const maiorLote = cfg.projetos.reduce((maior, p) => Math.max(maior, p.lote ?? -1), -1);
    if (!Number.isSafeInteger(lote) || lote < 0 || lote > Math.max(5, maiorLote, cfg.projetos.length)) {
      throw new Error('Lote indisponível na cidade');
    }
    const ocupado = reservados.has(lote);
    if (ocupado && d.abrirExistente !== true) throw new Error('Este lote já possui um edifício');
    const nome = String(d.nome || '').trim().slice(0, 60);
    if (!nome) throw new Error('Informe um nome para o projeto');
    const slug = nome.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `lote-${lote + 1}`;
    const id = `${slug}-${randomUUID().slice(0, 12)}`;
    const porte = typeof d.porte === 'string' && portesValidos.has(d.porte) ? d.porte : 'agencia';
    const pastaBruta = String(d.pasta || '').trim();
    const wdValidado = d.criarPasta && !ocupado
      ? criarPastaProjeto(pastaBruta, homeDir, dataDir)
      : validarPasta(pastaBruta);
    const existente = projetoDaPasta(wdValidado);
    if (existente?.arquivado) throw new Error('A pasta pertence a um projeto arquivado. Restaure-o em Todos os projetos.');
    if (existente?.id && existente.lote != null && (d.abrirExistente === true || d.lote == null)) {
      return { id: existente.id, lote: existente.lote, existente: true };
    }
    if (ocupado) throw new Error('Este lote já possui um edifício');
    // A escolha do Diretor não autoriza outra conta para os especialistas.
    const ids = Object.keys(CONTAS);
    const diretor = typeof d.contaPadrao === 'string' && Object.hasOwn(CONTAS, d.contaPadrao)
      ? d.contaPadrao : (ids.length === 1 ? ids[0]! : '');
    const agentesIniciais = d.equipeInicial === 'estrutura'
      ? gerarEquipePorPorte(porte, id, '', '').map(a => a.papel === 'lider' ? { ...a, conta: diretor } : a)
      : [];

    cfg.projetos.push({
      id, lote, nome, pasta: wdValidado, porte, checkpointGit: false,
      salas: gerarSalasPorPorte(porte),
      agentes: agentesIniciais
    });
    return { id, lote };
  }

  function listarArquivados() {
    return obterConfig().projetos.filter(p => p.arquivado)
      .map(({ id, lote, nome, pasta }) => ({ id, lote, nome, pasta }));
  }

  function alterarArquivoProjeto(projetoId: string, arquivar: boolean) {
    const p = obterConfig().projetos.find(p => p.id === projetoId);
    if (!p || Boolean(p.arquivado) === arquivar) throw new Error('O projeto não está disponível para essa ação.');
    if (arquivar) {
      const rt = PROJETOS.get(projetoId);
      if (!rt) throw new Error('Projeto não encontrado.');
      if (rt.bloqueioFila) throw new Error(rt.bloqueioFila);
      if (rt.terminaisAbertos) throw new Error('Encerre os terminais deste projeto antes de arquivar.');
      if (rt.rodando || rt.abortAtual || rt.fila.length || rt.revisaoAtiva || rt.operacoesPendentes ||
          Object.values(rt.A).some(a => a.ctrl || a.cancelarEscolhaIa || a.estado === 'trabalhando')) {
        throw new Error('Aguarde o fim das tarefas e revisões do projeto antes de arquivar.');
      }
    } else {
      validarMudancaDePasta(p.pasta, projetoId);
    }

    const anterior = p.arquivado;
    p.arquivado = arquivar;
    // Grave antes de retirar o runtime. Uma falha no SQLite conserva a sessão.
    try { persistirConfigDisco(); }
    catch (erro) {
      p.arquivado = anterior;
      throw erro;
    }
    if (arquivar) {
      const agentes = PROJETOS.get(projetoId)?.A;
      for (const a of p.agentes ?? []) {
        const agente = agentes?.[a.id];
        if (!agente) continue;
        const { usados, tokensEstimados, estado, acordaEm, descansoPorCota, origemDescanso, mudancaEm, statusTipo, statusTexto } = agente;
        usoArquivado.set(a, { usados, tokensEstimados, estado, acordaEm, descansoPorCota, origemDescanso, mudancaEm, statusTipo, statusTexto });
      }
    }
    sincronizarCidade(projetoId);
  }

  function removerProjeto(projetoId: unknown) {
    const rt = typeof projetoId === 'string' && PROJETOS.get(projetoId);
    if (rt && (rt.bloqueioFila || rt.fila.length)) {
      throw new Error('Aguarde ou use Parar para descartar os pedidos pendentes antes de remover o projeto.');
    }
    const cfg = obterConfig();
    cfg.projetos = cfg.projetos.filter(p => p.id !== projetoId);
  }

  function atualizarProjeto(d: {
    projetoId: unknown; pasta?: unknown; nome?: unknown; cor?: unknown;
    comandoSetup?: unknown; comandoPosEntrega?: unknown; checkpointGit?: unknown;
  }) {
    const pCfg = obterConfig().projetos.find(p => p.id === d.projetoId);
    if (!pCfg || pCfg.arquivado) throw new Error('Projeto não encontrado.');
    if (typeof d.pasta === 'string' && d.pasta.trim()) pCfg.pasta = validarMudancaDePasta(d.pasta, d.projetoId);
    if (typeof d.nome === 'string' && d.nome.trim()) pCfg.nome = d.nome.trim().slice(0, 60);
    if (typeof d.cor === 'string' && /^#[0-9a-f]{6}$/i.test(d.cor)) pCfg.cor = d.cor;
    if (typeof d.comandoSetup === 'string') pCfg.comandoSetup = d.comandoSetup.trim().slice(0, 200);
    if (typeof d.comandoPosEntrega === 'string') pCfg.comandoPosEntrega = d.comandoPosEntrega.trim().slice(0, 200);
    if (typeof d.checkpointGit === 'boolean') pCfg.checkpointGit = d.checkpointGit;
    return pCfg.id;
  }

  return {
    criarProjetoLote,
    listarArquivados,
    alterarArquivoProjeto,
    removerProjeto,
    atualizarProjeto,
    PROJETOS,
    CONTAS,
    sincronizarCidade,
    persistirConfigDisco,
    localizarProjeto,
    localizarAgenteGlobal,
    validarMudancaDePasta,
    validarPastaExistente: validarPasta
  };
}
