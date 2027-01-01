import { test } from 'node:test';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { _electron, expect } = require(process.env.AYLLU_PLAYWRIGHT_MODULE || '@playwright/test');

test('Abertura do Ayllu por perfil, interrupção, entrada obrigatória e guia inicial', {
  skip: !process.env.AYLLU_TEST_DESKTOP, timeout: 90000
}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-estreia-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const modo of ['primeira', 'retorno']) {
    const env = { ...process.env, AYLLU_DATA_DIR: path.join(dir, 'dados') };
    delete env.AYLLU_TEST_SUPABASE;
    delete env.AYLLU_SUPABASE_URL;
    delete env.AYLLU_SUPABASE_PUBLISHABLE_KEY;
    if (modo === 'primeira') {
      env.AYLLU_TEST_CONTA_EXIGIR = '1';
      env.AYLLU_TEST_CONTA_LOCAL = '1';
    } else {
      delete env.AYLLU_TEST_CONTA_EXIGIR;
      delete env.AYLLU_TEST_CONTA_LOCAL;
    }
    const app = await _electron.launch({
      executablePath: process.env.AYLLU_TEST_BIN || require('electron'),
      args: ['--user-data-dir=' + path.join(dir, 'profile'),
        ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []),
        ...(process.env.AYLLU_TEST_BIN ? [] : ['.'])],
      env, timeout: 20000
    });
    try {
      const page = await app.firstWindow();
      await page.waitForLoadState('domcontentloaded');
      const abertura = page.locator('#abertura');
      expect(await page.evaluate(() => window.aylluBridge.primeiraAbertura)).toBe(modo === 'primeira');
      if (modo === 'primeira') {
        await expect(abertura).toBeVisible();
        await expect(abertura).toHaveCSS('animation-duration', '2.6s');
        await expect(page.locator('#modal-onboarding')).toBeHidden();
        await page.keyboard.press('Escape');
      } else {
        await expect(abertura).not.toHaveClass(/estreia/);
        await expect(abertura).toHaveCSS('--tempo', '420ms');
        await expect(abertura).toBeHidden({ timeout: 1500 });
        await page.emulateMedia({ reducedMotion: 'reduce', contrast: 'more' });
        await page.goto(new URL('?movimento=reduzido', page.url()).href);
        await expect(page.locator('#painel-esq')).toHaveCSS('backdrop-filter', 'none');
        expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
        await expect(abertura.locator('canvas')).toHaveAttribute('width', '960');
      }
      await expect(abertura).toBeHidden({ timeout: 1500 });
      if (modo === 'primeira') {
        await expect(page.locator('#conta-entrada')).toBeVisible({ timeout: 10000 });
        await expect(page.locator('#conta-github')).toBeVisible();
        await expect(page.locator('#conta-google')).toBeVisible();
        await expect(page.locator('#conta-local')).toHaveCount(0);
        await expect(page.locator('#conta-email')).toHaveCount(0);
      } else {
        await expect(page.locator('#conta-entrada')).toBeHidden();
        await expect(page.locator('#modal-onboarding')).toBeVisible({ timeout: 10000 });
      }
    } finally {
      await app.close();
    }
  }
});
