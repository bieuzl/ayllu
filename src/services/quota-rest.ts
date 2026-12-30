import type { ContaRuntime } from './project-runtime.js';
import type { CotaProvedor } from './provider-usage.js';

export function perfilDaConta(c: ContaRuntime) {
  if (c.adapter !== 'cli') return '';
  const bin = (c.comando || '').split(/[\\/]/).at(-1)?.replace(/\.(?:exe|cmd|bat)$/i, '') || '';
  return c.cliId || bin;
}

// Cada janela limita seu próprio grupo de modelos. No mesmo grupo todas
// precisam estar livres, e entre grupos alternativos basta um disponível.
function bloqueioGrupo(cotas: CotaProvedor[], agora: number) {
  let ultima: CotaProvedor | null = null;
  for (const c of cotas) {
    if (c.fracao !== 0 && c.restantes !== 0) continue;
    if (c.renovaEm == null) return c;
    if (c.renovaEm > agora && c.renovaEm > (ultima?.renovaEm ?? 0)) ultima = c;
  }
  return ultima;
}

export function bloqueioCotaProvedor(cli: string, cotas: CotaProvedor[], modelo: string, agora = Date.now()) {
  const nome = modelo.trim().toLowerCase();
  if (cli === 'codex') {
    const id = (c: CotaProvedor) => c.id.replace(/-(primary|secondary)$/, '').toLowerCase();
    // Limites extras (p.ex. Spark) não devem bloquear o Codex padrão.
    const grupo = cotas.find(c => id(c) !== 'codex' && [id(c), c.grupo.toLowerCase()].some(
      valor => valor && (valor === nome || nome.endsWith('-' + valor))
    ));
    const alvo = grupo ? id(grupo) : 'codex';
    const janelas = cotas.filter(c => id(c) === alvo);
    if (janelas.length) return bloqueioGrupo(janelas, agora);
    if (nome) return null;
  }
  if (cli === 'agy') {
    const prefixo = /^(gemini|orchestrator)\b/.test(nome) ? 'gemini-'
      : /^(claude|gpt|openai)\b/.test(nome) ? '3p-' : '';
    if (prefixo) return bloqueioGrupo(cotas.filter(c => c.id.startsWith(prefixo)), agora);
  }
  const grupos = new Set(cotas.map(c => c.grupo));
  if (grupos.size <= 1) return bloqueioGrupo(cotas, agora);
  let primeira: CotaProvedor | null = null;
  for (const grupo of grupos) {
    const bloqueio = bloqueioGrupo(cotas.filter(c => c.grupo === grupo), agora);
    if (!bloqueio) return null;
    if (!primeira || (bloqueio.renovaEm ?? Infinity) < (primeira.renovaEm ?? Infinity)) primeira = bloqueio;
  }
  return primeira;
}
