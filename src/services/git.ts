import fs from 'node:fs';
import path from 'node:path';
import { conteudoSensivel, lerTextoContexto, nomeSensivel } from '../security/context-files.js';

export interface GitInfo {
  inicializado: boolean;
  branch: string;
  alterados: string[];
  commits: { hash: string; msg: string; tempo: string }[];
}

type ProjetoRuntime = { WD: string; pastaFisica?: string; gitInfo?: GitInfo };

export function gitInicializado(rt: Pick<ProjetoRuntime, 'WD'>) {
  return Boolean(rt.WD) && fs.existsSync(path.join(rt.WD, '.git'));
}

type ExecutarGit = (cwd: string, args: readonly string[]) => Promise<string>;

export function criarServicoGit(lerGit: ExecutarGit, executarGit: ExecutarGit) {
  async function atualizarGitInfoProjeto(rt: ProjetoRuntime, exigirStatusValido = false): Promise<GitInfo> {
    const init = gitInicializado(rt);
    if (!init) {
      rt.gitInfo = { inicializado: false, branch: '', alterados: [], commits: [] };
      return rt.gitInfo;
    }
    const branch = (await lerGit(rt.WD, ['symbolic-ref', '--quiet', '--short', 'HEAD'])).trim()
      || (await lerGit(rt.WD, ['rev-parse', '--short', 'HEAD'])).trim();
    const consultarStatus = exigirStatusValido ? executarGit : lerGit;
    const stRaw = await consultarStatus(rt.WD, ['status', '--short']);
    const alterados = stRaw.split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 30);
    const logRaw = await lerGit(rt.WD, ['log', '-n', '8', '--pretty=format:%h%x00%s%x00%cr']);
    const commits = logRaw.split(/\r?\n/).filter(Boolean).map(l => {
      const [hash, msg, tempo] = l.split('\0');
      return { hash: hash || '', msg: msg || '', tempo: tempo || '' };
    });
    rt.gitInfo = { inicializado: true, branch, alterados, commits };
    return rt.gitInfo;
  }

  async function atualizarGitInfoCidade(projetos: Iterable<ProjetoRuntime>) {
    // Limite processos simultâneos na abertura de cidades com muitos repositórios.
    const fila = projetos[Symbol.iterator]();
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let item = fila.next(); !item.done; item = fila.next()) await atualizarGitInfoProjeto(item.value);
    }));
  }

  async function iniciarGitProjeto(rt: ProjetoRuntime) {
    await executarGit(rt.WD, ['init']);
    await atualizarGitInfoProjeto(rt);
  }

  async function reverterCheckpoint(rt: ProjetoRuntime, esperado?: string) {
    const gi = await atualizarGitInfoProjeto(rt, true);
    const alvo = gi.commits[0];
    if (!gi.inicializado || !alvo || gi.commits.length < 2) return null;
    if (!/^[0-9a-f]{3,64}$/.test(alvo.hash) || (esperado !== undefined && esperado !== alvo.hash)) {
      throw new Error('O último commit mudou. Atualize o Git e confira o histórico.');
    }
    if ((await executarGit(rt.WD, ['status', '--porcelain=v1', '--untracked-files=no'])).trim()) throw new Error('Há alterações locais. Salve ou guarde as alterações antes de reverter.');
    await executarGit(rt.WD, ['reset', '--keep', alvo.hash + '~1']);
    await atualizarGitInfoProjeto(rt);
    return alvo;
  }

  const estadoCheckpoint = (rt: ProjetoRuntime) => executarGit(rt.WD, [
    'status', '--porcelain=v1', '--no-renames', '-z', '--untracked-files=all',
    '--', '.', ':(exclude,top).ayllu'
  ]);

  async function baseCheckpoint(rt: ProjetoRuntime) {
    if (await estadoCheckpoint(rt)) return null;
    return identidadeGit(rt);
  }

  function identidadeGit(rt: ProjetoRuntime) {
    // Inclui a branch e o commit, inclusive em um repositório recém-inicializado.
    return executarGit(rt.WD, ['status', '--porcelain=v2', '--branch', '--no-ahead-behind', '-uno'])
      .then(saida => saida.split('\n').filter(l => l.startsWith('# branch.')).join('\n'));
  }

  async function criarCheckpoint(rt: ProjetoRuntime, mensagem: string, base: string | null) {
    if (!base) return 'Checkpoint ignorado. O projeto já tinha alterações antes da tarefa.';
    const arquivos = (await estadoCheckpoint(rt)).split('\0').filter(Boolean);
    if (!arquivos.length) return '';
    const caminhos = arquivos.map(linha => linha.slice(3));
    if (caminhos.some(nomeSensivel) || arquivos.some(l => l[0] !== ' ' && !l.startsWith('??'))) {
      return 'Checkpoint ignorado. Há arquivos protegidos ou alterações já preparadas para commit.';
    }
    if (base !== await identidadeGit(rt)) return 'Checkpoint ignorado. A branch ou o commit mudou durante a tarefa.';
    const alvos = caminhos.map(c => ':(literal)' + c);
    if (Buffer.byteLength(alvos.join(' ')) > 24000) return 'Muitos arquivos para o checkpoint automático. Revise as alterações no Git.';
    // Nunca prepare arquivos que não puderam ser inspecionados. O usuário ainda pode fazer o commit manual.
    const raiz = fs.realpathSync(rt.WD);
    if (rt.pastaFisica && raiz !== rt.pastaFisica) throw new Error('A pasta mudou de destino.');
    let restante = 4 * 1024 * 1024;
    const revisar = 'Checkpoint ignorado. Revise no Git os arquivos grandes, binários ou com possíveis credenciais.';
    if (conteudoSensivel(mensagem)) return revisar;
    for (const [i, caminho] of caminhos.entries()) {
      if (arquivos[i]?.startsWith(' D')) continue;
      const conteudo = lerTextoContexto(raiz, caminho, Math.min(restante, 512 * 1024));
      if (conteudo === undefined) return revisar;
      restante -= Buffer.byteLength(conteudo);
    }
    const novos = alvos.filter((_, i) => arquivos[i]?.startsWith('??'));
    if (novos.length) await executarGit(rt.WD, ['add', '--intent-to-add', '--', ...novos]);
    await executarGit(rt.WD, ['commit', '--only', '-m', mensagem, '--', ...alvos]);
    return '';
  }

  async function lerGitBriefing(rt: ProjetoRuntime, qtd: number) {
    const diff = await lerGit(rt.WD, ['diff', 'HEAD', '--stat']);
    const log = await lerGit(rt.WD, ['log', `-${qtd}`, '--oneline']);
    return '## Git recente\n' + diff + log;
  }

  return {
    atualizarGitInfoProjeto,
    atualizarGitInfoCidade,
    iniciarGitProjeto,
    reverterCheckpoint,
    baseCheckpoint,
    criarCheckpoint,
    lerGitBriefing
  };
}
