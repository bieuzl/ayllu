import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { chmod, link, lstat, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

const origem = 'https://github.com/superagent-ai/grok-cli/releases/latest/download';
const arquivo = 'grok-darwin-arm64';

export async function instalarGrokMac(signal: AbortSignal, home = homedir(), baixar = fetch, progresso?: (bytes: number) => void) {
  const pasta = path.join(home, '.grok', 'bin');
  const destino = path.join(pasta, 'grok');
  const existente = 'Já existe um arquivo em ~/.grok/bin/grok. Verifique o caminho e busque as CLIs novamente.';
  for (const dir of [path.dirname(pasta), pasta]) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    if (!(await lstat(dir)).isDirectory()) throw new Error('O diretório de instalação do Grok é um link.');
  }
  if (await lstat(destino).catch(e => { if (e.code !== 'ENOENT') throw e; })) throw new Error(existente);

  async function* obter(nome: string, limite: number) {
    const res = await baixar(`${origem}/${nome}`, { signal });
    if (!res.ok || !res.body) {
      await res.body?.cancel();
      throw new Error(`Falha ao obter ${nome} do GitHub (HTTP ${res.status}).`);
    }
    const leitor = res.body.getReader();
    try {
      while (true) {
        const { value, done } = await leitor.read();
        if (done) return;
        signal.throwIfAborted();
        limite -= value.byteLength;
        if (limite < 0) throw new Error('Download do Grok excedeu o limite de tamanho.');
        yield value;
      }
    } finally {
      await leitor.cancel().catch(() => {});
    }
  }

  let manifesto = '';
  for await (const parte of obter('checksums.txt', 64 * 1024)) manifesto += Buffer.from(parte).toString('ascii');
  const esperado = manifesto.match(/^([a-f0-9]{64})[ \t]+\*?grok-darwin-arm64[ \t]*\r?$/im)?.[1]?.toLowerCase();
  if (!esperado) throw new Error('O Superagent não publicou o SHA-256 do Grok para este Mac.');

  const temp = await mkdtemp(path.join(pasta, '.download-'));
  try {
    const bin = path.join(temp, 'grok');
    const hash = createHash('sha256');
    let bytes = 0;
    async function* verificar() {
      for await (const parte of obter(arquivo, 512 * 1024 * 1024)) {
        bytes += parte.byteLength;
        progresso?.(bytes);
        hash.update(parte);
        yield parte;
      }
    }
    await pipeline(verificar(), createWriteStream(bin, { flags: 'wx', mode: 0o600 }), { signal });
    if (hash.digest('hex') !== esperado) throw new Error('SHA-256 do Grok divergente. Download descartado.');
    await chmod(bin, 0o755);
    signal.throwIfAborted();
    // Publicação atômica. Se outro instalador ganhou a corrida, preserve o executável dele.
    await link(bin, destino).catch(e => {
      if (e.code === 'EEXIST') throw new Error(existente);
      throw e;
    });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
