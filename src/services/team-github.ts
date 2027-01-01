import { z } from 'zod';
import { publicacaoCodigo } from '../../collaboration/codigo.js';
import { conteudoSensivel } from '../security/context-files.js';
import { criarLeituraGitLocal } from './git-read.js';
import { criarLeitorCheckoutEntrega } from './delivery-worktree.js';
import { ErroCodigoEquipe, origemEquipe } from './team-code.js';

export type ConfigGithubEquipe = { metodo: string; token: string };
const limite = 96 * 1024;
// O único parâmetro de rede é o par proprietário/repositório lido no Git local.
const query = `query AylluEquipe($owner: String!, $repo: String!) {
  repository(owner: $owner, name: $repo) {
    nameWithOwner
    pullRequests(first: 20, states: [OPEN], orderBy: {field: UPDATED_AT, direction: DESC}) {
      pageInfo { hasNextPage }
      nodes { number state headRefName baseRefName headRefOid isCrossRepository isDraft reviewDecision }
    }
  }
}`;
const campos = publicacaoCodigo.shape;
const ramo = campos.branch.refine(nome => !conteudoSensivel(nome));
const pareceres = { APPROVED:'aprovado', CHANGES_REQUESTED:'ajustes', REVIEW_REQUIRED:'pendente' } as const;
const pr = z.object({
  number: z.int().positive().max(2147483647), state: z.literal('OPEN'),
  headRefName: ramo, baseRefName: ramo, headRefOid: campos.commit,
  isCrossRepository: z.boolean(), isDraft: z.boolean(),
  reviewDecision: z.enum(['APPROVED','CHANGES_REQUESTED','REVIEW_REQUIRED']).nullable()
});
const resultado = z.object({
  errors: z.array(z.unknown()).max(0).optional(),
  data: z.object({ repository: z.object({
    nameWithOwner: z.string(), pullRequests: z.object({
      pageInfo: z.object({hasNextPage:z.boolean()}), nodes: z.array(pr).max(20)
    })
  }) })
});

async function porToken(token: string, owner: string, repo: string, signal: AbortSignal, solicitar: typeof fetch) {
  if (token.length > 400 || !/^[\x21-\x7e]+$/.test(token)) throw new Error();
  const res = await solicitar('https://api.github.com/graphql', {
    method:'POST', redirect:'error', signal,
    headers:{ 'content-type':'application/json', authorization:'Bearer ' + token, 'user-agent':'Ayllu' },
    body:JSON.stringify({ query, variables:{owner,repo} })
  });
  if (!res.ok || !res.body || Number(res.headers.get('content-length')) > limite) {
    await res.body?.cancel();
    throw new Error();
  }
  const partes: Buffer[] = [];
  let bytes = 0;
  for await (const bloco of res.body) {
    bytes += bloco.length;
    if (bytes > limite) throw new Error();
    partes.push(Buffer.from(bloco));
  }
  return Buffer.concat(partes).toString('utf8');
}

export async function consultarGithubEquipe(cwd: string, esperado: string, config: ConfigGithubEquipe | undefined,
  gh: (args: readonly string[], sig: AbortSignal) => Promise<string>, solicitar: typeof fetch = fetch) {
  const sinal = AbortSignal.timeout(14000);
  const ler = criarLeituraGitLocal(cwd, sinal);
  const conferir = async () => {
    await criarLeitorCheckoutEntrega(ler).referencia(cwd);
    const repo = await origemEquipe(cwd, ler);
    if (esperado !== repo) throw new ErroCodigoEquipe('O origin mudou. Atualize a prévia antes de consultar o GitHub.');
    return repo;
  };
  const repositorio = await conferir();
  const [owner, repo] = repositorio.split('/');
  if (!owner || !repo) throw new Error();
  const token = config?.metodo !== 'cli' && config?.token;
  try {
    const texto = token
      ? await porToken(token, owner, repo, sinal, solicitar)
      : await gh(['api','graphql','--hostname','github.com','-f','query='+query,'-f','owner='+owner,'-f','repo='+repo], sinal);
    sinal.throwIfAborted();
    if (Buffer.byteLength(texto) > limite) throw new Error();
    const dados = resultado.parse(JSON.parse(texto)).data.repository;
    if (dados.nameWithOwner.toLowerCase() !== repositorio) throw new Error();
    let parcial = dados.pullRequests.pageInfo.hasNextPage;
    const vistos = new Set<number>();
    const prs = dados.pullRequests.nodes.flatMap(item => {
      if (vistos.has(item.number)) throw new Error();
      vistos.add(item.number);
      if (item.isCrossRepository) { parcial = true; return []; }
      if (item.headRefName === item.baseRefName) throw new Error();
      return [{ numero:item.number, branch:item.headRefName, base:item.baseRefName,
        commit:item.headRefOid, rascunho:item.isDraft,
        revisao:item.reviewDecision ? pareceres[item.reviewDecision] : 'semParecer' as const }];
    });
    await conferir();
    return { repositorio, parcial, prs };
  } catch (e) {
    if (e instanceof ErroCodigoEquipe) throw e;
    throw new ErroCodigoEquipe(token
      ? 'Confira a conexão e o acesso do token aos pull requests em Configurações → Integrações → GitHub.'
      : 'Confira a conexão e o acesso ao repositório. Autentique o GitHub CLI com gh auth login ou configure um token em Integrações.');
  }
}
