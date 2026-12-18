import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { criarConfigLimpa } from '../build-ts/src/config/settings.js';
import { gerarEquipePorPorte } from '../build-ts/src/config/project-presets.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const { chromium, expect } = require(process.env.AYLLU_PLAYWRIGHT_MODULE || '@playwright/test');

test('Atalhos, paleta de comandos, arquivos e atividade sem o botão Ferramentas legado', { timeout: 45000 }, async t => {
  const work = fs.mkdtempSync(path.join(tmpdir(), 'ayllu-tools-'));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const dataDir = path.join(work, 'data');
  const cfg = criarConfigLimpa();
  cfg.projetos = ['atlas', 'beta'].map((id, lote) => {
    const pasta = path.join(work, id);
    fs.mkdirSync(pasta);
    fs.writeFileSync(path.join(pasta, 'README.md'), '# Pasta ' + id);
    return { id, lote, nome: id, pasta, porte: 'estudio', agentes: gerarEquipePorPorte('estudio', id, '', '') };
  });
  const db = abrirBancoAyllu({ dataDir });
  db.salvarConfigCompleta(cfg);
  db.salvarOnboarding('pulado');
  db.fechar();

  const listener = net.createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  const base = 'http://127.0.0.1:' + port;
  const server = spawn(process.execPath, ['server.js'], {
    cwd: root, stdio: ['ignore', 'ignore', 'inherit'],
    env: {
      ...process.env, AYLLU_DATA_DIR: dataDir, AYLLU_HOST: '127.0.0.1',
      AYLLU_PORT: String(port), AYLLU_ELECTRON_IMPORT: '0', AYLLU_SESSION_TOKEN: randomBytes(32).toString('hex')
    }
  });
  t.after(async () => {
    if (server.exitCode === null) {
      const stopped = once(server, 'exit');
      server.kill();
      await stopped;
    }
  });

  await expect.poll(async () => (await fetch(base + '/api/health').catch(() => null))?.status).toBe(200);
  const browser = await chromium.launch({ channel: process.env.AYLLU_PLAYWRIGHT_CHANNEL || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: 'pt-BR', viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(3500);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const loc = sel => page.locator(sel);
  const click = sel => loc(sel).click();

  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await expect(loc('#btn-cidade-term')).toHaveCount(0);
  await expect(loc('#projeto-hud-nome')).toHaveText('atlas');
  await click('#sel-projeto-hud');
  await click('[data-abrir-projeto=atlas]');
  await click('#btn-arqs');
  await loc('#arqs-lista button').filter({ hasText: 'README.md' }).click();
  await expect(loc('#arqs-conteudo')).toContainText('Pasta atlas');
  await click('[data-close="modal-arqs"]');
  await click('#ativ-toggle');
  await click('#btn-ativ-limpar');
  await expect(loc('#log .log-row')).toHaveCount(0);
  await click('#ativ-toggle');
  await click('#btn-opcoes');
  await click('#btn-ajuda');
  await expect(loc('#ajuda-atalhos dt').first()).toBeVisible();
  await page.keyboard.press('Escape');

  await click('#btn-opcoes');
  await click('#btn-comandos');
  await loc('#cmdk-input').fill('Diretor');
  await expect(loc('#cmdk-list')).toContainText('Terminais de Agentes');
  await loc('#cmdk-input').press('Enter');
  await expect(loc('#inspetor')).toBeVisible();

  await click('#sel-projeto-hud');
  await click('[data-abrir-projeto=beta]');
  await expect(loc('#projeto-hud-nome')).toHaveText('beta');
  assert.deepEqual(errors, []);
});
