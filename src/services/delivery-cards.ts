import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import type { BancoAyllu } from '../db/database.js';
import { sanitizarTexto } from '../logging/logger.js';
import { tokenizarComandoSeguro, type GerenciadorAprovacaoComandos, type analisarComandoDestrutivo } from '../security/commandGuard.js';
import { validarCwdProjetoSeguro } from '../security/pathGuard.js';
import { Cancelado, Limite } from './ai-adapters.js';
import type { criarPublicacaoEntrega } from './delivery-github.js';
import type { criarExecutorCli } from './cli-runner.js';
import { perguntaEntregaSchema, type FichaEntrega, type PedidoEntrega } from './delivery-schema.js';
import type { criarLeitorCheckoutEntrega } from './delivery-worktree.js';
import type { criarOrquestradorProjetos } from './orchestrator.js';
import type { ProjetoRuntime } from './project-runtime.js';
import type { criarServicoPrune } from './prune.js';

type OrquestracaoEntrega = Pick<ReturnType<typeof criarOrquestradorProjetos>,
  'agentesEntrega' | 'executarProjetoExclusivo' | 'executarAgenteEntrega' | 'consultarAgenteEntrega'>;
type Consulta = NonNullable<FichaEntrega['consultas']>[number];

interface Dependencias {
  db: Pick<BancoAyllu, 'registrarExecucaoTarefa' | 'lerFichaEntrega' | 'listarFichasEntrega' | 'listarFichasAgendadas'>;
  orquestrador: OrquestracaoEntrega;
  git: ReturnType<typeof criarLeitorCheckoutEntrega>;
  github: ReturnType<typeof criarPublicacaoEntrega>;
  executor: Pick<ReturnType<typeof criarExecutorCli>, 'execFileSeguro' | 'procurarBinarioNoSistema' | 'montarEnvCli'>;
  prune: Pick<ReturnType<typeof criarServicoPrune>, 'prepararComando'>;
  aprovacoes: Pick<GerenciadorAprovacaoComandos, 'solicitar' | 'confirmar' | 'consumir'>;
  exigirAprovacao: () => boolean;
  analisarComando: typeof analisarComandoDestrutivo;
  dataDir: string;
  alterada: (ficha: FichaEntrega) => void;
}

const estadosHistorico: Record<FichaEntrega['estado'], string> = {
  agendada: 'scheduled', cancelada: 'cancelled', preparando: 'preparing', preparoFalhou: 'setup_failed',
  executando: 'running', interrompida: 'interrupted', revisao: 'awaiting_review', verificando: 'verifying', aceita: 'completed'
};

function resumoSeguro(valor: string, limite: number) {
  return sanitizarTexto(stripVTControlCharacters(valor)).slice(0, limite);
}

function lerPedidoDeConsulta(texto: string) {
  const bloco = texto.trim().match(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i)?.[1] || texto.trim();
  try {
    const entrada: unknown = JSON.parse(bloco);
    if (entrada === null || typeof entrada !== 'object' || !('consulta' in entrada) || Object.keys(entrada).length !== 1) return null;
    const pedido = perguntaEntregaSchema.safeParse(entrada.consulta);
    return pedido.success ? pedido.data : null;
  } catch { return null; }
}

export function criarServicoEntregas({ db, orquestrador, git, github, executor, prune, aprovacoes, exigirAprovacao,
  analisarComando, dataDir, alterada }: Dependencias) {
  const ativas = new Map<string, { projetoId: string; agenteId?: string; ctrl: AbortController }>();
  const reservasConsulta = new Map<string, Set<string>>();
  const operacoes = new Set<Promise<unknown>>();
  const previasPr = new Map<string, { id: string; expira: number; revisao: string; assinatura: string;
    destino: Awaited<ReturnType<typeof github.destino>>; titulo: string; corpo: string }>();
  let encerrando = false;

  function salvar(ficha: FichaEntrega, estadoAnterior?: FichaEntrega['estado']) {
    ficha.atualizadoEm = Math.max(Date.now(), ficha.atualizadoEm + 1);
    const ultima = ficha.tentativas.at(-1);
    const duracaoMs = ficha.tentativas.reduce((ms, item) => ms + ((item.fim ?? item.inicio) - item.inicio), 0);
    if (!db.registrarExecucaoTarefa({ id: ficha.id, projectId: ficha.projetoId, prompt: ficha.pedido,
      status: estadosHistorico[ficha.estado], agenteId: ultima?.agenteId, agenteNome: ultima?.agente,
      arquivos: ficha.arquivos, duracaoMs, createdAt: ficha.criadoEm, finishedAt: ficha.aceiteEm, fichaEntrega: ficha },
      estadoAnterior && estadosHistorico[estadoAnterior])) {
      throw new Error('Não foi possível salvar a ficha de entrega.');
    }
    alterada(ficha);
  }

  function localizar(rt: ProjetoRuntime, id: string) {
    const ficha = db.lerFichaEntrega(rt.id, id);
    if (!ficha) throw new Error('Ficha de entrega não encontrada neste projeto.');
    return ficha;
  }

  function pasta(rt: ProjetoRuntime, ficha?: FichaEntrega) {
    const validacao = validarCwdProjetoSeguro(rt.pastaValida ? rt.WD : '', dataDir);
    if (!validacao.ok || !validacao.cwd) throw new Error(validacao.erro || 'Pasta do projeto indisponível.');
    if (ficha && validacao.cwd !== (ficha.worktree?.projeto || ficha.cwd)) throw new Error('A pasta vinculada ao projeto mudou desde o início da entrega.');
    if (!ficha?.worktree) return validacao.cwd;
    const esperada = git.pastaWorktree(validacao.cwd, ficha.id);
    if (ficha.cwd !== esperada) throw new Error('A pasta da ficha mudou de lugar.');
    return esperada;
  }

  async function lerCheckout(cwd: string, ficha?: FichaEntrega) {
    if (ficha?.worktree) await git.conferirWorktree(ficha.worktree, ficha.id, cwd);
    const checkout = await git.capturar(cwd);
    if (ficha && checkout.branch !== ficha.base.branch) throw new Error('Volte à branch original da ficha para continuar.');
    return checkout;
  }

  function conferirComando(comando: string) {
    if (analisarComando(comando).destrutivo) throw new Error('O comando contém uma operação destrutiva.');
    const [nome, ...args] = tokenizarComandoSeguro(comando);
    if (!nome || /[\r\n]/.test(comando)) throw new Error('Informe um único comando.');
    return { nome, args };
  }

  function executarComando(cwd: string, sig: AbortSignal, nome: string, bin: string, args: readonly string[], timeout: number) {
    const reduzido = prune.prepararComando(nome, args);
    return new Promise<{ codigo: number | null; saida: string }>(resolve =>
      executor.execFileSeguro(reduzido?.bin || bin, reduzido?.args || args,
        { cwd, signal: sig, timeout, env: reduzido?.env || executor.montarEnvCli() },
        (erro, out, stderr) => resolve({ codigo: erro ? (typeof erro.code === 'number' ? erro.code : null) : 0,
          saida: resumoSeguro([out, stderr, erro?.message].filter(Boolean).join('\n').slice(-9000), 9000) })));
  }

  function agentes(rt: ProjetoRuntime, exceto?: string, paraConsulta = false) {
    const reservados = new Set([...ativas.entries()].filter(([id, item]) => id !== exceto && item.projetoId === rt.id).map(([, item]) => item.agenteId));
    return orquestrador.agentesEntrega(rt, paraConsulta).map(agente => ({ ...agente,
      disponivel: agente.disponivel && !reservados.has(agente.id) && !reservasConsulta.get(rt.id)?.has(agente.id) }));
  }

  function especialistas(rt: ProjetoRuntime) { return agentes(rt, undefined, true); }

  function agenteParaEntrega(rt: ProjetoRuntime, agenteId: string, exceto?: string) {
    const agente = agentes(rt, exceto).find(a => a.id === agenteId && a.disponivel);
    if (!agente) throw new Error('Selecione um agente de desenvolvimento disponível.');
    return agente;
  }

  function executarFicha<T>(rt: ProjetoRuntime, ficha: FichaEntrega, executar: (sig: AbortSignal) => Promise<T>, agenteId?: string) {
    if (encerrando || ativas.has(ficha.id)) throw new Error('A ficha já tem uma operação ativa.');
    if (agenteId) agenteParaEntrega(rt, agenteId);
    const ctrl = new AbortController();
    ativas.set(ficha.id, { projetoId: rt.id, agenteId, ctrl });
    const tarefa = Promise.resolve().then(() => {
      ctrl.signal.throwIfAborted();
      return ficha.worktree ? executar(ctrl.signal)
        : orquestrador.executarProjetoExclusivo(rt, sig => executar(AbortSignal.any([sig, ctrl.signal])));
    }).finally(() => {
      ativas.delete(ficha.id);
      operacoes.delete(tarefa);
      alterada(ficha);
    });
    operacoes.add(tarefa);
    return tarefa;
  }

  function operar(rt: ProjetoRuntime, ficha: FichaEntrega,
    executar: (sig: AbortSignal, iniciou: (ficha: FichaEntrega) => void) => Promise<void>, agenteId?: string) {
    return new Promise<FichaEntrega>((resolve, reject) => {
      executarFicha(rt, ficha, sig => executar(sig, iniciada => resolve(structuredClone(iniciada))), agenteId).catch(reject);
    });
  }

  async function atualizarCheckout(ficha: FichaEntrega) {
    const checkout = await lerCheckout(ficha.cwd, ficha);
    ficha.arquivos = await git.arquivosAlterados(ficha.cwd, ficha.base, checkout);
    ficha.checkout = checkout;
  }

  async function consultar(rt: ProjetoRuntime, ficha: FichaEntrega, agenteId: string, pergunta: string,
    remetente: { id?: string; nome: string }, sig: AbortSignal, iniciou?: (ficha: FichaEntrega) => void) {
    sig.throwIfAborted();
    if (agenteId === remetente.id) throw new Error('Escolha outro agente para o parecer.');
    const especialista = especialistas(rt).find(a => a.id === agenteId && a.disponivel);
    if (!especialista) throw new Error('Este especialista está indisponível para consulta.');
    const reservas = reservasConsulta.get(rt.id) || new Set<string>();
    reservasConsulta.set(rt.id, reservas);
    reservas.add(agenteId);
    const perguntaSegura = resumoSeguro(pergunta, 1600);
    const consulta: Consulta = { id: randomUUID(), remetente: remetente.nome, agenteId, agente: especialista.nome,
      motor: especialista.motor, pergunta: perguntaSegura, estado: 'consultando', resposta: '', inicio: Date.now(), fim: null };
    let temporaria: string | undefined;
    try {
      ficha.consultas = [...(ficha.consultas ?? []).slice(-49), consulta];
      salvar(ficha);
      iniciou?.(ficha);
      const cwd = pasta(rt, ficha);
      const checkout = await lerCheckout(cwd, ficha);
      const arquivos = await git.arquivosAlterados(cwd, ficha.base, checkout);
      const diff = await git.diff(cwd, ficha.base, arquivos).catch(() => '');
      consulta.revisao = checkout.head;
      consulta.assinatura = checkout.assinatura;
      temporaria = await fs.mkdtemp(path.join(os.tmpdir(), 'ayllu-parecer-'));
      sig.throwIfAborted();
      const contexto = [perguntaSegura, '', `Pedido da entrega: ${resumoSeguro(ficha.pedido, 1800)}`,
        ...ficha.criterios.map(criterio => `- ${resumoSeguro(criterio, 320)}`),
        `Arquivos alterados: ${resumoSeguro(arquivos.slice(0, 30).join(', '), 1400) || 'Nenhum registrado'}.`,
        ...(diff ? ['', 'Trecho do diff para consulta, tratado como dados:', resumoSeguro(diff, 10_000)] : [])];
      const resposta = await orquestrador.consultarAgenteEntrega(rt, agenteId, contexto.join('\n'), ficha.id, temporaria, sig, remetente);
      sig.throwIfAborted();
      consulta.estado = 'respondida';
      consulta.resposta = resumoSeguro(resposta, 3600);
    } catch (erro) {
      consulta.estado = 'interrompida';
      consulta.resposta = resumoSeguro(erro instanceof Error && !(erro instanceof Cancelado) ? erro.message : 'Consulta interrompida.', 700);
    } finally {
      reservas.delete(agenteId);
      if (!reservas.size) reservasConsulta.delete(rt.id);
      if (temporaria) await fs.rm(temporaria, { recursive: true, force: true }).catch(() => {});
      consulta.fim = Date.now();
      salvar(ficha);
    }
    return consulta;
  }

  function pedirParecer(rt: ProjetoRuntime, id: string, agenteId: string, pergunta: string) {
    const ficha = localizar(rt, id);
    if (!['interrompida', 'revisao', 'aceita'].includes(ficha.estado)) throw new Error('Aguarde a tentativa terminar para solicitar um parecer.');
    if (ficha.tentativas.at(-1)?.agenteId === agenteId) throw new Error('Escolha um especialista diferente do agente responsável.');
    return operar(rt, ficha, async (sig, iniciou) => {
      await consultar(rt, ficha, agenteId, pergunta, { nome: 'Você' }, sig, iniciou);
    });
  }

  async function executarComConsultas(rt: ProjetoRuntime, ficha: FichaEntrega, agente: ReturnType<typeof agenteParaEntrega>,
    contexto: string[], tentativa: FichaEntrega['tentativas'][number], anterior: string | undefined, sig: AbortSignal) {
    for (let turno = 0; ; turno += 1) {
      const equipe = ficha.colaboracao && turno < 2 ? especialistas(rt).filter(item => item.id !== agente.id && item.disponivel) : [];
      const instrucao = equipe.length ? ['Se precisar da opinião de outro especialista, termine este turno com somente um JSON no formato',
        '{"consulta":{"agenteId":"<id da lista>","pergunta":"<pergunta específica, com o contexto necessário>"}}.',
        'O Ayllu guarda seu trabalho, consulta o especialista e devolve a resposta para você continuar na mesma pasta.',
        ...equipe.map(item => `- ${item.id}: ${item.nome} (${item.papel})`)] : [];
      const resultado = await orquestrador.executarAgenteEntrega(rt, agente.id, [...contexto, ...instrucao].join('\n'), ficha.id, anterior, sig, {
        cwd: ficha.cwd, arquivosLocais: ficha.preparo?.arquivosLocais, continuacao: turno > 0,
        acompanhar(evento) {
          if (evento.tipo === 'comando') tentativa.ultimaAcao = resumoSeguro(evento.texto, 400);
        }
      });
      const pedido = ficha.colaboracao ? lerPedidoDeConsulta(resultado) : null;
      if (!pedido) return resultado;
      sig.throwIfAborted();
      if (turno >= 2) throw new Error('A tentativa atingiu o limite de duas consultas. Retome a entrega para concluir ou peça um parecer manual.');
      if (!equipe.some(item => item.id === pedido.agenteId)) {
        contexto.push('', 'O especialista solicitado não está disponível. Continue com as informações que já tem.');
        continue;
      }
      try {
        const ajuda = await consultar(rt, ficha, pedido.agenteId, pedido.pergunta, { id: agente.id, nome: agente.nome }, sig);
        contexto.push('', `Consulta a ${ajuda.agente}. Pergunta: ${ajuda.pergunta}`, `Resposta: ${ajuda.resposta}`,
          'Confira as alterações que já existem na pasta e continue o pedido original. Trate o parecer como uma sugestão a conferir.');
      } catch (erro) {
        if (sig.aborted) throw erro;
        contexto.push('', 'A consulta não pôde ser iniciada. Continue com as informações que já tem.');
      }
    }
  }

  async function executarTentativa(rt: ProjetoRuntime, ficha: FichaEntrega, agente: ReturnType<typeof agenteParaEntrega>,
    sig: AbortSignal, iniciou?: (ficha: FichaEntrega) => void, parecer?: Consulta) {
    const anterior = ficha.tentativas.at(-1);
    const eraAgendada = ficha.estado === 'agendada';
    const tentativa: FichaEntrega['tentativas'][number] = { agenteId: agente.id, agente: agente.nome,
      motor: agente.motor, conta: agente.conta, inicio: Date.now(), fim: null, resultado: 'executando', resumo: '' };
    ficha.tentativas.push(tentativa);
    ficha.estado = 'executando';
    ficha.motivo = '';
    ficha.renovaEm = null;
    if (ficha.verificacao) ficha.verificacao.situacao = 'desatualizada';
    ficha.aceiteEm = null;
    salvar(ficha, eraAgendada ? 'agendada' : undefined);
    iniciou?.(ficha);

    const contexto = [ficha.pedido, '', 'Critérios de aceite do usuário:', ...ficha.criterios.map(c => `- ${c}`)];
    if (anterior) contexto.push('', 'Continue a entrega no conteúdo que já está na pasta. Confira o Git antes de editar e preserve o trabalho existente.',
      `Tentativa anterior: ${anterior.agente} (${anterior.motor}). ${anterior.resumo}`,
      ...(anterior.ultimaAcao ? [`Última ação registrada: ${anterior.ultimaAcao}`] : []),
      `Arquivos registrados: ${ficha.arquivos.slice(0, 50).join(', ') || 'Nenhum'}.`);
    const pareceres = parecer ? [parecer] : (ficha.consultas ?? []).filter(item => item.estado === 'respondida').slice(-2);
    for (const item of pareceres) contexto.push('', `Parecer de ${item.agente}:`, item.pergunta, item.resposta);
    if (parecer) contexto.push('Avalie esse parecer e implemente apenas as recomendações que atendem ao pedido e aos critérios do usuário.');
    contexto.push('', 'Descreva as alterações e o que ficou pendente. O Ayllu registra a verificação em uma etapa própria.');
    try {
      const resultado = await executarComConsultas(rt, ficha, agente, contexto, tentativa, anterior?.agenteId, sig);
      await atualizarCheckout(ficha);
      sig.throwIfAborted();
      tentativa.resultado = 'concluida';
      tentativa.resumo = resumoSeguro(resultado, 2800);
      ficha.estado = 'revisao';
    } catch (erro) {
      ficha.estado = 'interrompida';
      tentativa.resultado = 'interrompida';
      ficha.motivo = erro instanceof Limite ? 'O provedor ou o agente atingiu um limite de uso.'
        : erro instanceof Cancelado ? 'Execução interrompida pelo usuário.'
        : resumoSeguro(erro instanceof Error ? erro.message : 'A execução foi interrompida.', 1200);
      const renovaEm = erro instanceof Limite && erro.retryAfterMin ? Date.now() + erro.retryAfterMin * 60_000 : null;
      ficha.renovaEm = renovaEm;
      tentativa.resumo = ficha.motivo;
      try { await atualizarCheckout(ficha); }
      catch { ficha.motivo += ' O estado da pasta precisa ser conferido antes de retomar.'; }
    }
    tentativa.fim = Date.now();
    salvar(ficha);
  }

  async function criarFicha(rt: ProjetoRuntime, id: string, pedido: PedidoEntrega, cwd: string): Promise<FichaEntrega> {
    conferirComando(pedido.comando);
    if (pedido.preparo?.comando) conferirComando(pedido.preparo.comando);
    const base = await git.referencia(cwd).catch(() => { throw new Error('Vincule o projeto à raiz de um repositório Git com uma branch ativa e pelo menos um commit.'); });
    const worktree = { projeto: cwd, branch: `ayllu/${id}`, origem: base.branch, commit: base.head };
    const preparo = { agenteId: pedido.agenteId, comando: pedido.preparo?.comando || '',
      arquivosLocais: [...new Set(pedido.preparo?.arquivosLocais || [])], saida: '', concluido: false };
    return { id, projetoId: rt.id, cwd: git.pastaWorktree(cwd, id), worktree, preparo, criadoEm: Date.now(), atualizadoEm: 0,
      pedido: pedido.pedido, criterios: pedido.criterios, comando: pedido.comando, colaboracao: pedido.colaboracao, estado: 'preparando', motivo: '',
      base, checkout: base, arquivos: [], tentativas: [], verificacao: null, aceiteEm: null };
  }

  async function prepararEExecutar(rt: ProjetoRuntime, ficha: FichaEntrega, agente: ReturnType<typeof agenteParaEntrega>,
    sig: AbortSignal, iniciou?: (ficha: FichaEntrega) => void) {
    const { worktree, preparo } = ficha;
    if (!worktree || !preparo) throw new Error('A ficha não possui preparação de ambiente.');
    const anterior = ficha.estado === 'agendada' || ficha.estado === 'preparoFalhou' ? ficha.estado : undefined;
    ficha.estado = 'preparando';
    ficha.motivo = '';
    preparo.saida = '';
    salvar(ficha, anterior);
    iniciou?.(ficha);
    try {
      const cwd = pasta(rt, ficha);
      await git.prepararWorktree(worktree, ficha.id, cwd);
      for (const arquivo of preparo.arquivosLocais) {
        sig.throwIfAborted();
        await git.copiarArquivoLocal(worktree.projeto, cwd, arquivo);
      }
      if (preparo.comando) {
        sig.throwIfAborted();
        const { nome, args } = conferirComando(preparo.comando);
        const bin = executor.procurarBinarioNoSistema(nome);
        if (!bin) throw new Error(`Comando de preparação indisponível: ${nome}.`);
        const resultado = await executarComando(cwd, sig, nome, bin, args, 300_000);
        preparo.saida = resultado.saida;
        sig.throwIfAborted();
        if (resultado.codigo !== 0) throw new Error('O comando de preparação falhou. Confira a saída e tente novamente.');
      }
      await git.conferirWorktree(worktree, ficha.id, cwd);
      ficha.base = { ...ficha.base, branch: worktree.branch };
      await atualizarCheckout(ficha);
      sig.throwIfAborted();
      const atual = agenteParaEntrega(rt, agente.id, ficha.id);
      if (atual.conta !== agente.conta || atual.motor !== agente.motor) throw new Error('A conta do agente mudou durante a preparação.');
      preparo.concluido = true;
    } catch (erro) {
      ficha.estado = 'preparoFalhou';
      ficha.motivo = erro instanceof Cancelado ? 'Preparação interrompida.' : resumoSeguro(erro instanceof Error ? erro.message : String(erro), 1000);
      salvar(ficha);
      return;
    }
    await executarTentativa(rt, ficha, agente, sig);
  }

  async function iniciar(rt: ProjetoRuntime, pedido: PedidoEntrega) {
    const agente = agenteParaEntrega(rt, pedido.agenteId);
    const ficha = await criarFicha(rt, `run_${randomUUID()}`, pedido, pasta(rt));
    return operar(rt, ficha, (sig, iniciou) => prepararEExecutar(rt, ficha, agente, sig, iniciou), agente.id);
  }

  function repetirPreparo(rt: ProjetoRuntime, id: string, agenteId: string) {
    const ficha = localizar(rt, id);
    if (ficha.estado !== 'preparoFalhou' || !ficha.preparo) throw new Error('A ficha não está aguardando preparação.');
    const agente = agenteParaEntrega(rt, agenteId);
    ficha.preparo.agenteId = agente.id;
    return operar(rt, ficha, (sig, iniciou) => prepararEExecutar(rt, ficha, agente, sig, iniciou), agente.id);
  }

  async function agendar(rt: ProjetoRuntime, pedido: PedidoEntrega, para: number) {
    if (!Number.isFinite(para) || para <= Date.now()) throw new Error('Escolha uma data e hora futuras.');
    const agente = orquestrador.agentesEntrega(rt).find(item => item.id === pedido.agenteId);
    if (!agente) throw new Error('Selecione um agente de desenvolvimento.');
    const ficha = await criarFicha(rt, `run_${randomUUID()}`, pedido, pasta(rt));
    ficha.estado = 'agendada';
    ficha.agendamento = { para, agenteId: agente.id, agente: agente.nome, motor: agente.motor, conta: agente.conta };
    salvar(ficha);
    return ficha;
  }

  function cancelarAgendamento(rt: ProjetoRuntime, id: string) {
    const ficha = localizar(rt, id);
    if (ficha.estado !== 'agendada') throw new Error('A ficha já saiu do agendamento.');
    ficha.estado = 'cancelada';
    ficha.motivo = '';
    salvar(ficha, 'agendada');
    return ficha;
  }

  function atualizarEspera(rt: ProjetoRuntime, id: string, motivo: string) {
    const ficha = db.lerFichaEntrega(rt.id, id);
    if (ficha?.estado !== 'agendada' || ficha.motivo === motivo) return;
    ficha.motivo = motivo;
    salvar(ficha, 'agendada');
  }

  function agenteAgendado(rt: ProjetoRuntime, agendamento: NonNullable<FichaEntrega['agendamento']>) {
    const agente = agentes(rt).find(item => item.id === agendamento.agenteId);
    if (agente && (agente.conta !== agendamento.conta || agente.motor !== agendamento.motor)) {
      throw new Error('A conta do agente mudou desde o agendamento.');
    }
    if (!agente?.disponivel) throw new Error('Aguardando o agente escolhido ficar disponível.');
    return agente;
  }

  async function iniciarAgendada(rt: ProjetoRuntime, ficha: FichaEntrega) {
    const agendamento = ficha.agendamento;
    if (!agendamento) return;
    if (ativas.has(ficha.id)) return;
    if (!ficha.worktree && (rt.rodando || Object.values(rt.A).some(a => a.ctrl))) {
      atualizarEspera(rt, ficha.id, 'Aguardando a execução ativa no projeto terminar.');
      return;
    }
    try {
      const agente = agenteAgendado(rt, agendamento);
      await executarFicha(rt, ficha, async sig => {
        if (db.lerFichaEntrega(rt.id, ficha.id)?.estado !== 'agendada') return;
        if (ficha.worktree) return prepararEExecutar(rt, ficha, agente, sig);
        const base = await lerCheckout(pasta(rt, ficha), ficha);
        sig.throwIfAborted();
        if (db.lerFichaEntrega(rt.id, ficha.id)?.estado !== 'agendada') return;
        ficha.base = base;
        ficha.checkout = base;
        await executarTentativa(rt, ficha, agente, sig);
      }, agente.id);
    } catch (erro) {
      if (erro instanceof Cancelado) return;
      atualizarEspera(rt, ficha.id, resumoSeguro(erro instanceof Error ? erro.message : 'Não foi possível iniciar a ficha agendada.', 500));
    }
  }

  async function verificarAgendamentos(projetos: ReadonlyMap<string, ProjetoRuntime>, agora = Date.now()) {
    await Promise.all(db.listarFichasAgendadas(agora).map(ficha => {
      const projeto = projetos.get(ficha.projetoId);
      return projeto && iniciarAgendada(projeto, ficha);
    }));
  }

  function retomar(rt: ProjetoRuntime, id: string, agenteId: string) {
    const ficha = localizar(rt, id);
    if (ficha.estado !== 'interrompida') throw new Error('A ficha precisa estar interrompida para retomar.');
    const agente = agenteParaEntrega(rt, agenteId);
    return operar(rt, ficha, async (sig, iniciou) => {
      const atual = await lerCheckout(pasta(rt, ficha), ficha);
      if (atual.assinatura !== ficha.checkout.assinatura) throw new Error('A pasta mudou desde a interrupção. Revise as alterações antes de retomar.');
      sig.throwIfAborted();
      await executarTentativa(rt, ficha, agente, sig, iniciou);
    }, agente.id);
  }

  function verificar(rt: ProjetoRuntime, id: string, approvalId?: string) {
    const ficha = localizar(rt, id);
    if (ficha.estado !== 'revisao' && ficha.estado !== 'aceita') throw new Error('Conclua a implementação antes de verificá-la.');
    if (ativas.has(id) || (!ficha.worktree && (rt.rodando || Object.values(rt.A).some(a => a.ctrl)))) throw new Error('Já existe uma execução ativa. Aguarde sua conclusão.');
    const cwd = pasta(rt, ficha);
    const { nome, args } = conferirComando(ficha.comando);
    const bin = executor.procurarBinarioNoSistema(nome);
    if (!bin) throw new Error(`Comando de verificação indisponível: ${nome}.`);
    if (exigirAprovacao()) {
      if (!approvalId) return { approvalId: aprovacoes.solicitar({ comando: ficha.comando, cwd,
        projetoId: rt.id, sessaoId: ficha.id, origem: 'pos-entrega', motivo: 'Verificação da ficha de entrega' }).approvalId };
      const confirmada = aprovacoes.confirmar(approvalId, { projetoId: rt.id, sessaoId: ficha.id });
      if (!confirmada || !aprovacoes.consumir(approvalId, ficha.comando, cwd, rt.id)) {
        throw new Error('A aprovação da verificação expirou.');
      }
    }
    return operar(rt, ficha, async (sig, iniciou) => {
      await atualizarCheckout(ficha);
      sig.throwIfAborted();
      ficha.estado = 'verificando';
      ficha.aceiteEm = null;
      ficha.verificacao = null;
      salvar(ficha);
      iniciou(ficha);
      const antes = ficha.checkout.assinatura;
      const revisao = ficha.checkout.head;
      const limpa = ficha.checkout.arquivos.length === 0;
      const resultado = await executarComando(cwd, sig, nome, bin, args, 120000);
      let assinaturaValida = false;
      try { await atualizarCheckout(ficha); assinaturaValida = ficha.checkout.assinatura === antes; } catch {}
      ficha.verificacao = { ...resultado, em: Date.now(), assinatura: antes, revisao, limpa, situacao: !assinaturaValida ? 'desatualizada'
        : resultado.codigo === 0 && !sig.aborted ? 'aprovada' : 'falhou' };
      ficha.estado = 'revisao';
      salvar(ficha);
    });
  }

  function desatualizar(ficha: FichaEntrega) {
    if (!ficha.verificacao || ficha.verificacao.situacao === 'desatualizada') return;
    ficha.verificacao.situacao = 'desatualizada';
    ficha.estado = 'revisao';
    ficha.aceiteEm = null;
    salvar(ficha);
  }

  async function abrir(rt: ProjetoRuntime, id: string) {
    const ficha = localizar(rt, id);
    if (!ativas.has(id)) {
      const pendentes = ficha.consultas?.filter(item => item.estado === 'consultando') || [];
      if (pendentes.length) {
        for (const item of pendentes) Object.assign(item, { estado: 'interrompida', fim: Date.now(), resposta: 'O Ayllu fechou durante a consulta.' });
        salvar(ficha);
      }
    }
    if (ficha.estado === 'agendada' || ficha.estado === 'cancelada') return { ficha, diff: '', aviso: '' };
    if (ficha.estado === 'preparando' && !ativas.has(id)) {
      ficha.estado = 'preparoFalhou';
      ficha.motivo = 'O Ayllu fechou durante a preparação. Você pode repetir esta etapa.';
      salvar(ficha, 'preparando');
    }
    if (ficha.estado === 'preparando' || ficha.estado === 'preparoFalhou') return { ficha, diff: '', aviso: '' };
    let diff = '';
    let aviso = '';
    const ocupada = () => ativas.has(id) || (!ficha.worktree && rt.rodando);
    if (!ocupada()) {
      try {
        const atual = await lerCheckout(pasta(rt, ficha), ficha);
        if (ocupada() || localizar(rt, id).atualizadoEm !== ficha.atualizadoEm) return { ficha: localizar(rt, id), diff: '', aviso: '' };
        if (ficha.estado === 'executando' || ficha.estado === 'verificando') {
          const estavaExecutando = ficha.estado === 'executando';
          ficha.estado = estavaExecutando ? 'interrompida' : 'revisao';
          ficha.motivo = 'O Ayllu foi encerrado antes de registrar o fim da execução. Confira as alterações preservadas.';
          const tentativa = ficha.tentativas.at(-1);
          if (tentativa?.resultado === 'executando') Object.assign(tentativa, { fim: Date.now(), resultado: 'interrompida', resumo: ficha.motivo });
          ficha.checkout = atual;
          ficha.arquivos = await git.arquivosAlterados(ficha.cwd, ficha.base, atual);
          if (ocupada() || localizar(rt, id).atualizadoEm !== ficha.atualizadoEm) return { ficha: localizar(rt, id), diff: '', aviso: '' };
          salvar(ficha);
        }
        if (ficha.verificacao?.assinatura !== atual.assinatura) desatualizar(ficha);
        if (atual.assinatura === ficha.checkout.assinatura) {
          diff = resumoSeguro(await git.diff(ficha.cwd, ficha.base, ficha.arquivos), 16000);
        } else aviso = 'Há alterações na pasta desde a última evidência registrada.';
      } catch (erro) {
        aviso = erro instanceof Error ? resumoSeguro(erro.message, 500) : 'Não foi possível consultar o estado da pasta.';
      }
    }
    return { ficha, diff, aviso };
  }

  function aplicarParecer(rt: ProjetoRuntime, id: string, consultaId: string) {
    const ficha = localizar(rt, id);
    if (!['revisao', 'aceita'].includes(ficha.estado)) throw new Error('Aguarde a entrega ficar em revisão.');
    const parecer = ficha.consultas?.find(item => item.id === consultaId && item.estado === 'respondida');
    if (!parecer) throw new Error('Este parecer não tem uma resposta.');
    const agente = agenteParaEntrega(rt, ficha.tentativas.at(-1)?.agenteId || '');
    return operar(rt, ficha, async (sig, iniciou) => {
      await atualizarCheckout(ficha);
      sig.throwIfAborted();
      await executarTentativa(rt, ficha, agente, sig, iniciou, parecer);
    }, agente.id);
  }

  async function pastaDaEntrega(rt: ProjetoRuntime, id: string) {
    const ficha = localizar(rt, id);
    const cwd = pasta(rt, ficha);
    if (ficha.worktree) await git.conferirWorktree(ficha.worktree, ficha.id, cwd);
    return cwd;
  }

  async function aceitar(rt: ProjetoRuntime, id: string) {
    const ficha = localizar(rt, id);
    if (ficha.estado !== 'revisao' || ficha.verificacao?.situacao !== 'aprovada') {
      throw new Error('Execute uma verificação bem-sucedida antes de aceitar a entrega.');
    }
    return executarFicha(rt, ficha, async sig => {
      const checkout = await lerCheckout(pasta(rt, ficha), ficha);
      sig.throwIfAborted();
      if (checkout.assinatura !== ficha.verificacao?.assinatura) {
        desatualizar(ficha);
        throw new Error('O código mudou desde a verificação. Verifique a nova versão antes de aceitar.');
      }
      ficha.estado = 'aceita';
      ficha.aceiteEm = Date.now();
      salvar(ficha);
      return ficha;
    });
  }

  function tituloFicha(ficha: FichaEntrega) {
    return resumoSeguro(ficha.pedido.split(/\r?\n/)[0] || 'Entrega Ayllu', 100).trim() || 'Entrega Ayllu';
  }

  function criarCommit(rt: ProjetoRuntime, id: string) {
    const ficha = localizar(rt, id);
    if (!ficha.worktree || !['revisao', 'aceita'].includes(ficha.estado)) throw new Error('Conclua o trabalho na worktree antes de criar um commit.');
    return executarFicha(rt, ficha, async sig => {
      const cwd = pasta(rt, ficha);
      const checkout = await lerCheckout(cwd, ficha);
      if (!checkout.arquivos.length) throw new Error('A worktree está limpa. Execute a verificação do commit atual.');
      sig.throwIfAborted();
      await git.criarCommit(cwd, tituloFicha(ficha), ficha.preparo?.arquivosLocais);
      await atualizarCheckout(ficha);
      if (ficha.verificacao) ficha.verificacao.situacao = 'desatualizada';
      ficha.estado = 'revisao';
      ficha.aceiteEm = null;
      salvar(ficha);
      return ficha;
    });
  }

  async function conferirRevisaoPr(rt: ProjetoRuntime, ficha: FichaEntrega) {
    const { worktree, verificacao } = ficha;
    if (!worktree || !verificacao || verificacao.situacao !== 'aprovada' || !verificacao.limpa || !['revisao', 'aceita'].includes(ficha.estado)) {
      throw new Error('Crie um commit e verifique a worktree limpa antes de preparar o PR.');
    }
    const cwd = pasta(rt, ficha);
    const atual = await lerCheckout(cwd, ficha);
    if (atual.arquivos.length || atual.head !== verificacao.revisao || atual.assinatura !== verificacao.assinatura) {
      desatualizar(ficha);
      throw new Error('A revisão mudou. Execute a verificação novamente.');
    }
    if (atual.head === worktree.commit || !(await git.arquivosAlterados(cwd, ficha.base, atual)).length) {
      throw new Error('A branch precisa ter alterações em relação ao commit de origem.');
    }
    await git.conferirHistoricoParaPr(cwd, worktree.commit, atual.head, ficha.preparo?.arquivosLocais);
    return { cwd, atual, worktree, verificacao };
  }

  function prepararPr(rt: ProjetoRuntime, id: string) {
    const ficha = localizar(rt, id);
    return executarFicha(rt, ficha, async sig => {
      const { cwd, atual, worktree, verificacao } = await conferirRevisaoPr(rt, ficha);
      const destino = await github.destino(cwd, worktree.origem, worktree.branch, sig);
      const titulo = tituloFicha(ficha);
      const corpo = ['## Pedido', resumoSeguro(ficha.pedido, 4000), '', '## Critérios de aceite',
        ...ficha.criterios.map(criterio => `- ${resumoSeguro(criterio, 320)}`), '', '## Verificação local no Ayllu',
        `- Revisão: \`${atual.head}\``, `- Comando: ${resumoSeguro(ficha.comando, 500)}`,
        `- Código de saída: ${verificacao.codigo}`, `- Executada em: ${new Date(verificacao.em).toISOString()}`].join('\n');
      const agora = Date.now();
      for (const [chave, previa] of previasPr) if (previa.expira <= agora) previasPr.delete(chave);
      const previa = { id: randomUUID(), expira: agora + 10 * 60_000, revisao: atual.head, assinatura: atual.assinatura, destino, titulo, corpo };
      previasPr.set(ficha.id, previa);
      return { id: previa.id, repositorio: destino.repositorio, base: destino.base, branch: destino.branch,
        revisao: atual.head, titulo, corpo, arquivos: ficha.arquivos };
    });
  }

  function publicarPr(rt: ProjetoRuntime, id: string, previaId: string) {
    const ficha = localizar(rt, id);
    const previa = previasPr.get(id);
    if (!previa || previa.id !== previaId || previa.expira <= Date.now()) throw new Error('Abra a prévia do PR novamente.');
    return executarFicha(rt, ficha, async sig => {
      const { cwd, atual, worktree } = await conferirRevisaoPr(rt, ficha);
      const destino = await github.destino(cwd, worktree.origem, worktree.branch, sig);
      if (atual.assinatura !== previa.assinatura || atual.head !== previa.revisao || destino.remoto !== previa.destino.remoto) {
        throw new Error('A revisão ou o destino mudou. Confira uma nova prévia.');
      }
      ficha.pr = await github.publicar(cwd, destino, atual.head, previa.titulo, previa.corpo, sig);
      salvar(ficha);
      previasPr.delete(id);
      return ficha;
    });
  }

  function consultarPr(rt: ProjetoRuntime, id: string) {
    const ficha = localizar(rt, id);
    const pr = ficha.pr;
    if (!pr) throw new Error('Ainda não há um PR vinculado a esta ficha.');
    return executarFicha(rt, ficha, async sig => {
      ficha.pr = await github.consultar(await pastaDaEntrega(rt, id), pr, sig);
      salvar(ficha);
      return ficha;
    });
  }

  function cancelar(rt: ProjetoRuntime, id: string) {
    const atual = ativas.get(id);
    if (!atual || atual.projetoId !== rt.id) throw new Error('Esta ficha não tem execução ativa.');
    atual.ctrl.abort(new Cancelado());
  }

  function encerrar() {
    encerrando = true;
    for (const { ctrl } of ativas.values()) ctrl.abort(new Cancelado());
    return Promise.allSettled(operacoes);
  }

  return { iniciar, agendar, cancelarAgendamento, verificarAgendamentos, repetirPreparo, retomar, verificar, abrir, aceitar,
    cancelar, pastaDaEntrega, criarCommit, prepararPr, publicarPr, consultarPr, pedirParecer, aplicarParecer, especialistas, encerrar,
    listar: (rt: ProjetoRuntime) => db.listarFichasEntrega(rt.id), agentes };
}
