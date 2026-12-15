import { z } from 'zod';
import type { NotificadorAtualizacoes } from '../services/update-notifier.js';
import { lerJsonBody, responderJson, type RotasApi } from './http.js';

const versionSchema = z.string().min(1).max(256);
const preferenciasSchema = z.object({ autoCheckUpdates: z.boolean() });
const ignorarSchema = z.object({ version: versionSchema });
export const linkAtualizacaoSchema = z.object({ target: z.enum(['download', 'notes']), version: versionSchema });

function comPayload<T>(schema: z.ZodType<T>, executar: (dados: T) => { status: number; payload: unknown }): RotasApi[string] {
  return async (q, r) => {
    const dados = schema.safeParse(await lerJsonBody(q, 4096).catch(() => null));
    if (!dados.success) return responderJson(r, 400, { ok: false, code: 'invalidRequest' });
    const { status, payload } = executar(dados.data);
    responderJson(r, status, payload);
  };
}

const indisponivel = { status: 409, payload: { ok: false, code: 'updateChanged' } };

export function criarRotasAtualizacoes(notificador: NotificadorAtualizacoes): RotasApi {
  return {
    'GET /api/updates/status': (_q, r) => responderJson(r, 200, notificador.obterStatus()),
    'GET /api/updates/check': async (_q, r) => {
      const { status, payload } = await notificador.verificar();
      responderJson(r, status, payload);
    },
    'POST /api/updates/check': async (_q, r) => {
      const { payload } = await notificador.verificar();
      responderJson(r, 200, {
        ...notificador.obterStatus(),
        error: 'code' in payload ? payload.code : null
      });
    },
    'PATCH /api/updates/preferences': comPayload(preferenciasSchema, ({ autoCheckUpdates }) => ({
      status: 200, payload: notificador.configurar(autoCheckUpdates)
    })),
    'POST /api/updates/dismiss': comPayload(ignorarSchema, ({ version }) => {
      const estado = notificador.ignorar(version);
      return estado ? { status: 200, payload: estado } : indisponivel;
    }),
    'POST /api/updates/link': comPayload(linkAtualizacaoSchema, ({ target, version }) => {
      const url = notificador.obterLink(target, version);
      return url ? { status: 200, payload: { url } } : indisponivel;
    })
  };
}
