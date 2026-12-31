import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

// O renderer só recebe os metadados selecionados pela ponte IPC.
// Sem cofre do SO não há gravação, nem fallback para chave em arquivo.
export function criarMemoriaSala(dataDir, cofre, plataforma = process.platform) {
  const arquivo = path.join(dataDir, 'sala-direta.bin');
  const limite = 4 * 1024 * 1024;
  function disponivel() {
    try {
      return cofre.isEncryptionAvailable() && (plataforma !== 'linux' ||
        ['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'].includes(cofre.getSelectedStorageBackend()));
    } catch { return false; }
  }
  function exigirCofre() {
    if (!disponivel()) throw new Error('Cofre indisponível.');
  }
  function ler() {
    exigirCofre();
    const info = fs.lstatSync(arquivo, {throwIfNoEntry:false});
    if (!info) return null;
    if (!info.isFile() || info.size > limite) throw new Error('Arquivo de sessão inválido.');
    return JSON.parse(cofre.decryptString(fs.readFileSync(arquivo)));
  }
  function salvar(sessao) {
    exigirCofre();
    const bytes = cofre.encryptString(JSON.stringify(sessao));
    if (bytes.length > limite) throw new Error('Limite de armazenamento da sala.');
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    const temp = arquivo + '.' + randomUUID();
    try {
      fs.writeFileSync(temp, bytes, {flag:'wx', mode:0o600, flush:true});
      fs.renameSync(temp, arquivo);
    } finally { fs.rmSync(temp, {force:true}); }
  }
  // No macOS até consultar a disponibilidade pode abrir o Acesso às Chaves.
  // Uma sala temporária sem dados salvos não precisa do cofre.
  return { adiarConsulta: plataforma === 'darwin', disponivel, ler, salvar, existe:()=>fs.existsSync(arquivo), apagar:()=>fs.rmSync(arquivo, {force:true}) };
}
