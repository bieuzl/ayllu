import { z } from 'zod';
import { sanitizarTexto } from '../logging/logger.js';
import { formatarErroZod } from '../security/validators.js';
import type { criarRuntimeServidor } from '../server/runtime.js';
import { horarioEntregaSchema, pedidoEntregaSchema, perguntaEntregaSchema } from '../services/delivery-schema.js';
import type { EventoWs } from './connections.js';

const id = z.string().min(1).max(256);
const pedidoSchema = z.discriminatedUnion('acao', [
  z.object({ acao: z.literal('listar') }),
  z.object({ acao: z.literal('abrir'), id }),
  z.object({ acao: z.literal('iniciar'), pedido: pedidoEntregaSchema }),
  z.object({ acao: z.literal('agendar'), pedido: pedidoEntregaSchema, para: horarioEntregaSchema }),
  z.object({ acao: z.literal('cancelarAgendamento'), id }),
  z.object({ acao: z.literal('repetirPreparo'), id, agenteId: id }),
  z.object({ acao: z.literal('retomar'), id, agenteId: id }),
  z.object({ acao: z.literal('verificar'), id, approvalId: id.optional() }),
  z.object({ acao: z.literal('aceitar'), id }),
  z.object({ acao: z.literal('abrirPasta'), id }),
  z.object({ acao: z.literal('criarCommit'), id }),
  z.object({ acao: z.literal('prepararPr'), id }),
  z.object({ acao: z.literal('publicarPr'), id, previaId: id }),
  z.object({ acao: z.literal('consultarPr'), id }),
  z.object({ acao: z.literal('pedirParecer'), id, consulta: perguntaEntregaSchema }),
  z.object({ acao: z.literal('aplicarParecer'), id, consultaId: id }),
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
    try {
      switch (dados.acao) {
        case 'listar': return concluir({ fichas: entregas.listar(rt), agentes: entregas.agentes(rt) });
        case 'abrir': return concluir({ ...(await entregas.abrir(rt, dados.id)), agentes: entregas.agentes(rt), especialistas: entregas.especialistas(rt) });
        case 'iniciar': return concluir({ ficha: await entregas.iniciar(rt, dados.pedido) });
        case 'agendar': return concluir({ ficha: await entregas.agendar(rt, dados.pedido, dados.para) });
        case 'cancelarAgendamento': return concluir({ ficha: entregas.cancelarAgendamento(rt, dados.id) });
        case 'repetirPreparo': return concluir({ ficha: await entregas.repetirPreparo(rt, dados.id, dados.agenteId) });
        case 'retomar': return concluir({ ficha: await entregas.retomar(rt, dados.id, dados.agenteId) });
        case 'verificar': {
          const resultado = await entregas.verificar(rt, dados.id, dados.approvalId);
          return concluir('approvalId' in resultado ? resultado : { ficha: resultado });
        }
        case 'aceitar': return concluir({ ficha: await entregas.aceitar(rt, dados.id) });
        case 'abrirPasta': await runtime.cli.abrirPastaNoApp(await entregas.pastaDaEntrega(rt, dados.id), 'finder'); return concluir();
        case 'criarCommit': return concluir({ ficha: await entregas.criarCommit(rt, dados.id) });
        case 'prepararPr': return concluir({ previaPr: await entregas.prepararPr(rt, dados.id) });
        case 'publicarPr': return concluir({ ficha: await entregas.publicarPr(rt, dados.id, dados.previaId) });
        case 'consultarPr': return concluir({ ficha: await entregas.consultarPr(rt, dados.id) });
        case 'pedirParecer': return concluir({ ficha: await entregas.pedirParecer(rt, dados.id, dados.consulta.agenteId, dados.consulta.pergunta) });
        case 'aplicarParecer': return concluir({ ficha: await entregas.aplicarParecer(rt, dados.id, dados.consultaId) });
        case 'cancelar': entregas.cancelar(rt, dados.id); return concluir();
      }
    } catch (erro) {
      responder({ ...resposta, ok: false, erro: sanitizarTexto(erro instanceof Error ? erro.message : 'Falha ao processar a ficha.') });
    }
  };
}
