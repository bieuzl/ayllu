import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { criarConfigLimpa } from '../build-ts/src/config/settings.js';
import { gerarEquipePorPorte } from '../build-ts/src/config/project-presets.js';

const require = createRequire(import.meta.url);
const { chromium, expect } = require(process.env.AYLLU_PLAYWRIGHT_MODULE || '@playwright/test');
const prefixo = 'Plataforma-ecommerce-mercadobrasileiro-';
let browser, base, server, work;

before(async () => {
  work = fs.mkdtempSync(path.join(tmpdir(), 'ayllu-atlas-teclado-'));
  const dataDir = path.join(work, 'data');
  const cfg = criarConfigLimpa();
  cfg.projetos = Array.from({length: 19}, (_, lote) => {
    const id = 'lab-' + String(lote + 1).padStart(2, '0');
    const pasta = path.join(work, id);
    fs.mkdirSync(pasta);
    const nome = ['Loja', 'App mobile', 'Catálogo', 'Operações', 'Venda', 'Pagamento'][lote] || prefixo + id;
    return { id, lote, pasta, nome, porte: 'agencia', agentes: gerarEquipePorPorte('agencia', id, 'A', 'A') };
  });
  const db = abrirBancoAyllu({ dataDir });
  db.salvarConfigCompleta(cfg);
  db.salvarOnboarding('pulado');
  db.fechar();

  const listener = net.createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  base = 'http://127.0.0.1:' + port;
  server = spawn(process.execPath, ['server.js'], {
    cwd: new URL('../', import.meta.url), stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, HOME: work, AYLLU_DATA_DIR: dataDir, AYLLU_HOST: '127.0.0.1',
      AYLLU_PORT: String(port), AYLLU_ELECTRON_IMPORT: '0', AYLLU_SESSION_TOKEN: randomBytes(32).toString('hex') }
  });
  await expect.poll(async () => (await fetch(base + '/api/health').catch(() => null))?.status, { timeout: 15000 }).toBe(200);
  browser = await chromium.launch({ channel: process.env.AYLLU_PLAYWRIGHT_CHANNEL || undefined });
});

after(async () => {
  await browser?.close();
  if (server && server.exitCode === null && !server.signalCode) {
    const stopped = once(server, 'exit');
    server.kill();
    await stopped;
  }
  if (work) fs.rmSync(work, { recursive: true, force: true });
});

for (const [locale, width, height] of [
  ['pt-BR', 1024, 680], ['en-US', 1024, 680], ['pt-BR', 1440, 900], ['en-US', 1366, 768]
]) test('Atlas, teclado e nomes longos · ' + locale + ' · ' + width, { timeout: 45000 }, async t => {
  const page = await browser.newPage({ locale, viewport: { width, height }, reducedMotion: 'reduce' });
  t.after(() => page.close());
  const erros = [];
  page.on('pageerror', e => erros.push(e.message));
  await page.route('https://**/*', route => route.abort());
  const el = selector => page.locator(selector);
  const en = locale === 'en-US';
  page.setDefaultTimeout(8000);
  await page.goto(base);
  await expect(el('#abertura')).toBeHidden({ timeout: 15000 });
  await expect(el('#projeto-hud-nome')).toHaveText('Loja');
  await expect(el('#btn-visao-cidade')).toHaveText(en ? 'Overview' : 'Panorâmica');
  await expect(el('#ias-label')).toHaveText(en ? 'No AI' : 'Sem IA');
  await expect(el('#k-resumo-cidade')).toHaveText(en ? 'active' : 'ativos');
  await expect(el('#box-trab')).toHaveAccessibleName(en ? /agents working.*19 buildings/ : /agentes trabalhando.*19 prédios/);
  await expect(el('#btn-arqs')).toHaveAccessibleName(en ? 'Project files' : 'Arquivos do projeto');
  await el('#btn-visao-cidade').click();
  await el('#regiao-proxima').click();
  await expect(el('#regiao-nome')).toHaveText(en ? 'Copper Town' : 'Vila do Cobre');
  const predios = el('#mapa-projetos button:visible');
  await expect(predios).toHaveCount(6);
  // O DOM contém o nome completo. Verifique também os últimos caracteres pintados.
  const nomes = await predios.evaluateAll(lista => lista.map(b => {
    const nome = b.firstElementChild;
    const sufixo = nome.lastChild;
    const faixa = new Range();
    faixa.selectNodeContents(sufixo);
    const rect = faixa.getBoundingClientRect(), caixa = nome.getBoundingClientRect();
    return { id: b.dataset.projetoMapa, nome: nome.textContent, titulo: b.title,
      fim: sufixo.textContent, visivel: rect.width > 0 && rect.right <= caixa.right + 1 && rect.left >= caixa.left - 1 };
  }));
  for (const item of nomes) {
    assert.equal(item.nome, prefixo + item.id);
    assert.ok(item.titulo.startsWith(item.nome));
    assert.ok(item.fim.endsWith(item.id) && item.visivel, JSON.stringify(item));
  }
  assert.equal(new Set(nomes.map(n => n.fim)).size, 6);
  if (process.env.AYLLU_ATLAS_SHOTS) await page.screenshot({
    path: path.join(process.env.AYLLU_ATLAS_SHOTS, 'cidade-' + locale + '-' + width + '.png')
  });

  await el('#atlas-abrir').press('Enter');
  const busca = el('#atlas-busca');
  await expect(busca).toBeFocused();
  await busca.fill('catalogo');
  await expect(el('.atlas-linha')).toHaveCount(1);
  await busca.fill('lab-19');
  await busca.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(busca).toBeFocused();
  await busca.press('Enter');
  await expect(el('#projeto-hud-nome')).toHaveText(prefixo + 'lab-19');
  await expect(el('#atlas')).toBeHidden();
  await el('#atlas-abrir').click();
  await busca.fill('lab-01');
  await el('[data-acao="abrir"]').click();
  await expect(el('#projeto-hud-nome')).toHaveText('Loja');
  await expect(el('#atlas')).toBeHidden();
  await el('#atlas-abrir').click();
  await page.keyboard.press('Escape');
  await expect(el('#atlas-abrir')).toBeFocused();
  assert.deepEqual(erros, []);
});
