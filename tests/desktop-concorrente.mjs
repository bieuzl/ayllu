import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { _electron } = require('@playwright/test');

test('três instâncias desktop simultâneas abrem origens distintas com perfis vazios',
  { timeout: 150000 }, async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-origens-'));
    const apps = [], processos = [];
    const perfis = [0, 1, 2].map(i => path.join(dir, String(i)));
    t.after(() => fs.rmSync(dir, { force: true, recursive: true, maxRetries: 4 }));
    try {
      // O macOS pode serializar a inicialização. Mantenha todos os servidores
      // vivos até concluir as requisições, inclusive no DMG montado.
      for (const perfil of perfis) {
        if (process.env.AYLLU_PERFIL_LOCAL === '1') {
          abrirBancoAyllu({ dataDir: perfil }).fechar();
          t.diagnostic('Base local inicializada sem projetos');
        }
        apps.push(await _electron.launch({
          executablePath: process.env.AYLLU_TEST_BIN || require('electron'),
          args: ['--user-data-dir=' + perfil + '-desktop', ...(process.env.AYLLU_TEST_BIN ? [] : ['.'])],
          env: { ...process.env, AYLLU_DATA_DIR: perfil }, timeout: 35000
        }));
      }
      processos.push(...apps.map(app => app.process()));
      const origens = await Promise.all(apps.map(async app => {
        const janela = await app.firstWindow({ timeout: 20000 });
        await janela.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 15000 });
        const { origin } = new URL(janela.url());
        const resposta = await fetch(origin, { signal: AbortSignal.timeout(5000) });
        assert.equal(resposta.status, 200);
        assert.ok(resposta.headers.get('content-security-policy')?.includes(new URL(origin).port));
        await resposta.body.cancel();
        return origin;
      }));
      t.diagnostic(origens.join(', '));
      assert.equal(new Set(origens).size, 3);
    } finally {
      await Promise.all(apps.map(app => app.close()));
    }
    for (const proc of processos) assert.equal(proc.exitCode, 0);
    for (const perfil of perfis) {
      const db = new DatabaseSync(path.join(perfil, 'ayllu.db'), { readOnly: true });
      try {
        assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
        assert.equal(db.prepare('SELECT COUNT(*) AS n FROM projects').get().n, 0);
      } finally { db.close(); }
    }
  });
