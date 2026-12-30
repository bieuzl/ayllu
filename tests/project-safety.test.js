import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { criarServicoGit } from '../build-ts/src/services/git.js';
import { carregarEstadoProjeto, listarArtefatosProjeto } from '../build-ts/src/services/project-files.js';
import { salvarInterno } from '../build-ts/src/security/project-state.js';
import { analisarComandoDestrutivo } from '../build-ts/src/security/commandGuard.js';

function temporario(t) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-seguro-'));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  return fs.realpathSync(pasta);
}

test('Estado interno não altera arquivos ligados, nem grava após troca do diretório', t => {
  const WD = temporario(t);
  const rt = { WD, pastaFisica: WD };
  const pasta = path.join(WD, '.ayllu');
  fs.mkdirSync(pasta);
  const destino = path.join(pasta, 'estado.md');
  const manual = path.join(WD, 'manual.md');
  salvarInterno(rt, destino, 'antes');
  salvarInterno(rt, destino, 'depois');
  fs.linkSync(destino, manual);
  assert.throws(() => salvarInterno(rt, destino, 'errado'), /inseguro/);
  fs.unlinkSync(destino);
  fs.rmdirSync(pasta);
  fs.symlinkSync(temporario(t), pasta, 'junction');
  assert.throws(() => salvarInterno(rt, destino, 'errado'), /inseguro/);
  assert.equal(fs.existsSync(destino), false);
  fs.writeFileSync(destino, 'Objetivo: dado externo');
  Object.assign(rt, { ARQ_ESTADO: destino, ARQ_ARTEFATOS: pasta });
  carregarEstadoProjeto(rt);
  assert.equal(rt.estado.objetivo, '');
  assert.deepEqual(listarArtefatosProjeto(rt), []);
  assert.equal(fs.readFileSync(manual, 'utf8'), 'depois');
});

test('Checkpoint não inclui estado do Ayllu, credenciais ou mudanças anteriores ao pedido', async t => {
  const WD = temporario(t);
  const exec = async (cwd, args) => execFileSync('git', ['-c', 'user.name=Teste', '-c', 'user.email=test@example.org',
    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], {cwd, encoding:'utf8', stdio:'pipe'});
  const git = criarServicoGit(exec, exec);
  const rt = { WD };
  await exec(WD, ['init', '-b', 'main']);
  fs.mkdirSync(path.join(WD,'.ayllu'));
  fs.writeFileSync(path.join(WD,'.ayllu','estado.md'), 'interno');
  const base = await git.baseCheckpoint(rt);
  fs.writeFileSync(path.join(WD,'normal.ts'), 'const ok = true');
  assert.equal(await git.criarCheckpoint(rt, 'primeiro', base), '');
  assert.equal((await exec(WD, ['ls-files'])).trim(), 'normal.ts');
  const limpa = await git.baseCheckpoint(rt);
  fs.writeFileSync(path.join(WD,'.env'), 'EXEMPLO=teste');
  assert.match(await git.criarCheckpoint(rt, 'segundo', limpa), /ignorado/);
  fs.unlinkSync(path.join(WD,'.env'));
  fs.writeFileSync(path.join(WD,'exemplo.js'), 'const apiKey = "teste-ficticio";');
  assert.match(await git.criarCheckpoint(rt, 'segundo', limpa), /credenciais/);
  assert.equal(await exec(WD, ['diff','--cached','--name-only']), '');
  fs.unlinkSync(path.join(WD,'exemplo.js'));
  fs.appendFileSync(path.join(WD,'normal.ts'),'\n');
  assert.equal(await git.baseCheckpoint(rt), null);
  assert.match(await git.criarCheckpoint(rt, 'terceiro', null), /ignorado/);
  assert.equal((await exec(WD, ['rev-list','--count','HEAD'])).trim(), '1');
  assert.equal(await exec(WD, ['diff','--cached','--name-only']), '');
  fs.unlinkSync(path.join(WD,'normal.ts'));
  assert.equal(await git.criarCheckpoint(rt, 'remoção', limpa), '');
  assert.equal(await exec(WD, ['ls-files']), '');
});

test('Comandos de descarte no Git exigem confirmação, inclusive com opções globais', () => {
  for (const comando of ['git -C projeto reset --hard', 'git clean -f', 'git restore .', 'git branch -D teste']) {
    assert.equal(analisarComandoDestrutivo(comando).destrutivo, true, comando);
  }
  for (const comando of ['git status', 'git clean -nfd', 'git restore --staged teste']) {
    assert.equal(analisarComandoDestrutivo(comando).destrutivo, false, comando);
  }
});
