// Mesma comparação no servidor da sala, no IPC e na prévia local. Mantém
// a grafia original no Git. A chave conservadora só serve para coordenar.
export function chaveCaminho(caminho) {
  return caminho.normalize('NFC').toLowerCase().split('/')
    .map(parte => parte.replace(/[. ]+$/, '')).join('/');
}

// Um arquivo de uma branch pode ser um diretório na outra. Exigir a
// fronteira de segmento mantém livres caminhos irmãos como menu e menu.ts.
export function sobrepoeChaves(a, b) {
  return a === b || a.startsWith(b + '/') || b.startsWith(a + '/');
}
