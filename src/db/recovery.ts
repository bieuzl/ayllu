import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_VERSION } from './migrations.js';

function versao(db: DatabaseSync) {
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='schema_migrations'").get()) return 0;
  return Number(db.prepare('SELECT COALESCE(MAX(version),0) AS v FROM schema_migrations').get()?.v);
}

export function verificarBanco(db: DatabaseSync) {
  const v = versao(db);
  if (!Number.isSafeInteger(v) || v < 1 || v > SCHEMA_VERSION ||
      !db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='projects'").get() ||
      db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
      db.prepare('PRAGMA foreign_key_check').get()) {
    throw new Error('Banco incompatível ou com falha de integridade.');
  }
  return v;
}

// VACUUM INTO inclui as transações confirmadas no WAL. Nunca publicar uma cópia incompleta.
export function copiarBanco(db: DatabaseSync, pasta: string) {
  const temp = path.join(pasta, 'ayllu.db.tmp');
  db.prepare('VACUUM INTO ?').run(temp);
  fs.chmodSync(temp, 0o600);
  const copia = new DatabaseSync(temp, { readOnly: true });
  try {
    if (verificarBanco(copia) !== versao(db)) throw new Error('Versão da cópia divergente.');
  } finally { copia.close(); }
  fs.renameSync(temp, path.join(pasta, 'ayllu.db'));
}

export function protegerMigracao(db: DatabaseSync, dataDir: string) {
  const v = versao(db);
  if (!v || v >= SCHEMA_VERSION) return;
  const pasta = fs.mkdtempSync(path.join(dataDir, 'recuperacao-v' + v + '-'));
  try {
    copiarBanco(db, pasta);
  } catch (cause) {
    fs.rmSync(pasta, { recursive: true, force: true });
    throw new Error('Atualização cancelada. Não foi possível validar a cópia do banco anterior.', { cause });
  }
}

// Restaura apenas em pasta nova. Usa o cofre do perfil de origem na mesma máquina.
export function recuperarPerfil(backup: string, destino: string) {
  const origem = fs.realpathSync(backup);
  if (!/^recuperacao-v\d+-[A-Za-z0-9]+$/.test(path.basename(origem))) throw new Error('Escolha uma pasta de recuperação do Ayllu.');
  const banco = path.join(origem, 'ayllu.db');
  if (!fs.lstatSync(banco).isFile()) throw new Error('Cópia inválida.');
  fs.mkdirSync(destino, { mode: 0o700 });
  try {
    const db = new DatabaseSync(banco, { readOnly: true });
    try {
      verificarBanco(db);
      copiarBanco(db, destino);
    } finally { db.close(); }
    let chaves = 0;
    for (const nome of ['vault.key.enc', 'vault.key']) {
      const arquivo = path.join(path.dirname(origem), nome);
      const stat = fs.lstatSync(arquivo, { throwIfNoEntry: false });
      if (!stat) continue;
      if (!stat.isFile() || !stat.size) throw new Error('Arquivo de cofre inválido.');
      fs.writeFileSync(path.join(destino, nome), fs.readFileSync(arquivo), { flag: 'wx', mode: 0o600 });
      chaves++;
    }
    if (!chaves) throw new Error('Cofre original ausente. Mantenha a cópia junto ao perfil de origem.');
  } catch (e) {
    fs.rmSync(destino, { recursive: true, force: true });
    throw e;
  }
}
