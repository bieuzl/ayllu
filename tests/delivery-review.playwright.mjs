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

test('revisão local em duas worktrees com comentário por linha e ajuste isolado', {
  skip: process.platform === 'win32' || !process.env.AYLLU_TEST_DESKTOP, timeout: 100000
}, async t => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-revisao-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const pasta = path.join(dir, 'Loja');
  fs.mkdirSync(pasta);
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Teste', '-c', 'user.email=teste@example.org',
    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: pasta, stdio: 'pipe' });
  git('init', '-b', 'main');
  const arquivo = path.join(pasta, 'frete.js');
  fs.writeFileSync(arquivo, 'export function frete(total) {\n  return 15;\n}\n');
  git('add', 'frete.js');
  git('commit', '-m', 'Calcula o frete');
  git('remote', 'add', 'origin', 'https://github.com/loja/frete.git');
  const marcador = path.join(dir, 'leitura-pr');
  const resposta = { data: { repository: { nameWithOwner: 'loja/frete', pullRequests: {
    pageInfo: { hasNextPage: false }, nodes: [{ number: 12, url: 'https://github.com/loja/frete/pull/12',
      baseRefName: 'main', headRefName: 'outra', state: 'OPEN', isCrossRepository: false, changedFiles: 1,
      files: { pageInfo: { hasNextPage: false }, nodes: [{ path: 'frete.js' }] } }]
  } } } };
  fs.writeFileSync(path.join(dir, 'gh'), `#!/bin/sh
if [ "$1" = api ] && [ "$2" = graphql ]; then
  if [ -f "$(dirname "$0")/offline" ]; then echo "offline gh" >&2; exit 1; fi
  echo "$*" >> "$(dirname "$0")/leitura-pr"
  echo '${JSON.stringify(resposta)}'
  exit 0
fi
exit 1
`, { mode: 0o755 });
  const local = '// Rascunho na pasta principal\n';
  fs.appendFileSync(arquivo, local);
  fs.writeFileSync(path.join(dir, 'codex'), `#!/bin/sh
case " $* " in
  *" exec "*)
    prompt=$(cat)
    case "$prompt" in
      *"Inclua o valor exato"*) valor='total >= 100 ? 0 : 15' ;;
      *"Reduzir a tarifa"*) valor='12' ;;
      *) valor='total > 100 ? 0 : 15' ;;
    esac
    printf 'export function frete(total) {\\n  return %s;\\n}\\n' "$valor" > frete.js
    echo '{"type":"item.completed","item":{"type":"agent_message","text":"Atualizei a regra de frete."}}'
    ;;
  *) echo 'codex-cli 0.99.0' ;;
esac
`, { mode: 0o755 });
  const dataDir = path.join(dir, 'dados');
  const cfg = criarConfigLimpa();
  cfg.ambiente = { ...cfg.ambiente, extraPathCli: dir };
  cfg.contas = [{ id: 'A', adapter: 'cli', nome: 'Codex', cliId: 'codex', comando: 'codex', args: [] }];
  cfg.projetos = [{ id: 'loja', nome: 'Loja', lote: 0, pasta, porte: 'agencia', agentes: gerarEquipePorPorte('agencia', 'loja', 'A', 'A') }];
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
  page.setDefaultTimeout(8000);
  try {
    await expect(loc('#cli-start')).toBeVisible({ timeout: 15000 });
    await expect(loc('#abertura')).toBeHidden();
    await loc('#btn-topbar-uso').click();
    await loc('#pop-uso [data-historico]').click();
    await expect(loc('#historico-uso .hist-total')).toContainText('0 tokens');
    await loc('#historico-periodo').selectOption('30');
    const barras=loc('.hist-dias svg');
    await expect(barras).toHaveCount(30);
    const [a,b]=await Promise.all([barras.first().boundingBox(),barras.last().boundingBox()]);
    expect(b.x - a.x).toBeGreaterThan(300);
    await page.keyboard.press('Escape');
    await loc('#conta-abrir').click();
    await loc('#btn-foco').click();
    await expect(loc('#palco')).toBeHidden();
    const terminal=await loc('#painel-cmd').boundingBox();
    const equipe=await loc('#painel-esq').boundingBox();
    expect(terminal.x).toBeGreaterThanOrEqual(equipe.x+equipe.width);
    expect(terminal.width).toBeGreaterThan(500);
    await loc('#conta-abrir').click();
    await loc('#btn-foco').click();
    await expect(loc('#palco')).toBeVisible();
    for (const [i, pedido] of ['Reduzir a tarifa de entrega', 'Oferecer frete grátis a partir de R$ 100'].entries()) {
      await loc('#cli-isolar').click();
      await loc('#ficha-pedido').fill(pedido);
      if (!i) {
        await loc('#plano-diretor summary').click();
        await expect(loc('#plano-roteiro')).toContainText('Isolar uma cópia Git');
        await expect(loc('#plano-sugestao')).toContainText('Codex');
        await loc('#plano-diretor summary').click();
      }
      await loc('#ficha-agente').selectOption({ index: i + 1 });
      await loc('#ficha-iniciar').click();
      await expect(loc('.ficha-estado')).toHaveText('Em revisão', { timeout: 12000 });
      await expect(loc('.rev-aviso').first()).toContainText('Pasta principal');
      if (!i) await loc('#fichas-fechar').click();
    }
    await expect(loc('aside.rev-aviso div')).toHaveCount(2);
    await expect(loc('.rev-colunas')).toBeVisible();
    expect(fs.existsSync(marcador)).toBe(false);
    await loc('[data-ficha-acao="compararPrs"]').click();
    await expect(loc('.ficha-prs a')).toHaveAttribute('href', 'https://github.com/loja/frete/pull/12');
    await expect(loc('.ficha-prs code')).toHaveText('frete.js');
    const enviada = fs.readFileSync(marcador, 'utf8');
    expect(enviada).not.toMatch(/frete\.js|ayllu\/run_|Rascunho|tarifa|mutation/i);
    await loc('.rev-mais .rev-numero').first().click();
    await loc('.rev-editor textarea').fill('Inclua o valor exato de R$ 100 na regra.');
    await loc('.rev-editor .cfg-btn-primary').click();
    await expect(loc('.rev-nota')).toContainText('Inclua o valor exato');
    await loc('.fichas-conteudo').evaluate(el => { el.scrollTop = 0; });
    if (process.env.AYLLU_ATLAS_SHOTS) await page.screenshot({ path: path.join(process.env.AYLLU_ATLAS_SHOTS, 'revisao.png'), scale: 'css' });
    // Perda do renderer e da conexão local. A nota deve sobreviver fora da memória do painel.
    await page.reload();
    await expect(loc('#abertura')).toBeHidden({ timeout: 10000 });
    await loc('#btn-fichas-entrega').click();
    await loc('#fichas-lista button').filter({ hasText: 'Oferecer frete grátis' }).click();
    await expect(loc('.rev-nota')).toContainText('Inclua o valor exato');
    await expect(loc('.ficha-prs a')).toHaveCount(0);
    expect(fs.readFileSync(marcador, 'utf8')).toBe(enviada);
    await loc('[data-ficha-acao="compararPrs"]').click();
    await expect(loc('.ficha-prs a')).toBeVisible();
    fs.writeFileSync(path.join(dir, 'offline'), '');
    await loc('[data-ficha-acao="compararPrs"]').click();
    await expect(loc('.ficha-prs .rev-aviso')).toContainText('GitHub');
    await expect(loc('.ficha-prs a')).toHaveCount(0);
    fs.unlinkSync(path.join(dir, 'offline'));
    await loc('[data-ficha-acao="compararPrs"]').click();
    await expect(loc('.ficha-prs a')).toBeVisible();
    await loc('.rev-nota button').click();
    await expect(loc('.rev-mais').first()).toContainText('total >= 100', { timeout:15000 });
    await expect(loc('.ficha-prs a')).toHaveCount(0);
    await expect(loc('.rev-historico')).toContainText('Comentários fora desta comparação');
    await loc('.rev-historico summary').click();
    await expect(loc('.rev-historico button')).toHaveCount(0);
    await loc('.rev-outra').filter({ hasText: 'Reduzir a tarifa' }).click();
    await expect(loc('.rev-mais').first()).toContainText('return 12');
    expect(fs.readFileSync(arquivo, 'utf8')).toBe('export function frete(total) {\n  return 15;\n}\n' + local);
    await loc('[data-ficha-acao="verificar"]').click();
    const aceitar = loc('[data-ficha-acao="aceitar"]');
    const confirmar = loc('[data-ficha-acao="verificar"]').filter({hasText:'Confirmar execução'});
    await expect(aceitar.or(confirmar)).toBeVisible();
    if (await confirmar.isVisible()) await confirmar.click();
    await aceitar.click();
    await loc('[data-ficha-acao="memorizar"]').click();
    await expect(loc('#prj-memoria-titulo')).toHaveValue('Reduzir a tarifa de entrega');
    await expect(loc('#prj-memoria-form')).toBeVisible();
    await loc('#prj-memoria-cancelar').click();
    await expect(loc('#prj-memoria-lista')).not.toContainText('Reduzir a tarifa');
    expect(erros).toEqual([]);
  } catch (err) {
    console.error(erros, (await loc('#modal-fichas-entrega').innerText()).slice(0, 900));
    throw err;
  } finally {
    await app.close();
  }
});
