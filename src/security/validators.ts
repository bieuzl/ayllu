import { z } from 'zod';
import { configPersistidaSchema, projetoPersistidoSchema, registroConfigSchema } from '../config/persistence-schema.js';

const configBackupObjSchema = configPersistidaSchema.extend({
  porta: z.number().int().min(1024).max(65535).optional(),
  checkpointGit: z.boolean().optional(),
  prefixoCommit: z.string().max(120).optional(),
  permitirEscritaApi: z.boolean().optional(),
  contas: z.array(registroConfigSchema).max(50).optional(),
  projetos: z.array(projetoPersistidoSchema).optional(),
  skills: z.array(registroConfigSchema).max(100).optional(),
  mcps: z.array(registroConfigSchema).max(100).optional()
});

const backupEnvelopeSchema = z.object({
  versao: z.string().max(40).optional(),
  exportedAt: z.string().max(64).optional(),
  ok: z.boolean().optional(),
  segredosMascarados: z.boolean().optional(),
  config: configBackupObjSchema
}).strict();

export const backupImportBodySchema = z.union([
  backupEnvelopeSchema,
  configBackupObjSchema.extend({ config: z.never().optional() })
]);

export const salvarContasIaPayloadSchema = z.object({
  contas: z.array(z.record(z.string(), z.unknown())).max(50),
  agentePadrao: z.string().max(80).optional()
});

export function formatarErroZod(err: z.ZodError): string {
  const primeiro = err.issues[0];
  if (!primeiro) return 'Payload invalido.';
  const caminho = primeiro.path.length ? `${primeiro.path.join('.')}: ` : '';
  return `${caminho}${primeiro.message}`;
}
