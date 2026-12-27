import { z } from 'zod';
import type { criarExecutorCli } from './cli-runner.js';
import { criarMonitorCota, type CotaProvedor } from './provider-usage.js';

const bucket = z.object({
  id: z.string().min(1).max(100),
  name: z.string().max(120),
  window: z.string().max(40),
  remaining_fraction: z.number().min(0).max(1).optional(),
  remaining_amount: z.number().nonnegative().optional(),
  reset_time: z.string().optional(),
  disabled: z.boolean().optional()
});
const resposta = z.object({
  status: z.literal('SUCCESS'),
  command: z.object({ name: z.literal('usage'), data: z.object({
    groups: z.array(z.object({ name: z.string().max(120), buckets: z.array(bucket).max(30) })).max(30)
  }) })
});

export function lerCotaAntigravity(texto: string): CotaProvedor[] {
  try {
    const dados = resposta.parse(JSON.parse(texto));
    return dados.command.data.groups.flatMap(grupo => grupo.buckets
      .filter(c => !c.disabled && (c.remaining_fraction != null || c.remaining_amount != null))
      .map(c => ({
        id: c.id, grupo: grupo.name, janela: c.window, nome: c.name,
        fracao: c.remaining_fraction ?? null, restantes: c.remaining_amount ?? null,
        renovaEm: Date.parse(c.reset_time || '') || null
      })));
  } catch {
    return [];
  }
}

export function bloqueioCotaAntigravity(cotas: CotaProvedor[], modelo: string, agora = Date.now()) {
  const nome = modelo.trim().toLowerCase();
  const prefixo = /^(gemini|orchestrator)\b/.test(nome) ? 'gemini-'
    : /^(claude|gpt|openai)\b/.test(nome) ? '3p-' : '';
  const grupos = new Set(cotas.map(c => c.grupo));
  if (!prefixo && grupos.size !== 1) return null;
  const bloqueios = cotas.filter(c => (!prefixo || c.id.startsWith(prefixo))
    && (c.fracao === 0 || c.restantes === 0) && c.renovaEm && c.renovaEm > agora);
  return bloqueios.reduce<CotaProvedor | null>((maisLongo, atual) =>
    (maisLongo?.renovaEm ?? 0) >= atual.renovaEm! ? maisLongo : atual, null);
}

export function criarMonitorCotaAntigravity(
  executor: Pick<ReturnType<typeof criarExecutorCli>, 'procurarBinarioComAliases' | 'execFileSeguro'>,
  cwd: string,
  conectado: () => boolean,
  publicar: () => void
) {
  const monitor = criarMonitorCota(async () => {
    const { caminho } = executor.procurarBinarioComAliases('agy', ['agy']);
    if (!caminho) return [];
    const saida = await new Promise<string>(resolve => {
      executor.execFileSeguro(caminho, ['usage', '--json'], { cwd, timeout: 12000, maxBuffer: 128 * 1024 },
        (erro, saida) => resolve(erro ? '' : saida));
    });
    return lerCotaAntigravity(saida);
  }, conectado, publicar, 5000);
  return {
    ...monitor,
    bloqueio: (modelo: string) => bloqueioCotaAntigravity(monitor.snapshot()?.cotas || [], modelo)
  };
}
