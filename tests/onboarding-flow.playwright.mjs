import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { criarConfigLimpa } from '../build-ts/src/config/settings.js';
import { gerarEquipePorPorte } from '../build-ts/src/config/project-presets.js';

const require = createRequire(import.meta.url);
const { chromium, expect } = require(process.env.AYLLU_PLAYWRIGHT_MODULE || '@playwright/test');

async function abrirGuia(t, comIA = false) {
  const work = fs.mkdtempSync(path.join(tmpdir(), 'ayllu-guia-'));
  const dataDir = path.join(work, 'data');
  const pasta = path.join(work, 'loja-web');
  fs.mkdirSync(pasta);
  const db = abrirBancoAyllu({ dataDir });
  const cfg = criarConfigLimpa();
  if (comIA) {
    const script = path.join(work, 'resposta.cjs');
    fs.writeFileSync(script, "console.log('Resposta simulada do guia')");
    cfg.contas = [{ id: 'A', adapter: 'cli', nome: 'IA local', comando: process.execPath, args: [script] }];
    cfg.projetos = [{ id: 'loja', lote: 0, nome: 'loja-web', pasta, porte: 'agencia',
      agentes: gerarEquipePorPorte('agencia', 'loja', 'A', 'A') }];
    db.salvarOnboarding('pendente');
  }
  db.salvarConfigCompleta(cfg);
  db.fechar();

  const listener = net.createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  const base = 'http://127.0.0.1:' + port;
  const server = spawn(process.execPath, ['server.js'], {
    cwd: new URL('../', import.meta.url), stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, AYLLU_DATA_DIR: dataDir, AYLLU_HOST: '127.0.0.1', AYLLU_PORT: String(port),
      AYLLU_ELECTRON_IMPORT: '0', AYLLU_SESSION_TOKEN: randomBytes(32).toString('hex') }
  });
  let browser;
  t.after(async () => {
    await browser?.close();
    if (server.exitCode === null && !server.signalCode) {
      const stopped = once(server, 'exit');
      server.kill();
      await stopped;
    }
    fs.rmSync(work, { recursive: true, force: true });
  });
  await expect.poll(async () => (await fetch(base + '/api/health').catch(() => null))?.status).toBe(200);
  browser = await chromium.launch({ channel: process.env.AYLLU_PLAYWRIGHT_CHANNEL || undefined });
  const page = await browser.newPage({ locale: 'pt-BR', viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(5000);
  const pedidos = [];
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    const msg = JSON.parse(payload);
    if (msg.t === 'comando') pedidos.push(msg);
  }));
  await page.route('https://**/*', route => route.abort());
  await page.addInitScript(path => {
    window.aylluBridge = { isDesktop: true, selecionarPastaProjeto: async () => ({ path }) };
  }, fs.realpathSync(pasta));
  await page.goto(base);
  return { page, pedidos, pasta, campo: id => page.locator('#onboarding-' + id) };
}

test('Guia retoma a pasta após recarregar e abre o projeto sem enviar pedidos', { timeout: 45000 }, async t => {
  const { page, pedidos, pasta, campo } = await abrirGuia(t);
  await campo('escolher').click();
  await expect(campo('nome')).toHaveValue('loja-web');
  if (process.env.AYLLU_SCREENSHOTS) {
    await page.screenshot({ path: path.join(process.env.AYLLU_SCREENSHOTS, 'primeira.png') });
  }
  await campo('nome').fill('Minha loja');
  await campo('pasta').fill(pasta + '-ausente');
  await campo('avancar').click();
  await expect(campo('erro')).toContainText('Pasta');
  assert.equal(fs.existsSync(pasta + '-ausente'), false);
  await campo('escolher').click();
  await expect(campo('nome')).toHaveValue('Minha loja');
  await campo('avancar').click();
  await expect(campo('cli')).toBeVisible();
  await page.reload();
  await campo('voltar').click();
  await expect(campo('usar-projeto')).toContainText('Minha loja');
  await campo('usar-projeto').click();
  await campo('pular-cli').click();
  await expect(campo('pergunta')).toBeHidden();
  await campo('avancar').click();
  await expect(page.locator('#modal-onboarding')).toBeHidden();
  await expect(page.locator('#projeto-hud-nome')).toHaveText('Minha loja');
  assert.deepEqual(pedidos, []);
});

test('Guia com IA aceita pergunta opcional em conversa e bloqueia /model', { timeout: 45000 }, async t => {
  const { page, pedidos, campo } = await abrirGuia(t, true);
  await expect(campo('avancar')).toHaveText('Abrir projeto');
  await campo('pergunta').locator('summary').click();
  await campo('texto').fill(' /MODEL teste');
  await campo('avancar').click();
  await expect(campo('erro')).toContainText('/model');
  assert.deepEqual(pedidos, []);
  await campo('texto').fill('Como planejar uma revisão?');
  await campo('avancar').click();
  await expect(page.locator('#modal-onboarding')).toBeHidden();
  await expect(page.locator('#chat-feed')).toContainText('Resposta simulada do guia', { timeout: 10000 });
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].modo, 'chat');
  assert.equal(pedidos[0].projetoId, 'loja');
});

test('Após pular o guia, abre pastas, evita duplicatas e busca projetos recentes pelo teclado', { timeout: 45000 }, async t => {
  const { page, campo, pedidos, pasta } = await abrirGuia(t);
  const loc = id => page.locator('#' + id);
  await campo('pular').click();
  await loc('abrir-pasta-inicio').click();
  await loc('btn-lote-escolher-pasta').click();
  await expect(loc('lote-nome')).toHaveValue('loja-web');
  await loc('lote-equipe').locator('summary').click();
  await loc('lote-equipe-inicial').selectOption('vazia');
  await loc('btn-confirmar-lote').click();
  await expect(loc('projeto-hud-nome')).toHaveText('loja-web');
  await expect(loc('cidade-inicio')).toBeHidden();
  await loc('adicionar-pasta').click();
  await loc('btn-lote-escolher-pasta').click();
  await expect(loc('btn-confirmar-lote')).toHaveText('Abrir projeto');
  await loc('btn-confirmar-lote').click();
  await loc('adicionar-pasta').click();
  await loc('lote-pasta').fill(pasta + '/.');
  await loc('btn-confirmar-lote').click();
  await expect(loc('modal-lote')).toBeHidden();
  for (const nome of ['mobile','api','site','receitas']) {
    const caminho = path.join(path.dirname(pasta), nome);
    fs.mkdirSync(caminho);
    await loc('adicionar-pasta').click();
    await loc('lote-pasta').fill(caminho);
    await loc('lote-pasta').press('Enter');
    await expect(loc('projeto-hud-nome')).toHaveText(nome);
  }
  await loc('sel-projeto-hud').click();
  await expect(loc('projetos-recentes').locator('button')).toHaveCount(5);
  await expect(loc('buscar-projetos')).toBeFocused();
  await loc('buscar-projetos').fill('loja');
  await loc('buscar-projetos').press('Enter');
  await expect(loc('projeto-hud-nome')).toHaveText('loja-web');
  await page.reload();
  await expect(loc('projeto-hud-nome')).toHaveText('loja-web');
  await loc('sel-projeto-hud').click();
  await expect(loc('projetos-recentes').locator('strong').first()).toHaveText('loja-web');
  assert.deepEqual(pedidos, []);
});
