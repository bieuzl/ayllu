// Opt-in, sem autenticação, sem executar o conteúdo baixado.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {clonarGithub} from '../build-ts/src/services/github-clone.js';
import {criarLeituraGitLocal} from '../build-ts/src/services/git-read.js';

test('clonagem pública por HTTPS recusa colisões e preserva a origem sem credenciais', {timeout:90000}, async t => {
  const destino = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'ayllu-public-')));
  t.after(()=>fs.rmSync(destino,{recursive:true,force:true,maxRetries:5}));
  const opcoes={destino, repositorio:'octocat/hello-world',signal:AbortSignal.timeout(60000)};
  const cwd=await clonarGithub(opcoes);
  assert.ok(fs.statSync(path.join(cwd,'README')).size>0);
  assert.doesNotMatch(fs.readFileSync(path.join(cwd,'.git','config'),'utf8'),/extraheader|authorization|credential/i);
  const ler=criarLeituraGitLocal(cwd);
  assert.equal((await ler(cwd,['remote','get-url','origin'])).trim(),'https://github.com/octocat/hello-world.git');
  await assert.rejects(clonarGithub(opcoes),/existe/i);
  assert.deepEqual(fs.readdirSync(destino),['hello-world']);
});
