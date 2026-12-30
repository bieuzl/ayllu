import fs from 'node:fs';
import { reservarPerfil } from './profile-lock.js';
import path from 'node:path';

// O serviço é acessado por encaminhamento SSH para um socket Unix privado.
// O Host e a origem HTTP continuam sendo os da porta local do navegador.
export function prepararSocket(diretorio: string) {
  if (!process.getuid || !path.isAbsolute(diretorio)) throw new Error('O serviço exige um diretório Unix absoluto.');
  const pasta = fs.lstatSync(diretorio);
  if (!pasta.isDirectory() || pasta.uid !== process.getuid() || (pasta.mode & 0o077)) {
    throw new Error('Use um diretório privado do usuário do serviço com permissão 0700.');
  }
  const destino = path.join(diretorio, 'ayllu.sock');
  if (Buffer.byteLength(destino) > 100) throw new Error('Caminho do socket muito longo.');
  const anterior = fs.lstatSync(destino, { throwIfNoEntry:false });
  if (anterior && (!anterior.isSocket() || anterior.uid !== process.getuid())) {
    throw new Error('Destino do socket ocupado por um arquivo inesperado.');
  }
  // Só remova um socket órfão depois de obter a posse do diretório de execução.
  const liberar = reservarPerfil(diretorio);
  try {
    if (anterior) fs.unlinkSync(destino);
    return { destino, liberar };
  } catch (erro) {
    liberar();
    throw erro;
  }
}
