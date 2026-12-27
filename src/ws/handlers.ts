import type { IncomingMessage } from 'node:http';
import { PROVEDORES_INTEGRACAO, type ProvedorIntegracao } from '../config/settings.js';
import { objetoConfig } from '../config/values.js';
import { verificarHandshakeWs, type OpcoesSegurancaWs } from '../security/auth.js';
import type { criarRuntimeServidor } from '../server/runtime.js';
import {
  buscarSessoesCidade, criarAgentesMd, lerArquivoProjeto, lerArtefatoProjeto, limparEstadoProjeto
} from '../services/project-files.js';
import { cancelarFilaProjeto } from '../services/project-queue.js';
import type { ConexaoWs, EventoWs, criarConexoesWs } from './connections.js';
import { criarHandlerMemoriaProjeto } from './project-memory.js';
import { criarHandlerPrune } from './prune.js';
import { criarHandlerEntregas } from './delivery-cards.js';

interface DependenciasWs {
  runtime: ReturnType<typeof criarRuntimeServidor>;
  conexoes: ReturnType<typeof criarConexoesWs>;
  obterSessao: () => OpcoesSegurancaWs;
}

function ehProvedorIntegracao(valor: unknown): valor is ProvedorIntegracao {
  return PROVEDORES_INTEGRACAO.some(provedor => provedor === valor);
}

function mensagemErro(erro: unknown) {
  return erro instanceof Error ? erro.message : String(erro);
}

export function criarHandlersWs({ runtime, conexoes, obterSessao }: DependenciasWs) {
  const {
    config, projetos, orquestrador, cli, integracoes, conexoesIa, git, notas, snap, salvarOnboarding,
    executarTerminal, lerRecursos, consultarCotas, resetarEstadoLimpo, pararFilhos, atualizarGitInfoCidade, raizesBloqueadasProjeto
  } = runtime;
  const { amb, aprovacoesCmd } = config;
  const {
    PROJETOS, CONTAS, sincronizarCidade, persistirConfigDisco, localizarProjeto,
    localizarAgenteGlobal, validarPastaExistente, criarProjetoLote, removerProjeto, atualizarProjeto
  } = projetos;
  const {
    acorda, descansarAgente, enfileirarPedidoProjeto, registrarAtividade, resetarContadores, resolverRevisao
  } = orquestrador;
  const { abrirPastaNoApp, instalarAgenteCli, cancelarInstalacaoCli, escanearClisSistema } = cli;
  const { escanearIntegracoesSistema, testarIntegracao } = integracoes;
  const { algumaIaConectada, testarConta, testarMcp } = conexoesIa;
  const { atualizarGitInfoProjeto, iniciarGitProjeto, reverterCheckpoint } = git;
  const { listarNotasMd, lerNotaMd, salvarNotaMd } = notas;
  const { send } = conexoes;
  const tratarMemoriaProjeto = criarHandlerMemoriaProjeto(runtime, send);
  const tratarPrune = criarHandlerPrune(runtime);
  const tratarEntregas = criarHandlerEntregas(runtime);

  return function conectar(ws: ConexaoWs, req: IncomingMessage) {
    if (!verificarHandshakeWs({ req, origin: req.headers.origin }, obterSessao())) {
      ws.close(1008, 'Unauthorized');
      return;
    }
    const responder = (evento: EventoWs) => {
      if (ws.readyState === 1) ws.send(JSON.stringify(evento));
    };

    conexoes.adicionar(ws);
    responder({ t: 'pruneEstado', estado: runtime.prune.estado() });
    responder({ t: 'automacoesAtualizadas', lista: runtime.automacoes.listar() });
    snap();
    for (const rt of PROJETOS.values()) {
      if (rt.revisaoAtiva) responder({ t: 'revisar', ...rt.revisaoAtiva });
    }

    ws.on('message', async dados => {
      let d: Record<string, unknown>;
      try {
        const mensagem: unknown = JSON.parse(String(dados));
        d = objetoConfig(mensagem);
      } catch { return; }
      const idProjeto = typeof d.projetoId === 'string' ? d.projetoId : undefined;
      const responderAcao = (acao: string, resultado: () => string) => {
        try { responder({ t: 'resultadoAcao', acao, ok: true, detalhe: resultado() }); }
        catch (err) { responder({ t: 'resultadoAcao', acao, ok: false, detalhe: mensagemErro(err) }); }
      };
      function obterProjetoComPasta() {
        const rt = idProjeto ? PROJETOS.get(idProjeto) : undefined;
        if (!rt) throw new Error('Selecione um projeto primeiro.');
        validarPastaExistente(rt.WD);
        return rt;
      }

      if (d.t === 'prune') {
        await tratarPrune(d, responder);
        return;
      }

      if (d.t === 'fichaEntrega') {
        await tratarEntregas(d, responder);
        return;
      }

      if (d.t === 'listarComunicacao' && typeof d.requestId === 'number') {
        const resposta = { t: 'comunicacaoLista', projetoId: idProjeto, requestId: d.requestId };
        if (!idProjeto || !PROJETOS.has(idProjeto)) {
          responder({ ...resposta, ok: false, erro: 'Projeto não encontrado.' });
          return;
        }
        try {
          responder({ ...resposta, ok: true, mensagens: runtime.comunicacao.listar(idProjeto) });
        } catch {
          responder({ ...resposta, ok: false, erro: 'Não foi possível ler as mensagens do projeto.' });
        }
        return;
      }

      if (d.t === 'memoriaProjeto') {
        await tratarMemoriaProjeto(d, responder);
        return;
      }

      if (d.t === 'automacao') {
        try {
          const acao = String(d.acao || '');
          if (acao === 'listar') {
            responder({ t: 'automacoesAtualizadas', lista: runtime.automacoes.listar() });
          } else if (acao === 'criar') {
            const criada = runtime.automacoes.criar(d.dados);
            responder({ t: 'automacaoResultado', ok: true, acao, automacao: criada });
          } else if (acao === 'alternar') {
            const atualizada = runtime.automacoes.alternar(String(d.id || ''), typeof d.ativa === 'boolean' ? d.ativa : undefined);
            responder({ t: 'automacaoResultado', ok: true, acao, automacao: atualizada });
          } else if (acao === 'remover') {
            runtime.automacoes.remover(String(d.id || ''));
            responder({ t: 'automacaoResultado', ok: true, acao });
          } else if (acao === 'executar') {
            void runtime.automacoes.executarAgora(String(d.id || ''));
            responder({ t: 'automacaoResultado', ok: true, acao });
          }
        } catch (err) {
          responder({ t: 'automacaoResultado', ok: false, erro: mensagemErro(err) });
        }
        return;
      }

      if (d.t === 'comando' && String(d.texto || '').trim()) {
        const onboarding = d.onboarding === true;
        const rt = onboarding ? PROJETOS.get(idProjeto ?? '') : localizarProjeto(idProjeto);
        const avisar = (tipo: string, mensagem: string) => responder(onboarding
          ? { t: 'onboardingPedido', ok: false, erro: mensagem }
          : { t: 'avisoSistema', tipo, mensagem });
        if (!rt) {
          avisar('sem-projeto', 'Nenhum projeto ativo. Funde um projeto em um lote apontando para uma pasta local existente.');
          return;
        }
        if (!Object.values(CONTAS).some(c => c.adapter && c.adapter !== 'demo') || (onboarding && !algumaIaConectada())) {
          avisar('sem-ia', 'Nenhuma IA conectada. Configure uma CLI local, API Key ou Ollama em Motores IA antes de enviar pedidos.');
          return;
        }
        if (!Object.keys(rt.A).length) {
          avisar('sem-agentes', 'Este projeto ainda não possui agentes. Crie sua equipe em Equipes antes de enviar pedidos.');
          return;
        }
        if (onboarding && !rt.pastaValida) {
          avisar('sem-projeto', 'A pasta do projeto está indisponível. Volte ao primeiro passo e selecione uma pasta válida.');
          return;
        }
        if (onboarding) {
          try {
            salvarOnboarding('concluido');
          } catch (err) {
            avisar('onboarding', mensagemErro(err));
            return;
          }
        }
        enfileirarPedidoProjeto(rt, {
          texto: String(d.texto).trim().slice(0, 4000),
          modo: d.modo === 'chat' ? 'chat' : d.modo === 'tarefa' || (onboarding && d.modo === 'revisar') ? 'tarefa' : 'auto',
          revisarPrompt: d.revisarPrompt === true || d.modo === 'revisar',
          salaAlvo: String(d.salaAlvo || 'auto'),
          agenteAlvo: d.agenteAlvo ? String(d.agenteAlvo) : ''
        });
        if (onboarding) responder({ t: 'onboardingPedido', ok: true });
      } else if (d.t === 'definirRevisaoPadrao' && typeof d.valor === 'boolean') {
        try {
          config.definirRevisaoPadrao(d.valor);
          persistirConfigDisco();
          snap();
        } catch (err) {
          responder({ t: 'configSalva', ok: false, erro: mensagemErro(err) });
        }
      } else if (d.t === 'pularOnboarding') {
        try {
          salvarOnboarding('pulado');
          responder({ t: 'onboardingPulado', ok: true });
          snap();
        } catch (err) {
          responder({ t: 'onboardingPulado', ok: false, erro: mensagemErro(err) });
        }
      } else if (d.t === 'aprovar') {
        if (typeof d.id === 'number') resolverRevisao(d.id, String(d.prompt ?? '').slice(0, 8000));
      } else if (d.t === 'descartar') {
        if (typeof d.id === 'number') resolverRevisao(d.id, null);
      } else if (d.t === 'parar') {
        const alvos = d.todos ? [...PROJETOS.values()] : [localizarProjeto(idProjeto)];
        for (const rt of alvos) {
          if (!rt) continue;
          cancelarFilaProjeto(rt);
          registrarAtividade(rt, 'Execução interrompida pelo usuário', 'sistema', 'warn');
          send({ t: 'parado', projetoId: rt.id });
        }
        if (d.todos) pararFilhos();
        snap();
      } else if (d.t === 'dormir') {
        const par = localizarAgenteGlobal(String(d.id));
        if (!par || par.ag.papel === 'lider') return;
        descansarAgente(par.rt, par.ag);
      } else if (d.t === 'acordar') {
        const par = localizarAgenteGlobal(String(d.id));
        if (par) acorda(par.rt, par.ag, true);
      } else if (d.t === 'definirCliAgente') {
        const agId = String(d.agenteId || '');
        const cliId = String(d.cliId || '');
        const par = localizarAgenteGlobal(agId);
        if (!par || !cliId) return;
        const contaCli = Object.values(CONTAS).find(c =>
          c.adapter === 'cli' && (c.cliId === cliId || c.comando === cliId)
        );
        if (!contaCli) {
          responder({ t: 'avisoSistema', tipo: 'cli', mensagem: 'CLI selecionada não está conectada.' });
          return;
        }
        par.ag.conta = contaCli.id;
        const cfgAtual = config.obterConfig();
        const prjCfg = cfgAtual.projetos.find(p => p.id === par.rt.id);
        const agCfg = prjCfg?.agentes?.find(a => a.id === agId);
        if (agCfg) {
          agCfg.conta = contaCli.id;
          persistirConfigDisco();
        }
        snap();
        responder({ t: 'cliAgenteDefinida', ok: true, projetoId: par.rt.id, agenteId: agId, cliId, contaId: contaCli.id });
      } else if (d.t === 'criarProjetoLote') {
        const onboarding = d.onboarding === true;
        try {
          let loteLivre = 0;
          if (onboarding) {
            const ocupados = new Set([...PROJETOS.values()].map(rt => rt.lote));
            while (ocupados.has(loteLivre)) loteLivre++;
          }
          const { id, lote, existente } = criarProjetoLote(onboarding
            ? { ...d, lote: loteLivre, equipeInicial: 'estrutura', criarPasta: d.criarPasta === true }
            : { ...d, criarPasta: false });
          if (existente) {
            responder({ t: 'projetoCriado', ok: true, projetoId: id, lote, onboarding, existente });
            return;
          }
          try {
            if (onboarding) salvarOnboarding('pendente');
            sincronizarCidade();
            persistirConfigDisco();
          } catch (err) {
            removerProjeto(id);
            sincronizarCidade();
            throw err;
          }
          const novoRt = PROJETOS.get(id);
          if (novoRt) await atualizarGitInfoProjeto(novoRt);
          snap();
          responder({ t: 'projetoCriado', ok: true, projetoId: id, lote, onboarding });
        } catch (err) {
          responder({ t: 'projetoCriado', ok: false, erro: mensagemErro(err), onboarding });
        }
      } else if (d.t === 'removerProjeto') {
        responderAcao(d.t, () => {
          if (!idProjeto || !PROJETOS.has(idProjeto)) throw new Error('Projeto não encontrado.');
          const configuracao = config.obterConfig();
          const anteriores = configuracao.projetos;
          removerProjeto(idProjeto);
          try { persistirConfigDisco(); } catch (err) { configuracao.projetos = anteriores; throw err; }
          sincronizarCidade();
          snap();
          return 'Projeto removido.';
        });
      } else if (d.t === 'salvarConfigCompleta' && d.cfg && typeof d.cfg === 'object') {
        const requisicaoId = typeof d.requisicaoId === 'string' ? d.requisicaoId : undefined;
        try {
          config.aplicarConfigCompleta(objetoConfig(d.cfg), CONTAS, validarPastaExistente);
          sincronizarCidade();
          persistirConfigDisco();
          await escanearClisSistema();
          void runtime.sincronizarPruneConfig().catch(() => {});
          await atualizarGitInfoCidade();
          snap();
          responder({ t: 'configSalva', requisicaoId, ok: true });
        } catch (err) {
          responder({ t: 'configSalva', requisicaoId, ok: false, erro: mensagemErro(err) });
        }
      } else if (d.t === 'salvarContasIa') {
        const onboarding = d.onboarding === true;
        try {
          config.salvarContasIa(d.contas, d.agentePadrao, CONTAS);
          sincronizarCidade();
          persistirConfigDisco();
          void runtime.sincronizarPruneConfig().catch(() => {});
          snap();
          responder({ t: 'contasIaAtualizadas', ok: true, total: Object.keys(CONTAS).length, onboarding });
        } catch (err) {
          responder({ t: 'contasIaAtualizadas', ok: false, erro: mensagemErro(err), onboarding });
        }
      } else if (d.t === 'testarConta' && d.conta) {
        responder({ t: 'resultadoTesteConta', onboarding: d.onboarding === true, ...await testarConta(d.conta as Parameters<typeof testarConta>[0]) });
      } else if (d.t === 'testarMcp' && d.mcp) {
        responder({ t: 'resultadoTesteMcp', ...await testarMcp(d.mcp as Parameters<typeof testarMcp>[0]) });
      } else if (d.t === 'verificarIntegracoes') {
        try {
          await escanearIntegracoesSistema(!d.provedor || d.provedor === 'github');
          snap();
          responder({ t: 'resultadoAcao', acao: d.t, ok: true, detalhe: 'Integrações verificadas.' });
        } catch (err) {
          responder({ t: 'resultadoAcao', acao: d.t, ok: false, detalhe: mensagemErro(err) });
        }
      } else if (d.t === 'salvarIntegracao' && ehProvedorIntegracao(d.provedor)) {
        try {
          config.salvarIntegracao(d.provedor, d.provedor === 'github' ? await integracoes.validarGitHub(d) : d);
          persistirConfigDisco();
          await escanearIntegracoesSistema();
          snap();
          responder({ t: 'integracaoSalva', provedor: d.provedor, ok: true });
        } catch (err) {
          responder({ t: 'integracaoSalva', provedor: d.provedor, ok: false, erro: mensagemErro(err) });
        }
      } else if (d.t === 'desconectarIntegracao' && ehProvedorIntegracao(d.provedor)) {
        try {
          config.desconectarIntegracao(d.provedor);
          persistirConfigDisco();
          await escanearIntegracoesSistema();
          snap();
          responder({ t: 'integracaoSalva', provedor: d.provedor, ok: true });
        } catch (err) {
          responder({ t: 'integracaoSalva', provedor: d.provedor, ok: false, erro: mensagemErro(err) });
        }
      } else if (d.t === 'testarIntegracao' && ehProvedorIntegracao(d.provedor)) {
        const resultado = await testarIntegracao(d.provedor, d);
        responder({ t: 'resultadoTesteIntegracao', provedor: d.provedor, metodo: d.metodo, ...resultado });
      } else if (d.t === 'instalarAgenteCli' && typeof d.id === 'string') {
        instalarAgenteCli(d.id, status => send({ t: 'statusInstalacaoCli', ...status }), snap);
      } else if (d.t === 'cancelarInstalacaoCli' && typeof d.id === 'string') {
        cancelarInstalacaoCli(d.id, status => send({ t: 'statusInstalacaoCli', ...status }));
      } else if (d.t === 'escanearClis') {
        const l = await escanearClisSistema();
        snap();
        responder({ t: 'clisEscaneadas', total: l.length });
      } else if (d.t === 'abrirExterno') {
        const app = String(d.app || amb().editorPadrao);
        try {
          const rt = obterProjetoComPasta();
          await abrirPastaNoApp(rt.WD, app);
          responder({ t: 'abertoExterno', ok: true, app });
        } catch (err) {
          responder({ t: 'abertoExterno', ok: false, app, erro: mensagemErro(err) });
        }
      } else if (d.t === 'criarAgentesMd') {
        responderAcao(d.t, () => {
          const rt = obterProjetoComPasta();
          if (!criarAgentesMd(rt)) return 'O projeto já tem um arquivo AGENTS.md.';
          registrarAtividade(rt, 'Arquivo AGENTS.md criado na raiz do projeto', 'sistema', 'ok');
          snap();
          return 'AGENTS.md criado.';
        });
      } else if (d.t === 'gitInit' || d.t === 'atualizarGit' || d.t === 'reverterCheckpoint') {
        try {
          const rt = obterProjetoComPasta();
          let detalhe: string;
          if (d.t === 'gitInit') {
            await iniciarGitProjeto(rt);
            detalhe = 'Repositório Git inicializado.';
            registrarAtividade(rt, detalhe, 'sistema', 'ok');
          } else if (d.t === 'reverterCheckpoint') {
            const alvo = await reverterCheckpoint(rt);
            if (!alvo) throw new Error('É necessário ter ao menos 2 commits no repositório para reverter o último checkpoint.');
            detalhe = `Checkpoint ${alvo.hash} revertido.`;
            registrarAtividade(rt, detalhe, 'sistema', 'warn');
          } else {
            await atualizarGitInfoProjeto(rt, true);
            detalhe = 'Status do Git atualizado.';
          }
          snap();
          responder({ t: 'resultadoGit', ok: true, detalhe });
        } catch (err) {
          responder({ t: 'resultadoGit', ok: false, detalhe: mensagemErro(err) });
        }
      } else if (d.t === 'resetarContadores') {
        responderAcao(d.t, () => {
          resetarContadores();
          snap();
          return 'Energia e contadores reiniciados.';
        });
      } else if (d.t === 'limparEstadoProjeto') {
        responderAcao(d.t, () => {
          const rt = obterProjetoComPasta();
          limparEstadoProjeto(rt, raizesBloqueadasProjeto);
          registrarAtividade(rt, 'Estado legado do projeto reiniciado', 'sistema', 'info');
          snap();
          return 'Estado legado do projeto reiniciado.';
        });
      } else if (d.t === 'lerArquivo' || d.t === 'lerArtefato') {
        const requisicaoId = typeof d.requisicaoId === 'string' ? d.requisicaoId : undefined;
        try {
          const rt = obterProjetoComPasta();
          const arquivo = d.t === 'lerArquivo'
            ? lerArquivoProjeto(rt, String(d.caminho || ''), raizesBloqueadasProjeto)
            : lerArtefatoProjeto(rt, String(d.nome || ''), raizesBloqueadasProjeto);
          if (!arquivo) throw new Error('O arquivo não existe ou não pode ser aberto neste projeto.');
          responder({ t: 'arquivo', ...arquivo, requisicaoId });
        } catch (err) {
          responder({ t: 'resultadoAcao', acao: d.t, ok: false, detalhe: mensagemErro(err), requisicaoId });
        }
      } else if (d.t === 'confirmarAprovacaoComando' && typeof d.approvalId === 'string') {
        const confirmado = aprovacoesCmd.confirmar(d.approvalId);
        if (!confirmado) {
          responder({ t: 'aprovacaoComandoResultado', ok: false, approvalId: d.approvalId, erro: 'Aprovacao invalida, expirada ou ja utilizada.' });
          return;
        }
        responder({
          t: 'aprovacaoComandoResultado',
          ok: true,
          approvalId: confirmado.approvalId,
          projetoId: confirmado.projetoId,
          sessaoId: confirmado.sessaoId,
          origem: confirmado.origem,
          comando: confirmado.comando
        });
      } else if (d.t === 'rejeitarAprovacaoComando' && typeof d.approvalId === 'string') {
        aprovacoesCmd.rejeitar(d.approvalId);
        responder({ t: 'aprovacaoComandoResultado', ok: false, rejeitada: true, approvalId: d.approvalId });
      } else if (d.t === 'executarTerminal' && typeof d.comando === 'string') {
        const rt = d.projetoId
          ? (idProjeto === undefined ? undefined : PROJETOS.get(idProjeto))
          : localizarProjeto('');
        executarTerminal(rt, { comando: d.comando, sessaoId: d.sessaoId, approvalId: d.approvalId }, evento => {
          if (ws.readyState === 1) responder(evento);
        });
      } else if (d.t === 'consultarCotas') {
        consultarCotas();
      } else if (d.t === 'lerRecursos') {
        responder({ t: 'recursosSistema', ...lerRecursos() });
      } else if (d.t === 'listarNotasMd' || d.t === 'lerNotaMd' || d.t === 'salvarNotaMd') {
        const tabId = String(d.tabId || '');
        const t = { listarNotasMd: 'listaNotasMd', lerNotaMd: 'notaMdConteudo', salvarNotaMd: 'notaMdSalva' }[d.t];
        // Uma aba antiga nunca pode herdar o primeiro projeto após a remoção do original.
        try {
          const rt = PROJETOS.size === 0 && (d.projetoId == null || d.projetoId === '')
            ? undefined : obterProjetoComPasta();
          if (d.t === 'listarNotasMd') responder({ t, tabId, ...listarNotasMd(rt) });
          else if (d.t === 'lerNotaMd' && typeof d.caminho === 'string') responder({ t, tabId, ...lerNotaMd(rt, d.caminho) });
          else if (d.t === 'salvarNotaMd' && typeof d.conteudo === 'string') {
            responder({ t, tabId, ...salvarNotaMd(rt, { caminho: d.caminho, nome: d.nome, conteudo: d.conteudo }) });
          } else throw new Error('Dados da nota inválidos.');
        } catch (err) {
          responder({ t, tabId, ok: false, erro: mensagemErro(err) });
        }
      } else if (d.t === 'buscarSessoes') {
        responder({ t: 'resultadoBuscaSessoes', termo: String(d.termo || ''), itens: buscarSessoesCidade(PROJETOS.values(), d.termo) });
      } else if (d.t === 'definirManterAtivo') {
        config.definirManterAtivo(d.valor);
        persistirConfigDisco();
        snap();
      } else if (d.t === 'atualizarProjeto' && d.projetoId) {
        try {
          const projetoId = atualizarProjeto({ ...d, projetoId: d.projetoId });
          sincronizarCidade();
          persistirConfigDisco();
          await atualizarGitInfoCidade();
          snap();
          responder({ t: 'configSalva', ok: true, projetoId });
        } catch (err) {
          responder({ t: 'configSalva', ok: false, projetoId: d.projetoId, erro: mensagemErro(err) });
        }
      } else if (d.t === 'resetarEstadoLimpo') {
        try {
          await resetarEstadoLimpo();
          snap();
          responder({ t: 'estadoResetado', ok: true });
        } catch (err) {
          responder({ t: 'estadoResetado', ok: false, erro: mensagemErro(err) });
        }
      }
    });
  };
}
