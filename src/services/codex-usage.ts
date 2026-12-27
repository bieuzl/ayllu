import { z } from 'zod';
import { consultarCotaPorCli, type CotaProvedor, type ExecutorConsultaCota } from './provider-usage.js';

const janela = z.object({
  usedPercent: z.number().nonnegative(),
  windowDurationMins: z.number().positive().nullish(),
  resetsAt: z.number().int().positive().nullish()
});
const limite = z.object({
  limitId: z.string().max(120).nullish(),
  limitName: z.string().max(120).nullish(),
  primary: janela.nullish(),
  secondary: janela.nullish()
});

export function lerCotasCodex(dados: unknown): CotaProvedor[] {
  const resultado = z.object({ rateLimits: limite.nullish(), rateLimitsByLimitId: z.record(z.string(), limite).nullish() }).safeParse(dados);
  if (!resultado.success) return [];
  const { rateLimits, rateLimitsByLimitId } = resultado.data;
  const entradas = Object.entries(rateLimitsByLimitId || {});
  if (!entradas.length && rateLimits) entradas.push(['codex', rateLimits]);
  return entradas.slice(0, 30).flatMap(([chave, cota]) => {
    const id = cota.limitId || chave;
    const grupo = cota.limitName || (id === 'codex' ? '' : id);
    return (['primary', 'secondary'] as const).flatMap(tipo => {
      const j = cota[tipo];
      if (!j) return [];
      const minutos = j.windowDurationMins;
      return [{
        id: `${id}-${tipo}`, grupo,
        janela: minutos === 300 ? '5h' : minutos === 10080 ? 'weekly' : '',
        nome: minutos ? `${minutos.toLocaleString('pt-BR')} min` : tipo === 'primary' ? 'Limite principal' : 'Limite secundário',
        fracao: Math.max(0, (100 - j.usedPercent) / 100), restantes: null,
        renovaEm: j.resetsAt ? j.resetsAt * 1000 : null
      }];
    });
  });
}

export function consultarCotasCodex(executor: ExecutorConsultaCota, bin: string, cwd: string, env?: NodeJS.ProcessEnv) {
  return consultarCotaPorCli(executor, bin, ['app-server', '--listen', 'stdio://'], cwd, (linha, processo) => {
    let msg;
    try { msg = JSON.parse(linha); } catch { return; }
    if (msg?.id === 2) return lerCotasCodex(msg.result);
    if (msg?.id !== 1) return;
    if (msg.error) return [];
    processo.stdin.write('{"method":"initialized"}\n{"id":2,"method":"account/rateLimits/read"}\n');
  }, processo => processo.stdin.write('{"id":1,"method":"initialize","params":{"clientInfo":{"name":"ayllu","version":"1"}}}\n'), env);
}
