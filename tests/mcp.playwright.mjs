import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarConfigLimpa } from '../build-ts/src/config/settings.js';
import { gerarEquipePorPorte } from '../build-ts/src/config/project-presets.js';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';

const require = createRequire(import.meta.url);
const { _electron, expect } = require(process.env.AYLLU_PLAYWRIGHT_MODULE || '@playwright/test');

// Os dois processos de teste abaixo rodam localmente, sem conta nem chamadas à API.
function servidor() {
  const { createInterface } = require('node:readline');
  createInterface({ input: process.stdin }).on('line', linha => {
    const { method, params, id } = JSON.parse(linha);
    if (id == null) return;
    let result;
    if (method === 'initialize') result = {
      protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'loja', version: '1.0' }
    };
    if (method === 'tools/list') result = { tools: ['consultar_frete', 'alterar_frete'].map(name => ({
      name, description: name === 'consultar_frete' ? 'Consulta o prazo de entrega.' : 'Altera o prazo de entrega.',
      inputSchema: { type: 'object', properties: { cidade: { type: 'string' } }, required: ['cidade'] }
    })) };
    if (method === 'tools/call') {
      require('node:fs').appendFileSync(__dirname + '/chamadas', params.name + ' ' + params.arguments.cidade + '\n');
      result = { content: [{ type: 'text', text: '3 dias' }] };
    }
    console.log(JSON.stringify({ jsonrpc: '2.0', id, result }));
  });
}

async function codex() {
  if (!process.argv.includes('exec')) return console.log('codex-cli 0.179.0');
  process.stdin.resume();
  const assert = require('node:assert/strict');
  const config = process.argv.find(arg => arg.startsWith('mcp_servers='));
  assert.ok(config && !config.includes(process.env.AYLLU_MCP_TOKEN));
  const [, comando, args] = config.match(/command=(.+?),args=(\[.+?\]),env_vars=/);
  const filho = require('node:child_process').spawn(JSON.parse(comando), JSON.parse(args), {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['pipe', 'pipe', 'inherit']
  });
  const linhas = require('node:readline').createInterface({ input: filho.stdout })[Symbol.asyncIterator]();
  let id = 0;
  async function rpc(method, params = {}) {
    filho.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n');
    const msg = JSON.parse((await linhas.next()).value);
    assert.equal(msg.id, id);
    return msg.result;
  }
  try {
    await rpc('initialize', { protocolVersion: '2025-11-25' });
    filho.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    const { tools } = await rpc('tools/list');
    assert.equal(tools.length, 1);
    const name = tools[0].name;
    assert.match(name, /^consultar_frete_/);
    const prazo = await rpc('tools/call', { name, arguments: { cidade: 'Recife' } });
    assert.equal(prazo.content[0].text, '3 dias');
    const outro = await rpc('tools/call', { name, arguments: { cidade: 'Manaus' } });
    assert.equal(outro.isError, true);
    require('node:fs').writeFileSync('prazo.txt', prazo.content[0].text);
    console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Prazo atualizado.' } }));
    console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 800, output_tokens: 45 } }));
  } finally {
    filho.stdin.end();
  }
}

test('MCP no Electron descobre, persiste a regra e pede aprovação para cada chamada da tarefa', {
  skip: process.platform === 'win32' || !process.env.AYLLU_TEST_DESKTOP, timeout: 60000
}, async t => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-mcp-e2e-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const pasta = path.join(dir, 'Loja');
  const dataDir = path.join(dir, 'dados');
  fs.mkdirSync(pasta);
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Teste', '-c', 'user.email=teste@example.org',
    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: pasta, stdio: 'pipe' });
  git('init', '-b', 'main');
  fs.writeFileSync(path.join(pasta, 'prazo.txt'), 'Pendente');
  git('add', 'prazo.txt');
  git('commit', '-m', 'Prepara a loja');
  const script = path.join(dir, 'frete.cjs');
  const marcador = path.join(dir, 'chamadas');
  fs.writeFileSync(script, '(' + servidor.toString() + ')();');
  fs.writeFileSync(path.join(dir, 'codex'), '#!/usr/bin/env node\n(' + codex.toString() + ')();', { mode: 0o755 });
  const cfg = criarConfigLimpa();
  cfg.ambiente = { ...cfg.ambiente, extraPathCli: dir, autoSalvarConfig: false };
  cfg.contas = [{ id: 'A', adapter: 'cli', nome: 'Codex', cliId: 'codex', comando: 'codex', args: [] }];
  cfg.projetos = [{ id: 'loja', nome: 'Loja', lote: 0, pasta, porte: 'agencia', agentes: gerarEquipePorPorte('agencia', 'loja', 'A', 'A') }];
  cfg.mcps = [{ id: 'frete', nome: 'Logística', ativo: true, escopo: 'loja', transporte: 'stdio', comando: 'node', args: [script], env: {} }];
  const db = abrirBancoAyllu({ dataDir });
  db.salvarConfigCompleta(cfg);
  db.salvarOnboarding('pulado');
  db.fechar();
  const app = await _electron.launch({
    executablePath: require('electron'),
    args: ['--user-data-dir=' + path.join(dir, 'profile'), '--use-mock-keychain', '.'],
    env: { ...process.env, AYLLU_DATA_DIR: dataDir }, timeout: 20000
  });
  const page = await app.firstWindow();
  const erros = [];
  page.on('pageerror', e => erros.push(e.message));
  const loc = s => page.locator(s);
  page.setDefaultTimeout(10000);
  const capturar = nome => process.env.AYLLU_ATLAS_SHOTS && page.screenshot({
    path: path.join(process.env.AYLLU_ATLAS_SHOTS, nome + '.png'), scale: 'css'
  });
  const abrirMcp = async () => {
    await expect(loc('#cli-start')).toBeVisible({ timeout: 15000 });
    await expect(loc('#abertura')).toBeHidden();
    await loc('#tab-btn-config').click();
    await loc('[data-pane="pane-motores"]').click();
    await loc('[data-sub="pane-mcps"]').click();
    await loc('[data-integ-tab="mcps"]').click();
  };
  try {
    await expect(loc('#abertura')).toBeHidden();
    await loc('#btn-opcoes').click();
    await loc('#btn-auditoria').click();
    await expect(loc('#auditoria-agentes')).toBeVisible();
    await expect(loc('#auditoria-lista [data-execucao]')).toHaveCount(0);
    await loc('#auditoria-fechar').click();
    await abrirMcp();
    await loc('[data-mcp-test]').click();
    await expect(loc('#mcp-descoberta-nome')).toContainText('Logística · Loja');
    await expect(loc('#mcp-descoberta-destino')).toContainText(script);
    await loc('#mcp-descobrir').click();
    const consultar = loc('[data-mcp-permissao="consultar_frete"]');
    const alterar = loc('[data-mcp-permissao="alterar_frete"]');
    await expect(consultar).toHaveValue('bloquear', { timeout: 10000 });
    await expect(alterar).toHaveValue('bloquear');
    await consultar.selectOption('perguntar');
    await loc('#btn-salvar-manual').click();
    await expect(loc('#btn-salvar-manual')).toBeEnabled();
    await expect(loc('#cfg-save-indicator')).toHaveText('');
    await loc('#btn-voltar-app').click();
    await page.reload();
    await abrirMcp();
    await expect(consultar).toHaveValue('perguntar');
    await expect(alterar).toHaveValue('bloquear');
    await consultar.scrollIntoViewIfNeeded();
    await capturar('mcp-ferramentas');
    await loc('#btn-voltar-app').click();
    await loc('#cli-isolar').click();
    await loc('#ficha-pedido').fill('Consulte o prazo para Recife e Manaus e atualize prazo.txt.');
    await loc('#ficha-agente').selectOption({ index: 1 });
    await loc('#ficha-iniciar').click();
    await expect(loc('#mcp-aprovacao')).toBeVisible({ timeout: 12000 });
    await expect(loc('#mcp-projeto')).toHaveText('Loja');
    await expect(loc('#mcp-servidor')).toHaveText('Logística');
    await expect(loc('#mcp-ferramenta')).toHaveText('consultar_frete');
    await expect(loc('#mcp-argumentos')).toContainText('Recife');
    expect(fs.existsSync(marcador)).toBe(false);
    await capturar('mcp-aprovacao');
    await loc('#mcp-permitir').click();
    await expect(loc('#mcp-argumentos')).toContainText('Manaus');
    await loc('#mcp-negar').click();
    await expect(loc('#mcp-aprovacao')).toBeHidden();
    await expect(loc('.ficha-estado')).toHaveText('Em revisão', { timeout: 12000 });
    expect(fs.readFileSync(marcador, 'utf8')).toBe('consultar_frete Recife\n');
    await loc('#fichas-fechar').click();
    await loc('#btn-ativ-auditoria').click();
    const linhas = loc('#auditoria-lista [data-execucao]');
    await expect(linhas).toHaveCount(1);
    await expect(loc('#auditoria-eventos')).toContainText('consultar_frete');
    await expect(loc('#auditoria-detalhe')).toContainText('845');
    await expect(loc('#auditoria-arquivos')).toContainText('prazo.txt');
    await expect(loc('#auditoria-agentes')).not.toContainText(/Recife|Manaus|3 dias|Prazo atualizado/);
    await capturar('auditoria-agentes');
    await loc('#auditoria-mcp').selectOption('negada');
    await expect(linhas).toHaveCount(1);
    await loc('#auditoria-busca').fill('inexistente');
    await expect(linhas).toHaveCount(0);
    await loc('#auditoria-busca').fill('consultar_frete');
    await expect(linhas).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(loc('#auditoria-agentes')).toBeHidden();
    await page.reload();
    await expect(loc('#abertura')).toBeHidden();
    await loc('#btn-opcoes').click();
    await loc('#btn-auditoria').click();
    await expect(loc('#auditoria-arquivos')).toContainText('prazo.txt');
    expect(erros).toEqual([]);
  } catch (err) {
    console.error(erros, (await loc('#mcp-lista-box, #modal-fichas-entrega').allTextContents()).map(s => s.trim().slice(0, 600)));
    throw err;
  } finally {
    await app.close();
  }
});
