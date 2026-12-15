import { randomBytes } from 'node:crypto';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ehExecutavel, type criarExecutorCli } from './cli-runner.js';

type Executor = Pick<ReturnType<typeof criarExecutorCli>, 'montarEnvCli' | 'execFileSeguro' | 'spawnSeguro' | 'pararProcesso' | 'procurarBinarioNoSistema'>;
type Invocacao = { bin: string; args: string[] };
type Python = Invocacao & { versao: string };
type DiagnosticoPython = { estado: 'ausente' | 'antigo' | 'indisponivel' | 'pronto'; versao: string | null };
const ausente: DiagnosticoPython = { estado: 'ausente', versao: null };
export const agentesPrune = ['codex', 'claude', 'gemini', 'opencode', 'antigravity', 'all'] as const;
export type AgentePrune = typeof agentesPrune[number];
const statsSchema = z.object({
  runs: z.number().int().nonnegative(), compacted_runs: z.number().int().nonnegative(),
  raw_bytes: z.number().int().nonnegative(), out_bytes: z.number().int().nonnegative(),
  saved_bytes: z.number().int().nonnegative(), estimated_tokens_saved: z.number().int().nonnegative()
});

export function candidatosPython(env: NodeJS.ProcessEnv, plataforma = process.platform): Invocacao[] {
  const windows = plataforma === 'win32';
  const caminhos = (env.PATH ?? '').split(windows ? ';' : ':').map(dir => dir.trim().replace(/^"|"$/g, ''));
  if (windows && env.LOCALAPPDATA) {
    const pasta = path.win32.join(env.LOCALAPPDATA, 'Programs', 'Python');
    try {
      for (const nome of fs.readdirSync(pasta).sort().reverse()) caminhos.push(path.win32.join(pasta, nome));
    } catch { /* A instalação também pode existir apenas no PATH. */ }
  }
  const caminho = windows ? path.win32 : path.posix;
  const nomes = windows ? ['py.exe', 'python.exe'] : ['python3'];
  return nomes.flatMap(nome => [...new Set(caminhos)]
    .filter(dir => caminho.isAbsolute(dir) && !(windows && /(?:^|[\\/])WindowsApps(?:[\\/]|$)/i.test(dir)))
    .map(dir => ({ bin: caminho.join(dir, nome), args: nome === 'py.exe' ? ['-3'] : [] })));
}

export function versaoPython(texto: string) {
  const match = /^Python (\d+)\.(\d+)\.\d+(?:(?:a|b|rc)\d+|\+)?\s*$/m.exec(texto);
  if (!match) return null;
  const [, major, minor] = match;
  return { exata: match[0].trim().slice(7), suportada: Number(major) === 3 && Number(minor) >= 10 };
}

export function injetarSkillPrune(prompt: string, skill: string) {
  const corpo = skill.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim();
  return prompt.includes(corpo) ? prompt : [prompt, skill.trim()].filter(Boolean).join('\n\n');
}

function comandoCompativel(bin: string, args: readonly string[], interno: boolean) {
  const nome = path.basename(bin).toLowerCase().replace(/\.exe$/, '');
  const [acao, alvo] = args;
  if (nome === 'git') return interno ? acao === 'diff' && args.includes('--stat') : acao === 'status' || acao === 'diff';
  if (nome === 'node') return acao === '--test';
  if (['npm', 'pnpm', 'yarn', 'bun'].includes(nome)) return acao === 'test' || (acao === 'run' && !!alvo && /^(?:test(?::[\w-]+)?|build|lint|typecheck)$/.test(alvo));
  if (nome === 'npx') return !!acao && ['vitest', 'jest', 'tsc', 'eslint'].includes(acao);
  if (/^python(?:3(?:\.\d+)?)?$/.test(nome)) return acao === '-m' && (alvo === 'pytest' || alvo === 'unittest');
  if (['cargo', 'go'].includes(nome)) return acao === 'test';
  if (nome === 'ruff') return acao === 'check';
  return ['pytest', 'vitest', 'jest', 'tsc', 'eslint'].includes(nome);
}

export function baseHttpPrune(valor: string) {
  try {
    const url = new URL(valor);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash || url.search) return '';
    return url.href.replace(/\/+$/, '');
  } catch { return ''; }
}

interface ProxyAtivo {
  processo: ChildProcessWithoutNullStreams;
  fim: Promise<void>;
  pronto: Promise<number>;
  porta?: number;
  chave: string;
}

export function criarServicoPrune({ pasta, dataDir, executor, habilitado, alvos, mudou }: {
  pasta: string; dataDir: string; executor: Executor; habilitado: () => boolean; alvos: () => string[]; mudou: () => void;
}) {
  const cli = path.join(pasta, 'plugins', 'prune-engine', 'cli.py');
  const skill = fs.readFileSync(path.join(pasta, 'SKILL.md'), 'utf8');
  const proxies = new Map<string, ProxyAtivo>();
  const marcadorHooks = path.join(dataDir, `.ayllu-prune-${randomBytes(12).toString('hex')}`);
  let marcadorCriado = false;
  let python: Python | null = null;
  let diagnostico = ausente;
  let pendente: Promise<void> | undefined;
  let verificado = false;
  let encerrando = false;
  let erroProxy = false;
  let filaHooks = Promise.resolve();

  function envPrune() {
    return { ...executor.montarEnvCli(), PRUNE_STATS: '1', PRUNE_STATS_PATH: path.join(dataDir, 'prune-stats.jsonl') };
  }

  function executar(invocacao: Invocacao, args: readonly string[], cwd = dataDir) {
    return new Promise<string>((resolve, reject) => {
      executor.execFileSeguro(invocacao.bin, [...invocacao.args, ...args], { cwd, env: envPrune(), timeout: 6000 }, (erro, out, stderr) => {
        if (erro) reject(new Error(stderr.trim().slice(0, 1200) || erro.message));
        else resolve(out || stderr);
      });
    });
  }

  async function detectar() {
    let melhor = ausente;
    for (const invocacao of candidatosPython(executor.montarEnvCli())) {
      if (!ehExecutavel(invocacao.bin)) continue;
      let versao;
      try { versao = versaoPython(await executar(invocacao, ['--version'])); } catch { continue; }
      if (!versao) continue;
      if (!versao.suportada) {
        if (melhor.estado === 'ausente') melhor = { estado: 'antigo', versao: versao.exata };
        continue;
      }
      try {
        const ajuda = await executar(invocacao, ['-I', '-B', cli, '--help']);
        if (!ajuda.includes('{run,inspect,stats,audit,proxy,init,uninstall,version}')) throw new Error('PRUNE inválido.');
        return { python: { ...invocacao, versao: versao.exata }, diagnostico: { estado: 'pronto', versao: versao.exata } as const };
      } catch { melhor = { estado: 'indisponivel', versao: versao.exata }; }
    }
    return { python: null, diagnostico: melhor };
  }

  async function pararProxy(base: string, proxy: ProxyAtivo) {
    if (proxies.get(base) === proxy) proxies.delete(base);
    proxy.processo.stdin.end();
    const prazo = setTimeout(() => { void executor.pararProcesso(proxy.processo); }, 1500);
    try { await proxy.fim; } finally { clearTimeout(prazo); }
  }

  async function pararProxies() {
    await Promise.all([...proxies].map(([base, proxy]) => pararProxy(base, proxy)));
  }

  function iniciarProxy(base: string) {
    const existente = proxies.get(base);
    if (existente) return existente;
    if (!python) return;
    const chave = randomBytes(32).toString('hex');
    const processo = executor.spawnSeguro(python.bin, [
      ...python.args, '-I', '-B', path.join(pasta, 'ayllu_proxy.py'), 'proxy', '--upstream', base,
      '--host', '127.0.0.1', '--port', '0'
    ], { cwd: dataDir, env: { ...envPrune(), AYLLU_PRUNE_PROXY_KEY: chave } });
    processo.stdin.on('error', () => {});
    processo.stdout.resume();
    const fim = new Promise<void>(resolve => processo.once('close', () => resolve()));
    const proxy: ProxyAtivo = { processo, fim, chave, pronto: Promise.resolve(0) };
    proxy.pronto = new Promise((resolve, reject) => {
      let dados = '';
      const falha = () => reject(new Error('O proxy local do PRUNE não iniciou.'));
      const prazo = setTimeout(falha, 6000);
      processo.once('error', falha);
      void fim.then(falha);
      processo.stderr.setEncoding('utf8').on('data', (chunk: string) => {
        if (proxy.porta) return;
        dados = (dados + chunk).slice(-2048);
        const porta = /\[prune\] cache-safe proxy listening on http:\/\/127\.0\.0\.1:(\d+) -> /.exec(dados)?.[1];
        if (!porta) return;
        proxy.porta = Number(porta);
        resolve(proxy.porta);
        mudou();
      });
      void fim.then(() => clearTimeout(prazo));
    });
    proxies.set(base, proxy);
    void proxy.pronto.catch(async () => {
      if (proxies.get(base) !== proxy) return;
      erroProxy = true;
      await pararProxy(base, proxy);
      mudou();
    });
    void fim.then(() => {
      if (proxies.get(base) !== proxy) return;
      proxies.delete(base);
      erroProxy = true;
      mudou();
    });
    return proxy;
  }

  function desativarHooks() {
    if (!marcadorCriado) return;
    fs.rmSync(marcadorHooks, { force: true });
    marcadorCriado = false;
  }

  async function sincronizar() {
    const bases = new Set(alvos().map(baseHttpPrune).filter(Boolean));
    if (!habilitado() || !python || encerrando) {
      desativarHooks();
      await pararProxies();
      return;
    }
    const removidos = [...proxies].filter(([base]) => !bases.has(base));
    await Promise.all(removidos.map(([base, proxy]) => pararProxy(base, proxy)));
    if (!habilitado() || encerrando) return;
    await Promise.allSettled([...bases].map(async base => iniciarProxy(base)?.pronto));
  }

  function verificar(forcar = false) {
    if (pendente) return pendente;
    if ((verificado && !forcar) || encerrando) return Promise.resolve();
    pendente = (async () => {
      const detectado = await detectar();
      if (encerrando) return;
      if (python?.bin !== detectado.python?.bin || python?.versao !== detectado.python?.versao) await pararProxies();
      python = detectado.python;
      diagnostico = detectado.diagnostico;
      verificado = true;
      erroProxy = false;
      mudou();
      await sincronizar();
    })().finally(() => { pendente = undefined; });
    return pendente;
  }

  async function rotear(baseOriginal: string) {
    if (!habilitado() || encerrando) return;
    const base = baseHttpPrune(baseOriginal);
    if (!base) return;
    await verificar();
    if (!habilitado() || encerrando || !python) return;
    try {
      const proxy = iniciarProxy(base);
      if (!proxy) return;
      const porta = await proxy.pronto;
      if (habilitado() && proxies.get(base) === proxy) return { base: `http://127.0.0.1:${porta}`, chave: proxy.chave };
    } catch { erroProxy = true; mudou(); }
  }

  function prepararComando(bin: string, args: readonly string[], interno = false) {
    if (!habilitado() || !python || !comandoCompativel(bin, args, interno)) return null;
    const comando = executor.procurarBinarioNoSistema(bin);
    if (!comando || /\.(cmd|bat)$/i.test(comando)) return null;
    return { bin: python.bin, args: [...python.args, '-I', '-B', cli, 'run', '--', comando, ...args], env: envPrune() };
  }

  function ambienteAgente() {
    if (!habilitado() || !python || encerrando) return;
    if (!marcadorCriado) {
      fs.writeFileSync(marcadorHooks, '', { flag: 'wx', mode: 0o600 });
      marcadorCriado = true;
    }
    return { ...envPrune(), AYLLU_PRUNE_ACTIVE_FILE: marcadorHooks, AYLLU_PRUNE_HOOKS: '1' };
  }

  async function stats() {
    if (!fs.existsSync(path.join(dataDir, 'prune-stats.jsonl'))) return null;
    if (!python) throw new Error('Python indisponível para consultar as estatísticas do PRUNE.');
    const dados = statsSchema.parse(JSON.parse(await executar(python, ['-I', '-B', cli, 'stats', '--json'])));
    return dados.runs ? dados : null;
  }

  function hooks(acao: 'status' | 'aplicar' | 'remover', cwd: string, agente: AgentePrune) {
    const operacao = filaHooks.then(async () => {
      if (!python) throw new Error('Python 3.10+ indisponível.');
      if (acao === 'aplicar' && !habilitado()) throw new Error('Ative PRUNE antes de aplicar hooks.');
      const executarHook = (extra: string[]) => executar(python!, ['-I', '-B', path.join(pasta, 'ayllu_hooks.py'),
        '--agent', agente, '--hook-only', ...extra, '--', cwd]);
      if (acao === 'aplicar') await executarHook([]);
      if (acao === 'remover') await executarHook(['--uninstall']);
      const saida = await executarHook(['--uninstall', '--dry-run']);
      const linhas = saida.split(/\r?\n/);
      return { instalados: linhas.filter(linha => linha.startsWith('would remove:')).length,
        preservados: linhas.filter(linha => linha.startsWith('customized (skip):')).length };
    });
    filaHooks = operacao.then(() => {}, () => {});
    return operacao;
  }

  function estado() {
    const ativo = habilitado();
    return { ativo, skill: ativo, engine: ativo && !!python, python: diagnostico, verificado,
      proxy: ativo && [...proxies.values()].some(item => item.porta), alvos: new Set(alvos().map(baseHttpPrune).filter(Boolean)).size, erroProxy };
  }

  async function encerrar() {
    encerrando = true;
    desativarHooks();
    await pararProxies();
    await pendente;
    await filaHooks;
  }

  return { estado, verificar, sincronizar, rotear, prepararComando, ambienteAgente, stats, hooks, encerrar,
    injetar: (prompt: string) => habilitado() ? injetarSkillPrune(prompt, skill) : prompt };
}
