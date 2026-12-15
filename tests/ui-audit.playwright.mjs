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
import packageInfo from '../package.json' with { type: 'json' };

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const { chromium, expect } = require(process.env.AYLLU_PLAYWRIGHT_MODULE || '@playwright/test');

for (const width of [1280, 1024]) {
  test(`Ayllu real em ${width}px`, { timeout: 100_000 }, async t => {
    const work = fs.mkdtempSync(path.join(tmpdir(), 'ayllu-ui-audit-'));
    t.after(() => fs.rmSync(work, { recursive: true, force: true }));
    const dataDir = path.join(work, 'data');
    const project = path.join(work, 'project');
    fs.mkdirSync(project);
    fs.writeFileSync(path.join(project, 'README.md'), '# Atlas\n');
    fs.writeFileSync(path.join(project, 'audit.test.cjs'), `
const { test } = require('node:test');
for (let i = 0; i < 80; i++) test('local PRUNE check ' + i, () => {});
`);
    const cfg = criarConfigLimpa();
    cfg.projetos = [{ id: 'atlas', lote: 0, nome: 'Atlas', pasta: project, porte: 'estudio', agentes: [] }];
    const db = abrirBancoAyllu({ dataDir });
    db.salvarConfigCompleta(cfg);
    db.salvarOnboarding('pulado');
    db.fechar();

    const listener = net.createServer().listen(0, '127.0.0.1');
    await once(listener, 'listening');
    const { port } = listener.address();
    await new Promise(resolve => listener.close(resolve));
    const base = 'http://127.0.0.1:' + port;
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const server = spawn(process.execPath, ['server.js'], {
      cwd: root,
      env: {
        ...env,
        AYLLU_DATA_DIR: dataDir,
        AYLLU_HOST: '127.0.0.1',
        AYLLU_PORT: String(port),
        AYLLU_ELECTRON_IMPORT: '0',
        AYLLU_SESSION_TOKEN: randomBytes(32).toString('hex')
      }
    });
    let stderr = '';
    server.stderr.on('data', data => { stderr += data; });
    server.stdout.resume();
    let browser;
    const errors = [];
    const visited = new Set();
    const actions = new Set();
    try {
      await expect.poll(async () => {
        if (server.exitCode !== null) throw new Error(stderr);
        return (await fetch(base + '/api/health').catch(() => null))?.status;
      }).toBe(200);
      browser = await chromium.launch({ channel: process.env.AYLLU_PLAYWRIGHT_CHANNEL || undefined });
      const page = await browser.newPage({ locale: 'pt-BR', viewport: { width, height: 900 } });
      page.setDefaultTimeout(3000);
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
      page.on('requestfailed', req => {
        if (req.failure()?.errorText !== 'net::ERR_ABORTED') errors.push(req.failure()?.errorText + ' ' + req.url());
      });
      page.on('response', res => { if (res.status() >= 400) errors.push(res.status() + ' ' + res.url()); });
      page.on('websocket', ws => ws.on('socketerror', error => errors.push(error)));
      const loc = selector => page.locator(selector);
      async function click(selector, target = loc(selector)) {
        await target.click();
        actions.add(selector);
      }
      async function edit(selector, action) {
        await action(loc(selector));
        actions.add(selector);
      }
      async function nav(pane) {
        await click(`[data-pane="${pane}"]`);
        await expect(loc('#' + pane)).toBeVisible();
        visited.add(pane);
      }
      async function sub(key, target = key) {
        await click(`[data-sub="${key}"]`);
        await expect(loc('#' + target)).toBeVisible();
        visited.add(key);
      }
      async function config() { await click('#tab-btn-config'); }

      await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15_000 });
      await click('#btn-ajuda');
      await expect(loc('#modal-ajuda')).toBeVisible();
      await click('#ajuda-fechar');
      await expect(loc('#modal-ajuda')).toBeHidden();
      await click('#btn-visao-cidade');
      await expect(loc('#btn-visao-cidade')).toHaveClass(/ativa/);
      await click('#btn-visao-cidade');
      if (await loc('#btn-reabrir-chat').isVisible()) await click('#btn-reabrir-chat');
      await click('#btn-toggle-chat');
      await click('#btn-reabrir-chat');
      await click('#chat-modo-terminal');
      await expect(loc('#chat-terminal')).toBeVisible();
      await click('#chat-modo-chat');
      await expect(loc('#chat-conversa')).toBeVisible();
      await edit('#modo-pedido', control => control.selectOption('tarefa'));
      await expect(loc('#modo-pedido')).toHaveValue('tarefa');
      await edit('#modo-pedido', control => control.selectOption('chat'));
      await expect(loc('#modo-pedido')).toHaveValue('chat');
      await click('#btn-arqs');
      await expect(loc('#modal-arqs')).toBeVisible();
      await click('[data-close="modal-arqs"]');
      await expect(loc('#modal-arqs')).toBeHidden();
      await click('#btn-cidade-term');
      await expect(loc('#fw-window')).toHaveAttribute('aria-hidden', 'false');
      await click('#fw-btn-add');
      await click('#fw-btn-max');
      await click('#fw-btn-max');
      await click('#fw-btn-min');
      await expect(loc('#fw-window')).toHaveAttribute('aria-hidden', 'true');

      await config();
      await expect(loc('#dock-inf')).toBeHidden();
      await expect(loc('#btn-fw-toggle, [id^="pane-fut-"], #orq-pipeline-diagram')).toHaveCount(0);
      assert.doesNotMatch(await loc('body').innerText(), /em breve|próximas versões/i);
      assert.deepEqual(await loc('.cfg-nav-item .nav-lbl').evaluateAll(items => (
        items.filter(item => item.scrollWidth > item.clientWidth + 1).map(item => item.textContent)
      )), []);
      const panes = await loc('.cfg-nav-item:visible').evaluateAll(items => items.map(item => item.dataset.pane));
      assert.equal(panes.length, 13);
      assert.equal(new Set(panes).size, 13);
      for (const pane of panes) await nav(pane);
      await nav('pane-checklist');
      await click('#btn-ocultar-inicio');
      await expect(loc('[data-pane="pane-checklist"]')).toBeHidden();
      await expect(loc('#pane-geral')).toBeVisible();

      for (const [pane, tabs] of [
        ['pane-geral', ['sub-ger-notif', 'sub-ger-atalhos', 'sub-ger-ui']],
        ['pane-motores', ['pane-mcps', 'sub-mot-contas']],
        ['pane-preferencias-agentes', ['sub-mot-cota', 'sub-agentes-padroes']],
        ['pane-skills', ['sub-sk-macros', 'sub-sk-lib']]
      ]) {
        await nav(pane);
        for (const tab of tabs) {
          await sub(tab);
          if (tab === 'pane-mcps') {
            for (const section of ['mcps', 'provedores']) {
              const selector = `[data-integ-tab="${section}"]`;
              await click(selector);
              await expect(loc(selector)).toHaveClass(/ativa/);
              visited.add('integ-' + section);
            }
          }
        }
      }

      await nav('pane-agentes');
      await click('#btn-novo-agente');
      await expect(loc('#modal-novo-agente')).toBeVisible();
      await click('agente: cancelar', loc('#modal-novo-agente').getByRole('button', { name: 'Cancelar' }));
      await expect(loc('#modal-novo-agente')).toBeHidden();

      await nav('pane-skills');
      await sub('sub-sk-lib');
      await click('#btn-nova-skill');
      await expect(loc('#modal-skill-editor')).toBeVisible();
      await click('skill: cancelar', loc('#modal-skill-editor').getByRole('button', { name: 'Cancelar' }));
      await expect(loc('#modal-skill-editor')).toBeHidden();
      await click('#btn-criar-agentesmd');
      await expect.poll(() => fs.existsSync(path.join(project, 'AGENTS.md'))).toBe(true);

      await nav('pane-artefatos');
      await edit('#inp-busca-sessoes', control => control.fill('AGENTS.md'));
      await click('#btn-buscar-sessoes');
      await expect(loc('#res-busca-sessoes')).toContainText('resultado(s)');

      await nav('pane-sandbox');
      await edit('#seg-novo-padrao', control => control.fill('auditoria-comando-local'));
      await click('#btn-seg-add-padrao');
      await expect(loc('#seg-padroes-chips')).toContainText('auditoria-comando-local');

      await nav('pane-orquestracao');
      await expect(loc('#orq-avancado')).toHaveJSProperty('open', false);
      await click('#orq-avancado > summary');
      await expect(loc('#orq-avancado')).toHaveJSProperty('open', true);
      await edit('#orq-modo-regex', control => control.check());
      await expect(loc('#orq-modo-regex')).toBeChecked();
      await edit('#orq-modo-regex', control => control.uncheck());
      await click('#orq-avancado > summary');
      await expect(loc('#orq-avancado')).toHaveJSProperty('open', false);

      await nav('pane-workspaces');
      await click('[data-editar-prj="atlas"]');
      await click('#prj-tab-execucoes');
      await expect(loc('#prj-painel-execucoes')).toBeVisible();
      visited.add('projeto-execucoes');
      await click('#prj-tab-detalhes');
      await expect(loc('#prj-painel-detalhes')).toBeVisible();
      visited.add('projeto-detalhes');
      await click('#prj-tab-memoria');
      await expect(loc('#prj-painel-memoria')).toBeVisible();
      visited.add('projeto-memoria');
      await click('#prj-memoria-criar');
      await edit('#prj-memoria-titulo', control => control.fill('Validação Atlas'));
      await edit('#prj-memoria-categoria', control => control.selectOption('rules'));
      await edit('#prj-memoria-conteudo', control => control.fill('A oficina usa serialização.'));
      await click('#prj-memoria-salvar');
      const row = loc('#prj-memoria-lista [data-memoria-id]').filter({ hasText: 'Validação Atlas' });
      await click('memória: fixar', row.getByRole('button', { name: 'Fixar', exact: true }));
      await expect(row.getByRole('button', { name: 'Desafixar', exact: true })).toBeVisible();
      await edit('#prj-memoria-busca', control => control.fill('serializacao'));
      await expect(row).toBeVisible();
      await click('memória: editar', row.getByRole('button', { name: 'Editar', exact: true }));
      await edit('#prj-memoria-conteudo', control => control.fill('A oficina usa transações.'));
      await click('#prj-memoria-salvar');
      await expect(row).toHaveCount(0);
      await edit('#prj-memoria-busca', control => control.fill('transacoes'));
      await expect(row).toContainText('transações');
      const memoryPath = await loc('#prj-memoria-pasta').innerText();
      assert.match(fs.readFileSync(path.join(memoryPath, 'rules.md'), 'utf8'), /transações/);
      await click('memória: excluir', row.getByRole('button', { name: /Excluir|Apagar/ }));
      await click('#confirm-ok');
      await expect(row).toHaveCount(0);
      assert.doesNotMatch(fs.readFileSync(path.join(memoryPath, 'rules.md'), 'utf8'), /transações/);

      await nav('pane-prune');
      await click('#prune-verificar');
      await expect(loc('#prune-python')).toHaveText(/^Python 3\.\d+\.\d+/);
      await edit('#prune-toggle', control => control.check());
      await expect(loc('#prune-engine')).toHaveText('Ativo');
      await edit('#prune-agente', control => control.selectOption('claude'));
      await click('#prune-aplicar');
      await expect(loc('#prune-hooks')).toContainText('1 instalado');
      const hook = path.join(project, '.claude', 'settings.json');
      assert.match(fs.readFileSync(hook, 'utf8'), /ayllu_hooks.py/);
      await click('#prune-remover');
      await expect(loc('#prune-hooks')).toContainText('0 instalados');
      assert.equal(fs.existsSync(hook), false);

      await click('#btn-voltar-app');
      await click('#btn-cidade-term');
      await edit('#fw-term-input', async control => {
        await control.fill('node --test --test-reporter=tap audit.test.cjs');
        await control.press('Enter');
      });
      await expect(loc('#fw-term-out')).toContainText(/passing tests omitted/, { timeout: 15_000 });
      await click('#fw-term-limpar');
      await expect(loc('#fw-term-out')).not.toContainText(/passing tests omitted/);
      await click('#fw-btn-add');
      await click('[data-fw-act="new-md"]');
      await edit('#fw-md-nome', control => control.fill('audit-note.md'));
      await edit('#fw-md-textarea', control => control.fill('# Nota real de auditoria'));
      await click('#fw-md-salvar');
      const notePath = path.join(project, '.ayllu', 'notas', 'audit-note.md');
      await expect.poll(() => fs.existsSync(notePath)).toBe(true);
      assert.match(fs.readFileSync(notePath, 'utf8'), /Nota real de auditoria/);
      await click('#fw-md-modo');
      await expect(loc('#fw-body')).toContainText('Nota real de auditoria');
      await click('#fw-btn-min');
      await config();
      await nav('pane-prune');
      await expect(loc('#prune-metricas')).toContainText('1 execução');

      await nav('pane-git');
      await click('#btn-git-init');
      await expect.poll(() => fs.existsSync(path.join(project, '.git'))).toBe(true);
      await expect(loc('#btn-git-init')).toBeHidden();
      await click('#btn-git-refresh');

      await nav('pane-atualizacoes');
      await expect(loc('#update-installed')).toHaveText('v' + packageInfo.version);
      await click('#update-check');
      await expect(loc('#update-status')).toHaveText(/versão mais recente|nova versão/i, { timeout: 15_000 });
      await click('atualizações: preferência', loc('label:has(#update-auto)'));
      await expect(loc('#update-auto')).not.toBeChecked();
      await expect(loc('#update-auto')).toBeEnabled();

      await page.reload({ waitUntil: 'domcontentloaded', timeout: 15_000 });
      await config();
      await expect(loc('[data-pane="pane-checklist"]')).toBeHidden();
      await nav('pane-prune');
      await expect(loc('#prune-toggle')).toBeChecked();
      await nav('pane-atualizacoes');
      await expect(loc('#update-auto')).toBeEnabled();
      await expect(loc('#update-auto')).not.toBeChecked();
      if (width === 1024) {
        const en = await browser.newPage({ locale: 'en-US', viewport: { width, height: 900 } });
        en.on('pageerror', error => errors.push(error.message));
        en.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
        await en.goto(base, { waitUntil: 'domcontentloaded', timeout: 15_000 });
        await en.locator('#tab-btn-config').click();
        await expect(en.locator('[data-pane="pane-atualizacoes"] .nav-lbl')).toHaveText('Updates');
        await expect(en.locator('[data-pane="pane-motores"] .nav-lbl')).toHaveText('Providers & CLIs');
        await en.locator('[data-pane="pane-orquestracao"]').click();
        await expect(en.locator('#orq-avancado > summary')).toHaveText('Advanced');
        assert.deepEqual(await en.locator('.cfg-nav-item .nav-lbl').evaluateAll(items => (
          items.filter(item => item.scrollWidth > item.clientWidth + 1).map(item => item.textContent)
        )), []);
        await en.close();
      }
      assert.deepEqual(errors, []);
      t.diagnostic(JSON.stringify({ width, tabs: visited.size, controls: actions.size, errors: errors.length }));
    } catch (error) {
      console.error('Última aba:', [...visited].at(-1), 'controles:', actions.size, 'erros:', errors, stderr.slice(-1000));
      throw error;
    } finally {
      await browser?.close();
      if (server.exitCode === null) {
        const stopped = once(server, 'exit');
        server.kill();
        await stopped;
      }
    }
  });
}
