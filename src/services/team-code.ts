import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { publicacaoCodigo } from '../../collaboration/codigo.js';
import { conteudoSensivel } from '../security/context-files.js';
import type { FichaEntrega } from './delivery-schema.js';
import { criarLeitorCheckoutEntrega } from './delivery-worktree.js';
import { dependenciasLocais } from './team-dependencies.js';
import { criarLeituraGitLocal, repositorioGitHub } from './git-read.js';

const sha = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const campos = publicacaoCodigo.shape;
const nomes = ['--name-only', '-z', '--no-ext-diff', '--no-textconv', '--no-renames', '--ignore-submodules=all'];
export class ErroCodigoEquipe extends Error {}

// Uma listagem com comparação de conteúdo pode acionar filtros Git. Desative
// os drivers configurados antes de comparar o índice ao diretório de trabalho.
function semFiltros(chaves: string) {
  const filtros = new Set<string>();
  for (const chave of chaves.split('\0')) {
    const filtro = /^filter\.(.*)\.(?:clean|process|required)$/is.exec(chave)?.[1];
    if (filtro === undefined) continue;
    if (!/^[a-zA-Z0-9_.+-]{1,100}$/.test(filtro) || filtros.size > 64) throw new Error();
    filtros.add(filtro);
  }
  return Array.from(filtros).flatMap(f => ['-c', 'filter.'+f+'.clean=', '-c', 'filter.'+f+'.process=', '-c', 'filter.'+f+'.required=false']);
}

export async function origemEquipe(cwd: string, ler: ReturnType<typeof criarLeituraGitLocal>) {
  const url = await ler(cwd, ['remote', 'get-url', 'origin']);
  const repo = repositorioGitHub(url.replace(/\r?\n$/, '')).toLowerCase();
  if (conteudoSensivel(repo)) throw new Error();
  return campos.repositorio.parse(repo);
}

export async function lerCodigoEquipe(projeto: string, ficha?: FichaEntrega) {
  const cwd = ficha?.cwd ?? projeto;
  const ler = criarLeituraGitLocal(cwd, AbortSignal.timeout(6000));
  const checkout = criarLeitorCheckoutEntrega(ler);
  const git = (...args: string[]) => ler(cwd, args);
  const origem = () => origemEquipe(cwd, ler);
  const wt = ficha?.worktree;
  if (ficha) {
    if (!wt || wt.projeto !== projeto || ficha.base.head !== wt.commit || !sha.test(wt.commit) || !ficha.preparo?.concluido) {
      throw new ErroCodigoEquipe('Selecione uma tarefa isolada já preparada neste projeto.');
    }
    await checkout.conferirWorktree(wt, ficha.id, cwd);
  }
  const { branch, head: commit } = await checkout.referencia(cwd);
  if (!sha.test(commit) || (wt && branch !== wt.branch)) throw new Error();
  if (!campos.branch.safeParse(branch).success || conteudoSensivel(branch) || Buffer.byteLength(branch) > 160) {
    throw new ErroCodigoEquipe('O nome da branch não pode ser compartilhado.');
  }
  const repositorio = await origem().catch(() => {
    throw new ErroCodigoEquipe('Configure o origin do projeto para github.com usando HTTPS sem credenciais ou SSH.');
  });
  const filtros = semFiltros(await git('config', '--null', '--name-only', '--list'));
  const saidas = await Promise.all([
    git(...filtros, 'diff-files', ...nomes, '--'),
    git('diff', '--cached', ...nomes, commit, '--'),
    git('ls-files', '--others', '--exclude-standard', '-z'),
    wt && commit !== wt.commit ? git('diff', ...nomes, wt.commit, commit, '--') : ''
  ]);
  // A prévia expõe somente nomes. Nunca enviar o conteúdo, URLs brutas,
  // caminhos de preparo, credenciais, diretórios internos ou respostas da CLI.
  const privados = new Set(ficha?.preparo?.arquivosLocais.map(s => s.normalize('NFKC').toLowerCase()));
  const permitido = (nome: string) => campos.arquivos.element.safeParse(nome).success &&
    !nome.includes('\ufffd') && !conteudoSensivel(nome) &&
    !privados.has(nome.normalize('NFKC').toLowerCase());
  const candidatos: string[] = [];
  let parcial = false;
  for (const nome of [...new Set(saidas.flatMap(s => s.split('\0').filter(Boolean)))].sort()) {
    if (candidatos.length === 32 || Buffer.byteLength(JSON.stringify([...candidatos, nome])) > 1200) { parcial = true; break; }
    if (!permitido(nome)) { parcial = true; continue; }
    const destino = path.join(cwd, nome);
    const st = await lstat(destino).catch(e => {
      if (e.code !== 'ENOENT') throw e;
    });
    if (st && (!st.isFile() || st.nlink !== 1 || await realpath(destino).catch(() => '') !== destino)) {
      parcial = true;
      continue;
    }
    candidatos.push(nome);
  }
  // Arquivos já rastreados continuam no índice mesmo se passaram a ser ignorados.
  const ignorados = candidatos.length ? new Set((await git('--literal-pathspecs', 'ls-files', '--cached',
    '--ignored', '--exclude-standard', '-z', '--', ...candidatos)).split('\0')) : new Set<string>();
  const arquivos = candidatos.filter(nome => !ignorados.has(nome));
  parcial ||= arquivos.length !== candidatos.length;
  const dependencias = await dependenciasLocais(cwd, arquivos, saidas[2], git, permitido).catch(() => []);
  const final = await checkout.referencia(cwd);
  if (final.head !== commit || final.branch !== branch || await origem() !== repositorio) {
    throw new ErroCodigoEquipe('O projeto mudou durante a leitura. Atualize a prévia.');
  }
  const pr = ficha?.pr;
  const confirmado = pr && pr.repositorio.toLowerCase() === repositorio && pr.revisao === commit &&
    pr.ci !== 'desatualizado' && campos.pr.safeParse(pr.numero).success &&
    pr.url.toLowerCase() === 'https://github.com/' + repositorio + '/pull/' + pr.numero;
  return { repositorio, branch, commit, arquivos, parcial, ...(dependencias.length ? { dependencias } : {}), ...(confirmado ? { pr: pr.numero } : {}),
    ...(ficha ? { agenteId: ficha.tentativas.at(-1)?.agenteId || ficha.preparo?.agenteId } : {}) };
}
