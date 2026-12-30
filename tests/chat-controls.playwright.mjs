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

for (const width of [1440, 1024]) {
  test(`Agentes, chat, fila e execução em ${width}px`, { timeout: 100_000 }, async t => {
    const work = fs.mkdtempSync(path.join(tmpdir(), 'ayllu-chat-'));
    t.after(() => fs.rmSync(work, { recursive: true, force: true }));
    const dataDir = path.join(work, 'data');
    const project = path.join(work, 'project');
    const secondProject = path.join(work, 'beta');
    fs.mkdirSync(project);
    fs.mkdirSync(secondProject);
    const cfg = criarConfigLimpa();
    cfg.comandosRapidos = [{titulo:'Revisar', prompt:'Verifique o código', salaAlvo:'core'}];
    const script = path.join(project, 'fake.cjs');
    fs.writeFileSync(script, [
      "const texto = process.argv.slice(2).join(' ');",
      "if (texto.includes('lento')) {",
      "  console.log('Iniciando tarefa longa');",
      "  setTimeout(() => console.log('Resposta tardia'), 15000);",
      "} else {",
      "  console.log('Resposta local');",
      "}"
    ].join('\n'));
    cfg.contas = [{id:'A',adapter:'cli',nome:'IA local de teste',comando:process.execPath,args:[script]}];
    cfg.projetos = [
      { id: 'atlas', lote: 0, nome: 'Atlas', pasta: project, porte: 'agencia', agentes: gerarEquipePorPorte('agencia','atlas','A','A') },
      { id: 'beta', lote: 1, nome: 'Beta', pasta: secondProject, porte: 'estudio', agentes: gerarEquipePorPorte('estudio','beta','A','A') }
    ];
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
      await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15_000 });

      await expect(loc('#env')).toBeEnabled();
      await click('#btn-toggle-esq');
      await click('#btn-reabrir-esq');
      await loc('#busca').fill('Backend Alfa');
      await expect(loc('[data-card-agente]')).toHaveCount(1);
      await loc('#busca').clear();
      await loc('#filtros-bar').selectOption('dormindo');
      await expect(loc('[data-card-agente]')).toHaveCount(0);
      await click('#ag-limpar-filtro');
      await expect(loc('[data-card-agente]')).toHaveCount(9);

      if (await loc('#btn-reabrir-chat').isVisible()) await click('#btn-reabrir-chat');
      await click('#btn-cmd-expandir');
      await expect(loc('#painel-cmd')).toHaveClass(/expandido/);
      await page.keyboard.press('Escape');
      await expect(loc('#painel-cmd')).not.toHaveClass(/expandido/);
      await loc('#t').fill('/');
      await click('#campus-quick-cmds button');
      await expect(loc('#t')).toHaveValue('Verifique o código');
      await expect(loc('#sala-alvo')).toHaveValue('core');
      await click('#chat-destino');
      await click('#chat-opcoes-btn');
      await click('#rev');
      await expect(loc('#orq-revisao')).toBeChecked();
      await click('#rev');
      await page.keyboard.press('Escape');
      await expect(loc('#chat-opcoes')).toBeHidden();
      await expect(loc('#chat-modo-terminal')).toHaveCount(0);
      await page.context().grantPermissions(['clipboard-write'], { origin:base });
      await loc('#modo-pedido').selectOption('isolada');
      await expect(loc('#env')).toHaveText('Abrir ficha');
      await loc('#t').fill('Melhore o frete');
      await loc('#t').press('Enter');
      await expect(loc('#ficha-pedido')).toHaveValue('Melhore o frete');
      await page.keyboard.press('Escape');
      await expect(loc('#modal-fichas-entrega')).toBeHidden();
      await expect(loc('#t')).toHaveValue('Melhore o frete');
      await loc('#t').fill('A'.repeat(4001));
      await click('#env');
      await expect(loc('#cmd-aviso-pronto')).toContainText('4000 caracteres');
      await expect(loc('#modal-fichas-entrega')).toBeHidden();
      await loc('#modo-pedido').selectOption('chat');
      await expect(loc('#env')).toHaveText('Enviar');
      await loc('#t').fill('Como funciona o Ayllu?');
      await click('#env');

      await expect(loc('#chat-feed')).toContainText('Resposta local', { timeout: 10_000 });
      await expect(loc('#chat-detalhes')).toBeHidden();
      const detalhesResposta = loc('#chat-feed .chat-ver-execucao').first();
      await expect(detalhesResposta).toBeVisible();
      await click('#chat-feed .chat-ver-execucao', detalhesResposta);
      await expect(loc('#chat-terminal')).toBeVisible();
      await expect(loc('#chat-terminal-status')).toContainText('Concluído');
      await expect(loc('#chat-terminal-saida')).toContainText('Resposta local');
      await click('#chat-terminal-copiar');
      await expect(loc('#chat-terminal-feedback')).toHaveText('Saída copiada');
      await click('#chat-terminal-voltar');
      await expect(loc('#chat-terminal')).toBeHidden();

      await loc('#t').fill('Pedido lento em execução');
      await click('#env');

      await expect(loc('#env')).toHaveText('Enfileirar');
      await loc('#t').fill('Mais uma pergunta');
      await click('#env');
      await expect(loc('#chat-abrir-fila')).toHaveText('1 na fila');
      await loc('#t').fill('Segunda pergunta');
      await click('#env');
      await expect(loc('#chat-abrir-fila')).toHaveText('2 na fila');
      await click('#chat-abrir-fila');
      const linhas = loc('#fila-pendentes li');
      await expect(loc('#fila-atual')).toContainText('Pedido lento em execução');
      await expect(linhas).toHaveCount(2);
      await expect(linhas.first().locator('[data-acao=subir]')).toBeDisabled();
      await linhas.last().locator('[data-acao=subir]').click();
      await expect(linhas.first()).toContainText('Segunda pergunta');
      await linhas.first().locator('[data-acao=cancelar]').click();
      await expect(loc('#fila-projeto [data-acao=confirmar]')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(linhas).toHaveCount(2);
      await linhas.first().locator('[data-acao=cancelar]').click();
      await click('#fila-projeto [data-acao=confirmar]');
      await expect(linhas).toHaveCount(1);
      await expect(linhas.first()).toContainText('Mais uma pergunta');
      await expect(loc('#fila-atual')).toContainText('Pedido lento em execução');
      await page.keyboard.press('Escape');
      await expect(loc('#fila-projeto')).toBeHidden();
      await expect(loc('#chat-abrir-fila')).toHaveText('1 na fila');
      await expect(loc('#chat-detalhes')).toBeVisible();
      await click('#chat-detalhes');
      await expect(loc('#chat-terminal')).toBeVisible();
      await expect(loc('#chat-terminal-status')).toContainText('Em execução');
      await expect(loc('#chat-terminal-historico')).toBeVisible();

      await click('#sel-projeto-hud');
      await click('[data-abrir-projeto="beta"]');
      await expect(loc('#projeto-hud-nome')).toHaveText('Beta');
      await expect(loc('#chat-terminal')).toBeHidden();
      await expect(loc('#chat-detalhes')).toBeHidden();
      await click('#sel-projeto-hud');
      await click('[data-abrir-projeto="atlas"]');
      await expect(loc('#projeto-hud-nome')).toHaveText('Atlas');
      await expect(loc('#chat-detalhes')).toBeVisible();
      await expect(loc('#par')).toBeVisible();

      await click('#par');
      await expect(loc('#confirm-msg')).toContainText('cancelar todos');
      await click('#confirm-cancel');
      await expect(loc('#par')).toBeVisible();
      await click('#par');
      await click('#confirm-ok');
      await expect(loc('#par')).toBeHidden();
      await expect(loc('#env')).toHaveText('Enviar');
      await expect(loc('#chat-fila')).toHaveText('Interrompido');
      await expect(loc('#chat-detalhes')).toBeVisible();
      await click('#chat-detalhes');
      await expect(loc('#chat-terminal')).toBeVisible();
      await expect(loc('#chat-terminal-status')).toContainText('Interrompido');
      await click('#chat-terminal-copiar');
      await expect(loc('#chat-terminal-feedback')).toHaveText('Saída copiada');
      await click('#chat-terminal-limpar');
      await expect(loc('#chat-terminal')).toBeHidden();
      await expect(loc('#chat-terminal-feedback')).toHaveText('Saída limpa');
      await expect(loc('#chat-terminal-saida')).toBeEmpty();
      await expect(loc('#chat-detalhes')).toBeHidden();
      await expect(detalhesResposta).toBeVisible();
      await click('#chat-feed .chat-ver-execucao (reabrir)', detalhesResposta);
      await expect(loc('#chat-terminal')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(loc('#chat-terminal')).toBeHidden();
      await click('#ativ-toggle');
      await expect(loc('#log .log-row').first()).toBeVisible();
      await click('#btn-ativ-limpar');
      await click('#ativ-toggle');
      await click('[data-card-agente="atlas_dev1"]');
      await click('#ins-mais');
      await click('#ins-dormir');
      await expect(loc('[data-card-agente="atlas_dev1"]')).toHaveAttribute('data-estado','dormindo');
      await click('#ins-mais');
      await click('#ins-acordar');
      await expect(loc('[data-card-agente="atlas_dev1"]')).toHaveAttribute('data-estado','ocioso');
      await expect(loc('#log .log-row').first()).toBeAttached();
      await expect(loc('#log')).not.toContainText('Como funciona o Ayllu?');
      await expect(loc('#chat-feed')).toContainText('Como funciona o Ayllu?');
      await click('#ins-pedir');
      await expect(loc('#chat-destino')).toContainText('Backend Alfa');
      await click('#chat-destino');
      await expect(loc('#chat-destino')).toBeHidden();
      await click('#ins-mais');
      await click('#ins-editar');
      await expect(loc('#pane-agentes')).toBeVisible();
      await click('#btn-voltar-app');
      await click('#ins-fechar');
      await expect(loc('#inspetor')).toBeHidden();
      t.diagnostic(actions.size + ' controles clicados');
      assert.deepEqual(errors, []);
    } catch (error) {
      console.error('Controles:', [...actions], 'erros:', errors, stderr.slice(-1000));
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
