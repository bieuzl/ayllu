import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { criarLeituraGitLocal } from './git-read.js';
import { conteudoSensivel, nomeSensivel } from '../security/context-files.js';

const maxEntradas = 8192;
const maxAlteracoes = 100;
type Captura = {
  raiz: string;
  marcas: Map<string, string | null | false>;
  incompleta: boolean;
  truncada: boolean;
};
type Resultado = {
  arquivos: { caminho: string; estado: 'novo' | 'alterado' | 'removido' }[];
  cobertura: 'completa' | 'parcial' | 'indisponivel';
};

// Só nomes do índice e do disco. Não usar "status" ou "ls-files -m", que
// podem acionar filtros clean definidos no projeto. Não preservar conteúdo.
async function listar(cwd: string) {
  const stdout = await criarLeituraGitLocal(cwd)(cwd, [
    'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.', ':(exclude,top).ayllu'
  ]);
  return stdout.split('\0');
}

export async function capturarArquivos(cwd: string): Promise<Captura | null> {
  try {
    if (!path.isAbsolute(cwd)) return null;
    const inicio = performance.now();
    const raiz = await realpath(cwd);
    const git = await lstat(path.join(raiz, '.git'));
    if (!git.isDirectory() && !git.isFile()) return null;
    const pasta = await lstat(raiz, { bigint: true });
    const captura: Captura = {
      raiz: pasta.dev + ':' + pasta.ino, marcas: new Map(), incompleta: false, truncada: false
    };
    const nomes = new Set<string>();
    for (const nome of await listar(raiz)) {
      if (!nome) continue;
      if (nomes.size === maxEntradas || performance.now() - inicio > 1800) {
        captura.truncada = true;
        break;
      }
      if (nome.length > 1024 || /[\\\ufffd]/.test(nome) || nomeSensivel(nome) || conteudoSensivel(nome)) {
        captura.incompleta = true;
        continue;
      }
      nomes.add(nome);
    }
    // Comparar os metadados, inclusive de arquivos que já tinham mudanças.
    // null significa ausência no disco. false marca caminhos não inspecionados.
    const pastas = new Map<string, Promise<boolean>>();
    const fila = nomes.values();
    await Promise.all(Array.from({ length: Math.min(nomes.size, 12) }, async () => {
      for (const nome of fila) {
        if (performance.now() - inicio > 2000) {
          captura.truncada = true;
          break;
        }
        captura.marcas.set(nome, false);
        const alvo = path.join(raiz, nome);
        const pai = path.dirname(alvo);
        try {
          if (!pastas.has(pai)) pastas.set(pai, realpath(pai).then(fisica => fisica === pai));
          if (!await pastas.get(pai)) {
            captura.incompleta = true;
            continue;
          }
          const st = await lstat(alvo, { bigint: true });
          if (!st.isFile() || st.nlink !== 1n) {
            captura.incompleta = true;
            continue;
          }
          captura.marcas.set(nome, [st.ino, st.size, st.mode, st.mtimeNs, st.ctimeNs].join(':'));
        } catch (erro) {
          if ((erro as NodeJS.ErrnoException).code === 'ENOENT') captura.marcas.set(nome, null);
          else captura.incompleta = true;
        }
      }
    }));
    return captura;
  } catch { return null; }
}

export async function compararArquivos(cwd: string, antes: Captura | null): Promise<Resultado> {
  const depois = antes && await capturarArquivos(cwd);
  if (!antes || !depois || antes.raiz !== depois.raiz) return { arquivos: [], cobertura: 'indisponivel' };
  const arquivos: Resultado['arquivos'] = [];
  let bytes = 0;
  let parcial = antes.incompleta || depois.incompleta || antes.truncada || depois.truncada;
  const nomes = new Set([...antes.marcas.keys(), ...depois.marcas.keys()]);
  for (const caminho of [...nomes].sort()) {
    const a = antes.marcas.get(caminho);
    const b = depois.marcas.get(caminho);
    // Se o inventário acabou no meio, ausência na lista não implica exclusão.
    if (a === false || b === false) continue;
    if ((a === undefined && antes.truncada) || (b === undefined && depois.truncada)) continue;
    if ((a ?? null) === (b ?? null)) continue;
    bytes += Buffer.byteLength(caminho);
    if (arquivos.length === maxAlteracoes || bytes > 16 * 1024) { parcial = true; break; }
    arquivos.push({ caminho, estado: a == null ? 'novo' : b == null ? 'removido' : 'alterado' });
  }
  return { arquivos, cobertura: parcial ? 'parcial' : 'completa' };
}
