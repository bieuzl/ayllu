import { z } from 'zod';
import { sanitizarTexto } from '../logging/logger.js';
import { formatarErroZod } from '../security/validators.js';
import type { criarRuntimeServidor } from '../server/runtime.js';
import { assinaturaRevisaoSchema, comentarioEntregaSchema, horarioEntregaSchema, pedidoEntregaSchema, perguntaEntregaSchema } from '../services/delivery-schema.js';
import type { EventoWs } from './connections.js';

const id = z.string().min(1).max(256);
const pedidoSchema = z.discriminatedUnion('acao', [
  z.object({ acao: z.literal('listar') }),
  z.object({ acao: z.literal('disponibilidade') }),
  z.object({ acao: z.literal('abrir'), id }),
  z.object({ acao: z.literal('iniciar'), pedido: pedidoEntregaSchema }),
  z.object({ acao: z.literal('agendar'), pedido: pedidoEntregaSchema, para: horarioEntregaSchema }),
  z.object({ acao: z.literal('cancelarAgendamento'), id }),
  z.object({ acao: z.literal('repetirPreparo'), id, agenteId: id }),
  z.object({ acao: z.literal('retomar'), id, agenteId: id }),
  z.object({ acao: z.literal('confirmarRecuperacao'), id, anterior: assinaturaRevisaoSchema, assinatura: assinaturaRevisaoSchema }),
  z.object({ acao: z.literal('verificar'), id, approvalId: id.optional() }),
  z.object({ acao: z.literal('aceitar'), id }),
  z.object({ acao: z.literal('abrirPasta'), id }),
  z.object({ acao: z.literal('criarCommit'), id, assinatura: assinaturaRevisaoSchema }),
  z.object({ acao: z.literal('prepararPr'), id }),
  z.object({ acao: z.literal('publicarPr'), id, previaId: id }),
  z.object({ acao: z.literal('consultarPr'), id }),
  z.object({ acao: z.literal('pedirParecer'), id, consulta: perguntaEntregaSchema }),
  z.object({ acao: z.literal('aplicarParecer'), id, consultaId: id }),
  z.object({ acao: z.literal('compararPrs'), id, assinatura: assinaturaRevisaoSchema, repositorio: id }),
  z.object({ acao: z.literal('comentar'), id, assinatura: assinaturaRevisaoSchema, comentario: comentarioEntregaSchema }),
  z.object({ acao: z.literal('ajustar'), id, assinatura: assinaturaRevisaoSchema, comentarioId: id }),
  z.object({ acao: z.literal('cancelar'), id })
]);

export function criarHandlerEntregas(runtime: ReturnType<typeof criarRuntimeServidor>) {
  const { entregas, projetos } = runtime;
  return async (d: Record<string, unknown>, responder: (evento: EventoWs) => void) => {
    if (typeof d.requestId !== 'string' || !d.requestId || d.requestId.length > 120) return;
    const resposta = { t: 'fichaEntregaResultado', requestId: d.requestId, projetoId: d.projetoId, acao: d.acao };
    const rt = typeof d.projetoId === 'string' ? projetos.PROJETOS.get(d.projetoId) : undefined;
    if (!rt) return responder({ ...resposta, ok: false, erro: 'Projeto não encontrado.' });
    const entrada = pedidoSchema.safeParse(d);
    if (!entrada.success) return responder({ ...resposta, ok: false, erro: formatarErroZod(entrada.error) });
    const concluir = (dados: Record<string, unknown> = {}) => responder({ ...resposta, ok: true, ...dados });
    const dados = entrada.data;
    // Inclui a preparação assíncrona anterior à reserva da ficha.
    rt.operacoesPendentes = (rt.operacoesPendentes ?? 0) + 1;
    try {
      switch (dados.acao) {
        case 'disponibilidade':
          return concluir({ agentes: entregas.agentes(rt).map(({id,disponivel})=>({id,disponivel})) });
        case 'listar': return concluir({ fichas: entregas.listar(rt), agentes: entregas.agentes(rt), especialistas: entregas.especialistas(rt), aprovacao: entregas.exigirAprovacao() });
        case 'abrir': return concluir({ ...(await entregas.abrir(rt, dados.id)), agentes: entregas.agentes(rt), especialistas: entregas.especialistas(rt) });
        case 'iniciar': return concluir({ ficha: await entregas.iniciar(rt, dados.pedido) });
        case 'agendar': return concluir({ ficha: await entregas.agendar(rt, dados.pedido, dados.para) });
        case 'cancelarAgendamento': return concluir({ ficha: entregas.cancelarAgendamento(rt, dados.id) });
        case 'repetirPreparo': return concluir({ ficha: await entregas.repetirPreparo(rt, dados.id, dados.agenteId) });
        case 'retomar': return concluir({ ficha: await entregas.retomar(rt, dados.id, dados.agenteId) });
        case 'confirmarRecuperacao': return concluir({ ficha: await entregas.confirmarRecuperacao(rt, dados.id, dados.anterior, dados.assinatura) });
        case 'verificar': {
          const resultado = await entregas.verificar(rt, dados.id, dados.approvalId);
          return concluir('approvalId' in resultado ? resultado : { ficha: resultado });
        }
        case 'aceitar': return concluir({ ficha: await entregas.aceitar(rt, dados.id) });
        case 'abrirPasta': await runtime.cli.abrirPastaNoApp(await entregas.pastaDaEntrega(rt, dados.id), 'finder'); return concluir();
        case 'criarCommit': return concluir({ ficha: await entregas.criarCommit(rt, dados.id, dados.assinatura) });
        case 'prepararPr': return concluir({ previaPr: await entregas.prepararPr(rt, dados.id) });
        case 'publicarPr': return concluir({ ficha: await entregas.publicarPr(rt, dados.id, dados.previaId) });
        case 'consultarPr': return concluir({ ficha: await entregas.consultarPr(rt, dados.id) });
        case 'pedirParecer': return concluir({ ficha: await entregas.pedirParecer(rt, dados.id, dados.consulta.agenteId, dados.consulta.pergunta) });
        case 'aplicarParecer': return concluir({ ficha: await entregas.aplicarParecer(rt, dados.id, dados.consultaId) });
        case 'compararPrs': return concluir({ comparacaoPrs: await entregas.compararPrs(rt, dados.id, dados.assinatura, dados.repositorio) });
        case 'comentar': return concluir({ ficha: await entregas.comentar(rt, dados.id, dados.assinatura, dados.comentario) });
        case 'ajustar': return concluir({ ficha: await entregas.ajustar(rt, dados.id, dados.assinatura, dados.comentarioId) });
        case 'cancelar': entregas.cancelar(rt, dados.id); return concluir();
      }
    } catch (erro) {
      responder({ ...resposta, ok: false, erro: sanitizarTexto(erro instanceof Error ? erro.message : 'Falha ao processar a ficha.') });
    } finally {
      rt.operacoesPendentes--;
    }
  };
}
