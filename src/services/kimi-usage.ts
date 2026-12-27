import { stripVTControlCharacters } from 'node:util';
import { z } from 'zod';
import { consultarCotaPorCli, type CotaProvedor, type ExecutorConsultaCota } from './provider-usage.js';

const janela = z.object({ usedRatio: z.number().nonnegative(), resetAt: z.string().optional() });
const resposta = z.object({ data: z.object({ kind: z.literal('ok'), quota: z.object({ usages: z.object({
  limit5h: janela.optional(), limit7d: janela.optional(), monthCode: janela.optional(), monthTotal: janela.optional()
}) }) }) });
const janelas = [
  { id: 'limit5h', janela: '5h', nome: '5 horas' },
  { id: 'limit7d', janela: 'weekly', nome: 'Semanal' },
  { id: 'monthCode', janela: 'monthly', nome: 'Mensal · Kimi Code' },
  { id: 'monthTotal', janela: 'monthly', nome: 'Mensal · Conta' }
] as const;

export function lerCotasKimi(dados: unknown): CotaProvedor[] {
  const resultado = resposta.safeParse(dados);
  if (!resultado.success) return [];
  return janelas.flatMap(({ id, janela, nome }) => {
    const limite = resultado.data.data.quota.usages[id];
    return limite ? [{ id, grupo: '', janela, nome, fracao: Math.max(0, 1 - limite.usedRatio),
      restantes: null, renovaEm: Date.parse(limite.resetAt || '') || null }] : [];
  });
}

export function consultarCotasKimi(executor: ExecutorConsultaCota, bin: string, cwd: string, env?: NodeJS.ProcessEnv) {
  let iniciouConsulta = false;
  return consultarCotaPorCli(executor, bin, ['web', '--no-open', '--host', '127.0.0.1', '--port', '0'], cwd, linha => {
    const endereco = stripVTControlCharacters(linha).match(/^\s*Local:\s+http:\/\/127\.0\.0\.1:(\d{1,5})\/#token=([\w-]{16,256})\s*$/);
    if (!endereco || iniciouConsulta) return;
    iniciouConsulta = true;
    // Usa somente o servidor que a CLI abriu em loopback e o token local anunciado por ele.
    return fetch(`http://127.0.0.1:${endereco[1]}/api/v1/oauth/usage`, {
      headers: { Authorization: `Bearer ${endereco[2]}` }, redirect: 'error', signal: AbortSignal.timeout(8000)
    }).then(async r => r.ok ? lerCotasKimi(await r.json()) : []);
  }, undefined, env);
}
