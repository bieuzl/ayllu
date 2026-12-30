import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { linhaNoDiff } from '../public/delivery-patch.js';
import { criarExecutorCli } from '../build-ts/src/services/cli-runner.js';
import { criarLeitorCheckoutEntrega } from '../build-ts/src/services/delivery-worktree.js';

const escrever = (cwd, nome, texto) => fs.writeFileSync(path.join(cwd, nome), texto);
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });

async function preparar(t) {
  const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-review-')));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  const projeto = path.join(raiz, 'Projeto');
  fs.mkdirSync(projeto);
  git(projeto, 'init', '-q', '-b', 'main');
  git(projeto, 'config', 'user.name', 'Ayllu');
  git(projeto, 'config', 'user.email', 'test@example.invalid');
  git(projeto, 'config', 'commit.gpgsign', 'false');
  git(projeto, 'config', 'core.autocrlf', 'false');
  escrever(projeto, 'ação [2].js', 'export const valor = 1;\n');
  escrever(projeto, 'outro.md', 'estado inicial\n');
  escrever(projeto, 'local.txt', 'senha = valor-antigo\n');
  escrever(projeto, '.gitignore', 'ignorado.txt\n');
  git(projeto, 'add', '.');
  git(projeto, 'commit', '-qm', 'inicial');
  const cli = criarExecutorCli({ homeDir: os.homedir(), obterExtraPath: () => path.dirname(process.execPath) });
  const leitor = criarLeitorCheckoutEntrega((pasta, args) => cli.executarCliTextoEstrito(pasta, 'git', args));
  const base = await leitor.referencia(projeto);
  return { raiz, projeto, base, leitor };
}

test('a prévia unificada inclui Unicode, arquivo novo, removido e commit sem alterar o índice', async t => {
  const { projeto, leitor, base } = await preparar(t);
  escrever(projeto, 'ação [2].js', 'export const valor = 2;\n');
  git(projeto, 'commit', '-qam', 'altera');
  git(projeto, 'rm', '-q', 'outro.md');
  escrever(projeto, 'novo módulo.js', 'primeira\nsegunda');
  const indice = () => fs.readFileSync(path.join(projeto, '.git/index'));
  const antes = indice();
  const { diff, aviso } = await leitor.diffRevisao(projeto, base, ['ação [2].js', 'novo módulo.js', 'outro.md']);
  assert.equal(aviso, '');
  assert.ok(diff.includes('+++ b/ação [2].js'));
  assert.match(diff, /-export const valor = 1;\n\+export const valor = 2;/);
  assert.ok(diff.includes('--- /dev/null\n+++ b/novo módulo.js\n@@ -0,0 +1,2 @@\n+primeira\n+segunda\n\\ No newline'));
  assert.ok(diff.includes('--- a/outro.md\n+++ /dev/null'));
  assert.ok(linhaNoDiff(diff, { arquivo: 'ação [2].js', linha: 1, lado: 'depois' }));
  assert.ok(linhaNoDiff(diff, { arquivo: 'outro.md', linha: 1, lado: 'antes' }));
  assert.ok(linhaNoDiff(diff, { arquivo: 'novo módulo.js', linha: 2, lado: 'depois' }));
  assert.ok(!linhaNoDiff(diff, { arquivo: 'novo módulo.js', linha: 3, lado: 'depois' }));
  assert.deepEqual(indice(), antes);
});

test('a revisão não executa hooks ou filtros e não mostra conteúdo privado, ignorado, externo ou excessivo', async t => {
  const { raiz, projeto, leitor, base } = await preparar(t);
  escrever(projeto, '.env.local', 'oculto');
  escrever(projeto, 'ignorado.txt', 'oculto');
  escrever(projeto, 'cred.txt', 'token = oculto');
  escrever(projeto, 'local.txt', 'oculto');
  escrever(projeto, 'binario', Buffer.from([1, 0, 2]));
  escrever(projeto, 'grande', 'x'.repeat(70_000));
  escrever(projeto, 'ok.txt', 'normal');
  escrever(raiz, 'fora', 'oculto');
  fs.linkSync(path.join(raiz, 'fora'), path.join(projeto, 'link'));
  escrever(projeto, '.gitattributes', 'outro.md filter=teste\n*.js diff=externo\n');
  escrever(projeto, 'outro.md', 'oculto');
  escrever(projeto, 'ação [2].js', 'normal');
  for (const chave of ['filter.teste.clean', 'diff.externo.textconv', 'diff.external', 'core.fsmonitor']) {
    git(projeto, 'config', chave, 'echo executou > marcador');
  }
  const nomes = ['.env.local', 'ignorado.txt', 'cred.txt', 'local.txt', 'binario', 'grande', '../fora', 'link', 'outro.md', 'ação [2].js', 'ok.txt'];
  const { diff, aviso } = await leitor.diffRevisao(projeto, base, nomes);
  assert.match(aviso, /parcial/);
  assert.match(diff, /ok\.txt/);
  assert.match(diff, /ação/);
  assert.doesNotMatch(diff, /oculto|antigo|link|\.env|binario|grande/);
  assert.ok(Buffer.byteLength(diff) <= 65536);
  const { conflitos, aviso: alerta } = await leitor.caminhosEmComum(projeto, base, nomes, []);
  assert.match(alerta, /parcial/);
  assert.ok(!conflitos.some(c => ['.env.local', 'link', 'outro.md'].includes(c.arquivo)));
  assert.equal(fs.existsSync(path.join(projeto, 'marcador')), false);
});

test('compara a pasta principal e outras fichas a partir da base de cada uma, incluindo stage e arquivos novos', async t => {
  const { projeto, leitor, base } = await preparar(t);
  escrever(projeto, 'ação [2].js', 'committed\n');
  git(projeto, 'commit', '-qam', 'mudou');
  const baseOutra = await leitor.referencia(projeto);
  const id = 'run_' + randomUUID();
  const worktree = { projeto, branch: 'ayllu/' + id, origem: 'main', commit: baseOutra.head };
  const cwd = leitor.pastaWorktree(projeto, id);
  await leitor.prepararWorktree(worktree, id, cwd);
  const outra = { id, worktree, cwd, base: baseOutra, origem: 'Ficha B' };
  escrever(projeto, 'outro.md', 'local\n');
  escrever(projeto, 'stage', 'novo\n');
  git(projeto, 'add', 'stage');
  escrever(cwd, 'outro.md', 'da outra ficha\n');
  git(cwd, 'commit', '-qam', 'outro');
  escrever(cwd, 'novo', 'novo da ficha\n');
  const nomes = ['ação [2].js', 'outro.md', 'stage', 'novo', 'intocado'];
  const { conflitos, aviso } = await leitor.caminhosEmComum(projeto, base, nomes, [outra]);
  assert.equal(aviso, '');
  assert.deepEqual(conflitos, [
    { arquivo: 'ação [2].js', origem: 'Pasta principal' },
    { arquivo: 'outro.md', origem: 'Pasta principal' },
    { arquivo: 'stage', origem: 'Pasta principal' },
    { arquivo: 'outro.md', origem: 'Ficha B', fichaId: id },
    { arquivo: 'novo', origem: 'Ficha B', fichaId: id }
  ]);
  const invalida = await leitor.caminhosEmComum(projeto, base, ['novo'], [{ ...outra, cwd: projeto }]);
  assert.deepEqual(invalida.conflitos, []);
  assert.match(invalida.aviso, /parcial/);
});

test('a prévia não corta arquivos no meio e comunica quando atinge os limites de comparação', async t => {
  const { projeto, leitor, base } = await preparar(t);
  escrever(projeto, 'um', 'a'.repeat(40_000));
  escrever(projeto, 'dois', 'b'.repeat(40_000));
  escrever(projeto, 'fim', 'ok\n');
  const { diff, aviso } = await leitor.diffRevisao(projeto, base, ['um', 'dois', 'fim']);
  assert.match(aviso, /parcial/);
  assert.match(diff, /\+\+\+ b\/um/);
  assert.doesNotMatch(diff, /dois/);
  assert.match(diff, /\+\+\+ b\/fim/);
  assert.ok(Buffer.byteLength(diff) <= 65536);
  escrever(projeto, 'linhas', 'a\n'.repeat(1501));
  const grande = await leitor.diffRevisao(projeto, base, ['linhas', 'fim']);
  assert.match(grande.aviso, /parcial/);
  assert.doesNotMatch(grande.diff, /b\/linhas/);
  assert.match(grande.diff, /b\/fim/);
  const muitos = Array.from({ length: 49 }, (_, n) => 'arq-' + n);
  const cobertura = await leitor.caminhosEmComum(projeto, base, muitos, []);
  assert.match(cobertura.aviso, /parcial/);
  assert.deepEqual(cobertura.conflitos, []);
});
