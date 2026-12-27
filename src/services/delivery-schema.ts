import { z } from 'zod';
import { checkoutEntregaSchema } from './delivery-worktree.js';

const id = z.string().min(1).max(256);
export const horarioEntregaSchema = z.number().int().positive().max(8.64e15);
export const perguntaEntregaSchema = z.object({ agenteId: id, pergunta: z.string().trim().min(1).max(1600) }).strict();
export const pedidoEntregaSchema = z.object({
  pedido: z.string().trim().min(1).max(4000),
  criterios: z.array(z.string().trim().min(1).max(320)).min(1).max(12),
  comando: z.string().trim().min(1).max(500),
  agenteId: id,
  colaboracao: z.boolean().optional(),
  preparo: z.object({ comando: z.string().trim().max(500), arquivosLocais: z.array(z.string().trim().min(1).max(300)).max(12) }).optional()
});

export const fichaEntregaSchema = pedidoEntregaSchema.omit({ agenteId: true, preparo: true }).extend({
  id, projetoId: id, cwd: z.string(), criadoEm: z.number(), atualizadoEm: z.number(),
  estado: z.enum(['agendada', 'cancelada', 'preparando', 'preparoFalhou', 'executando', 'interrompida', 'revisao', 'verificando', 'aceita']),
  agendamento: z.object({ para: horarioEntregaSchema, agenteId: id, agente: z.string(), conta: z.string(), motor: z.string() }).optional(),
  motivo: z.string(),
  renovaEm: horarioEntregaSchema.nullish(),
  base: checkoutEntregaSchema,
  checkout: checkoutEntregaSchema,
  worktree: z.object({ projeto: z.string(), branch: z.string(), origem: z.string(), commit: z.string().regex(/^[a-f0-9]{40,64}$/) }).optional(),
  preparo: z.object({ agenteId: id, comando: z.string(), arquivosLocais: z.array(z.string()), saida: z.string(), concluido: z.boolean() }).optional(),
  pr: z.object({ repositorio: z.string(), numero: z.number().int().positive(), url: z.url(), revisao: z.string(),
    ci: z.enum(['semChecks', 'pendente', 'passou', 'falhou', 'desatualizado']), consultadoEm: z.number().optional() }).optional(),
  arquivos: z.array(z.string()),
  consultas: z.array(z.object({
    id, remetente: z.string(), agenteId: id, agente: z.string(), motor: z.string(), pergunta: z.string(),
    inicio: z.number(), fim: z.number().nullable(), revisao: z.string().optional(), assinatura: z.string().optional(),
    estado: z.enum(['consultando', 'respondida', 'interrompida']), resposta: z.string()
  })).optional(),
  tentativas: z.array(z.object({
    agenteId: id, agente: z.string(), motor: z.string(), conta: z.string(), inicio: z.number(), fim: z.number().nullable(),
    resultado: z.enum(['executando', 'concluida', 'interrompida']), resumo: z.string(), ultimaAcao: z.string().optional()
  })),
  verificacao: z.object({
    em: z.number(), codigo: z.number().int().nullable(), saida: z.string(),
    assinatura: z.string(), situacao: z.enum(['aprovada', 'falhou', 'desatualizada']), revisao: z.string().optional(), limpa: z.boolean().optional()
  }).nullable(),
  aceiteEm: z.number().nullable()
});

export type FichaEntrega = z.infer<typeof fichaEntregaSchema>;
export type PedidoEntrega = z.infer<typeof pedidoEntregaSchema>;
