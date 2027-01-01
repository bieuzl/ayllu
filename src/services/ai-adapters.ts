import path from 'node:path';
import type { criarServicoPrune, EscopoPrune } from './prune.js';
import { stripVTControlCharacters } from 'node:util';
import { sanitizarTexto } from '../logging/logger.js';
import { validarCwdProjetoSeguro } from '../security/pathGuard.js';
import type { criarExecutorCli } from './cli-runner.js';
import { configurarPonteMcp, filtrarSaidaPonte, type PonteMcpCli } from './mcp-cli.js';

export type EventoCli = { tipo: 'comando' | 'stdout' | 'stderr' | 'resposta'; texto: string };

interface ConfiguracaoAdaptador {
  apiKey?: string;
  chaveEnv?: string;
  modelo?: string;
  url?: string;
  temperatura?: number;
  maxTokens?: number;
  promptSistema?: string;
  cliId?: string;
  comando?: string;
  args?: readonly string[];
  ponteMcp?: PonteMcpCli;
  conversa?: boolean;
  parecer?: boolean;
  respostaEstruturadaDecodificada?: boolean;
  proxyPrune?: Awaited<ReturnType<ReturnType<typeof criarServicoPrune>['rotear']>>;
  escopoPrune?: EscopoPrune;
  ambienteEquipe?: { binDir: string; vars: NodeJS.ProcessEnv };
  observar?: (evento: EventoCli) => void;
}

type Adaptador = (
  prompt: string,
  signal: AbortSignal | undefined,
  config: ConfiguracaoAdaptador,
  cwd?: string
) => Promise<{ texto: string; tokens: number; estimado?: boolean }>;

interface PerfilCli {
  id: string;
  bin: string;
  aliases?: readonly string[];
  promptFlag?: readonly string[];
  permissionFlags?: Readonly<Record<string, readonly string[]>>;
  permissionEnv?: Readonly<Record<string, NodeJS.ProcessEnv>>;
  supportsModel?: boolean;
  modelFlag?: string;
  supportsEffort?: boolean;
  effortFlag?: string;
}

interface PreferenciasCli {
  comando?: string;
  permissoes?: string;
  modelo?: string;
  effort?: string;
  extraArgs?: readonly string[];
  env?: NodeJS.ProcessEnv;
}

interface DependenciasAdaptadores {
  executorCli: Pick<ReturnType<typeof criarExecutorCli>, 'montarEnvCli' | 'procurarBinarioComAliases' | 'spawnSeguro' | 'pararProcesso'>;
  perfis: Readonly<Record<string, PerfilCli>>;
  obterConfigAgentes: () => {
    permissoesPadrao?: string;
    preferencias?: Readonly<Record<string, PreferenciasCli>>;
  };
  motoresBloqueados: ReadonlySet<string>;
  dataDir: string;
  verificarComandoDestrutivo: (comando: string) => string;
  prune?: Pick<ReturnType<typeof criarServicoPrune>, 'rotear' | 'ambienteAgente'>;
}

export function baseApiCompativel(adapter: 'openai' | 'anthropic', url?: string) {
  const padrao = adapter === 'openai' ? 'https://api.openai.com/v1' : 'https://api.anthropic.com/v1';
  return (url && !url.includes('localhost:11434') ? url : padrao).replace(/\/+$/, '');
}

interface RespostaComErro {
  error?: string | { message?: string };
}

interface RespostaGemini extends RespostaComErro {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
  usageMetadata?: { totalTokenCount?: number; promptTokenCount?: number; candidatesTokenCount?: number };
}

interface RespostaOpenAI extends RespostaComErro {
  choices?: { message?: { content?: string } }[];
  usage?: { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number };
}

interface RespostaAnthropic extends RespostaComErro {
  content?: { text?: string }[];
  usage?: { input_tokens?: number; output_tokens?: number };
}

interface RespostaOllama extends RespostaComErro {
  response?: string;
  eval_count?: number;
  prompt_eval_count?: number;
}

export class Limite extends Error {
  constructor(readonly retryAfterMin: number | null = null, detalhe = 'Limite de uso ou cota atingida.', readonly codigo?: number) {
    super(detalhe);
  }
}
export class Cancelado extends Error {}

// O Codex mescla tabelas TOML. Ignorar a camada do usuário evita carregar seus MCPs.
const CODEX_CHAT_FLAGS = [
  '--ephemeral', '--ignore-user-config',
  '--disable', 'plugins', '--disable', 'apps',
  '--disable', 'shell_tool', '--disable', 'unified_exec',
  '-c', 'web_search="disabled"', '-c', 'project_doc_max_bytes=0'
];

function filtrarOpcoesCodex(args: readonly string[], conversa: boolean) {
  const filtrados: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (/^(?:--ask-for-approval|--sandbox|-a|-s)$/.test(arg)) {
      i++;
      continue;
    }
    if (/^(?:--(?:ask-for-approval|sandbox)=|-[as].)/.test(arg)
      || ['--approve-for-me', '--dangerously-bypass-approvals-and-sandbox', '--full-auto', '--yolo'].includes(arg)) continue;

    const configSeparada = arg === '-c' || arg === '--config';
    const config = configSeparada ? args[i + 1] : /^(?:--config=|-c=?)(.+)$/.exec(arg)?.[1];
    const chave = config?.split('=', 1)[0]?.trim();
    if (chave === 'approval_policy' || chave === 'sandbox_mode'
      || (conversa && (chave === 'mcp_servers' || chave?.startsWith('mcp_servers.')))) {
      if (configSeparada) i++;
      continue;
    }
    filtrados.push(arg);
    if (configSeparada && config !== undefined) filtrados.push(args[++i]!);
  }
  return filtrados;
}

export function descreverFalhaCli(motivo: string, stderr: string, stdout = '') {
  const diagnostico = sanitizarTexto(stripVTControlCharacters(stderr || stdout)).trim();
  const linhas = diagnostico.split(/\r?\n/).filter(linha => linha.trim());
  const erro = linhas.findIndex(linha => /\b(?:error|fatal|failed|quota|unauthorized)\b/i.test(linha));
  const trecho = erro >= 0 ? linhas[erro] : linhas.slice(-3).join('\n');
  return trecho ? `${motivo}\n${stderr.trim() ? 'stderr' : 'stdout'}\n${trecho.slice(0, 900)}` : motivo;
}

export function extrairCooldownMinDeErro(texto: string) {
  const iso = texto.match(/(?:reset|retry|renew|refresh)[^\n]{0,100}?(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d))/i)?.[1];
  if (iso) return Math.max(1, (Date.parse(iso) - Date.now()) / 60000);
  const duracao = texto.match(/(?:retry[- _]?after|try again in|wait|resets?(?: in| after)?|refresh(?:es)? in)[\s:"']*((?:\d+(?:\.\d+)?\s*(?:days?|hours?|hrs?|minutes?|mins?|seconds?|secs?|[dhms])\s*(?:,\s*|and\s+)?)+)/i)?.[1];
  if (duracao) {
    const unidades = { d: 1440, h: 60, m: 1, s: 1 / 60 };
    let minutos = 0;
    for (const [, valor, unidade] of duracao.matchAll(/(\d+(?:\.\d+)?)\s*([dhms])/gi)) {
      minutos += Number(valor) * unidades[unidade!.toLowerCase() as keyof typeof unidades];
    }
    if (Number.isFinite(minutos) && minutos > 0) return Math.max(1, minutos);
  }
  return null;
}

function limiteHttp(r: Response) {
  const retry = r.headers.get('retry-after')?.trim();
  const segundos = retry && /^\d+$/.test(retry) ? Number(retry) : (Date.parse(retry || '') - Date.now()) / 1000;
  return new Limite(Number.isFinite(segundos) ? Math.max(1, segundos / 60) : null, undefined, 429);
}

function contagem(valor: number | undefined): valor is number {
  return valor !== undefined && Number.isSafeInteger(valor) && valor >= 0;
}

interface UsoTokens {
  total_tokens?: number;
  input_tokens?: number;
  output_tokens?: number;
}

function totalTokens(uso?: UsoTokens) {
  if (contagem(uso?.total_tokens)) return uso.total_tokens;
  if (!contagem(uso?.input_tokens) || !contagem(uso?.output_tokens)) return;
  const soma = uso.input_tokens + uso.output_tokens;
  return contagem(soma) ? soma : undefined;
}

function registrarConsumo(texto: string, tokens: number | undefined, estimativa: number) {
  return tokens == null ? { texto, tokens: estimativa, estimado: true } : { texto, tokens };
}

async function lerRespostaHttp<T extends RespostaComErro>(r: Response, provedor: string) {
  if (r.status === 429) throw limiteHttp(r);
  const corpo = await r.json().catch((erro: unknown) => {
    if (!(erro instanceof SyntaxError)) throw erro;
    return null;
  }) as T | null;
  if (!r.ok || corpo?.error != null) {
    const mensagem = typeof corpo?.error === 'string' ? corpo.error : corpo?.error?.message;
    const detalhe = typeof mensagem === 'string' ? sanitizarTexto(stripVTControlCharacters(mensagem)).slice(0, 500) : '';
    throw new Error(`${provedor} HTTP ${r.status}${detalhe ? ': ' + detalhe : ' · falha do provedor'}`);
  }
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
    throw new Error(`${provedor} retornou uma resposta inválida.`);
  }
  return corpo;
}

function juntarTexto(partes?: { text?: string }[]) {
  return Array.isArray(partes) ? partes.map(p => typeof p?.text === 'string' ? p.text : '').join('') : '';
}

function respostaHttp(provedor: string, texto: string | undefined, prompt: string, sistema?: string, uso?: UsoTokens) {
  if (typeof texto !== 'string' || !texto.trim()) throw new Error(`${provedor} não retornou uma resposta de texto.`);
  const medido = totalTokens(uso);
  if (medido !== undefined) return { texto, tokens: medido };

  // Quando só uma das contagens é válida, estime apenas o trecho que falta.
  const entrada = prompt.length + (sistema?.length ?? 0);
  const estimativa = Math.ceil((entrada + texto.length) / 4);
  const parcial = contagem(uso?.input_tokens) ? uso.input_tokens + Math.ceil(texto.length / 4)
    : contagem(uso?.output_tokens) ? Math.ceil(entrada / 4) + uso.output_tokens : estimativa;
  return { texto, tokens: contagem(parcial) ? parcial : estimativa, estimado: true };
}

function headersPrune(proxy: ConfiguracaoAdaptador['proxyPrune']) {
  const headers: Record<string, string> = {};
  if (proxy) {
    headers['x-ayllu-prune-key'] = proxy.chave;
    if (proxy.escopo) headers['x-ayllu-prune-scope'] = proxy.escopo;
  }
  return headers;
}

const adaptadoresHttp: Record<'gemini' | 'openai' | 'anthropic' | 'ollama', Adaptador> = {
  async gemini(p, sig, ef) {
    const chave = String(ef.apiKey || (ef.chaveEnv ? process.env[ef.chaveEnv] : '') || '').trim();
    if (!chave) throw new Error(`Chave ausente: cole sua API Key na conta ou defina ${ef.chaveEnv || 'GEMINI_API_KEY'} no ambiente`);
    const modelo = (ef.modelo || 'gemini-2.5-flash').trim();
    const baseRaw = String(ef.url || '').trim();
    const base = (baseRaw && /^https?:\/\//i.test(baseRaw) && !baseRaw.includes('localhost:11434')
      ? baseRaw
      : 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
    const body = {
      contents: [{ parts: [{ text: p }] }],
      generationConfig: { temperature: Number(ef.temperatura ?? 0.3), maxOutputTokens: Number(ef.maxTokens ?? 8192) },
      ...(ef.promptSistema ? { systemInstruction: { parts: [{ text: ef.promptSistema }] } } : {})
    };
    const r = await fetch(`${base}/models/${encodeURIComponent(modelo)}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': chave },
      body: JSON.stringify(body), signal: sig
    });
    const j = await lerRespostaHttp<RespostaGemini>(r, 'Gemini');
    return respostaHttp('Gemini', juntarTexto(j.candidates?.[0]?.content?.parts), p, ef.promptSistema, {
      total_tokens: j.usageMetadata?.totalTokenCount,
      input_tokens: j.usageMetadata?.promptTokenCount,
      output_tokens: j.usageMetadata?.candidatesTokenCount
    });
  },
  async openai(p, sig, ef) {
    const chave = String(ef.apiKey || (ef.chaveEnv ? process.env[ef.chaveEnv] : '') || '').trim();
    const base = ef.proxyPrune?.base ?? baseApiCompativel('openai', ef.url);
    const msgs = ef.promptSistema ? [{ role: 'system', content: ef.promptSistema }, { role: 'user', content: p }] : [{ role: 'user', content: p }];
    const headers: Record<string, string> = { 'content-type': 'application/json', ...headersPrune(ef.proxyPrune) };
    if (chave) headers.authorization = `Bearer ${chave}`;
    const r = await fetch(`${base}/chat/completions`, {
      method: 'POST', headers, ...(ef.proxyPrune && { redirect: 'error' }),
      body: JSON.stringify({ model: ef.modelo || 'gpt-4o-mini', messages: msgs, temperature: Number(ef.temperatura ?? 0.3), max_tokens: Number(ef.maxTokens ?? 4096) }),
      signal: sig
    });
    const j = await lerRespostaHttp<RespostaOpenAI>(r, 'OpenAI');
    return respostaHttp('OpenAI', j.choices?.[0]?.message?.content, p, ef.promptSistema, {
      total_tokens: j.usage?.total_tokens,
      input_tokens: j.usage?.prompt_tokens,
      output_tokens: j.usage?.completion_tokens
    });
  },
  async anthropic(p, sig, ef) {
    const chave = String(ef.apiKey || (ef.chaveEnv ? process.env[ef.chaveEnv] : '') || '').trim();
    if (!chave) throw new Error(`Chave ausente: cole sua API Key ou defina ${ef.chaveEnv || 'ANTHROPIC_API_KEY'} no ambiente`);
    const base = ef.proxyPrune?.base ?? baseApiCompativel('anthropic', ef.url);
    const body = {
      model: ef.modelo || 'claude-sonnet-4-20250514',
      max_tokens: Number(ef.maxTokens ?? 4096),
      temperature: Number(ef.temperatura ?? 0.3),
      messages: [{ role: 'user', content: p }],
      ...(ef.promptSistema ? { system: ef.promptSistema } : {})
    };
    const r = await fetch(`${base}/messages`, {
      method: 'POST',
      ...(ef.proxyPrune && { redirect: 'error' }),
      headers: { 'content-type': 'application/json', 'x-api-key': chave, 'anthropic-version': '2023-06-01',
        ...headersPrune(ef.proxyPrune) },
      body: JSON.stringify(body), signal: sig
    });
    const j = await lerRespostaHttp<RespostaAnthropic>(r, 'Anthropic');
    return respostaHttp('Anthropic', juntarTexto(j.content), p, ef.promptSistema, j.usage);
  },
  async ollama(p, sig, ef) {
    const body = {
      model: ef.modelo, prompt: p, stream: false,
      options: { temperature: Number(ef.temperatura ?? 0.3), num_predict: Number(ef.maxTokens ?? 4096) },
      ...(ef.promptSistema ? { system: ef.promptSistema } : {})
    };
    const r = await fetch((ef.url || 'http://localhost:11434').replace(/\/+$/, '') + '/api/generate', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: sig
    });
    const j = await lerRespostaHttp<RespostaOllama>(r, 'Ollama');
    return respostaHttp('Ollama', j.response, p, ef.promptSistema, {
      input_tokens: j.prompt_eval_count, output_tokens: j.eval_count
    });
  },
};

export function criarAdaptadoresIa({
  executorCli,
  perfis,
  obterConfigAgentes,
  motoresBloqueados,
  dataDir,
  verificarComandoDestrutivo, prune
}: DependenciasAdaptadores) {
  function resolverCli(ef: ConfiguracaoAdaptador) {
    const ac = obterConfigAgentes();
    const cmdBase = String(ef.comando || '').trim();
    const nomeBin = path.basename(cmdBase).replace(/\.(?:exe|cmd|bat)$/i, '');
    const profile = perfis[ef.cliId || '']
      || Object.values(perfis).find(p => p.bin === nomeBin || (p.aliases || []).includes(nomeBin));
    const pref = profile ? (ac.preferencias?.[profile.id] || {}) : {};
    const cmdExec = String(pref.comando || cmdBase || profile?.bin || '').trim();
    const bloqueado = motoresBloqueados.has(cmdExec);
    const bin = bloqueado ? '' : executorCli.procurarBinarioComAliases(cmdExec, profile?.aliases || []).caminho;
    return { bin, cmdExec, bloqueado, profile, pref, ac };
  }

  function montarComandoFinalCli(ef: ConfiguracaoAdaptador, promptFull: string, cli: ReturnType<typeof resolverCli>) {
    const { bin, profile, pref, ac } = cli;
    const permEfetiva = (pref.permissoes && pref.permissoes !== 'herdar') ? pref.permissoes : (ac.permissoesPadrao || 'ask');
    const codex = profile?.id === 'codex';
    const codexChat = codex && ef.conversa === true;
    const agy = profile?.id === 'agy';
    const permFlags = codexChat ? ['--sandbox', 'read-only', '-c', 'approval_policy="never"']
      : ef.conversa && agy ? ['--mode', 'plan', '--disable-slash-commands']
      : (profile?.permissionFlags?.[permEfetiva] || []);
    const modelVal = String(pref.modelo || (ef.modelo && !ef.modelo.endsWith('-cli') ? ef.modelo : '') || '').trim();
    const modelFlags = (profile?.supportsModel && profile.modelFlag && modelVal) ? [profile.modelFlag, modelVal] : [];
    const effortVal = ef.conversa && (codex || agy) ? 'low' : String(pref.effort || '').trim();
    const effortFlags = codex
      ? (effortVal ? ['-c', `model_reasoning_effort=${JSON.stringify(effortVal)}`] : [])
      : (profile?.supportsEffort && profile.effortFlag && effortVal) ? [profile.effortFlag, effortVal] : [];
    const argsConfigurados = !ef.parecer && Array.isArray(pref.extraArgs) ? pref.extraArgs : [];
    const extraArgs = codex ? filtrarOpcoesCodex(argsConfigurados, codexChat) : argsConfigurados;
    const chatFlags = codexChat ? CODEX_CHAT_FLAGS : [];
    const promptFlags = Array.isArray(profile?.promptFlag) && profile.promptFlag.length
      ? profile.promptFlag
      : (Array.isArray(ef.args) && ef.args.length ? ef.args : ['-p']);

    // Evita duplicar subcomando (ex.: kiro-cli "chat" em full_access + promptFlag "chat")
    const managed = [...permFlags, ...modelFlags, ...effortFlags, ...extraArgs];
    const pfLimpo = promptFlags.filter(f => !(f === 'chat' && managed.includes('chat')));

    const permEnv = profile?.permissionEnv?.[permEfetiva] || {};
    const finalEnv = { ...executorCli.montarEnvCli(), ...permEnv, ...(pref.env || {}) };
    if (ef.ambienteEquipe) {
      finalEnv.PATH = `${ef.ambienteEquipe.binDir}${path.delimiter}${finalEnv.PATH || ''}`;
      Object.assign(finalEnv, ef.ambienteEquipe.vars);
      delete finalEnv.EQUIPE_AYLLU_TOKEN;
    } else if (ef.parecer) {
      for (const chave of Object.keys(finalEnv)) {
        if (chave.startsWith('EQUIPE_AYLLU_')) delete finalEnv[chave];
      }
    }
    delete finalEnv.AYLLU_PRUNE_CLI;
    delete finalEnv.AYLLU_PRUNE_PYTHON;
    delete finalEnv.AYLLU_PRUNE_HOOKS;
    delete finalEnv.AYLLU_PRUNE_ACTIVE_FILE;
    const pruneEnv = !ef.conversa && prune?.ambienteAgente(ef.escopoPrune);
    if (pruneEnv) {
      finalEnv.AYLLU_PRUNE_HOOKS = pruneEnv.AYLLU_PRUNE_HOOKS;
      finalEnv.AYLLU_PRUNE_ACTIVE_FILE = pruneEnv.AYLLU_PRUNE_ACTIVE_FILE;
      finalEnv.AYLLU_PRUNE_CLI = pruneEnv.AYLLU_PRUNE_CLI;
      finalEnv.AYLLU_PRUNE_PYTHON = pruneEnv.AYLLU_PRUNE_PYTHON;
      finalEnv.PRUNE_STATS = pruneEnv.PRUNE_STATS;
      finalEnv.PRUNE_STATS_PATH = pruneEnv.PRUNE_STATS_PATH;
    }
    const ponte = ef.conversa || ef.parecer ? undefined : ef.ponteMcp;
    const flagsMcp = configurarPonteMcp(profile?.id, ponte, extraArgs, finalEnv);
    // Codex aceita --ignore-user-config após exec; Claude consome --mcp-config
    // até a próxima opção. Delimite a mensagem para que ela nunca vire uma opção.
    const finalArgs = codex ? [...managed, ...pfLimpo, ...chatFlags, ...flagsMcp, '-']
      : [...managed, ...flagsMcp, ...pfLimpo, ...(flagsMcp.length ? ['--'] : []), promptFull];

    const comando = [
      path.basename(bin),
      ...permFlags,
      ...(modelFlags.length ? [modelFlags[0], '<modelo>'] : []),
      ...(effortFlags.length ? [effortFlags[0], '<esforço>'] : []),
      ...(extraArgs.length || !profile ? ['<opções configuradas>'] : []),
      ...(profile ? pfLimpo : []),
      ...chatFlags,
      ...(flagsMcp.length ? ['<MCP Ayllu>'] : []),
      codex ? '- [prompt via stdin]' : '<prompt>'
    ].join(' ');
    return { finalArgs, finalEnv, comando };
  }

  const cli: Adaptador = (p, sig, ef, cwdAlvo) => {
    return new Promise((ok, no) => {
      if (sig?.aborted) return no(sig.reason ?? new Cancelado());
      const promptFull = ef.promptSistema ? `${ef.promptSistema}\n\n${p}` : p;
      const resolvida = resolverCli(ef);
      const { bin, cmdExec, bloqueado, profile } = resolvida;
      if (bloqueado) {
        return no(new Error(`"${cmdExec}" é ferramenta de sistema e não pode ser usada como motor de IA`));
      }
      if (!bin) return no(new Error(`Binário "${cmdExec || 'CLI'}" não encontrado no PATH configurado (ENOENT).`));
      const cwdCheck = validarCwdProjetoSeguro(cwdAlvo, dataDir);
      if (!cwdCheck.ok || !cwdCheck.cwd) {
        return no(new Error(cwdCheck.erro || 'Diretorio de trabalho do projeto invalido ou nao autorizado.'));
      }
      const { finalArgs, finalEnv, comando } = montarComandoFinalCli(ef, promptFull, resolvida);
      const bloq = verificarComandoDestrutivo(`${cmdExec} ${finalArgs.slice(0, -1).join(' ')}`);
      if (bloq) return no(new Error(`Comando bloqueado pela política de Segurança (${bloq})`));
      ef.observar?.({ tipo: 'comando', texto: comando });
      const c = executorCli.spawnSeguro(bin, finalArgs, {
        cwd: cwdCheck.cwd, env: finalEnv, entrada: profile?.id === 'codex' ? promptFull : ''
      });
      const estruturado = profile?.id === 'codex' || profile?.id === 'agy';
      const decodificarStdout = estruturado && ef.respostaEstruturadaDecodificada;
      const limiteResposta = 512 * 1024;
      let resposta = '', respostaFinal = '', stderr = '', stdout = '', pendente = '', erroProtocolo = '';
      let tokens: number | undefined;
      let erroSpawn: Error | undefined;
      const acrescentarResposta = (texto: string) => {
        const parte = texto.slice(0, limiteResposta - resposta.length);
        resposta += parte;
        if (parte) ef.observar?.({ tipo: 'resposta', texto: sanitizarTexto(stripVTControlCharacters(parte)) });
      };
      const publicarStdout = (texto: string) => {
        stdout = (stdout + texto).slice(-4000);
        ef.observar?.({ tipo: 'stdout', texto: sanitizarTexto(stripVTControlCharacters(texto)) });
      };
      const lerEvento = (linha: string, quebra = '') => {
        let evento;
        try {
          evento = JSON.parse(linha);
        } catch { /* Algumas CLIs escrevem diagnósticos de texto no mesmo canal. */ }
        const contemResposta = evento?.item?.type === 'agent_message'
          || (evento?.event === 'step_update' && evento.step_update?.step_type === 'agent_response')
          || (evento?.event === 'result' && typeof evento.result?.response === 'string');
        if (decodificarStdout && !contemResposta) publicarStdout(linha + quebra);
        if (evento?.type === 'item.completed' && evento.item?.type === 'agent_message' && typeof evento.item.text === 'string') {
          respostaFinal = evento.item.text.slice(0, limiteResposta);
          acrescentarResposta((resposta ? '\n\n' : '') + evento.item.text);
        } else if (evento?.event === 'step_update' && evento.step_update?.step_type === 'agent_response' && typeof evento.step_update.text_delta === 'string') {
          acrescentarResposta(evento.step_update.text_delta);
        } else if (evento?.event === 'result') {
          tokens = totalTokens(evento.result?.usage) ?? tokens;
          if (evento.result?.status === 'ERROR') {
            const erro = evento.result.error;
            erroProtocolo = (typeof erro === 'object' ? erro?.message : erro) || evento.result.response || 'Falha reportada pelo Antigravity.';
          }
          else if (typeof evento.result?.response === 'string') {
            respostaFinal = evento.result.response.slice(0, limiteResposta);
            if (!resposta) acrescentarResposta(respostaFinal);
          }
        } else if (evento?.type === 'turn.failed' || evento?.type === 'error') {
          erroProtocolo = String(evento.error?.message || evento.message || 'Falha reportada pelo Codex.');
        } else if (evento?.type === 'turn.completed') {
          tokens = totalTokens(evento.usage) ?? tokens;
          erroProtocolo = ''; // O Codex pode reportar erros transitórios durante reconexões.
        }
      };
      let encerramento: Promise<void> | undefined;
      const matar = () => { encerramento = executorCli.pararProcesso(c); };
      sig?.addEventListener('abort', matar, { once: true });
      const saida = filtrarSaidaPonte(finalEnv.AYLLU_MCP_TOKEN, chunk => {
        if (!decodificarStdout) publicarStdout(chunk);
        if (!estruturado) { acrescentarResposta(chunk); return; }
        const linhas = (pendente + chunk).split('\n');
        pendente = (linhas.pop() || '').slice(-limiteResposta);
        for (const linha of linhas) if (linha.trim()) lerEvento(linha, '\n');
      });
      const erros = filtrarSaidaPonte(finalEnv.AYLLU_MCP_TOKEN, chunk => {
        stderr = (stderr + chunk).slice(-8000);
        ef.observar?.({ tipo: 'stderr', texto: sanitizarTexto(stripVTControlCharacters(chunk)) });
      });
      c.stdout.setEncoding('utf8').on('data', saida);
      c.stderr.setEncoding('utf8').on('data', erros);
      c.once('error', err => { erroSpawn = err; });
      c.on('close', async (code, signal) => {
        saida('');
        erros('');
        sig?.removeEventListener('abort', matar);
        if (pendente.trim()) lerEvento(pendente);
        if (sig?.aborted) {
          await encerramento;
          const motivo = sig.reason ?? new Cancelado();
          if (motivo instanceof Cancelado || motivo instanceof Limite || !stderr.trim()) return no(motivo);
          return no(new Error(descreverFalhaCli(String(motivo.message || motivo), stderr)));
        }
        const codigo = code ?? undefined;
        if (erroSpawn || code !== 0 || signal || erroProtocolo) {
          const causa = erroSpawn?.message || (signal ? `CLI encerrada por ${signal}.` : code ? `CLI encerrou com código ${code}.` : '');
          const mensagemProtocolo = sanitizarTexto(erroProtocolo).trim();
          const detalhe = [causa, mensagemProtocolo && !stderr.includes(mensagemProtocolo) ? mensagemProtocolo : ''].filter(Boolean).join(' ');
          const diagnostico = stderr + '\n' + (erroProtocolo || stdout);
          const falha = descreverFalhaCli(detalhe, stderr, estruturado && erroProtocolo ? '' : stdout);
          if (/\b429\b|(?:exceeded|exhausted|insufficient) quota|quota|rate.?limit|limit reached/i.test(diagnostico)) {
            return no(new Limite(extrairCooldownMinDeErro(diagnostico), falha, codigo));
          }
          return no(Object.assign(new Error(falha), { codigo }));
        }
        const texto = stripVTControlCharacters(respostaFinal || resposta);
        if (!texto.trim()) return no(new Error(descreverFalhaCli('A CLI terminou sem enviar uma resposta.', stderr, stdout)));
        if (decodificarStdout) ef.observar?.({ tipo: 'stdout', texto: '\n' + sanitizarTexto(texto) + '\n' });
        ok(registrarConsumo(texto, tokens, Math.ceil((promptFull.length + resposta.length) / 4)));
      });
    });
  };

  const adaptadores: Record<string, Adaptador | undefined> = { ...adaptadoresHttp, cli };
  if (prune) {
    for (const tipo of ['openai', 'anthropic'] as const) {
      adaptadores[tipo] = async (prompt, sig, ef) => {
        const proxyPrune = await prune.rotear(baseApiCompativel(tipo, ef.url), ef.escopoPrune);
        sig?.throwIfAborted();
        return adaptadoresHttp[tipo](prompt, sig, { ...ef, proxyPrune });
      };
    }
  }
  return Object.assign(adaptadores, { resolverCli });
}
