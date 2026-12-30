import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

// Um arquivo independente mantém o bloqueio do SO pelo tempo de vida do servidor.
// O banco do projeto continua livre para transações de tarefas e cópias de segurança.
export function reservarPerfil(dataDir: string) {
  const guarda = new DatabaseSync(path.join(dataDir, 'ayllu-runtime.lock'));
  try {
    guarda.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE');
  } catch (erro) {
    guarda.close();
    if ((erro as {errcode?: number}).errcode === 5) {
      throw new Error('Este perfil já está em uso. Encerre a outra instância do Ayllu antes de continuar.');
    }
    throw erro;
  }
  return () => guarda.close();
}
