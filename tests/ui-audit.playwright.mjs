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
      async function config() { await click('#conta-abrir'); await click('#conta-preferencias'); }

      await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15_000 });
      await click('#conta-abrir');
      await click('#btn-som');
      await expect(loc('#btn-som')).toHaveAttribute('aria-pressed', 'true');
      await click('#btn-som');
      await click('#btn-ajuda');
      await expect(loc('#modal-ajuda')).toBeVisible();
      await click('#ajuda-fechar');
      await expect(loc('#modal-ajuda')).toBeHidden();
      await click('#btn-visao-cidade');
      await expect(loc('#btn-visao-cidade')).toHaveClass(/ativa/);
      await expect(loc('#mapa-projetos button:visible')).toHaveCount(1);
      const zoomPan = await loc('#mapa-zoom').textContent();
      await click('#mapa-menos');
      await expect(loc('#mapa-zoom')).not.toHaveText(zoomPan);
      await expect(loc('#mapa-projetos button:visible')).toHaveCount(1);
      await click('#mapa-mais');
      await click('#mapa-focar');
      await expect(loc('#btn-visao-cidade')).not.toHaveClass(/ativa/);
      await expect(loc('#mapa-projetos button:visible')).toHaveCount(1);
      if (await loc('#btn-reabrir-chat').isVisible()) await click('#btn-reabrir-chat');
      await expect(loc('#sel-projeto-chat, #chat-terminal-ativo, #chat-modo-terminal')).toHaveCount(0);
      await click('#btn-topbar-ias');
      await expect(loc('#pop-topbar-ias')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(loc('#btn-topbar-ias')).toBeFocused();
      await click('#btn-toggle-chat');
      await click('#btn-reabrir-chat');
      await expect(loc('#chat-terminal')).toBeHidden();
      await expect(loc('#chat-conversa')).toBeVisible();
      await edit('#modo-pedido', control => control.selectOption('tarefa'));
      await expect(loc('#modo-pedido')).toHaveValue('tarefa');
      await edit('#modo-pedido', control => control.selectOption('chat'));
      await expect(loc('#modo-pedido')).toHaveValue('chat');
      await click('#btn-arqs');
      await expect(loc('#modal-arqs')).toBeVisible();
      await click('[data-close="modal-arqs"]');
      await expect(loc('#modal-arqs')).toBeHidden();
      await expect(loc('#btn-cidade-term')).toHaveCount(0);

      await config();
      await expect(loc('#dock-inf')).toBeHidden();
      await expect(loc('#btn-fw-toggle, [id^="pane-fut-"], #orq-pipeline-diagram')).toHaveCount(0);
      assert.doesNotMatch(await loc('body').innerText(), /em breve|próximas versões/i);
      assert.deepEqual(await loc('.cfg-nav-item .nav-lbl').evaluateAll(items => (
        items.filter(item => item.scrollWidth > item.clientWidth + 1).map(item => item.textContent)
      )), []);
      const panes = await loc('.cfg-nav-item:visible').evaluateAll(items => items.map(item => item.dataset.pane));
      assert.equal(panes.length, 12);
      assert.equal(new Set(panes).size, 12);
      for (const pane of panes) await nav(pane);
      await nav('pane-checklist');
      await click('#btn-ocultar-inicio');
      await expect(loc('[data-pane="pane-checklist"]')).toBeHidden();
      await expect(loc('#pane-geral')).toBeVisible();

      for (const [pane, tabs] of [
        ['pane-geral', ['sub-ger-aparencia', 'sub-ger-notif', 'sub-ger-atalhos', 'sub-ger-dados', 'sub-ger-ui']],
        ['pane-motores', ['pane-mcps', 'sub-mot-contas', 'sub-mot-cota', 'sub-agentes-padroes']],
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

      await expect(loc('#cfg-busca-input')).toHaveCount(1);
      await loc('#cfg-busca-input').fill('termo-inexistente-xyz');
      await expect(loc('#cfg-total-resultados')).toContainText('Nenhuma');
      await loc('#cfg-busca-input').press('Escape');
      await expect(loc('#cfg-resultados')).toBeHidden();
      await expect(loc('#aba-config')).toHaveClass(/aberta/);

      for (const [termo, destino] of [
        ['super forte', '#prune-maximo'],
        ['diretorios extras', '#amb-extrapath'],
        ['tokens por ciclo', '#orq-teto-padrao'],
        ['volume', '#sub-ger-notif #sim-vol'],
        ['transparencia terminal', '#sub-ger-aparencia #apr-terminal'],
        ['fonte dos logs', '#sub-ger-aparencia #apr-fonte-log'],
        ['limpeza automatica', '#sub-ger-dados #amb-limpeza'],
        ['catalogo mcp', '#sec-int-mcp'],
        ['confirmacao antes', '#sub-ger-ui #conf-parar']
      ]) {
        await loc('#cfg-busca-input').fill(termo);
        await expect(loc('#cfg-total-resultados')).toContainText(/resultado/);
        await loc('#cfg-busca-input').press('Enter');
        await expect(loc(destino)).toBeVisible();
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

      await nav('pane-workspaces');
      await click('#pane-artefatos summary');
      await edit('#inp-busca-sessoes', control => control.fill('AGENTS.md'));
      await click('#btn-buscar-sessoes');
      await expect(loc('#res-busca-sessoes')).toContainText('resultado(s)');

      await nav('pane-sandbox');
      await click('#seg-padroes > summary');
      await edit('#seg-novo-padrao', control => control.fill('auditoria-comando-local'));
      await click('#btn-seg-add-padrao');
      await expect(loc('#seg-padroes-chips')).toContainText('auditoria-comando-local');

      await nav('pane-orquestracao');
      await expect(loc('#orq-avancado')).toHaveJSProperty('open', false);
      await click('#orq-avancado > summary');
      await expect(loc('#orq-avancado')).toHaveJSProperty('open', true);
      await expect(loc('#orq-ctxkb')).toBeVisible();
      await expect(loc('#orq-roteamento')).toBeHidden();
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

      await click('#btn-voltar-app');
      await edit('#prune-toggle', control => control.check());
      await click('#btn-topbar-prune');
      await expect(loc('#prune-resumo-estado')).toContainText('Todos os projetos');
      await click('#pop-prune-config');
      await click('#prune-verificar');
      await expect(loc('#prune-python')).toHaveText(/^Python 3\.\d+\.\d+/);
      await expect(loc('#prune-engine')).toHaveText('Ativo');
      await click('#prune-maximo');
      await expect(loc('#confirm-cancel')).toBeFocused();
      await expect(loc('#confirm-msg')).toContainText('afetar as respostas');
      await click('#confirm-cancel');
      await expect(loc('#prune-economico')).toBeChecked();
      for (const modo of ['forte', 'maximo']) {
        await click('#prune-' + modo);
        await click('#confirm-ok');
        await expect(loc('#prune-' + modo)).toBeChecked();
        await expect(loc('#prune-aviso')).toBeVisible();
      }
      await edit('#prune-proxy-toggle', control => control.uncheck());
      await expect(loc('#prune-proxy')).toHaveText('Desligado');
      await click('#prune-testar');
      await expect(loc('#prune-resultado')).toContainText('% de redução');
      await edit('#prune-agente', control => control.selectOption('claude'));
      await click('#prune-aplicar');
      await expect(loc('#prune-hooks')).toContainText('1 instalado');
      const hook = path.join(project, '.claude', 'settings.json');
      assert.match(fs.readFileSync(hook, 'utf8'), /ayllu_hooks.py/);
      await click('#prune-remover');
      await expect(loc('#prune-hooks')).toContainText('0 instalados');
      assert.equal(fs.existsSync(hook), false);

      await click('#btn-voltar-app');
      await expect(loc('#btn-cidade-term')).toHaveCount(0);
      await config();

      await nav('pane-git');
      await click('#btn-git-init');
      await expect.poll(() => fs.existsSync(path.join(project, '.git'))).toBe(true);
      await expect(loc('#btn-git-init')).toBeHidden();
      await click('#btn-git-refresh');

      await nav('pane-atualizacoes');
      await expect(loc('#update-installed')).toHaveText('v' + packageInfo.version);
      const consulta = page.waitForResponse(r => r.url() === base + '/api/updates/check' && r.request().method() === 'POST', { timeout: 15_000 });
      await click('#update-check');
      const status = await (await consulta).json();
      if (status.error === 'rateLimit') {
        t.diagnostic('GitHub limitou a consulta externa. Conferindo aviso e opção de nova tentativa.');
        await expect(loc('#update-status')).toHaveText('O GitHub limitou as verificações. Tente novamente mais tarde.');
        await expect(loc('#update-check')).toBeEnabled();
      } else {
        assert.ok(!status.error, status.error);
        await expect(loc('#update-status')).toHaveText(/versão mais recente|nova versão/i, { timeout: 15_000 });
      }
      await click('atualizações: preferência', loc('label:has(#update-auto)'));
      await expect(loc('#update-auto')).not.toBeChecked();
      await expect(loc('#update-auto')).toBeEnabled();

      await page.reload({ waitUntil: 'domcontentloaded', timeout: 15_000 });
      await config();
      await expect(loc('[data-pane="pane-checklist"]')).toBeHidden();
      await nav('pane-prune');
      await expect(loc('#prune-toggle')).toBeChecked();
      await loc('#cfg-busca-input').fill('proxy');
      await loc('#cfg-busca-local').check();
      await expect(loc('#cfg-lista-resultados button').first()).toContainText('Proxy local de API');
      await loc('#cfg-busca-input').press('Escape');
      await expect(loc('#prune-maximo')).toBeChecked();
      await expect(loc('#prune-proxy-toggle')).not.toBeChecked();
      await nav('pane-atualizacoes');
      await expect(loc('#update-auto')).toBeEnabled();
      await expect(loc('#update-auto')).not.toBeChecked();
      await nav('pane-motores');
      await click('#btn-nova-conta');
      await click('[data-con-tab="api"]');
      await click('#btn-con-api-confirmar');
      await expect(loc('#con-api-erro')).toContainText('Selecione');
      await loc('#con-api-provedor').selectOption('openai');
      await expect(loc('#con-api-marca img')).toHaveAttribute('src', '/ai/openai.svg');
      await loc('#con-api-modelo').fill('anthropic/claude-3.7-sonnet');
      await expect(loc('#con-modelo-marca img')).toHaveAttribute('src', '/ai/claude.svg');
      await loc('#con-api-key').fill('teste-local');
      await loc('#con-api-provedor').selectOption('ollama');
      await expect(loc('#con-api-marca img')).toHaveAttribute('src', '/ai/ollama.svg');
      await expect(loc('#con-modelo-marca img')).toHaveAttribute('src', '/ai/qwen.svg');
      await expect(loc('#con-api-key')).toHaveValue('');
      await expect(loc('#con-api-key-wrap')).toBeHidden();
      await click('#btn-con-api-confirmar');
      await expect(loc('#ias-label')).toHaveText('1 IA');
      await expect(loc('#ias-icons img')).toHaveAttribute('src', '/ai/qwen.svg');
      await expect(loc('#cfg-statusbar')).toHaveCount(0);
      await expect(loc('#contas-api img')).toHaveAttribute('src', '/ai/qwen.svg');
      await click('[data-desconectar-api]');
      await click('#confirm-cancel');
      await expect(loc('#contas-api')).toContainText('Ollama');
      await nav('pane-geral');
      await sub('sub-ger-ui');
      await click('salvar manualmente', loc('label:has(#amb-autosave)'));
      await expect(loc('#amb-autosave')).not.toBeChecked();
      await sub('sub-ger-aparencia');
      await edit('#apr-terminal', control => control.press('End'));
      await edit('#apr-agentes', control => control.press('Home'));
      await expect(loc('#apr-terminal-valor')).toHaveText('45%');
      await expect(loc('#painel-esq')).toHaveCSS('background-color', 'rgb(19, 20, 23)');
      await expect(loc('#painel-cmd')).toHaveCSS('background-color', 'rgba(19, 20, 23, 0.55)');
      await page.emulateMedia({ contrast: 'more' });
      await expect(loc('#apr-terminal')).toBeDisabled();
      await expect(loc('#painel-cmd')).toHaveCSS('background-color', 'rgb(23, 25, 28)');
      await page.emulateMedia({ contrast: 'no-preference' });
      await expect(loc('#apr-terminal')).toBeEnabled();
      await nav('pane-motores');
      await sub('pane-mcps');
      await click('[data-integ-tab="mcps"]');
      await click('#btn-novo-mcp');
      await expect(loc('#mcp-ed-nome')).toHaveValue('');
      await click('[data-mmodo="catalogo"]');
      await expect(loc('#mcp-sec-catalogo')).toBeVisible();
      await click('[data-mmodo="custom"]');
      await loc('#mcp-ed-nome').fill('MCP de auditoria');
      await click('[data-mmodo="custom"]');
      await expect(loc('#mcp-ed-nome')).toHaveValue('MCP de auditoria');
      await loc('#mcp-ed-cmd').fill('node');
      await loc('#mcp-ed-escopo').selectOption('atlas');
      await click('#btn-mcp-salvar');
      await expect(loc('#mcp-lista-box')).toContainText('MCP de auditoria');
      await click('[data-mcp-edit]');
      await expect(loc('#mcp-ed-cmd')).toHaveValue('node');
      await loc('#mcp-ed-desc').fill('Teste local');
      await click('#btn-mcp-salvar');
      await click('[data-mcp-test]');
      await expect(loc('#mcp-descoberta-confirmar')).toBeVisible();
      await click('#mcp-cancelar-descoberta');
      await expect(loc('#mcp-descoberta-confirmar')).toBeHidden();
      await nav('pane-agentes');
      await click('#btn-novo-agente');
      await click('#na-modo-tabs [data-modo="auto"]');
      await click('#btn-na-sugerir-lacuna');
      await expect(loc('#na-auto-banner')).toContainText('Lacuna');
      await loc('#na-auto-objetivo').fill('Testes de frontend');
      await click('#btn-na-gerar-auto');
      await expect(loc('#na-auto-banner')).toContainText('Sugestão');
      await loc('#na-nome').fill('Agente Atlas');
      await click('#btn-na-confirmar');
      await expect(loc('#cfg-ag-roster')).toContainText('Agente Atlas');
      await nav('pane-skills');
      await sub('sub-sk-lib');
      await click('#btn-nova-skill');
      await loc('#sk-ed-titulo').fill('Auditoria Atlas');
      await loc('#sk-ed-conteudo').fill('Verificar os testes');
      await click('#btn-sk-ed-salvar');
      await loc('#inp-busca-skills').fill('Auditoria Atlas');
      await click('[data-sk-edit]');
      await loc('#sk-ed-desc').fill('Teste de persistência');
      await click('#btn-sk-ed-salvar');
      await click('[data-sk-dup]');
      await click('skill: excluir cópia', loc('.skill-card').filter({ hasText: '(Cópia)' }).locator('[data-sk-del]'));
      await click('#confirm-ok');
      await expect(loc('.skill-card:visible')).toHaveCount(1);
      await click('#btn-salvar-manual');
      await expect(loc('#btn-salvar-manual')).toBeEnabled();
      await expect(loc('#cfg-save-indicator')).toHaveText('');
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 15_000 });
      await config();
      await nav('pane-skills');
      await expect(loc('#sub-sk-lib')).toContainText('Auditoria Atlas');
      await nav('pane-agentes');
      await expect(loc('#cfg-ag-roster')).toContainText('Agente Atlas');
      await nav('pane-motores');
      await sub('pane-mcps');
      await click('[data-integ-tab="mcps"]');
      await expect(loc('#mcp-lista-box')).toContainText('MCP de auditoria');
      await click('[data-mcp-del]');
      await click('#confirm-ok');
      await expect(loc('#mcp-lista-box')).not.toContainText('MCP de auditoria');
      await nav('pane-geral');
      await sub('sub-ger-aparencia');
      await expect(loc('#apr-terminal')).toHaveValue('45');
      await expect(loc('#apr-agentes')).toHaveValue('0');
      await click('#apr-restaurar-paineis');
      await expect(loc('#apr-terminal')).toHaveValue('15');
      await expect(loc('#apr-agentes')).toHaveValue('15');
      await expect(loc('#apr-restaurar-paineis')).toBeDisabled();
      await sub('sub-ger-ui');
      await expect(loc('#amb-autosave')).not.toBeChecked();
      await click('restaurar salvamento automático', loc('label:has(#amb-autosave)'));
      await expect(loc('#amb-autosave')).toBeChecked();
      await expect(loc('#btn-salvar-manual')).toBeHidden();
      await click('#btn-voltar-app');
      await click('#btn-topbar-ias');
      await expect(loc('#pop-topbar-ias-body .topbar-ias-item img').first()).toHaveAttribute('src', '/ai/qwen.svg');
      await click('[data-ias-desconectar]');
      await expect(loc('#pop-topbar-ias')).toBeHidden();
      await expect(loc('#confirm-msg')).toContainText('Ollama');
      await click('#confirm-cancel');
      await expect(loc('#ias-label')).toHaveText('1 IA');
      await click('#btn-topbar-ias');
      await click('#btn-pop-ias-cfg');
      await expect(loc('#contas-api')).toBeVisible();
      await click('[data-desconectar-api]');
      await click('#confirm-ok');
      await expect(loc('#sec-contas-api')).toBeHidden();
      await expect(loc('#ias-label')).toHaveText('Sem IA');
      if (width === 1024) {
        const en = await browser.newPage({ locale: 'en-US', viewport: { width, height: 900 } });
        en.on('pageerror', error => errors.push(error.message));
        en.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
        await en.goto(base, { waitUntil: 'domcontentloaded', timeout: 15_000 });
        await en.locator('#conta-abrir').click();
        await en.locator('#conta-preferencias').click();
        await expect(en.locator('[data-pane="pane-atualizacoes"] .nav-lbl')).toHaveText('Updates');
        await expect(en.locator('[data-pane="pane-motores"] .nav-lbl')).toHaveText('AI connections');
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
