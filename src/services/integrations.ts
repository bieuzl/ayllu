import type { criarEstadoConfig, ProvedorIntegracao } from '../config/settings.js';
import type { criarFerramentasCli } from './cli-tools.js';

interface StatusIntegracao {
  status: string;
  via: string;
  detalhe: string;
  temToken: boolean;
  cliInstalada?: boolean;
  cliAutenticada?: boolean;
  email: string;
  org: string;
  host: string;
  metodo: string;
}

interface RespostaIntegracao {
  message?: string;
  login?: string;
  username?: string;
  error?: { message?: string };
  display_name?: string;
  count?: number;
  errors?: { message?: string }[];
  data?: { viewer?: { name?: string } };
}

function mensagemErro(erro: unknown) {
  return erro instanceof Error ? erro.message : String(erro);
}

export function criarServicoIntegracoes(integs: ReturnType<typeof criarEstadoConfig>['integs'], checarCliAuth: ReturnType<typeof criarFerramentasCli>['checarCliAuth']) {
  let integracoesStatus: Partial<Record<ProvedorIntegracao, StatusIntegracao>> = {};

  async function escanearIntegracoesSistema(verificarGitHub = false) {
    const cfgInt = integs();
    const [gh, glab] = await Promise.all([
      checarCliAuth('gh', ['auth', 'status', '--hostname', 'github.com']),
      checarCliAuth('glab', ['auth', 'status'])
    ]);
    const res: Partial<Record<ProvedorIntegracao, StatusIntegracao>> = {};
    const github = cfgInt.github;
    const base = { cliInstalada: gh.instalado, cliAutenticada: gh.logado, temToken: !!github.token, email: '', org: '', host: 'github.com' };
    if (github.token && github.metodo !== 'cli') {
      // Só consulte a API ao salvar ou quando o usuário pedir uma verificação.
      const teste = verificarGitHub ? await testarIntegracao('github', { metodo: 'token', token: github.token }) : null;
      res.github = {
        ...base, via: 'token', metodo: 'token',
        status: teste ? (teste.ok ? 'conectado' : 'falha') : 'salvo',
        detalhe: teste?.detalhe ?? 'Token salvo. Clique em verificar para confirmar o acesso.'
      };
    } else if (gh.logado) {
      res.github = { ...base, status: 'conectado', via: 'cli', detalhe: `Autenticado via gh CLI${gh.conta ? ' (' + gh.conta + ')' : ''}`, metodo: 'cli' };
    } else {
      res.github = { ...base, status: gh.instalado ? 'nao-configurado' : 'nao-instalado', via: '', detalhe: gh.instalado ? 'Execute gh auth login --hostname github.com --web no terminal.' : 'Instale o GitHub CLI para publicar PRs pelo Ayllu.', metodo: 'cli' };
    }
    // GitLab
    if (cfgInt.gitlab.token) {
      res.gitlab = { status: 'conectado', via: 'token', detalhe: `Conectado via token (${cfgInt.gitlab.host || 'gitlab.com'})`, temToken: true, cliInstalada: glab.instalado, email: '', org: '', host: cfgInt.gitlab.host || 'gitlab.com', metodo: cfgInt.gitlab.metodo || 'token' };
    } else if (glab.logado) {
      res.gitlab = { status: 'conectado', via: 'cli', detalhe: `Autenticado via glab CLI${glab.conta ? ' (' + glab.conta + ')' : ''}`, temToken: false, cliInstalada: true, email: '', org: '', host: 'gitlab.com', metodo: 'cli' };
    } else {
      res.gitlab = { status: glab.instalado ? 'nao-configurado' : 'nao-instalado', via: '', detalhe: glab.instalado ? 'glab CLI instalado, mas sem autenticação' : 'glab CLI não instalado — conecte via token ou instale glab', temToken: false, cliInstalada: glab.instalado, email: '', org: '', host: cfgInt.gitlab.host || 'gitlab.com', metodo: glab.instalado ? 'cli' : 'token' };
    }
    // Bitbucket
    res.bitbucket = cfgInt.bitbucket.token
      ? { status: 'conectado', via: cfgInt.bitbucket.metodo || 'email-token', detalhe: cfgInt.bitbucket.email ? `Conectado (${cfgInt.bitbucket.email})` : 'Conectado via Token de acesso', temToken: true, email: cfgInt.bitbucket.email, org: '', host: 'bitbucket.org', metodo: cfgInt.bitbucket.metodo || 'email-token' }
      : { status: 'nao-configurado', via: '', detalhe: 'Nenhum token configurado ainda', temToken: false, email: cfgInt.bitbucket.email, org: '', host: 'bitbucket.org', metodo: 'email-token' };
    // Azure DevOps
    res.azure = (cfgInt.azure.token && cfgInt.azure.org)
      ? { status: 'conectado', via: 'pat', detalhe: `Organização ${cfgInt.azure.org}`, temToken: true, email: '', org: cfgInt.azure.org, host: 'dev.azure.com', metodo: 'pat' }
      : { status: 'nao-configurado', via: '', detalhe: 'Organização e PAT não configurados', temToken: false, email: '', org: cfgInt.azure.org, host: 'dev.azure.com', metodo: 'pat' };
    // Linear
    res.linear = cfgInt.linear.token
      ? { status: 'conectado', via: 'apikey', detalhe: 'Chave de API configurada', temToken: true, email: '', org: '', host: 'api.linear.app', metodo: 'apikey' }
      : { status: 'nao-configurado', via: '', detalhe: 'Chave de API Linear não configurada', temToken: false, email: '', org: '', host: 'api.linear.app', metodo: 'apikey' };

    integracoesStatus = res;
    return res;
  }

  async function testarIntegracao(provedor: ProvedorIntegracao, d: Record<string, unknown>) {
    const ini = Date.now(), ctrl = new AbortController();
    const tmr = setTimeout(() => ctrl.abort(new Error('Timeout (10s)')), 10000);
    try {
      const cur = integs()[provedor];
      const token = String(d.token || cur.token || '').trim();
      const email = String(d.email ?? cur.email ?? '').trim();
      const org = String(d.org ?? cur.org ?? '').trim();
      const host = String(d.host ?? cur.host ?? '').trim();
      const metodo = String(d.metodo || cur.metodo || '');
      if (provedor === 'github') {
        if (metodo === 'cli') {
          const gh = await checarCliAuth('gh', ['auth', 'status', '--hostname', 'github.com']);
          if (!gh.instalado) throw new Error('gh CLI não encontrado no PATH');
          if (!gh.logado) throw new Error('Verifique a conexão ou execute gh auth login --hostname github.com --web no terminal.');

          return { ok: true, ms: Date.now() - ini, detalhe: `Conectado via gh CLI (${gh.conta || 'ativo'})` };
        }
        if (!token || token.length > 400) throw new Error('Informe um Personal Access Token válido do GitHub');
        const r = await fetch('https://api.github.com/user', { headers: { authorization: `Bearer ${token}`, 'user-agent': 'Ayllu' }, signal: ctrl.signal });
        const j: RespostaIntegracao = await r.json().catch(() => ({}));
        if (r.status === 401) throw new Error('Token inválido ou expirado. Gere um novo token no GitHub.');
        if (!r.ok) throw new Error(`GitHub HTTP ${r.status}`);
        if (typeof j?.login !== 'string' || !j.login.trim()) throw new Error('Resposta do GitHub sem identificação da conta.');

        return { ok: true, ms: Date.now() - ini, usuario: j.login, detalhe: `Conectado como @${j.login}` };
      } else if (provedor === 'gitlab') {
        if (metodo === 'cli' && !token) {
          const gl = await checarCliAuth('glab', ['auth', 'status']);
          if (!gl.instalado) throw new Error('glab CLI não encontrado no PATH');
          if (!gl.logado) throw new Error('glab CLI não autenticado — rode "glab auth login"');

          return { ok: true, ms: Date.now() - ini, detalhe: `Conectado via glab CLI (${gl.conta || 'ativo'})` };
        }
        if (!token) throw new Error('Informe um Personal Access Token do GitLab');
        const base = (host || 'gitlab.com').replace(/^https?:\/\//i, '').replace(/\/+$/, '');
        const r = await fetch(`https://${base}/api/v4/user`, { headers: { 'PRIVATE-TOKEN': token }, signal: ctrl.signal });
        const j: RespostaIntegracao = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.message ? `GitLab (${r.status}): ${j.message}` : `GitLab HTTP ${r.status}`);

        return { ok: true, ms: Date.now() - ini, detalhe: `Conectado como @${j.username || 'usuário'}` };
      } else if (provedor === 'bitbucket') {
        if (!token) throw new Error('Informe seu token de API ou token de acesso do Bitbucket');
        const headers = metodo === 'token-acesso'
          ? { authorization: `Bearer ${token}` }
          : { authorization: 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64') };
        const r = await fetch('https://api.bitbucket.org/2.0/user', { headers, signal: ctrl.signal });
        const j: RespostaIntegracao = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j?.error?.message ? `Bitbucket (${r.status}): ${j.error.message}` : `Bitbucket HTTP ${r.status}`);

        return { ok: true, ms: Date.now() - ini, detalhe: `Conectado como ${j.display_name || j.username || 'usuário'}` };
      } else if (provedor === 'azure') {
        if (!org || !token) throw new Error('Informe o nome da organização e o PAT do Azure DevOps');
        const r = await fetch(`https://dev.azure.com/${encodeURIComponent(org)}/_apis/projects?api-version=7.0`, {
          headers: { authorization: 'Basic ' + Buffer.from(`:${token}`).toString('base64') }, signal: ctrl.signal
        });
        if (!r.ok) throw new Error(`Azure DevOps HTTP ${r.status} — verifique organização e PAT`);
        const j: RespostaIntegracao = await r.json().catch(() => ({}));

        return { ok: true, ms: Date.now() - ini, detalhe: `Conectado · ${org} (${j.count ?? 0} projeto(s))` };
      } else {
        if (!token) throw new Error('Informe sua chave de API do Linear');
        const r = await fetch('https://api.linear.app/graphql', {
          method: 'POST', headers: { 'content-type': 'application/json', authorization: token },
          body: JSON.stringify({ query: '{ viewer { id name } }' }), signal: ctrl.signal
        });
        const j: RespostaIntegracao = await r.json().catch(() => ({}));
        if (!r.ok || j.errors?.length) throw new Error(j.errors?.[0]?.message || `Linear HTTP ${r.status}`);

        return { ok: true, ms: Date.now() - ini, detalhe: `Conectado como ${j.data?.viewer?.name || 'Linear'}` };
      }
    } catch (err) {

      return { ok: false, ms: Date.now() - ini, detalhe: mensagemErro(err) };
    } finally {
      clearTimeout(tmr);
    }
  }

  async function validarGitHub(d: Record<string, unknown>) {
    const metodo = d.metodo === 'cli' ? 'cli' : 'token';
    const token = metodo === 'cli' ? '' : String(d.token || '').trim() || integs().github.token;
    const teste = await testarIntegracao('github', { metodo, token });
    if (!teste?.ok) throw new Error(teste?.detalhe || 'Não foi possível validar o GitHub.');
    return { metodo, token, usuario: 'usuario' in teste ? teste.usuario : '', host: 'github.com' };
  }

  function obterIntegracoesStatus() { return integracoesStatus; }

  return { escanearIntegracoesSistema, testarIntegracao, obterIntegracoesStatus, validarGitHub };
}
