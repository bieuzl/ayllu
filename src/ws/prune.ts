import { z } from 'zod';
import { sanitizarTexto } from '../logging/logger.js';
import { validarCwdProjetoSeguro } from '../security/pathGuard.js';
import type { criarRuntimeServidor } from '../server/runtime.js';
import { agentesPrune } from '../services/prune.js';
import type { EventoWs } from './connections.js';

const pedidoSchema = z.discriminatedUnion('acao', [
  z.object({ acao: z.literal('status') }),
  z.object({ acao: z.literal('testarCompactacao') }),
  z.object({ acao: z.literal('economiaAgente'), projetoId: z.string().min(1).max(512), agenteId: z.string().min(1).max(512) }),
  z.object({ acao: z.literal('verificar') }),
  z.object({ acao: z.literal('nivel'), nivel: z.enum(['economico', 'forte', 'maximo']) }),
  z.object({ acao: z.literal('proxy'), ativo: z.boolean() }),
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
      else if (dados.acao === 'ativar') await runtime.definirPrune({ pruneAtivo: dados.ativo });
      else if (dados.acao === 'nivel') await runtime.definirPrune({ pruneNivel: dados.nivel });
      else if (dados.acao === 'proxy') await runtime.definirPrune({ pruneProxy: dados.ativo });
      else await prune.verificar();
      if (dados.acao === 'testarCompactacao') {
        const amostra = await prune.testarCompactacao();
        responder({ ...resposta, ok: true, estado: prune.estado(), amostra });
        return;
      }
      if (dados.acao === 'hooks') {
        const todos = dados.projetoId === '*';
        const projetos = todos ? [...runtime.projetos.PROJETOS.values()] : [runtime.projetos.PROJETOS.get(dados.projetoId)];
        const pastas = new Set<string>();
        hooks = { instalados: 0, preservados: 0, falhas: 0 };
        for (const projeto of projetos) {
          const validacao = projeto?.pastaValida && validarCwdProjetoSeguro(projeto.WD, runtime.dataDir);
          if (!validacao || !validacao.ok || !validacao.cwd) {
            if (!todos) throw new Error('Pasta do projeto indisponível.');
            hooks.falhas++;
            continue;
          }
          if (pastas.has(validacao.cwd)) continue;
          pastas.add(validacao.cwd);
          try {
            const resultado = await prune.hooks(dados.operacao, validacao.cwd, dados.agente);
            hooks.instalados += resultado.instalados;
            hooks.preservados += resultado.preservados;
          } catch (erro) {
            if (!todos) throw erro;
            hooks.falhas++;
          }
        }
      } else {
        const agente = dados.acao === 'economiaAgente' ? dados : undefined;
        if (agente) {
          const projeto = runtime.projetos.PROJETOS.get(agente.projetoId);
          if (!projeto || !Object.hasOwn(projeto.A, agente.agenteId)) throw new Error('Agente indisponível.');
        }
        try { metricas = await prune.stats(agente); } catch { erroMetricas = true; }
      }
      responder({ ...resposta, ok: true, estado: prune.estado(), hooks, metricas, erroMetricas });
    } catch (erro) {
      responder({ ...resposta, ok: false, estado: prune.estado(),
        erro: sanitizarTexto(erro instanceof Error ? erro.message : 'Falha ao executar PRUNE.') });
    }
  };
}
