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
import { montarSnapshotCidade } from '../services/city-snapshot.js';
import { criarExecutorCli } from '../services/cli-runner.js';
import { criarFerramentasCli } from '../services/cli-tools.js';
import { criarServicoConexoes } from '../services/connections.js';
import { criarServicoGit } from '../services/git.js';
import { criarServicoIntegracoes } from '../services/integrations.js';
import { criarOrquestradorProjetos } from '../services/orchestrator.js';
import { criarServicoMemoriaProjeto } from '../services/project-memory.js';
import { criarServicoNotas } from '../services/project-notes.js';
import { cancelarExecucoesProjeto, criarRuntimeProjetos } from '../services/project-runtime.js';
import { coletarRecursosSistema } from '../services/system-resources.js';
import { criarTerminalIntegrado } from '../services/terminal.js';
import { criarNotificadorAtualizacoes } from '../services/update-notifier.js';

type BancoRuntime = Parameters<typeof criarHandlerApi>[0]['db']
  & Parameters<typeof criarRuntimeProjetos>[0]['db']
  & Parameters<typeof criarOrquestradorProjetos>[0]['db']
  & Pick<BancoAyllu, 'db' | 'limparHistorico' | 'importarConfigBackup' | 'obterOnboarding' | 'salvarOnboarding'
    | 'obterPreferenciasAtualizacao' | 'salvarPreferenciasAtualizacao'>;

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
  async function definirPrune(ativo: boolean) {
    const cfg = obterConfig();
    const anterior = cfg.sistema;
    cfg.sistema = { ...anterior, pruneAtivo: ativo };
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

  const orquestrador = criarOrquestradorProjetos({
    PROJETOS, CONTAS, obterConfig, orq, flux, seg, estatisticas, skillsLista, mcpsLista,
    DIRETRIZES_SETOR, ad, contaEstaPronta: conexoesIa.contaEstaPronta, git, sh, analisarComando, aprovacoesCmd, dataDir,
    blockedRoots: raizesBloqueadasProjeto, persistirConfigDisco, db, memoria, injetarPrune: prune.injetar, send, snap
  });
  const cicloTimer = setInterval(() => orquestrador.ciclarProjetos(amb().limpezaAutoMin), 1000);
  cicloTimer.unref?.();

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
      integracoesStatus: integracoes.obterIntegracoesStatus()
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

  const despachoEquipe = criarDespachoEquipe({
    PROJETOS,
    CONTAS,
    dataDir,
    delegarParaAgente: orquestrador.executarDelegacaoAgente
  });

  async function encerrarProcessos() {
    clearInterval(cicloTimer);
    atualizacoes.encerrar();
    await despachoEquipe.encerrar();
    for (const rt of PROJETOS.values()) cancelarExecucoesProjeto(rt);
    cli.encerrarInstalacoesCli();
    await prune.encerrar();
    return executorCli.encerrarFilhos();
  }

  return {
    config, projetos, git, cli, integracoes, notas, memoria, conexoesIa, orquestrador,
    prune, definirPrune, sincronizarPruneConfig, dataDir, atualizacoes,
    listarExecucoesTarefas: db.listarExecucoesTarefas,
    salvarOnboarding: db.salvarOnboarding,
    resolverTerminal: (projetoId: string, cliId: string, agenteId?: string) =>
      resolverTerminal({
        PROJETOS, CONTAS, executorCli, dataDir,
        obterSkills: () => obterConfig().skills || [],
        despacho: despachoEquipe.obterInfo()
      }, projetoId, cliId, agenteId),
    executarTerminal, tratarApiHttp, pararFilhos, snap, atualizarGitInfoCidade,
    atualizarEstadoInicial, lerRecursos, resetarEstadoLimpo, encerrarProcessos,
    recuperarOrfaos: executorCli.recuperarOrfaos,
    raizesBloqueadasProjeto
  };
}
