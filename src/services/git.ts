import fs from 'node:fs';
import path from 'node:path';

export interface GitInfo {
  inicializado: boolean;
  branch: string;
  alterados: string[];
  commits: { hash: string; msg: string; tempo: string }[];
}

type ProjetoRuntime = { WD: string; gitInfo?: GitInfo };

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
    await Promise.all([...projetos].map(rt => atualizarGitInfoProjeto(rt)));
  }

  async function iniciarGitProjeto(rt: ProjetoRuntime) {
    await executarGit(rt.WD, ['init']);
    await atualizarGitInfoProjeto(rt);
  }

  async function reverterCheckpoint(rt: ProjetoRuntime) {
    const gi = await atualizarGitInfoProjeto(rt, true);
    const alvo = gi.commits[0];
    if (!gi.inicializado || !alvo || gi.commits.length < 2) return null;
    await executarGit(rt.WD, ['reset', '--hard', 'HEAD~1']);
    await atualizarGitInfoProjeto(rt);
    return alvo;
  }

  async function criarCheckpoint(rt: ProjetoRuntime, mensagem: string) {
    await lerGit(rt.WD, ['add', '-A']);
    await lerGit(rt.WD, ['commit', '-m', mensagem]);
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
    criarCheckpoint,
    lerGitBriefing
  };
}
