import { z } from 'zod';
import type { FichaEntrega } from './delivery-schema.js';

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

export function criarPublicacaoEntrega(executar: ExecutarCli) {
  async function destino(cwd: string, base: string, branch: string, sig?: AbortSignal): Promise<DestinoPr> {
    const remoto = (await executar(cwd, 'git', ['remote', 'get-url', '--push', 'origin'], sig)).trim();
    const encontrado = remoto.match(/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
    if (!encontrado || encontrado.slice(1).some(parte => parte === '.' || parte === '..')) {
      throw new Error('Configure o remoto origin como um repositório GitHub para preparar o PR.');
    }
    if (!base || base.startsWith('-') || base === branch) throw new Error('A branch de destino do PR é inválida.');
    await executar(cwd, 'git', ['check-ref-format', `refs/heads/${base}`], sig);
    await executar(cwd, 'gh', ['auth', 'status', '--hostname', 'github.com'], sig);
    return { repositorio: `${encontrado[1]}/${encontrado[2]}`, remoto, base, branch };
  }

  async function publicar(cwd: string, alvo: DestinoPr, revisao: string, titulo: string, corpo: string, sig: AbortSignal) {
    if (!ref.test(revisao) || !/^ayllu\/run_[a-f0-9-]{36}$/.test(alvo.branch)) throw new Error('Revisão da entrega inválida.');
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
  return { destino, publicar, consultar };
}
