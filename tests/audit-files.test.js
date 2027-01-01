import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { capturarArquivos, compararArquivos } from '../build-ts/src/services/audit-files.js';

function projeto(t) {
  const cwd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-audit-files-')));
  t.after(() => fs.rmSync(cwd, { force: true, recursive: true }));
  const git = (...args) => execFileSync('git', args, { cwd });
  git('init', '-q');
  git('config', 'user.name', 'Ayllu');
  git('config', 'user.email', 'teste@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  const gravar = (nome, conteudo) => fs.writeFileSync(path.join(cwd, nome), conteudo);
  return { cwd, git, gravar };
}

test('audita mudanças em arquivos sujos, novos, apagados e com commit sem gravar o índice', async t => {
  const { cwd, git, gravar } = projeto(t);
  gravar('ja sujo.ts', '1');
  gravar('remover.txt', 'a');
  gravar('estavel.ts', '1');
  gravar('limpo.md', 'antes');
  git('add', '.');
  git('commit', '-qm', 'base');
  gravar('ja sujo.ts', '11');
  gravar('estavel.ts', '2');
  gravar('solto.md', 'a');
  const antes = await capturarArquivos(cwd);
  gravar('ja sujo.ts', '22');
  gravar('limpo.md', 'depois');
  gravar('novo [1].ts', 'conteudo');
  gravar('solto.md', 'texto');
  git('rm', '-q', 'remover.txt');
  git('add', 'limpo.md');
  git('commit', '-qm', 'resultado');
  const indice = fs.readFileSync(path.join(cwd, '.git/index'));
  assert.deepEqual(await compararArquivos(cwd, antes), {
    cobertura: 'completa',
    arquivos: [
      { caminho: 'ja sujo.ts', estado: 'alterado' },
      { caminho: 'limpo.md', estado: 'alterado' },
      { caminho: 'novo [1].ts', estado: 'novo' },
      { caminho: 'remover.txt', estado: 'removido' },
      { caminho: 'solto.md', estado: 'alterado' }
    ]
  });
  assert.deepEqual(fs.readFileSync(path.join(cwd, '.git/index')), indice);
});

test('auditoria omite nomes protegidos, links e itens ignorados, sem acionar o filtro clean', async t => {
  const { cwd, git, gravar } = projeto(t);
  gravar('original.ts', 'base');
  gravar('.gitignore', 'ignorado.txt\n');
  git('add', '.');
  gravar('.gitattributes', '*.ts filter=teste\n');
  git('config', 'filter.teste.clean', 'echo acionado > sentinela.txt');
  git('config', 'core.fsmonitor', 'echo acionado > sentinela.txt');
  const antes = await capturarArquivos(cwd);
  gravar('original.ts', 'outro');
  gravar('ignorado.txt', 'teste');
  fs.mkdirSync(path.join(cwd, '.ayllu'));
  gravar('.ayllu/auto.json', 'interno');
  gravar('.env.local', 'segredo');
  gravar('chave.pem', 'privado');
  fs.linkSync(path.join(cwd, 'chave.pem'), path.join(cwd, 'link.md'));
  if (process.platform !== 'win32') fs.symlinkSync('chave.pem', path.join(cwd, 'link2.md'));
  const atual = await compararArquivos(cwd, antes);
  assert.deepEqual(atual, { cobertura: 'parcial', arquivos: [{ caminho: 'original.ts', estado: 'alterado' }] });
  assert.equal(fs.existsSync(path.join(cwd, 'sentinela.txt')), false);
});

test('auditoria limita resultados e distingue uma pasta indisponível de uma execução sem alterações', async t => {
  const { cwd, gravar } = projeto(t);
  const antes = await capturarArquivos(cwd);
  assert.deepEqual(await compararArquivos(cwd, antes), { cobertura: 'completa', arquivos: [] });
  for (let i = 0; i < 105; i++) gravar('novo-' + i + '.txt', 'x');
  const atual = await compararArquivos(cwd, antes);
  assert.equal(atual.cobertura, 'parcial');
  assert.equal(atual.arquivos.length, 100);
  const sub = path.join(cwd, 'outro');
  fs.mkdirSync(sub);
  assert.equal(await capturarArquivos(sub), null);
  assert.deepEqual(await compararArquivos(sub, antes), { cobertura: 'indisponivel', arquivos: [] });
  assert.equal((await compararArquivos(projeto(t).cwd, antes)).cobertura, 'indisponivel');
});
