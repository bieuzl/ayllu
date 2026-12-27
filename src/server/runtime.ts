import { criarServicoAutomacoes } from '../services/automations.js';
import { resolverTerminal } from '../services/provider-terminal.js';
import { criarDespachoEquipe } from '../services/team-dispatch.js';
import { fileURLToPath } from 'node:url';
import { criarServicoPrune } from '../services/prune.js';
import { AGENT_PROFILES, MOTORES_SISTEMA_BLOQUEADOS } from '../config/agent-profiles.js';
import { DIRETRIZES_SETOR, PORTES_VALIDOS, gerarSalasPorPorte } from '../config/project-presets.js';
import { criarEstadoConfig } from '../config/settings.js';
import type { prepararArmazenamento } from '../config/storage.js';
import type { BancoAyllu } from '../db/database.js';
import type { criarLogger } from '../logging/logger.js';
import { criarHandlerApi } from '../routes/index.js';
import { baseApiCompativel, criarAdaptadoresIa } from '../services/ai-adapters.js';
import { criarMonitorCotaAntigravity } from '../services/antigravity-usage.js';
import { consultarCotasCodex } from '../services/codex-usage.js';
import { consultarCotasKimi } from '../services/kimi-usage.js';
import { criarMonitorCota } from '../services/provider-usage.js';
import { montarSnapshotCidade } from '../services/city-snapshot.js';
import { criarExecutorCli } from '../services/cli-runner.js';
import { criarFerramentasCli } from '../services/cli-tools.js';
import { criarServicoConexoes } from '../services/connections.js';
import { criarServicoEntregas } from '../services/delivery-cards.js';
import { criarPublicacaoEntrega } from '../services/delivery-github.js';
import { criarLeitorCheckoutEntrega } from '../services/delivery-worktree.js';
import { criarServicoGit } from '../services/git.js';
import { criarServicoIntegracoes } from '../services/integrations.js';
import { criarOrquestradorProjetos } from '../services/orchestrator.js';
import { criarServicoMemoriaProjeto } from '../services/project-memory.js';
import { criarComunicacaoProjeto } from '../services/project-comms.js';
import { criarServicoNotas } from '../services/project-notes.js';
import { cancelarExecucoesProjeto, criarRuntimeProjetos, type ContaRuntime } from '../services/project-runtime.js';
import { coletarRecursosSistema } from '../services/system-resources.js';
import { criarTerminalIntegrado } from '../services/terminal.js';
import { criarNotificadorAtualizacoes } from '../services/update-notifier.js';

type BancoRuntime = Parameters<typeof criarHandlerApi>[0]['db']
  & Parameters<typeof criarRuntimeProjetos>[0]['db']
  & Parameters<typeof criarOrquestradorProjetos>[0]['db']
  & Pick<BancoAyllu, 'db' | 'limparHistorico' | 'importarConfigBackup' | 'obterOnboarding' | 'salvarOnboarding'
    | 'obterPreferenciasAtualizacao' | 'salvarPreferenciasAtualizacao' | 'lerFichaEntrega' | 'listarFichasEntrega' | 'listarFichasAgendadas'>;

interface DependenciasServidor {
  appVersion: string;
  versao: string;
  armazenamento: ReturnType<typeof prepararArmazenamento>;
  db: BancoRuntime;
  send: Parameters<typeof criarOrquestradorProjetos>[0]['send'];
  logger: Pick<ReturnType<typeof criarLogger>, 'warn'>;
}

export function criarRuntimeServidor({ appVersion, versao, armazenamento, db, send, logger }: DependenciasServidor) {
  const { dataDir, homeDir, vault, raizesBloqueadasProjeto, raizesBloqueadasNotasFallback } = armazenamento;
  const config = criarEstadoConfig(db.carregarConfigCompleta, vault);
  const {
    obterConfig, orq, amb, flux, seg, agCfg, integs, skillsLista, mcpsLista, estatisticas,
    analisarComando, verificarComandoDestrutivo, aprovacoesCmd
  } = config;

  const projetos = criarRuntimeProjetos({
    obterConfig, db, estatisticas, skillsLista, mcpsLista, gerarSalasPorPorte,
    portesValidos: PORTES_VALIDOS,
    motoresBloqueados: MOTORES_SISTEMA_BLOQUEADOS,
    homeDir,
    dataDir
  });
  const { PROJETOS, CONTAS, sincronizarCidade, persistirConfigDisco } = projetos;
  sincronizarCidade();
  projetos.sincronizarArquivosMcp();

  const executorCli = criarExecutorCli({ homeDir, dataDir, avisar: logger.warn, obterExtraPath: () => amb().extraPathCli });
  const { pararFilhos, contarFilhos, execFileSeguro } = executorCli;
  const prune = criarServicoPrune({
    pasta: process.env.AYLLU_PRUNE_BUNDLE || fileURLToPath(new URL('../../../vendor/prune/', import.meta.url)),
    dataDir, executor: executorCli,
    habilitado: () => obterConfig().sistema?.pruneAtivo === true,
    nivel: () => obterConfig().sistema?.pruneNivel,
    proxyHabilitado: () => obterConfig().sistema?.pruneProxy !== false,
    alvos: () => Object.values(CONTAS).flatMap(({ adapter, url }) =>
      adapter === 'openai' || adapter === 'anthropic' ? [baseApiCompativel(adapter, url)] : []),
    mudou: () => enviarEstadoPrune()
  });
  function enviarEstadoPrune() {
    send({ t: 'pruneEstado', estado: prune.estado() });
  }
  async function sincronizarPruneConfig() {
    if (obterConfig().sistema?.pruneAtivo !== true) await prune.sincronizar();
    await prune.verificar();
    if (obterConfig().sistema?.pruneAtivo === true) await prune.sincronizar();
    enviarEstadoPrune();
  }
  async function definirPrune(alteracao: { pruneAtivo: boolean } | { pruneNivel: 'economico' | 'forte' | 'maximo' } | { pruneProxy: boolean }) {
    const cfg = obterConfig();
    const anterior = cfg.sistema;
    cfg.sistema = { ...anterior, ...alteracao };
    try { persistirConfigDisco(); } catch (erro) {
      cfg.sistema = anterior;
      throw erro;
    }
    enviarEstadoPrune();
    await sincronizarPruneConfig();
  }
  const sh: typeof executorCli.executarCliTexto = (cwd, bin, args) => {
    const comando = prune.prepararComando(bin, args, true);
    if (!comando) return executorCli.executarCliTexto(cwd, bin, args);
    return new Promise(resolve => {
      execFileSeguro(comando.bin, comando.args, { cwd, env: comando.env }, (erro, out) => resolve(erro ? '' : out));
    });
  };
  const git = criarServicoGit((cwd, args) => sh(cwd, 'git', args),
    (cwd, args) => executorCli.executarCliTextoEstrito(cwd, 'git', args));
  const cli = criarFerramentasCli({ executorCli, config, dataDir });
  const integracoes = criarServicoIntegracoes(integs, cli.checarCliAuth);
  const notas = criarServicoNotas({ dataDir, raizesBloqueadasProjeto, raizesBloqueadasNotasFallback });
  const memoria = criarServicoMemoriaProjeto({ db: db.db, dataDir });

  const ad = criarAdaptadoresIa({
    executorCli,
    perfis: AGENT_PROFILES,
    obterConfigAgentes: agCfg,
    motoresBloqueados: MOTORES_SISTEMA_BLOQUEADOS,
    dataDir,
    verificarComandoDestrutivo, prune
  });
  const conexoesIa = criarServicoConexoes({ executorCli, CONTAS, ad });
  const perfilDaConta = (c: ContaRuntime) => {
    if (c.adapter !== 'cli') return '';
    const bin = (c.comando || '').split(/[\\/]/).at(-1)?.replace(/\.(?:exe|cmd|bat)$/i, '') || '';
    return c.cliId || bin;
  };
  const contaDaCli = (id: string) => Object.values(CONTAS).find(c => perfilDaConta(c) === id);
  const antigravity = criarMonitorCotaAntigravity(executorCli, dataDir,
    () => Boolean(contaDaCli('agy')),
    () => {
      orquestrador.atualizarDescansosAntigravity();
      publicarCotas();
    });
  function monitorCli(id: 'codex' | 'kimi', consultar: typeof consultarCotasCodex, intervalo: number) {
    return criarMonitorCota(async () => {
      const conta = contaDaCli(id);
      if (!conta) return [];
      const { bin, pref } = ad.resolverCli(conta);
      return consultar(executorCli, bin, dataDir, { ...executorCli.montarEnvCli(), ...pref.env });
    }, () => Boolean(contaDaCli(id)), publicarCotas, intervalo);
  }
  const monitoresCota = new Map([
    ['agy', antigravity],
    ['codex', monitorCli('codex', consultarCotasCodex, 30000)],
    ['kimi', monitorCli('kimi', consultarCotasKimi, 180000)]
  ]);

  function cotasProvedores() {
    return Object.fromEntries(Object.values(CONTAS).flatMap(conta => {
      const cota = monitoresCota.get(perfilDaConta(conta))?.snapshot();
      return cota ? [[conta.id, cota] as const] : [];
    }));
  }
  function publicarCotas() {
    send({ t: 'cotasProvedores', cotas: cotasProvedores() });
  }
  function consultarCotas() {
    for (const monitor of monitoresCota.values()) void monitor.atualizar();
  }

  const comunicacao = criarComunicacaoProjeto(db.db, projetoId => send({ t: 'comunicacaoAlterada', projetoId }));
  const orquestrador = criarOrquestradorProjetos({
    PROJETOS, CONTAS, obterConfig, orq, flux, seg, estatisticas, skillsLista, mcpsLista,
    DIRETRIZES_SETOR, ad, contaEstaPronta: conexoesIa.contaEstaPronta, git, sh, analisarComando, aprovacoesCmd, dataDir,
    blockedRoots: raizesBloqueadasProjeto, persistirConfigDisco, db, memoria, comunicacao,
    ambienteEquipe: (projetoId, agenteId) => {
      const info = despachoEquipe.obterInfo();
      if (!info) return undefined;
      return { binDir: info.binDir, vars: {
        EQUIPE_AYLLU_URL: info.url, EQUIPE_AYLLU_PROJECT_ID: projetoId, EQUIPE_AYLLU_AGENT_ID: agenteId,
        EQUIPE_AYLLU_COM_TOKEN: info.credencialComunicacao(projetoId, agenteId)
      } };
    },
    injetarPrune: prune.injetar, antigravity, send, snap
  });
  const entregas = criarServicoEntregas({ db, orquestrador, executor: executorCli, prune, dataDir,
    git: criarLeitorCheckoutEntrega((cwd, args) => executorCli.executarCliTextoEstrito(cwd, 'git', args, { timeout: 90_000 })),
    github: criarPublicacaoEntrega((cwd, nome, args, signal) => {
      const bin = executorCli.procurarBinarioNoSistema(nome);
      if (!bin) throw new Error(`Instale a CLI ${nome} para abrir pull requests pelo Ayllu.`);
      return executorCli.executarCliTextoEstrito(cwd, bin, args, { signal, timeout: 90_000,
        env: { GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0' } });
    }),
    aprovacoes: aprovacoesCmd, analisarComando, exigirAprovacao: () => seg().aprovarComandosTerminal,
    alterada: ficha => send({ t: 'fichaEntregaAlterada', projetoId: ficha.projetoId, id: ficha.id, estado: ficha.estado })
  });
  const cicloTimer = setInterval(() => orquestrador.ciclarProjetos(amb().limpezaAutoMin), 1000);
  cicloTimer.unref?.();
  const cotaTimer = setInterval(consultarCotas, 30000);
  cotaTimer.unref();
  let agendaTimer: ReturnType<typeof setInterval> | undefined;
  const consultasAgenda = new Set<Promise<void>>();

  function verificarAgendaEntregas() {
    const consulta = entregas.verificarAgendamentos(PROJETOS)
      .catch(() => logger.warn('Falha ao consultar os agendamentos de entregas.'))
      .finally(() => consultasAgenda.delete(consulta));
    consultasAgenda.add(consulta);
  }

  const executarTerminal = criarTerminalIntegrado({
    executorCli, config, dataDir, prune, registrarAtividade: orquestrador.registrarAtividade
  });

  function snap() {
    send(montarSnapshotCidade({
      PROJETOS, CONTAS, config, versao,
      serializarProjeto: orquestrador.serializarProjeto,
      contaEstaPronta: conexoesIa.contaEstaPronta,
      onboarding: db.obterOnboarding(),
      obterResumoBanco: db.obterResumoBanco,
      clisDetectadas: cli.obterClisDetectadas(),
      integracoesStatus: integracoes.obterIntegracoesStatus(),
      cotasProvedores: cotasProvedores()
    }));
  }

  const atualizacoes = criarNotificadorAtualizacoes({
    currentVersion: appVersion, db, publicar: status => send({ t: 'update-status', status })
  });

  const tratarApiHttp = criarHandlerApi({
    appVersion, versao, dataDir, config, db, atualizacoes,
    importarConfigBackup: dadosBrutos => {
      config.importarConfigBackup(db.importarConfigBackup(dadosBrutos));
      void sincronizarPruneConfig().catch(() => logger.warn('Falha ao atualizar PRUNE.'));
      sincronizarCidade();
      projetos.sincronizarArquivosMcp();
      snap();
    }
  });

  function atualizarGitInfoCidade() {
    return git.atualizarGitInfoCidade(PROJETOS.values());
  }

  function atualizarEstadoInicial() {
    if (!agendaTimer) {
      verificarAgendaEntregas();
      agendaTimer = setInterval(verificarAgendaEntregas, 5000);
      agendaTimer.unref();
    }
    consultarCotas();
    return Promise.all([cli.escanearClisSistema(), integracoes.escanearIntegracoesSistema(), atualizarGitInfoCidade(), sincronizarPruneConfig()]);
  }

  function lerRecursos() {
    return coletarRecursosSistema(obterConfig().porta, contarFilhos());
  }

  async function resetarEstadoLimpo() {
    for (const rt of PROJETOS.values()) cancelarExecucoesProjeto(rt);
    const limpeza = pararFilhos();
    config.restaurarConfigLimpa();
    db.limparHistorico();
    sincronizarCidade();
    persistirConfigDisco();
    await limpeza;
    await sincronizarPruneConfig();
    return cli.escanearClisSistema();
  }

  const automacoes = criarServicoAutomacoes({
    dataDir,
    PROJETOS,
    executarAgente: orquestrador.executarDelegacaoAgente,
    aoAlterar: lista => send({ t: 'automacoesAtualizadas', lista })
  });

  const despachoEquipe = criarDespachoEquipe({
    PROJETOS,
    CONTAS,
    dataDir,
    comunicacao,
    consultarColega: orquestrador.consultarColega,
    delegarParaAgente: orquestrador.executarDelegacaoAgente,
    registrarUsoTerminal: orquestrador.registrarUsoTerminal,
    listarMemorias: (projetoId, consulta = '') => {
      try { return memoria.listar(projetoId, consulta).entradas; } catch { return []; }
    },
    salvarMemoria: (projetoId, entrada) => {
      const cat = (['architecture', 'rules', 'bugs', 'context'].includes(entrada.categoria)
        ? entrada.categoria : 'context') as 'architecture' | 'rules' | 'bugs' | 'context';
      const criada = memoria.salvar(projetoId, {
        categoria: cat,
        titulo: entrada.titulo,
        conteudo: entrada.conteudo,
        fixada: false
      });
      send({ t: 'memoriaProjetoAlterada', projetoId });
      return criada;
    },
    salvarSkillAprendida: ({ titulo, conteudo, categoria = 'Aprendida' }) => {
      const cfgAtual = obterConfig();
      cfgAtual.skills = cfgAtual.skills || [];
      const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
      const existente = cfgAtual.skills.find(sk => norm(sk.titulo) === norm(titulo));
      if (existente) {
        existente.conteudo = conteudo;
        existente.categoria = categoria || existente.categoria;
        existente.ativa = true;
        persistirConfigDisco();
        snap();
        return { id: existente.id, titulo: existente.titulo, atualizada: true };
      }
      const slug = norm(titulo).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'skill';
      const nova = {
        id: `sk_${slug}_${Date.now().toString(36).slice(-4)}`,
        titulo: titulo.slice(0, 80),
        conteudo: conteudo.slice(0, 6000),
        categoria: categoria.slice(0, 40) || 'Aprendida',
        descricao: 'Skill sintetizada automaticamente pela equipe no terminal',
        ativa: true,
        global: true
      };
      cfgAtual.skills.unshift(nova);
      persistirConfigDisco();
      snap();
      return { id: nova.id, titulo: nova.titulo, atualizada: false };
    },
    listarAutomacoes: projetoId => automacoes.listar().filter(a => a.projetoId === projetoId),
    criarAutomacao: dados => automacoes.criar(dados)
  });

  async function encerrarProcessos() {
    clearInterval(cicloTimer);
    clearInterval(cotaTimer);
    clearInterval(agendaTimer);
    const encerrarEntregas = entregas.encerrar();
    for (const monitor of monitoresCota.values()) monitor.encerrar();
    atualizacoes.encerrar();
    automacoes.encerrar();
    comunicacao.encerrar();
    for (const rt of PROJETOS.values()) cancelarExecucoesProjeto(rt);
    await despachoEquipe.encerrar();
    cli.encerrarInstalacoesCli();
    await prune.encerrar();
    await executorCli.encerrarFilhos();
    await Promise.all([encerrarEntregas, ...consultasAgenda]);
  }

  return {
    config, projetos, git, cli, integracoes, notas, memoria, conexoesIa, orquestrador, automacoes, consultarCotas, entregas, comunicacao,
    prune, definirPrune, sincronizarPruneConfig, dataDir, atualizacoes,
    listarExecucoesTarefas: db.listarExecucoesTarefas,
    salvarOnboarding: db.salvarOnboarding,
    resolverTerminal: (projetoId: string, cliId: string, agenteId?: string, sessaoId?: string, continuada = false) => {
      const terminal = resolverTerminal({
        PROJETOS, CONTAS, executorCli, dataDir, prune,
        obterSkills: () => obterConfig().skills || [],
        obterMemorias: pid => {
          try {
            const { entradas } = memoria.listar(pid, '');
            return [...entradas].sort((a, b) => Number(Boolean(b.fixada)) - Number(Boolean(a.fixada)));
          } catch { return []; }
        },
        despacho: despachoEquipe.obterInfo()
      }, projetoId, cliId, agenteId, sessaoId);
      if (cliId !== 'agy' || !agenteId || !sessaoId || !terminal.env.AYLLU_TERMINAL_SESSION_ID) return terminal;
      return {
        ...terminal,
        aoIniciar: () => {
          orquestrador.iniciarUsoTerminal(agenteId, sessaoId, continuada);
          void antigravity.atualizar();
        },
        aoEncerrar: () => orquestrador.encerrarUsoTerminal(agenteId, sessaoId)
      };
    },
    executarTerminal, tratarApiHttp, pararFilhos, snap, atualizarGitInfoCidade,
    atualizarEstadoInicial, lerRecursos, resetarEstadoLimpo, encerrarProcessos,
    recuperarOrfaos: executorCli.recuperarOrfaos,
    raizesBloqueadasProjeto
  };
}
