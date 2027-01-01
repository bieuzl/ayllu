import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import semver from 'semver';
import packageInfo from '../package.json' with { type: 'json' };
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { selecionarDownload } from '../build-ts/src/updates.js';
import { iniciarGitHubDeTeste, json, release } from './fixtures/update-release.js';

const require = createRequire(import.meta.url);
const { chromium, expect } = require('@playwright/test');

test('Playwright: banner, links, ignorar, Configurações e mensagens em PT-BR e EN', { timeout: 45_000 }, async t => {
  const github = await iniciarGitHubDeTeste(t);
  const nova = semver.inc(packageInfo.version, 'major');
  const seguinte = semver.inc(nova, 'minor');
  const candidato = release(`v${nova}`);
  github.responderCom((_q, r) => json(r, candidato));
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-updates-browser-'));
  const reservado = net.createServer().listen(0, '127.0.0.1');
  await once(reservado, 'listening');
  const { port } = reservado.address();
  await new Promise(resolve => reservado.close(resolve));

  process.env.AYLLU_DATA_DIR = work;
  process.env.AYLLU_PORT = String(port);
  process.env.AYLLU_ELECTRON_IMPORT = '0';
  const banco = abrirBancoAyllu({ dataDir: work });
  banco.salvarOnboarding('pulado');
  banco.fechar();

  const base = `http://127.0.0.1:${port}`;
  const app = await import('../server.js');
  let browser;
  const erros = [];
  const screenshots = process.env.AYLLU_UPDATE_SCREENSHOTS;
  try {
    await expect.poll(async () => (await fetch(base + '/api/health').catch(() => null))?.status).toBe(200);
    browser = await chromium.launch({ channel: process.env.AYLLU_PLAYWRIGHT_CHANNEL || undefined });
    const pt = await browser.newContext({ locale: 'pt-BR', viewport: { width: 1280, height: 800 } });
    const en = await browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 800 } });
    function observar(context) {
      context.on('page', page => {
        page.on('console', msg => { if (msg.type() === 'error') erros.push(msg.text()); });
        page.on('pageerror', erro => erros.push(erro.message));
      });
    }
    observar(pt);
    observar(en);
    const download = selecionarDownload(candidato.assets, candidato.html_url, process.platform, process.arch);
    for (const url of new Set([download, candidato.html_url])) {
      await pt.route(url, route => route.fulfill({ contentType: 'text/html', body: '<title>GitHub Release</title>' }));
    }

    const page = await pt.newPage();
    await page.goto(base);
    const banner = page.getByRole('complementary', { name: /atualização disponível/i });
    await expect(banner).toBeVisible({ timeout: 12_000 });
    await expect(banner).toContainText(`v${nova}`);
    await expect(banner).toContainText('Melhorias Desempenho na Cidade. Detalhes');
    await expect(banner.locator('script, a, img')).toHaveCount(0);
    if (screenshots) await page.screenshot({ path: path.join(screenshots, 'banner-pt.png') });

    for (const [nome, url] of [['Baixar atualização', download], ['Notas da versão', candidato.html_url]]) {
      const popupPromise = page.waitForEvent('popup');
      await banner.getByRole('button', { name: nome }).click();
      const popup = await popupPromise;
      await expect(popup).toHaveURL(url);
      await popup.close();
    }

    await banner.getByRole('button', { name: 'Fechar aviso de atualização' }).click();
    await expect(banner).toBeHidden();
    await page.locator('#conta-abrir').click();
    await page.locator('#conta-preferencias').click();
    await page.getByRole('button', { name: 'Atualizações', exact: true }).click();
    const config = page.locator('#pane-atualizacoes');
    await expect(config.locator('#update-installed')).toHaveText(`v${packageInfo.version}`);
    await expect(config.locator('#update-last-check')).not.toHaveText('Ainda não realizada');
    await expect(config.getByRole('button', { name: 'Baixar atualização' })).toBeVisible();
    if (screenshots) await page.screenshot({ path: path.join(screenshots, 'configuracoes-pt.png') });

    const toggle = config.getByRole('checkbox', { name: 'Verificar atualizações automaticamente ao iniciar' });
    await expect(toggle).toBeChecked();
    await config.locator('.pill-switch').click();
    await expect(toggle).not.toBeChecked();
    await expect(toggle).toBeEnabled();

    await page.reload();
    await expect(banner).toBeVisible();
    await banner.getByRole('button', { name: 'Ignorar esta versão' }).click();
    await expect(banner).toBeHidden();
    await page.reload();
    await page.locator('#conta-abrir').click();
    await page.locator('#conta-preferencias').click();
    await page.getByRole('button', { name: 'Atualizações', exact: true }).click();
    await expect(config.getByRole('button', { name: 'Baixar atualização' })).toBeVisible();
    await expect(toggle).not.toBeChecked();
    await expect(banner).toBeHidden();

    const ingles = await en.newPage();
    await ingles.goto(base);
    await ingles.locator('#conta-abrir').click();
    await ingles.locator('#conta-preferencias').click();
    await ingles.getByRole('button', { name: 'Updates', exact: true }).click();
    const settings = ingles.locator('#pane-atualizacoes');
    await expect(settings.getByRole('button', { name: 'Download update' })).toBeVisible();
    const check = settings.getByRole('button', { name: 'Check for updates' });
    let responder;
    let iniciou;
    const pedido = new Promise(resolve => { iniciou = resolve; });
    github.responderCom((_q, r) => { responder = () => json(r, {}, 429); iniciou(); });
    await check.click();
    await pedido;
    await expect(settings.getByRole('button', { name: 'Checking…' })).toBeDisabled();
    responder();
    await expect(settings.locator('#update-status')).toHaveText('GitHub limited update requests. Try again later.');
    await expect(check).toBeEnabled();

    github.responderCom((_q, r) => json(r, release(`v${seguinte}`)));
    await check.click();
    await expect(ingles.getByRole('button', { name: 'Skip this version' })).toBeVisible();
    await expect(settings.locator('#update-status')).toHaveText('New version available');
    await expect(settings.locator('#update-card-title')).toHaveText(`v${seguinte}`);
    const avisoIngles = ingles.getByRole('complementary', { name: /update available/i });
    await avisoIngles.getByRole('button', { name: 'Skip this version' }).click();
    await expect(avisoIngles).toBeHidden();
    await expect(settings.locator('#update-card-title')).toBeVisible();

    github.responderCom((_q, r) => json(r, release(`v${packageInfo.version}`)));
    await check.click();
    await expect(settings.locator('#update-status')).toHaveText('You’re running the latest version.');
    assert.deepEqual(erros, []);
    console.log('Playwright: banner, download, notas, fechamento, ignorar, toggle, carregamento, limite, PT-BR/EN; 0 erros de console.');
  } finally {
    await browser?.close();
    await app.encerrarServidorAyllu();
    fs.rmSync(work, { recursive: true, force: true });
  }
});
