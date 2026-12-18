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

test('Diretor delega em segundo plano só ao especialista necessário e permite trocar CLI direto no agente', {
  skip: process.platform === 'win32' || !process.env.AYLLU_TEST_DESKTOP, timeout: 60000
}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-desktop-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const pasta = path.join(dir, 'Projetos', 'loja-web');
  fs.mkdirSync(pasta, { recursive: true });
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Teste', '-c', 'user.email=teste@example.org',
    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: pasta, stdio: 'pipe' });
  git('init', '-b', 'main');
  fs.writeFileSync(path.join(pasta, 'README.md'), '# Loja');
  git('add', 'README.md');
  git('commit', '-m', 'Organiza o catálogo de produtos');
  fs.writeFileSync(path.join(pasta, 'README.md'), '# Loja de produtos');

  // CLI 1: codex (suporta modo interativo PTY do Diretor + delegação real via ayllu-equipe)
  fs.writeFileSync(path.join(dir, 'codex'), `#!/bin/sh
for arg in "$@"; do
  if [ "$arg" = "resume" ]; then echo "resume" > modo; fi
  if [ "$arg" = "exec" ]; then
    cat >/dev/null
    echo "Executado via Codex"
    exit 0
  fi
done
[ -t 0 ] || exit 1
echo "Pronto: $AYLLU_AGENT_NAME [$AYLLU_AGENT_ROOM]"
while IFS= read -r valor; do
  case "$valor" in
    *quem*)
      echo "Sou $AYLLU_AGENT_NAME da sala $AYLLU_AGENT_ROOM no projeto $AYLLU_PROJECT_NAME"
      echo "$AYLLU_AGENT_NAME" > "quem-$AYLLU_AGENT_ID"
      ;;
    *delegar-ui*)
      ayllu-equipe delegar "Eng. Frontend" "Criar header responsivo" > resultado-delegacao.txt 2>&1
      cat resultado-delegacao.txt
      ;;
  esac
done
`, { mode: 0o755 });

  // CLI 2: claude (usada para testar troca rápida de CLI no agente + execução delegada em background)
  fs.writeFileSync(path.join(dir, 'claude'), `#!/bin/sh
for arg in "$@"; do
  if [ "$arg" = "-p" ]; then
    sleep 0.6
    echo "Header responsivo entregue pelo Claude Code!"
    exit 0
  fi
done
[ -t 0 ] || exit 1
echo "Claude interativo pronto para $AYLLU_AGENT_NAME"
while IFS= read -r _; do :; done
`, { mode: 0o755 });

  const dataDir = path.join(dir, 'dados');
  const cfg = criarConfigLimpa();
  cfg.ambiente = { ...cfg.ambiente, extraPathCli: dir };
  cfg.contas = [
    { id: 'A', adapter: 'cli', nome: 'Codex', cliId: 'codex', comando: 'codex', args: [] },
    { id: 'B', adapter: 'cli', nome: 'Claude Code', cliId: 'claude', comando: 'claude', args: ['-p'] }
  ];
  cfg.projetos = [{ id: 'loja', nome: 'loja-web', lote: 0, pasta, porte: 'agencia', agentes: gerarEquipePorPorte('agencia', 'loja', 'A', 'A') }];
  const segundo = path.join(dir, 'Projetos', 'app-mobile');
  fs.mkdirSync(segundo);
  cfg.projetos.push({ id: 'app', nome: 'app-mobile', lote: 1, pasta: segundo, porte: 'agencia', agentes: gerarEquipePorPorte('agencia', 'app', 'A', 'A') });

  const db = abrirBancoAyllu({ dataDir });
  db.salvarConfigCompleta(cfg);
  db.salvarOnboarding('pulado');
  db.fechar();

  const app = await _electron.launch({
    executablePath: process.env.AYLLU_TEST_BIN || require('electron'),
    args: ['--user-data-dir=' + path.join(dir, 'profile'),
      ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []),
      ...(process.env.AYLLU_TEST_BIN ? [] : ['.'])],
    env: { ...process.env, AYLLU_DATA_DIR: dataDir }, timeout: 20000
  });
  const erros = [];
  try {
    const page = await app.firstWindow();
    const loc = s => page.locator(s);
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => erros.push(e.stack || e.message));
    const snap = async name => {
      if (process.env.AYLLU_SCREENSHOTS) await page.screenshot({ path: path.join(process.env.AYLLU_SCREENSHOTS, name + '.png') });
    };

    await expect(loc('#cli-start')).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(400);

    // 1. Antes de abrir terminal: NÃO mostra a setinha no topo; mostra lista de baixo + opção "Terminal" puro!
    const cardDesigner = loc('[data-card-agente]').filter({ hasText: 'Tech Designer UI' });
    const cardFront = loc('[data-card-agente]').filter({ hasText: 'Eng. Frontend' });
    await expect(loc('#cli-agent-cli')).toBeHidden();
    await expect(loc('[data-cli-opcao="shell"]')).toContainText('Terminal');
    await cardDesigner.click();
    await expect(loc('#cli-sessions')).toBeHidden();
    await expect(loc('#cli-agent-cli')).toBeHidden();
    await cardFront.click();
    await expect(loc('#cli-agent-nome')).toHaveText('Eng. Frontend');
    await expect(loc('#cli-sessions')).toBeHidden();
    await expect(loc('#cli-agent-cli')).toBeHidden();

    // Escolhe Claude Code na lista de baixo (ou inicia e troca pela setinha lá em cima depois de aberto)
    await loc('[data-cli-opcao="claude"] button.cli-new').click();
    await expect(loc('#cli-screen .xterm')).toBeVisible();
    await expect(loc('#cli-agent-cli')).toBeVisible();
    await expect(loc('#cli-agent-cli')).toHaveValue('claude');
    await expect(cardFront).toHaveAttribute('title', /Claude Code/);

    // Troca pela setinha no topo para o "Terminal" puro (shell do sistema) e fecha para testar delegação
    await loc('#cli-agent-cli').selectOption('shell');
    await expect(loc('#cli-running')).toContainText('Terminal');
    await loc('#cli-close').click();
    await loc('#confirm-ok').click();
    await expect(loc('#cli-agent-cli')).toBeHidden();

    // 2. Volta ao Diretor Executivo e inicia somente o terminal do Diretor
    await loc('[data-card-agente="loja_lider"]').click();
    await expect(loc('#cli-agent-nome')).toHaveText('Diretor Executivo');
    await loc('#cli-start').click();
    await expect(loc('#cli-screen .xterm')).toBeVisible();
    await expect(loc('#cli-sessions .cli-session-pill')).toHaveCount(1);

    const boxPanel = await loc('#painel-cmd').boundingBox();
    const boxClose = await loc('#cli-close').boundingBox();
    expect(boxClose.x + boxClose.width).toBeLessThanOrEqual(boxPanel.x + boxPanel.width - 4);
    expect(boxClose.width).toBeGreaterThan(55);

    // 3. Diretor delega uma tarefa APENAS para o Eng. Frontend via ayllu-equipe
    await page.keyboard.type('delegar-ui');
    await page.keyboard.press('Enter');

    // A tela permanece no Diretor Executivo (não rouba o foco!), enquanto SÓ o Eng. Frontend ganha aba em background
    await expect(loc('#cli-agent-nome')).toHaveText('Diretor Executivo');
    await expect.poll(() => {
      const arq = path.join(pasta, 'resultado-delegacao.txt');
      return fs.existsSync(arq) ? fs.readFileSync(arq, 'utf8') : '';
    }, { timeout: 10000 }).toMatch(/Header responsivo entregue pelo Claude Code/);

    // Somente Diretor Executivo + Eng. Frontend têm terminais abertos (Designer e demais continuam com 0 terminais!)
    await expect(loc('#cli-sessions .cli-session-pill')).toHaveCount(2);
    await expect(cardDesigner).not.toHaveAttribute('data-terminal', 'aberto');
    await expect(cardFront).toHaveAttribute('data-terminal', 'aberto');
    await snap('delegacao-background');

    // 4. Quando o usuário clica no Eng. Frontend, vê o terminal dele com o trabalho realizado pelo Claude Code
    await cardFront.click();
    await expect(loc('#cli-agent-nome')).toHaveText('Eng. Frontend');
    await expect(loc('#cli-running')).toContainText('Claude Code');
    await expect(loc('#cli-screen')).toContainText('Header responsivo entregue pelo Claude Code');
    await snap('frontend-delegado');

    expect(erros).toEqual([]);
  } catch (erro) {
    if (erros.length) t.diagnostic(erros.join('\n'));
    throw erro;
  } finally {
    await app.close();
  }
});
