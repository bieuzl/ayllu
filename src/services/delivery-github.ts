import { repositorioGitHub } from './git-read.js';
import { consultarGithubEquipe, type ConfigGithubEquipe } from './team-github.js';
import { z } from 'zod';
import type { FichaEntrega } from './delivery-schema.js';
import { selecionarCaminhosRevisao } from './worktree-review.js';

type ExecutarCli = (cwd: string, nome: string, args: readonly string[], sig?: AbortSignal) => Promise<string>;
type DestinoPr = { repositorio: string; remoto: string; base: string; branch: string };
type Pr = NonNullable<FichaEntrega['pr']>;
const ref = /^[a-f0-9]{40,64}$/;
const retornoPr = z.object({
  number: z.number().int().positive(), url: z.url(), headRefOid: z.string().regex(ref),
  baseRefName: z.string(), isCrossRepository: z.boolean(), body: z.string().optional(), statusCheckRollup: z.array(z.object({
    conclusion: z.string().optional(), state: z.string().optional(), status: z.string().optional()
  })).nullish()
});
const camposPr = 'number,url,headRefOid,baseRefName,isCrossRepository,statusCheckRollup,body';
const inicioEvidencia = '<!-- ayllu:entrega -->';
const fimEvidencia = '<!-- /ayllu:entrega -->';
const branchFicha = /^ayllu\/run_[a-f0-9-]{36}$/;

// Uma única consulta de metadados. O filtro de arquivos é sempre local.
const consultaPrs = `query AylluSobreposicoes($owner: String!, $repo: String!, $base: String!) {
  repository(owner: $owner, name: $repo) {
    nameWithOwner
    pullRequests(first: 10, baseRefName: $base, states: [OPEN], orderBy: {field: UPDATED_AT, direction: DESC}) {
      pageInfo { hasNextPage }
      nodes {
        number url state baseRefName headRefName isCrossRepository changedFiles
        files(first: 100) { pageInfo { hasNextPage } nodes { path } }
      }
    }
  }
}`;
const pagina = z.object({ hasNextPage: z.boolean() });
const nomeBranch = z.string().min(1).max(1024).refine(nome =>
  !nome.startsWith('-') && !nome.endsWith('.') && !/[\x00-\x20\x7f~^:?*\[\\]|\.\.|@\{/.test(nome) &&
  nome.split('/').every(parte => parte && !parte.startsWith('.') && !parte.endsWith('.lock')));
const prParaComparar = z.object({
  number: z.number().int().positive().max(2147483647), url: z.string(),
  state: z.literal('OPEN'), baseRefName: nomeBranch, headRefName: nomeBranch, isCrossRepository: z.boolean(),
  changedFiles: z.number().int().nonnegative(),
  files: z.object({ pageInfo: pagina, nodes: z.array(z.object({ path: z.string().min(1) })).max(100) }).nullable()
});
const prsAbertos = z.object({
  errors: z.array(z.unknown()).max(0).optional(),
  data: z.object({ repository: z.object({
    nameWithOwner: z.string(),
    pullRequests: z.object({ pageInfo: pagina, nodes: z.array(prParaComparar).max(10) })
  }) })
});

function atualizarEvidencia(corpo: string, evidencia: string) {
  const marcador = `${inicioEvidencia}\n${evidencia}\n${fimEvidencia}`;
  const inicio = corpo.indexOf(inicioEvidencia);
  const fim = corpo.indexOf(fimEvidencia, inicio + inicioEvidencia.length);
  return inicio >= 0 && fim >= 0 ? corpo.slice(0, inicio) + marcador + corpo.slice(fim + fimEvidencia.length)
    : [corpo, marcador].filter(Boolean).join('\n\n');
}

function lerPr(item: unknown, repositorio: string, revisao: string) {
  const dados = retornoPr.parse(item);
  if (dados.url.toLowerCase() !== `https://github.com/${repositorio.toLowerCase()}/pull/${dados.number}`) {
    throw new Error('O GitHub retornou um endereço de PR inesperado.');
  }
  const checks = (dados.statusCheckRollup ?? []).map(check => check.conclusion || check.state || check.status);
  let ci: Pr['ci'] = 'semChecks';
  if (dados.headRefOid !== revisao) ci = 'desatualizado';
  else if (checks.some(estado => estado && ['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'ERROR', 'STARTUP_FAILURE', 'STALE'].includes(estado))) ci = 'falhou';
  else if (checks.length) ci = checks.every(estado => estado && ['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(estado)) ? 'passou' : 'pendente';
  return { dados, pr: { repositorio, numero: dados.number, url: dados.url, revisao, ci, consultadoEm: Date.now() } satisfies Pr };
}

export function criarPublicacaoEntrega(executar: ExecutarCli, obterGithub?: () => ConfigGithubEquipe) {
  function consultarEquipe(cwd: string, esperado: string) {
    return consultarGithubEquipe(cwd, esperado, obterGithub?.(), (args, sig) => executar(cwd, 'gh', args, sig));
  }

  async function repositorioOrigem(cwd: string, sig?: AbortSignal) {
    sig?.throwIfAborted();
    const remoto = await executar(cwd, 'git', ['remote', 'get-url', 'origin'], sig).catch(() => '');
    sig?.throwIfAborted();
    return repositorioGitHub(remoto.replace(/\r?\n$/, ''));
  }

  async function compararPrs(cwd: string, base: string, branch: string, arquivos: string[], sig: AbortSignal, repositorioEsperado: string) {
    sig.throwIfAborted();
    if (!branchFicha.test(branch) || !nomeBranch.safeParse(base).success || branch === base) throw new Error('Branches da ficha inválidas.');
    const repositorio = await repositorioOrigem(cwd, sig);
    if (repositorio !== repositorioEsperado) throw new Error('O origin mudou. Confira novamente o repositório antes de consultar os PRs.');
    const coincidencias: { numero: number; url: string; arquivos: string[] }[] = [];
    const { nomes, parcial: incompleto } = selecionarCaminhosRevisao(arquivos);
    let consultados = 0;
    if (!nomes.length) return { repositorio, consultados, parcial: incompleto, coincidencias };
    const [owner, repo] = repositorio.split('/');
    const texto = await executar(cwd, 'gh', ['api', 'graphql', '--hostname', 'github.com',
      '-f', 'query=' + consultaPrs, '-f', 'owner=' + owner, '-f', 'repo=' + repo, '-f', 'base=' + base], sig).catch(() => {
      sig.throwIfAborted();
      throw new Error('Não foi possível consultar os PRs. Confira a conexão, a instalação do gh e o acesso ao repositório no GitHub.');
    });
    sig.throwIfAborted();
    const inesperado = new Error('O GitHub retornou dados inesperados para os PRs deste repositório.');
    let dados;
    try { dados = prsAbertos.parse(JSON.parse(texto)).data.repository; }
    catch { throw inesperado; }
    if (dados.nameWithOwner.toLowerCase() !== repositorio.toLowerCase()) throw inesperado;
    let parcial = incompleto || dados.pullRequests.pageInfo.hasNextPage;
    const vistos = new Set<number>();
    for (const pr of dados.pullRequests.nodes) {
      const url = 'https://github.com/' + repositorio + '/pull/' + pr.number;
      if (pr.baseRefName !== base || pr.url.toLowerCase() !== url.toLowerCase() || vistos.has(pr.number)) throw inesperado;
      vistos.add(pr.number);
      if (!pr.isCrossRepository && pr.headRefName === branch) continue;
      if (!pr.files) { parcial = true; continue; }
      consultados++;
      const remotos = new Set(pr.files.nodes.map(item => item.path));
      parcial ||= pr.files.pageInfo.hasNextPage || pr.changedFiles !== remotos.size;
      const comuns = nomes.filter(nome => remotos.has(nome));
      if (comuns.length) coincidencias.push({ numero: pr.number, url, arquivos: comuns });
    }
    return { repositorio, consultados, parcial, coincidencias };
  }

  async function destino(cwd: string, base: string, branch: string, sig?: AbortSignal): Promise<DestinoPr> {
    const remoto = (await executar(cwd, 'git', ['remote', 'get-url', '--push', 'origin'], sig)).trim();
    const repositorio = repositorioGitHub(remoto);
    if (!base || base.startsWith('-') || base === branch) throw new Error('A branch de destino do PR é inválida.');
    await executar(cwd, 'git', ['check-ref-format', `refs/heads/${base}`], sig);
    await executar(cwd, 'gh', ['auth', 'status', '--hostname', 'github.com'], sig);
    return { repositorio, remoto, base, branch };
  }

  async function publicar(cwd: string, alvo: DestinoPr, revisao: string, titulo: string, corpo: string, sig: AbortSignal) {
    if (!ref.test(revisao) || !branchFicha.test(alvo.branch)) throw new Error('Revisão da entrega inválida.');
    const publicarBranch = () => executar(cwd, 'git', ['push', '--no-follow-tags', '--recurse-submodules=no', '--',
      alvo.remoto, `${revisao}:refs/heads/${alvo.branch}`], sig);
    const existentes = z.array(z.unknown()).parse(JSON.parse(await executar(cwd, 'gh', ['pr', 'list', '--repo', alvo.repositorio,
      '--head', alvo.branch, '--state', 'open', '--json', camposPr], sig)));
    for (const item of existentes) {
      const { dados, pr } = lerPr(item, alvo.repositorio, revisao);
      if (dados.isCrossRepository) continue;
      if (dados.baseRefName !== alvo.base) throw new Error('Já existe um PR desta branch com outro destino. Confira-o no GitHub.');
      const corpoAtual = dados.body || '';
      const corpoNovo = atualizarEvidencia(corpoAtual, corpo);
      if (pr.ci === 'desatualizado') {
        sig.throwIfAborted();
        await publicarBranch();
        pr.ci = 'semChecks';
      }
      if (corpoNovo !== corpoAtual) await executar(cwd, 'gh', ['api', '--method', 'PATCH', `repos/${alvo.repositorio}/pulls/${pr.numero}`, '-f', `body=${corpoNovo}`], sig);
      return pr;
    }
    sig.throwIfAborted();
    await publicarBranch();
    sig.throwIfAborted();
    const url = (await executar(cwd, 'gh', ['pr', 'create', '--repo', alvo.repositorio, '--draft', '--base', alvo.base, '--head', alvo.branch,
      '--title', titulo, '--body', atualizarEvidencia('', corpo)], sig)).trim();
    const numero = Number(url.match(/\/pull\/(\d+)$/)?.[1]);
    if (!Number.isSafeInteger(numero) || numero < 1 || url.toLowerCase() !== `https://github.com/${alvo.repositorio.toLowerCase()}/pull/${numero}`) {
      throw new Error('O GitHub não retornou o endereço esperado. Confira se o PR foi criado antes de tentar novamente.');
    }
    return { repositorio: alvo.repositorio, numero, url, revisao, ci: 'semChecks' } satisfies Pr;
  }

  async function consultar(cwd: string, pr: Pr, sig: AbortSignal) {
    const bruto = await executar(cwd, 'gh', ['pr', 'view', String(pr.numero), '--repo', pr.repositorio, '--json', camposPr], sig);
    return lerPr(JSON.parse(bruto), pr.repositorio, pr.revisao).pr;
  }
  return { destino, publicar, consultar, repositorioOrigem, compararPrs, consultarEquipe };
}
