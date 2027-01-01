import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import test from 'node:test';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { recuperarPerfil, protegerMigracao, verificarBanco } from '../build-ts/src/db/recovery.js';
import { aplicarMigracoes, SCHEMA_VERSION } from '../build-ts/src/db/migrations.js';
import { criarCofreSegredos } from '../build-ts/src/security/secretVault.js';

function pasta(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-rec-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function localizar(dir) {
  const pastas = fs.readdirSync(dir).filter(x => x.startsWith('recuperacao-v'));
  assert.equal(pastas.length, 1);
  return path.join(dir, pastas[0]);
}

test('queda abrupta com WAL, migração e restauração em perfil novo', t => {
  const dataDir = pasta(t);
  const env = {...process.env, AYLLU_DATA_DIR:dataDir};
  delete env.AYLLU_VAULT_KEY;
  const filho = spawnSync(process.execPath,['--input-type=module','-e',`
    import { abrirBancoAyllu } from './build-ts/src/db/database.js';
    const repo = abrirBancoAyllu({dataDir:process.env.AYLLU_DATA_DIR});
    repo.db.exec("ALTER TABLE projects DROP COLUMN arquivado; DELETE FROM schema_migrations WHERE version=8;");
    repo.registrarExecucaoTarefa({id:'registro', status:'completed', createdAt:Date.now()});
    repo.db.exec("BEGIN IMMEDIATE; DELETE FROM tasks_runs;");
    process.kill(process.pid, 'SIGKILL');
  `],{env, encoding:'utf8',timeout:15000});
  if (process.platform !== 'win32') assert.equal(filho.signal, 'SIGKILL', filho.stderr);
  assert.ok(fs.statSync(path.join(dataDir,'ayllu.db-wal')).size > 0);
  const repo = abrirBancoAyllu({dataDir});
  try {
    assert.equal(verificarBanco(repo.db), SCHEMA_VERSION);
    assert.equal(repo.db.prepare('SELECT count(*) n FROM tasks_runs').get().n, 1);
  } finally { repo.fechar(); }
  const pastaBackup = localizar(dataDir);
  const destino = path.join(dataDir,'restaurado');
  recuperarPerfil(pastaBackup,destino);
  assert.throws(()=>recuperarPerfil(pastaBackup,destino),{code:'EEXIST'});
  const restaurado = new DatabaseSync(path.join(destino,'ayllu.db'));
  try {
    assert.equal(verificarBanco(restaurado),7);
    assert.equal(restaurado.prepare('SELECT id FROM tasks_runs').get().id,'registro');
  } finally { restaurado.close(); }
  fs.writeFileSync(path.join(pastaBackup,'ayllu.db'),'incompleto');
  assert.throws(()=>recuperarPerfil(pastaBackup,destino+'2'));
  assert.ok(!fs.existsSync(destino+'2'));
});

test('chave local ilegível é preservada', t => {
  const dataDir = pasta(t);
  const chave = path.join(dataDir, 'vault.key');
  fs.writeFileSync(chave,'incompleta');
  const atual = process.env.AYLLU_VAULT_KEY;
  delete process.env.AYLLU_VAULT_KEY;
  try {
    assert.throws(()=>criarCofreSegredos({dataDir}),/inválida/);
    assert.equal(fs.readFileSync(chave,'utf8'),'incompleta');
  } finally { if (atual !== undefined) process.env.AYLLU_VAULT_KEY = atual; }
});

// Somente com opção explícita. Nenhuma chave do usuário é aberta, nem o servidor iniciado.
if (process.env.AYLLU_BANCO_ANTERIOR) test('migração em cópia SQLite de um perfil instalado', async t => {
  const dir = pasta(t);
  const arquivo = path.join(dir, 'ayllu.db');
  const original = new DatabaseSync(process.env.AYLLU_BANCO_ANTERIOR, {readOnly:true});
  try { await backup(original, arquivo); } finally { original.close(); }
  const db = new DatabaseSync(arquivo);
  try {
    const anterior = verificarBanco(db);
    assert.ok(anterior < SCHEMA_VERSION);
    const totais = c => ['projects','tasks_runs','chat_messages','agents','settings'].map(
      tabela => c.prepare('SELECT count(*) n FROM '+tabela).get().n);
    const antes = totais(db);
    protegerMigracao(db, dir);
    aplicarMigracoes(db);
    assert.equal(verificarBanco(db), SCHEMA_VERSION);
    assert.deepEqual(totais(db), antes);
    const copia = new DatabaseSync(path.join(localizar(dir),'ayllu.db'),{readOnly:true});
    try {
      assert.equal(verificarBanco(copia),anterior);
      assert.deepEqual(totais(copia), antes);
    } finally { copia.close(); }
    t.diagnostic('Versão '+anterior+' → '+SCHEMA_VERSION+' • '+antes[0]+' projetos verificados.');
  } finally { db.close(); }
});
