import { z } from 'zod';
import { sanitizarTexto } from '../logging/logger.js';
import { validarCwdProjetoSeguro } from '../security/pathGuard.js';
import type { criarRuntimeServidor } from '../server/runtime.js';
import { agentesPrune } from '../services/prune.js';
import type { EventoWs } from './connections.js';

const pedidoSchema = z.discriminatedUnion('acao', [
  z.object({ acao: z.literal('status') }),
  z.object({ acao: z.literal('verificar') }),
  z.object({ acao: z.literal('ativar'), ativo: z.boolean() }),
  z.object({ acao: z.literal('hooks'), operacao: z.enum(['status', 'aplicar', 'remover']),
    projetoId: z.string().min(1).max(512), agente: z.enum(agentesPrune) })
]);

export function criarHandlerPrune(runtime: ReturnType<typeof criarRuntimeServidor>) {
  return async (d: Record<string, unknown>, responder: (evento: EventoWs) => void) => {
    const { requestId } = d;
    if (typeof requestId !== 'string' || !requestId.length || requestId.length > 100) return;
    const resposta = { t: 'pruneResultado', requestId };
    const entrada = pedidoSchema.safeParse(d);
    if (!entrada.success) {
      responder({ ...resposta, ok: false, erro: 'Solicitação PRUNE inválida.' });
      return;
    }
    const dados = entrada.data;
    const { prune } = runtime;
    try {
      let hooks;
      let metricas = null;
      let erroMetricas = false;
      if (dados.acao === 'verificar') await prune.verificar(true);
      else if (dados.acao === 'ativar') await runtime.definirPrune(dados.ativo);
      else await prune.verificar();
      if (dados.acao === 'hooks') {
        const projeto = runtime.projetos.PROJETOS.get(dados.projetoId);
        if (!projeto?.pastaValida) throw new Error('Pasta do projeto indisponível.');
        const validacao = validarCwdProjetoSeguro(projeto.WD, runtime.dataDir);
        if (!validacao.ok || !validacao.cwd) throw new Error('Pasta do projeto indisponível.');
        hooks = await prune.hooks(dados.operacao, validacao.cwd, dados.agente);
      } else {
        try { metricas = await prune.stats(); } catch { erroMetricas = true; }
      }
      responder({ ...resposta, ok: true, estado: prune.estado(), hooks, metricas, erroMetricas });
    } catch (erro) {
      responder({ ...resposta, ok: false, estado: prune.estado(),
        erro: sanitizarTexto(erro instanceof Error ? erro.message : 'Falha ao executar PRUNE.') });
    }
  };
}
