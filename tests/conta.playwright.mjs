import { test } from 'node:test';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';

const require = createRequire(import.meta.url);
const { _electron, expect } = require(process.env.AYLLU_PLAYWRIGHT_MODULE || '@playwright/test');

test('Entrada na estreia, acessibilidade WCAG 2.1 AA e layout estreito', {
  timeout: 90000, skip: !process.env.AYLLU_TEST_DESKTOP
}, async t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-entrada-'));
  const dir = path.join(base, 'dados');
  abrirBancoAyllu({ dataDir: dir }).fechar();
  const env = {
    ...process.env,
    AYLLU_DATA_DIR: dir,
    AYLLU_TEST_DESKTOP: '1',
    AYLLU_TEST_CONTA_EXIGIR: '1',
    AYLLU_TEST_CONTA_LOCAL: '1'
  };
  delete env.AYLLU_TEST_SUPABASE;
  delete env.AYLLU_SUPABASE_URL;
  delete env.AYLLU_SUPABASE_PUBLISHABLE_KEY;
  const app = await _electron.launch({
    executablePath: process.env.AYLLU_TEST_BIN || require('electron'),
    args: ['--user-data-dir=' + path.join(base, 'perfil'),
      ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []),
      ...(process.env.AYLLU_TEST_BIN ? [] : ['.'])],
    env,
    timeout: 25000
  });
  const erros = [];
  try {
    const page = await app.firstWindow();
    page.on('pageerror', e => { erros.push(e.message); console.error(e.message); });
    page.on('response', r => { if (r.status() >= 400) console.log(r.status(), new URL(r.url()).pathname); });
    page.setDefaultTimeout(12000);
    await page.waitForLoadState('domcontentloaded');
    await expect(page.locator('#conta-entrada')).toBeVisible({ timeout: 14000 });
    await expect(page.locator('#conta-github')).toBeVisible();
    await expect(page.locator('#conta-github')).toHaveClass(/\bprimaria\b/);
    await expect(page.locator('#conta-google')).toBeVisible();
    await expect(page.locator('#conta-local')).toHaveCount(0);
    await expect(page.locator('#conta-email')).toHaveCount(0);
    await expect(page.locator('#conta-githubLocal')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('#conta-entrada')).toBeVisible();

    const foto = async nome => {
      if (env.AYLLU_CAPTURA) await page.screenshot({ path: path.join(env.AYLLU_CAPTURA, nome + '.png') });
    };
    await page.evaluate(fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'));
    const conferir = async seletor => {
      await page.evaluate(sel => {
        const d = document.querySelector(sel);
        return Promise.all((d?.getAnimations?.() || []).map(a => a.finished.catch(() => {})));
      }, seletor);
      expect(await page.evaluate(async sel => {
        const d = document.querySelector(sel);
        const { violations } = await window.axe.run(d, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }
        });
        return { violacoes: violations.map(v => [v.id, v.nodes.map(n => n.target)]), excesso: d.scrollWidth - d.clientWidth };
      }, seletor)).toEqual({ violacoes: [], excesso: 0 });
    };
    await conferir('#conta-entrada');
    await foto('entrada');

    await app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows()[0];
      w.setMinimumSize(380, 420);
      w.setSize(560, 650);
    });
    await page.waitForFunction(() => innerWidth < 700);
    await conferir('#conta-entrada');
    await foto('estreita');
    expect(erros).toEqual([]);
  } finally {
    await app.close();
    fs.rmSync(base, { force: true, recursive: true, maxRetries: 4 });
  }
});

test('Electron · métodos ativos no serviço Supabase configurado', {
  timeout: 45000, skip: process.env.AYLLU_TEST_SUPABASE !== '1'
}, async t => {
  const { configuracao, metodosEntrada } = await import('../electron/conta.js');
  const config = configuracao();
  expect(config).toBeTruthy();
  const ativos = await metodosEntrada(config);
  expect(ativos.length).toBeGreaterThan(0);
  expect(ativos.every(m => m === 'github' || m === 'google')).toBe(true);

  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-auth-'));
  t.after(() => fs.rmSync(base, { force: true, recursive: true, maxRetries: 4 }));
  const dir = path.join(base, 'dados');
  abrirBancoAyllu({ dataDir: dir }).fechar();
  const env = { ...process.env, AYLLU_DATA_DIR: dir, AYLLU_TEST_SUPABASE: '1' };
  delete env.AYLLU_TEST_CONTA_LOCAL;
  const app = await _electron.launch({
    executablePath: process.env.AYLLU_TEST_BIN || require('electron'),
    args: ['--user-data-dir=' + path.join(base, 'perfil'),
      ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []),
      ...(process.env.AYLLU_TEST_BIN ? [] : ['.'])],
    env,
    timeout: 20000
  });
  try {
    const page = await app.firstWindow();
    await expect(page.locator('#conta-entrada')).toBeVisible({ timeout: 14000 });
    await expect(page.locator('#conta-opcoes .primaria')).toHaveAttribute('id', 'conta-' + ativos[0], { timeout: 9000 });
    for (const metodo of ['github', 'google']) {
      await expect(page.locator('#conta-' + metodo)).toBeVisible({ visible: ativos.includes(metodo) });
    }
    await expect(page.locator('#conta-local')).toHaveCount(0);
    await expect(page.locator('#conta-email')).toHaveCount(0);
    await expect(page.locator('#conta-githubLocal')).toHaveCount(0);
    if (process.env.AYLLU_CAPTURA) {
      await page.screenshot({ path: path.join(process.env.AYLLU_CAPTURA, 'nuvem.png') });
    }
  } finally {
    await app.close();
  }
});
