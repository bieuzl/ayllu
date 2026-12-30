import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

type Projeto = { WD: string; pastaFisica?: string };

// Os arquivos internos não podem apontar para arquivos de usuário, inclusive por hardlink.
export function caminhoInterno(rt: Projeto, destino: string) {
  const raiz = fs.realpathSync(rt.WD);
  if (rt.pastaFisica && raiz !== rt.pastaFisica) throw new Error('A pasta do projeto mudou de destino.');
  const partes = path.relative(rt.WD, destino).split(path.sep);
  if (partes[0] !== '.ayllu' || partes.length < 2) throw new Error('Caminho interno inválido.');
  let arquivo = raiz;
  for (const [i, segmento] of partes.entries()) {
    arquivo = path.join(arquivo, segmento);
    const st = fs.lstatSync(arquivo, { throwIfNoEntry: false });
    if (!st && i === partes.length - 1) continue;
    if (!st || (i < partes.length - 1 ? !st.isDirectory() : !st.isFile() || st.nlink !== 1)) {
      throw new Error('Arquivo interno inseguro ou inacessível. Confira a pasta .ayllu do projeto.');
    }
  }
  return arquivo;
}

export function salvarInterno(rt: Projeto, destino: string, texto: string) {
  const arquivo = caminhoInterno(rt, destino);
  const temporario = path.join(path.dirname(arquivo), '.' + randomUUID() + '.tmp');
  fs.writeFileSync(temporario, texto, { flag: 'wx', mode: 0o600 });
  try {
    fs.renameSync(temporario, arquivo);
  } finally {
    fs.rmSync(temporario, { force: true });
  }
}
