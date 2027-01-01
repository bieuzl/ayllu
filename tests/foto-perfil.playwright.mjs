import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import { criarConta } from '../electron/conta.js';

test('Foto por conta · prévia, validação, troca de porta, remoção e isolamento offline', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'ayllu-foto-'));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const browser = await chromium.launch({ channel: process.env.AYLLU_PLAYWRIGHT_CHANNEL || undefined });
  t.after(() => browser.close());
  const segredos = new Map();
  const cofre = {
    getSelectedStorageBackend: () => 'gnome_libsecret',
    isEncryptionAvailable: () => true,
    encryptString: texto => { const chave = randomUUID(); segredos.set(chave, texto); return Buffer.from(chave); },
    decryptString: valor => segredos.get(valor.toString())
  };
  const env = process.env.AYLLU_TEST_DESKTOP;
  process.env.AYLLU_TEST_DESKTOP = '1';
  t.after(() => {
    if (env == null) delete process.env.AYLLU_TEST_DESKTOP;
    else process.env.AYLLU_TEST_DESKTOP = env;
  });
  const page = await browser.newPage({ viewport: { width: 1180, height: 740 } });
  page.setDefaultTimeout(5000);
  const l = id => page.locator('#perfil-foto-' + id);
  const erros = [];
  page.on('pageerror', e => erros.push(e.message));
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname !== 'localhost' || !/^\/[\w.-]*$/.test(u.pathname)) return route.abort();
    if (['/app.js', '/launch.js'].includes(u.pathname)) {
      return route.fulfill({ contentType: 'application/javascript', body: '' });
    }
    return route.fulfill({ path: 'public' + (u.pathname === '/' ? '/index.html' : u.pathname) });
  });

  let conta;
  await page.exposeFunction('pedir', async (acao, dados) => {
    const resposta = await conta.executar({ acao, ...dados });
    if (!resposta.ok) throw new Error(resposta.erro);
    return resposta.dados;
  });
  async function abrir(porta) {
    conta = criarConta({ dir, cofre, config: null });
    await page.goto('http://localhost:' + porta + '/');
    await page.evaluate(async () => {
      const $ = id => document.getElementById(id);
      const { criarPerfilConfig } = await import('/profile-settings.js');
      const estado = await window.pedir('estado');
      $('aba-config').classList.add('aberta');
      document.querySelectorAll('.cfg-pane').forEach(p => p.classList.remove('ativa'));
      $('pane-perfil').classList.add('ativa');
      criarPerfilConfig({ $, perfilPessoal: { obterEstado: () => estado, pedir: window.pedir } });
    });
    await expect(page.locator('#perfil-avatar-btn')).toBeEnabled();
  }
  await abrir(4760);
  await l('arquivo').setInputFiles({ name: 'errado.png', mimeType: 'image/png', buffer: Buffer.from('erro') });
  await expect(l('aviso')).toContainText('Não foi possível abrir');
  await l('arquivo').setInputFiles({ name: 'grande.png', mimeType: 'image/png', buffer: Buffer.alloc(5*1024*1024+1) });
  await expect(l('aviso')).toContainText('até 5 MB');
  const [seletorArquivo] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('#perfil-avatar-btn').click()
  ]);
  await seletorArquivo.setFiles('public/ayllu-mark.png');
  await expect(page.locator('#perfil-avatar img')).toBeVisible();
  await expect(page.locator('#conta-avatar img')).toHaveCount(0);
  await l('cancelar').click();
  assert.equal(readdirSync(dir).length, 0);
  await l('arquivo').setInputFiles('public/ayllu-mark.png');
  await l('salvar').click();
  await expect(l('remover')).toBeVisible();
  const src = await page.locator('#conta-avatar img').getAttribute('src');
  assert.match(src, /^data:image\/jpeg;base64,/);
  assert.equal(await page.locator('#perfil-avatar img').evaluate(i => i.naturalWidth), 192);
  assert(!readFileSync(join(dir, readdirSync(dir)[0]), 'utf8').includes(src.slice(24, 60)));
  assert.equal((await conta.executar({acao:'fotoConsultar',conta:randomUUID()})).ok,false);
  const uid = (await conta.executar({acao:'estado'})).dados.perfil.id;
  assert.equal((await conta.executar({acao:'fotoSalvar',conta:uid,foto:'<svg/>'})).ok,false);
  assert.equal((await conta.executar({acao:'fotoSalvar',conta:uid,foto:'/9j/'+'x'.repeat(100*1024)})).ok,false);
  await abrir(4761);
  assert.equal(await page.locator('#conta-avatar img').getAttribute('src'), src);
  if (process.env.AYLLU_FOTO_SHOT) await page.screenshot({ path: process.env.AYLLU_FOTO_SHOT });
  await l('arquivo').setInputFiles('public/vale-ayllu.png');
  await l('salvar').click();
  await expect(l('remover')).toBeVisible();
  assert.notEqual(await page.locator('#conta-avatar img').getAttribute('src'), src);
  await l('remover').click();
  await expect(page.locator('#conta-avatar img')).toHaveCount(0);
  assert.equal(readdirSync(dir).length, 0);
  assert.deepEqual(erros, []);
});
