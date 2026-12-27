import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { instalarGrokMac } from '../build-ts/src/services/grok-install.js';

async function preparar(t) {
  const home = await mkdtemp(path.join(tmpdir(), 'ayllu-grok-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const pasta = path.join(home, '.grok', 'bin');
  const sha = createHash('sha256').update('teste').digest('hex');
  const manifesto = sha + '  grok-darwin-arm64\n';
  const instalar = (dados = 'teste', lista = manifesto) => instalarGrokMac(
    new AbortController().signal, home, async url => {
      assert.match(url, /^https:\/\/github.com\/superagent-ai\/grok-cli\/releases\/latest\/download\/(checksums.txt|grok-darwin-arm64)$/);
      return new Response(url.endsWith('.txt') ? lista : dados);
    });
  return { instalar, pasta };
}

test('Grok verifica SHA-256 e preserva instalação anterior', async t => {
  const { instalar, pasta } = await preparar(t);
  await instalar();
  await assert.rejects(instalar('novo'), /Já existe/);
  assert.deepEqual(await readdir(pasta), ['grok']);
  const bin = path.join(pasta, 'grok');
  assert.equal(await readFile(bin, 'utf8'), 'teste');
  if (process.platform !== 'win32') assert.ok((await stat(bin)).mode & 0o100);
});

test('Grok descarta download se SHA-256 ausente ou divergente', async t => {
  const { instalar, pasta } = await preparar(t);
  await assert.rejects(instalar('adulterado'), /SHA-256/);
  await assert.rejects(instalar('teste', ''), /SHA-256/);
  assert.deepEqual(await readdir(pasta), []);
});
