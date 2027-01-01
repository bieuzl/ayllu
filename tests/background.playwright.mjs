import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { criarConfigLimpa } from '../build-ts/src/config/settings.js';
import { gerarEquipePorPorte } from '../build-ts/src/config/project-presets.js';

const require = createRequire(import.meta.url);
const { _electron, expect } = require(process.env.AYLLU_PLAYWRIGHT_MODULE || '@playwright/test');

test('Electron executa a ficha com a janela fechada, restaura a mesma sessão e respeita a saída', {
  skip: process.platform === 'win32' || !process.env.AYLLU_TEST_DESKTOP, timeout: 90000
}, async t => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-segundo-plano-')));
  const dataDir = path.join(dir, 'dados');
  const pasta = path.join(dir, 'Loja');
  const marcador = path.join(dir, 'execucoes');
  const erros = [];
  let app;
  t.after(async () => {
    try { await app?.close(); }
    finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  fs.mkdirSync(pasta);
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Teste', '-c', 'user.email=teste@example.org',
    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: pasta, stdio: 'pipe' });
  git('init', '-b', 'main');
  fs.writeFileSync(path.join(pasta, 'README.md'), '# Loja\n');
  git('add', 'README.md');
  git('commit', '-m', 'Inicia projeto');
  fs.writeFileSync(path.join(dir, 'codex'), `#!/bin/sh
case " $* " in
  *" exec "*)
    grep -q 'Revisar catálogo' || exit 1
    printf 'revisado\\n' >> "$(dirname "$0")/execucoes"
    echo '{"type":"item.completed","item":{"type":"agent_message","text":"Revisão concluída."}}'
    ;;
  *) echo 'codex-cli 0.99.0' ;;
esac
`, { mode: 0o755 });
  const cfg = criarConfigLimpa();
  cfg.ambiente = { ...cfg.ambiente, extraPathCli: dir };
  cfg.contas = [{ id: 'A', adapter: 'cli', nome: 'Codex', cliId: 'codex', comando: 'codex', args: [] }];
  cfg.projetos = [{ id: 'loja', nome: 'Loja', lote: 0, pasta, porte: 'agencia', agentes: gerarEquipePorPorte('agencia', 'loja', 'A', 'A') }];
  const db = abrirBancoAyllu({ dataDir });
  db.salvarConfigCompleta(cfg);
  db.salvarOnboarding('pulado');
  db.fechar();

  async function iniciar() {
    app = await _electron.launch({
      executablePath: process.env.AYLLU_TEST_BIN || require('electron'),
      args: ['--user-data-dir=' + path.join(dir, 'perfil'), '--use-mock-keychain', ...(process.env.AYLLU_TEST_BIN ? [] : ['.'])],
      env: { ...process.env, AYLLU_DATA_DIR: dataDir }, timeout: 20000
    });
    const page = await app.firstWindow();
    page.on('pageerror', e => erros.push(e.message));
    page.setDefaultTimeout(8000);
    await expect(page.locator('#cli-start')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#abertura')).toBeHidden();
    return page;
  }
  const fecharJanela = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  const janelas = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(w => ({ id: w.id, visivel: w.isVisible() })));
  async function abrirPreferencias(pagina) {
    await pagina.locator('#conta-abrir').click();
    await pagina.locator('#conta-preferencias').click();
    await pagina.locator('[data-pane="pane-geral"]').click();
    await pagina.locator('[data-sub="sub-ger-ui"]').click();
    await expect(pagina.locator('#execucao-desktop')).toBeVisible();
    if (process.platform === 'darwin') {
      const voltar = pagina.locator('#btn-voltar-app');
      const caixa = await voltar.boundingBox();
      expect(caixa.x).toBeGreaterThanOrEqual(80);
      expect(Math.abs(caixa.y + caixa.height / 2 - 22)).toBeLessThan(2);
      await expect(voltar).toHaveCSS('-webkit-app-region', 'no-drag');
    }
    // Um perfil temporário não pode alterar os itens de início do computador.
    await expect(pagina.locator('#execucao-iniciarComSistema')).toBeHidden();
    return { ativo: pagina.locator('#execucao-ativo'), acordado: pagina.locator('#execucao-manterAcordado') };
  }
  const page = await iniciar();
  const redimensionar = (w, h) => app.evaluate(({ BrowserWindow }, [w, h]) =>
    BrowserWindow.getAllWindows()[0].setSize(w, h), [w, h]);
  const tamanho = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getSize());
  await redimensionar(1024, 710);
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(1024);
  for (const expandido of [false, true]) {
    if (expandido) await page.locator('#ativ-toggle').click();
    const atividade = await page.locator('#painel-ativ').boundingBox();
    const zoom = await page.locator('#mapa-controles').boundingBox();
    expect(atividade.x + atividade.width <= zoom.x || atividade.y + atividade.height <= zoom.y).toBe(true);
  }
  await page.locator('#ativ-toggle').click();
  await redimensionar(...tamanho);
  const preferencias = await page.evaluate(() => window.aylluBridge.segundoPlano());
  expect(preferencias.ativo).toBe(true);
  expect(preferencias.podeIniciarComSistema).toBe(false);
  expect(preferencias.iniciarComSistema).toBe(false);
  const [{ id }] = await janelas();

  await page.locator('#cli-isolar').click();
  await page.locator('#ficha-pedido').fill('Revisar catálogo');
  await page.locator('#ficha-agente').selectOption({ index: 1 });
  await page.locator('#ficha-momento').selectOption('agendar');
  // Só o campo ganha precisão de segundos. O relógio e o agendador reais continuam intactos.
  await page.locator('#ficha-horario').evaluate(input => {
    const data = new Date(Date.now() + 7000);
    input.step = '1';
    input.value = new Date(data.getTime() - data.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
  });
  await page.locator('#ficha-iniciar').click();
  await expect(page.locator('.ficha-estado')).toHaveText('Agendada');
  await fecharJanela();
  await expect.poll(janelas).toEqual([{ id, visivel: false }]);
  expect(fs.existsSync(marcador)).toBe(false);
  await expect.poll(() => fs.existsSync(marcador), { timeout: 20000 }).toBe(true);
  expect(await janelas()).toEqual([{ id, visivel: false }]);

  await app.evaluate(({ app }) => { app.emit('second-instance', {}, [], process.cwd(), {}); });
  await expect.poll(janelas).toEqual([{ id, visivel: true }]);
  await expect(page.locator('.ficha-estado')).toHaveText('Em revisão', { timeout: 10000 });
  await page.locator('#fichas-fechar').click();
  const { ativo, acordado } = await abrirPreferencias(page);
  if (process.env.AYLLU_ATLAS_SHOTS) await page.screenshot({path:path.join(process.env.AYLLU_ATLAS_SHOTS,'bg-geral.png'),scale:'css'});
  await expect(ativo).toBeChecked();
  await expect(acordado).not.toBeChecked();
  await acordado.check();
  await expect(ativo).toBeEnabled();
  expect((await page.evaluate(() => window.aylluBridge.segundoPlano())).manterAcordado).toBe(true);
  await fecharJanela();
  await expect.poll(janelas).toEqual([{ id, visivel: false }]);
  await app.evaluate(({ app }) => { app.emit('activate'); });
  await expect.poll(janelas).toEqual([{ id, visivel: true }]);
  await expect(acordado).toBeChecked();
  await ativo.uncheck();
  await expect(ativo).toBeEnabled();
  await expect(acordado).toBeDisabled();
  await expect(acordado).not.toBeChecked();
  await expect(page.locator('#execucao-aviso')).toBeEmpty();
  expect((await page.evaluate(() => window.aylluBridge.segundoPlano())).ativo).toBe(false);
  await page.locator('#btn-voltar-app').click();
  await abrirPreferencias(page);
  await expect(ativo).not.toBeChecked();
  await page.locator('[data-pane="pane-orquestracao"]').click();
  await expect(page.locator('#auto-form')).toBeHidden();
  await page.locator('#btn-nova-automacao').click();
  await expect(page.locator('#auto-titulo')).toBeVisible();
  await expect(page.locator('#auto-cron')).toBeHidden();
  await page.locator('#auto-preset').selectOption('custom');
  await expect(page.locator('#auto-cron')).toBeVisible();
  await page.locator('#auto-preset').selectOption('0 9 * * *');
  await page.locator('#auto-horario').fill('07:35');
  await expect(page.locator('#auto-cron')).toHaveValue('35 7 * * *');
  await page.locator('#auto-titulo').fill('Revisão de testes');
  await page.locator('#auto-tarefa').fill('Revisar catálogo');
  await page.locator('#btn-auto-salvar').click();
  await expect(page.locator('#auto-lista')).toContainText('Todos os dias · 07:35');
  await page.locator('[data-auto-toggle]').uncheck();
  await expect(page.locator('[data-auto-toggle]')).not.toBeChecked();
  await expect(page.locator('#auto-form')).toBeHidden();
  await page.locator('[data-pane="pane-motores"]').click();
  await page.locator('[data-sub="sub-mot-cota"]').click();
  await expect(page.locator('#orq-uso-diario')).toContainText('1 chamada');
  await page.locator('#orq-chamadas-dia').fill('1');
  await page.locator('#orq-chamadas-dia').blur();
  await expect(page.locator('#orq-uso-diario')).toContainText('Limite atingido');
  if (process.env.AYLLU_ATLAS_SHOTS) await page.screenshot({path:path.join(process.env.AYLLU_ATLAS_SHOTS,'bg-limites.png'),scale:'css'});
  await page.locator('#btn-voltar-app').click();
  const fechou = app.waitForEvent('close', { timeout: 10000 });
  await fecharJanela();
  await fechou;
  app = null;

  const reaberta = await iniciar();
  await expect(reaberta.locator('#orq-uso-diario')).toContainText('Limite atingido');
  const persistido = await abrirPreferencias(reaberta);
  await expect(persistido.ativo).not.toBeChecked();
  await expect(persistido.acordado).toBeDisabled();
  await persistido.ativo.check();
  await expect(persistido.acordado).toBeEnabled();
  expect((await reaberta.evaluate(() => window.aylluBridge.segundoPlano())).ativo).toBe(true);
  await fecharJanela();
  await expect.poll(janelas).toEqual([{ id: expect.any(Number), visivel: false }]);
  await app.close();
  app = null;
  expect(fs.readFileSync(marcador, 'utf8')).toBe('revisado\n');
  expect(erros).toEqual([]);
});
