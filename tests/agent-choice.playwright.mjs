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

test('Diretor delega ao Frontend sem IA, aguarda escolha e respeita as permissões', {
  skip: process.platform === 'win32' || !process.env.AYLLU_TEST_DESKTOP, timeout: 60000
}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-escolha-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const pasta = path.join(dir, 'Projetos', 'loja');
  fs.mkdirSync(pasta, { recursive: true });
  fs.writeFileSync(path.join(pasta, 'header.ts'), 'export const cabecalhoLoja = 418401;\n');
  fs.writeFileSync(path.join(dir, 'codex'), `#!/bin/sh
[ -t 0 ] || exit 1
touch pronto
n=0
while IFS= read -r valor; do
  n=$((n+1))
  ayllu-equipe delegar "Eng. Frontend" "Criar header responsivo em header.ts" > "resposta-$n" 2>&1
  touch "feito-$n"
done
`, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'claude'), `#!/bin/sh
case " $* " in
  *' -p '*) printf '%s\\n' "$@" >> permissoes; echo "Header implementado";;
esac
`, { mode: 0o755 });
  const cfg = criarConfigLimpa();
  cfg.ambiente = { ...cfg.ambiente, extraPathCli: dir };
  cfg.contas = [
    { id: 'A', adapter: 'cli', nome: 'Codex', cliId: 'codex', comando: 'codex', args: [] },
    { id: 'B', adapter: 'cli', nome: 'Claude Code', cliId: 'claude', comando: 'claude', args: ['-p'] }
  ];
  const agentes = gerarEquipePorPorte('agencia', 'loja', '', '');
  agentes.find(a => a.papel === 'lider').conta = 'A';
  cfg.projetos = [{ id: 'loja', nome: 'Loja', lote: 0, pasta, porte: 'agencia', agentes }];
  const dataDir = path.join(dir, 'dados');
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
  const existe = arq => fs.existsSync(path.join(pasta, arq));
  const ler = arq => fs.readFileSync(path.join(pasta, arq), 'utf8');
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(5000);
    const loc = s => page.locator(s);
    const front = loc('[data-card-agente]').filter({ hasText: 'Eng. Frontend' });
    const escolha = loc('#escolha-ia');
    await expect(loc('#cli-start')).toBeVisible({ timeout: 10000 });
    await expect(loc('#abertura')).toBeHidden();
    await front.click();
    await expect(loc('#cli-title')).toHaveText('Escolha uma IA');
    await loc('[data-card-agente="loja_lider"]').click();
    await loc('[data-cli-opcao="codex"] button.cli-new').click();
    await expect.poll(() => existe('pronto')).toBe(true);
    async function delegar() {
      await loc('#cli-screen .xterm:visible').click();
      await page.keyboard.type('delegar');
      await page.keyboard.press('Enter');
    }
    await delegar();
    await expect(escolha).toBeVisible();
    await expect(escolha).toContainText('Eng. Frontend');
    await expect(escolha.locator('[data-cancelar]')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect.poll(() => existe('feito-1')).toBe(true);
    expect(existe('permissoes')).toBe(false);
    await delegar();
    await escolha.getByRole('button', { name: /Claude Code/ }).click();
    await expect.poll(() => existe('feito-2')).toBe(true);
    expect(ler('resposta-2')).toContain('Header implementado');
    expect(ler('permissoes')).toContain('--permission-mode\ndefault');
    expect(ler('permissoes')).not.toContain('acceptEdits');
    expect(ler('permissoes')).toContain('export const cabecalhoLoja = 418401;');
    await expect(front).toHaveAttribute('title', /Claude Code/);
    await delegar();
    await expect.poll(() => existe('feito-3')).toBe(true);
    await expect(escolha).toBeHidden();
    expect(ler('resposta-3')).toContain('Header implementado');
  } finally { await app.close(); }
});
