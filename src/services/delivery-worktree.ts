import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { criarRevisaoWorktree } from './worktree-review.js';
import { estaDentroDeCaminhoReal, resolverCaminhoSeguro } from '../security/pathGuard.js';

const sha = z.string().regex(/^[a-f0-9]{40,64}$/);
const assinaturaSchema = z.string().length(64);
export const checkoutEntregaSchema = z.object({
  head: sha,
  branch: z.string(),
  assinatura: assinaturaSchema,
  arquivos: z.array(z.object({ caminho: z.string(), assinatura: assinaturaSchema }))
});
export type CheckoutEntrega = z.infer<typeof checkoutEntregaSchema>;
type WorktreeEntrega = { projeto: string; branch: string; origem: string; commit: string };

const caminhosEntrega = ['--', '.', ':(exclude,top).ayllu'] as const;
type LerGit = (cwd: string, args: readonly string[]) => Promise<string>;
const hash = (valor: string) => createHash('sha256').update(valor).digest('hex');

async function assinarArquivo(cwd: string, relativo: string) {
  const arquivo = path.resolve(cwd, relativo);
  if (arquivo === cwd || !estaDentroDeCaminhoReal(arquivo, cwd)) throw new Error('O Git retornou um caminho fora do projeto.');
  try {
    const pastaReal = await fs.promises.realpath(path.dirname(arquivo));
    if (!estaDentroDeCaminhoReal(pastaReal, cwd)) throw new Error('Uma alteração aponta para fora do projeto.');
    const stat = await fs.promises.lstat(arquivo);
    if (stat.isSymbolicLink()) return `link:${await fs.promises.readlink(arquivo)}`;
    if (!stat.isFile()) throw new Error('O estado de um submódulo ou arquivo especial precisa ser revisado no Git.');
    const digest = createHash('sha256');
    const handle = await fs.promises.open(arquivo, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    try {
      const aberto = await handle.stat();
      if (!aberto.isFile() || aberto.ino !== stat.ino || aberto.dev !== stat.dev) throw new Error('O arquivo mudou durante a leitura.');
      const bloco = Buffer.allocUnsafe(64 * 1024);
      let bytesLidos = (await handle.read(bloco)).bytesRead;
      while (bytesLidos > 0) {
        digest.update(bloco.subarray(0, bytesLidos));
        bytesLidos = (await handle.read(bloco)).bytesRead;
      }
      const fim = await handle.stat();
      if (aberto.size !== fim.size || aberto.mtimeMs !== fim.mtimeMs || aberto.ctimeMs !== fim.ctimeMs) {
        throw new Error('Um arquivo mudou enquanto o Ayllu lia as alterações. Tente novamente.');
      }
      return `${aberto.mode}:${digest.digest('hex')}`;
    } finally { await handle.close(); }
  } catch (erro) {
    if (erro && typeof erro === 'object' && 'code' in erro && erro.code === 'ENOENT') return 'ausente';
    throw erro;
  }
}

export function criarLeitorCheckoutEntrega(lerGit: LerGit) {
  const ler = (cwd: string, args: readonly string[]) => lerGit(cwd, ['--no-optional-locks', ...args]);
  async function referencia(cwd: string) {
    const raiz = (await ler(cwd, ['rev-parse', '--show-toplevel'])).trim();
    if (await fs.promises.realpath(raiz) !== cwd) throw new Error('Vincule o projeto à pasta raiz do repositório Git.');
    const ref = (await ler(cwd, ['symbolic-ref', '--quiet', 'HEAD'])).trim();
    const prefixo = 'refs/heads/';
    if (!ref.startsWith(prefixo)) throw new Error('Selecione uma branch do Git.');
    const branch = ref.slice(prefixo.length);
    const head = sha.parse((await ler(cwd, ['rev-parse', '--verify', `${ref}^{commit}`])).trim());
    return { head, branch, arquivos: [], assinatura: hash(JSON.stringify([head, branch, '', []])) };
  }

  function pastaWorktree(projeto: string, id: string) {
    if (!/^run_[0-9a-f-]{36}$/.test(id)) throw new Error('Identificador de ficha inválido.');
    const pai = path.dirname(projeto);
    const destino = path.join(pai, 'Ayllu Worktrees', hash(projeto).slice(0, 16), id);
    if (estaDentroDeCaminhoReal(destino, projeto)) throw new Error('A pasta do projeto ocupa a raiz usada pelo Ayllu para worktrees.');
    const seguro = resolverCaminhoSeguro(destino, pai);
    if (!seguro.ok || seguro.realPath !== destino) throw new Error('A pasta de worktrees do Ayllu aponta para outro local.');
    return destino;
  }

  async function conferirWorktree(worktree: WorktreeEntrega, id: string, cwd: string) {
    if (cwd !== pastaWorktree(worktree.projeto, id) || worktree.branch !== `ayllu/${id}`) throw new Error('Pasta da ficha inválida.');
    const local = await referencia(cwd);
    if (local.branch !== worktree.branch) throw new Error('Volte à branch da ficha antes de continuar.');
    const comuns = await Promise.all([worktree.projeto, cwd].map(async pasta =>
      fs.promises.realpath(path.resolve(pasta, (await ler(pasta, ['rev-parse', '--git-common-dir'])).trim()))));
    if (comuns[0] !== comuns[1]) throw new Error('A pasta da ficha pertence a outro repositório.');
  }

  async function prepararWorktree(worktree: WorktreeEntrega, id: string, cwd: string) {
    if (cwd !== pastaWorktree(worktree.projeto, id) || worktree.branch !== `ayllu/${id}`) throw new Error('Pasta da ficha inválida.');
    if (!fs.existsSync(cwd)) {
      const existentes = await ler(worktree.projeto, ['worktree', 'list', '--porcelain', '-z']);
      if (existentes.split('\0').some(linha => linha === `branch refs/heads/${worktree.branch}`)) {
        throw new Error('O Git ainda vincula a branch da ficha a outra pasta. Confira a worktree antes de tentar novamente.');
      }
      await fs.promises.mkdir(path.dirname(cwd), { recursive: true });
      if (cwd !== pastaWorktree(worktree.projeto, id)) throw new Error('Pasta da ficha inválida.');
      const ref = await ler(worktree.projeto, ['show-ref', '--hash', '--verify', `refs/heads/${worktree.branch}`]).catch(() => '');
      if (ref && ref.trim() !== worktree.commit) throw new Error('A branch da ficha já possui alterações fora da worktree esperada.');
      await ler(worktree.projeto, ['worktree', 'add', ...(ref ? [cwd, worktree.branch] : ['-b', worktree.branch, cwd, worktree.commit])]);
    }
    await conferirWorktree(worktree, id, cwd);
  }

  async function copiarArquivoLocal(projeto: string, cwd: string, arquivo: string) {
    if (!arquivo || path.isAbsolute(arquivo) || /[\x00-\x1f\\:]/.test(arquivo) || arquivo.split('/').some(segmento => !segmento || segmento === '..' || segmento === '.' || /^(\.git|\.ayllu)$/i.test(segmento))) {
      throw new Error('Informe caminhos relativos a arquivos do projeto.');
    }
    const origem = resolverCaminhoSeguro(arquivo, projeto);
    const destino = resolverCaminhoSeguro(arquivo, cwd);
    if (!origem.ok || !destino.ok || origem.realPath !== path.resolve(projeto, arquivo) || destino.realPath !== path.resolve(cwd, arquivo)) {
      throw new Error('Um arquivo local aponta para outra pasta.');
    }
    const fonte = origem.realPath;
    const alvo = destino.realPath;
    for (const pasta of [projeto, cwd]) {
      const ignorado = await ler(pasta, ['check-ignore', '--no-index', '--', arquivo]).catch(() => '');
      if (!ignorado) throw new Error(`O arquivo local ${arquivo} precisa estar ignorado pelo Git nas duas pastas.`);
    }
    if (!(await fs.promises.lstat(fonte)).isFile()) throw new Error(`O caminho ${arquivo} precisa apontar para um arquivo comum.`);
    await fs.promises.mkdir(path.dirname(alvo), { recursive: true });
    try { await fs.promises.copyFile(fonte, alvo, fs.constants.COPYFILE_EXCL); }
    catch (erro) {
      if (!(erro instanceof Error && 'code' in erro && erro.code === 'EEXIST' && (await fs.promises.lstat(alvo)).isFile())) throw erro;
    }
  }

  async function conferirRetomada(cwd: string, base: string, atual: string) {
    if (await ler(cwd, ['ls-files', '--unmerged', '-z'])) {
      throw new Error('Resolva os conflitos do Git na pasta da ficha antes de continuar.');
    }
    if (base !== atual) await ler(cwd, ['--no-replace-objects', 'merge-base', '--is-ancestor', base, atual]).catch(() => {
      throw new Error('O histórico da ficha mudou. Confira a branch de origem antes de continuar.');
    });
  }

  async function criarCommit(cwd: string, titulo: string, locais: string[] = []) {
    if (await ler(cwd, ['diff', '--cached', '--name-only', '--', '.ayllu', ...locais.map(nome => `:(literal)${nome}`)])) {
      throw new Error('Há arquivos locais de preparação ou arquivos internos do Ayllu no stage. Revise o Git antes de criar o commit.');
    }
    // Um add -A apagaria a seleção parcial do usuário e poderia resolver
    // conflitos no índice sem que ninguém tivesse revisado o resultado.
    const linhas = (await ler(cwd, ['-c', 'core.fsmonitor=false', 'status', '--porcelain=v1', '-z',
      '--no-renames', '--untracked-files=all', ...caminhosEntrega])).split('\0').filter(Boolean);
    if (linhas.some(l => /^(?:DD|AU|UD|UA|DU|AA|UU)/.test(l))) {
      throw new Error('Resolva os conflitos do Git antes de criar o commit.');
    }
    if (linhas.some(l => l[0] !== ' ' && l[0] !== '?')) {
      if (linhas.some(l => l[1] !== ' ')) {
        throw new Error('Há alterações dentro e fora do stage. Revise a seleção no Git antes de criar o commit.');
      }
      // Tudo já está preparado. Não escreva no índice novamente.
    } else if (locais.length) {
      const [modificados, novos] = await Promise.all([
        ler(cwd, ['diff', '--name-only', '--no-renames', '-z', ...caminhosEntrega]),
        ler(cwd, ['ls-files', '--others', '--exclude-standard', '-z', ...caminhosEntrega])
      ]);
      const locaisNormalizados = new Set(locais.map(nome => nome.toLowerCase()));
      const arquivos = [...new Set([...modificados.split('\0'), ...novos.split('\0')])]
        .filter(nome => nome && !locaisNormalizados.has(nome.toLowerCase()));
      for (let i = 0; i < arquivos.length; i += 128) {
        await ler(cwd, ['add', '-A', '--', ...arquivos.slice(i, i + 128).map(nome => `:(literal)${nome}`)]);
      }
    } else await ler(cwd, ['add', '-A', ...caminhosEntrega]);
    await ler(cwd, ['commit', '-m', titulo]);
  }

  async function conferirHistoricoParaPr(cwd: string, base: string, atual: string, locais: string[] = []) {
    await ler(cwd, ['merge-base', '--is-ancestor', base, atual]).catch(() => {
      throw new Error('A branch da ficha deixou de descender do commit de origem. Confira o histórico Git.');
    });
    const contemArquivosLocais = await ler(cwd, ['log', '--full-history', '--format=%H', `${base}..${atual}`, '--',
      '.ayllu', ...locais.map(nome => `:(literal)${nome}`)]);
    if (contemArquivosLocais) {
      throw new Error('O histórico inclui arquivos locais de preparação ou arquivos internos do Ayllu. Revise a branch antes de publicar.');
    }
  }
  async function capturar(cwd: string): Promise<CheckoutEntrega> {
    const head = (await ler(cwd, ['rev-parse', 'HEAD'])).trim();
    const branch = (await ler(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
    const statusArgs = ['-c', 'core.fsmonitor=false', 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', ...caminhosEntrega];
    const stagedArgs = ['-c', 'core.fsmonitor=false', 'diff', '--no-ext-diff', '--no-textconv', '--cached', '--raw', '-z', '--no-abbrev', '--no-renames', head, ...caminhosEntrega];
    const [status, staged] = await Promise.all([ler(cwd, statusArgs), ler(cwd, stagedArgs)]);
    const entradas = staged.split('\0');
    const indice = new Map<string, string>();
    for (let i = 0; i + 1 < entradas.length; i += 2) {
      const [metadados, caminho] = [entradas[i], entradas[i + 1]];
      if (metadados && caminho) indice.set(caminho, metadados);
    }
    const arquivos = [];
    for (const linha of status.split('\0').filter(Boolean)) {
      const caminho = linha.slice(3);
      arquivos.push({ caminho, assinatura: hash(`${linha.slice(0, 2)}\0${indice.get(caminho) ?? ''}\0${await assinarArquivo(cwd, caminho)}`) });
    }
    const [novoHead, novaBranch, novoStatus, novoStaged] = await Promise.all([
      ler(cwd, ['rev-parse', 'HEAD']), ler(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']), ler(cwd, statusArgs), ler(cwd, stagedArgs)
    ]);
    if (novoHead.trim() !== head || novaBranch.trim() !== branch || novoStatus !== status || novoStaged !== staged) {
      throw new Error('O estado do Git mudou durante a leitura. Tente novamente.');
    }
    return { head, branch, arquivos, assinatura: hash(JSON.stringify([head, branch, staged, arquivos])) };
  }

  async function arquivosAlterados(cwd: string, base: CheckoutEntrega, atual: CheckoutEntrega) {
    const antes = new Map(base.arquivos.map(item => [item.caminho, item.assinatura]));
    const depois = new Map(atual.arquivos.map(item => [item.caminho, item.assinatura]));
    const registrados = base.head === atual.head ? ''
      : await ler(cwd, ['diff', '--no-ext-diff', '--no-textconv', '--name-only', '-z', '--no-renames', base.head, atual.head, ...caminhosEntrega]);
    const noHistorico = new Set(registrados.split('\0').filter(Boolean));
    return [...new Set([...antes.keys(), ...depois.keys(), ...noHistorico])]
      .filter(arquivo => antes.get(arquivo) !== depois.get(arquivo) || noHistorico.has(arquivo))
      .sort();
  }

  const { diffRevisao, caminhosEmComum } = criarRevisaoWorktree(ler, conferirWorktree);
  async function diff(cwd: string, base: CheckoutEntrega, caminhos: string[]) {
    return (await diffRevisao(cwd, base, caminhos)).diff;
  }
  return { referencia, pastaWorktree, prepararWorktree, conferirWorktree, copiarArquivoLocal, criarCommit, conferirHistoricoParaPr,
    conferirRetomada, capturar, arquivosAlterados, diff, diffRevisao, caminhosEmComum };
}
