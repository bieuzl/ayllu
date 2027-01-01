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
import { criarAuditoriaAgentes } from '../build-ts/src/services/agent-audit.js';
import { criarConfigLimpa } from '../build-ts/src/config/settings.js';
import { gerarEquipePorPorte } from '../build-ts/src/config/project-presets.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const { chromium, expect } = require(process.env.AYLLU_PLAYWRIGHT_MODULE || '@playwright/test');

async function abrirAyllu(t) {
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
  const audit = criarAuditoriaAgentes(db.db, () => {});
  for (const [agenteId, agente, estado] of [['atlas_dev1', 'Dev I', 'ok'], ['atlas_qa1', 'QA', 'erro']]) {
    audit.iniciar({ projetoId: 'atlas', execucaoId: agenteId, agenteId, agente, inicio: Date.now(), motor: 'Local', tipo: 'tarefa' });
    audit.consumo(agenteId, 32, true);
    audit.finalizar(agenteId, estado);
    audit.arquivos(agenteId, { arquivos: [{ caminho: 'arquivo-de-atlas.txt', estado: 'novo' }], cobertura: 'parcial' });
  }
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
  await expect(loc('#projeto-hud-nome')).toHaveText('atlas');
  await expect(loc('#abertura')).toBeHidden();
  return { page, loc, click, errors };
}

test('Atalhos, paleta de comandos, arquivos e atividade sem o botão Ferramentas legado', { timeout: 45000 }, async t => {
  const { page, loc, click, errors } = await abrirAyllu(t);
  await expect(loc('#btn-cidade-term')).toHaveCount(0);
  await click('#sel-projeto-hud');
  await click('[data-abrir-projeto=atlas]');
  const setor = loc('#lista-salas .grupo-sala').first();
  const titulo = setor.locator('.grupo-titulo');
  const agente = setor.locator('.card-agente').first();
  const nome = await agente.locator('.ag-nome').innerText();
  await titulo.click();
  await expect(agente).toBeHidden();
  await loc('#busca').fill(nome);
  await expect(agente).toBeVisible();
  await expect(loc('#ag-total')).toHaveText('1');
  await titulo.click();
  await expect(agente).toBeHidden();
  await titulo.click();
  await expect(agente).toBeVisible();
  await loc('#busca').fill('');
  await expect(titulo).toHaveAttribute('aria-expanded', 'false');
  await titulo.press('Enter');
  await expect(agente).toBeVisible();

  await click('#comandos-hud');
  await expect(loc('#cmdk-input')).toBeFocused();
  for (let i = 0; i < 14; i++) await loc('#cmdk-input').press('ArrowDown');
  await expect(loc('#cmdk-list .ativo')).toBeInViewport({ ratio: 0.95 });
  await page.keyboard.press('Escape');
  await expect(loc('#comandos-hud')).toBeFocused();
  await click('#btn-arqs');
  await expect(loc('#arqs-lista input')).toBeFocused();
  await loc('#arqs-lista button').filter({ hasText: 'README.md' }).click();
  await expect(loc('#arqs-conteudo')).toContainText('Pasta atlas');
  await click('[data-close="modal-arqs"]');
  await expect(loc('#btn-arqs')).toBeFocused();
  await click('#ativ-toggle');
  await click('#btn-ativ-limpar');
  await expect(loc('#log .log-row')).toHaveCount(0);
  await click('#ativ-toggle');
  await click('#btn-opcoes');
  await click('#btn-comandos');
  await loc('#cmdk-input').fill('Auditoria');
  await loc('#cmdk-input').press('Enter');
  const linhas = loc('#auditoria-lista [data-execucao]');
  await expect(linhas).toHaveCount(2);
  await loc('#auditoria-agente').selectOption('atlas_qa1');
  await expect(linhas).toHaveCount(1);
  await expect(loc('#auditoria-detalhe')).toContainText('estimativa');
  await loc('#auditoria-estado').selectOption('ok');
  await expect(linhas).toHaveCount(0);
  await click('#auditoria-limpar');
  await expect(linhas).toHaveCount(2);
  await page.setViewportSize({ width: 650, height: 650 });
  await linhas.first().click();
  await expect(loc('#auditoria-arquivos')).toContainText('arquivo-de-atlas.txt');
  await expect(loc('#auditoria-arquivos')).toBeVisible();
  await click('#auditoria-voltar');
  await expect(linhas.first()).toBeVisible();
  await click('#auditoria-fechar');
  await page.setViewportSize({ width: 1280, height: 800 });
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
  await click('#btn-ativ-auditoria');
  await expect(loc('#auditoria-vazio')).toContainText('Nenhuma execução registrada');
  await expect(loc('#auditoria-agentes')).not.toContainText('arquivo-de-atlas.txt');
  assert.deepEqual(errors, []);
});

test('Arquivos e paleta mantêm o foco no diálogo e o devolvem ao acionador', async t => {
  const { page, loc, errors } = await abrirAyllu(t);
  for (const [acionador, dialogo, filtro] of [
    ['#btn-arqs', '#modal-arqs', '#arqs-lista input'],
    ['#comandos-hud', '#modal-cmdk', '#cmdk-input']
  ]) {
    await loc(acionador).press('Enter');
    await expect(loc(filtro)).toBeFocused();
    await expect(loc(dialogo + ':modal')).toBeVisible();
    if(dialogo==='#modal-arqs'){
      const arquivo=loc('#arqs-lista [data-arquivo="README.md"]');
      await arquivo.focus();
      await page.evaluate(async()=>{
        const {arvore}=await import('/inspection.js');
        arvore(document.querySelector('#arqs-lista .insp-arvore'),['README.md','outro.txt']);
      });
      await expect(arquivo).toBeFocused();
      await loc(filtro).focus();
    }
    for (const tecla of ['Tab', 'Shift+Tab']) {
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press(tecla);
        // O Chrome também pode focar a própria barra de endereço durante a volta.
        assert.ok(await loc(dialogo).evaluate(el => !document.hasFocus() || el.contains(document.activeElement)));
      }
    }
    await page.keyboard.press('Escape');
    await expect(loc(dialogo)).toBeHidden();
    await expect(loc(acionador)).toBeFocused();
  }
  assert.deepEqual(errors, []);
});

test('Acessibilidade da cidade, menus e configurações em 16 estados', { timeout: 90000 }, async t => {
  const { page, loc, click, errors } = await abrirAyllu(t);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'));
  const problemas = [];
  async function conferir(tela) {
    await page.evaluate(() => Promise.all(document.getAnimations()
      .filter(anim => Number.isFinite(anim.effect?.getComputedTiming().endTime))
      .map(anim => anim.finished.catch(() => {}))));
    const violacoes = await page.evaluate(async () => {
      const { violations } = await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }
      });
      return violations.map(v => ({ regra: v.id, elementos: v.nodes.map(n => n.target) }));
    });
    if (violacoes.length) problemas.push({ tela, violacoes });
    if (process.env.AYLLU_SCREENSHOTS) {
      await page.screenshot({ path: path.join(process.env.AYLLU_SCREENSHOTS, tela + '.png') });
    }
  }
  await conferir('cidade');
  for (const [botao, painel] of [
    ['btn-arqs', 'modal-arqs'], ['comandos-hud', 'modal-cmdk'], ['btn-topbar-ias', 'pop-topbar-ias'],
    ['btn-topbar-prune', 'pop-prune'], ['atlas-abrir', 'atlas']
  ]) {
    await click('#' + botao);
    await expect(loc('#' + painel)).toBeVisible();
    await conferir(painel);
    await page.keyboard.press('Escape');
    await expect(loc('#' + painel)).toBeHidden();
    await expect(loc('#' + botao)).toBeFocused();
  }
  await click('#tab-btn-config');
  await conferir('config');
  for (const aba of ['geral', 'agentes', 'motores', 'skills', 'git', 'orquestracao', 'prune', 'sandbox', 'workspaces']) {
    await click('[data-pane="pane-' + aba + '"]');
    await expect(loc('#pane-' + aba)).toBeVisible();
    if (aba === 'agentes') {
      for (const campo of ['nome', 'especializacao', 'papel', 'sala', 'conta']) {
        await expect(loc('[data-ak="' + campo + '"]')).toHaveAccessibleName(/\S/);
      }
    }
    await conferir(aba);
  }
  assert.deepEqual(problemas, []);
  assert.deepEqual(errors, []);
});
