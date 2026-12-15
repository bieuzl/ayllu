export interface RegraRoteamento {
  sala: string;
  palavras: string;
  regex?: boolean;
}

function normalizarLiteral(texto: string) {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function detectarModoRegexLegado(regras?: RegraRoteamento[]) {
  return Array.isArray(regras) && regras.some(regra => regra.regex === true || /[\\.^$*+?()[\]{}]/.test(regra.palavras));
}

export function correspondeRegraRoteamento(texto: string, palavras: unknown, modoRegex: boolean) {
  const padrao = Array.isArray(palavras) ? palavras.join('|') : typeof palavras === 'string' ? palavras : '';
  if (!padrao) return false;
  if (modoRegex) {
    try { return new RegExp(padrao, 'i').test(texto); }
    catch { return false; }
  }
  const normalizado = normalizarLiteral(texto);
  return padrao.split('|').map(palavra => normalizarLiteral(palavra.trim()))
    .some(palavra => palavra && normalizado.includes(palavra));
}
