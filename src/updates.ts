import semver from 'semver';
import { z } from 'zod';

const API_RELEASE_URL = 'https://api.github.com/repos/bieuzl/ayllu/releases/latest';
const RELEASE_PATH = '/bieuzl/ayllu/releases/';
const GITHUB_HOSTS = new Set(['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']);

const releaseSchema = z.object({
  tag_name: z.string(),
  html_url: z.string(),
  published_at: z.string().nullish(),
  draft: z.boolean().optional(),
  prerelease: z.boolean().optional(),
  body: z.string().nullish(),
  assets: z.array(z.object({ name: z.string(), browser_download_url: z.string() })).default([])
});

export function validarUrlAtualizacao(valor: string): string | null {
  const url = URL.parse(valor);
  if (!url || url.protocol !== 'https:' || !GITHUB_HOSTS.has(url.hostname) || url.port || url.username || url.password) {
    return null;
  }
  return url.href;
}

export function selecionarDownload(
  assets: z.infer<typeof releaseSchema>['assets'], releaseUrl: string, platform: string, arch: string
): string | null {
  const candidatos = assets.flatMap(({ name, browser_download_url }) => {
    const url = validarUrlAtualizacao(browser_download_url);
    return url ? [{ nome: name.toLowerCase(), url }] : [];
  });
  if (platform === 'darwin' && (arch === 'arm64' || arch === 'x64')) {
    const arm = /(?:^|[-_. ])(?:arm64|aarch64)(?=[-_. ]|$)/;
    const intel = /(?:^|[-_. ])(?:x64|x86_64|amd64)(?=[-_. ]|$)/;
    const universal = /(?:^|[-_. ])universal2?(?=[-_. ]|$)/;
    for (const ext of ['.dmg', '.zip']) {
      const mac = candidatos.filter(({ nome }) => nome.endsWith(ext) &&
        !/(?:^|[-_. ])(?:win|windows|linux|portable)(?=[-_. ]|$)/.test(nome));
      const nativos = mac.find(({ nome }) => (arch === 'arm64' ? arm : intel).test(nome));
      const multi = mac.find(({ nome }) => universal.test(nome));
      const escolhido = nativos ?? multi;
      if (escolhido) return escolhido.url;
    }
  }
  if (platform === 'win32' && arch === 'x64') {
    const instaladores = candidatos.filter(({ nome }) => nome.endsWith('.exe') &&
      !/(?:^|[-_. ])(?:arm64|aarch64|ia32|x86(?!_64)|portable)(?=[-_. ]|$)/.test(nome));
    const setup = instaladores.find(({ nome }) => /(?:^|[-_. ])(?:setup|installer)(?=[-_. ]|$)/.test(nome));
    const x64 = instaladores.find(({ nome }) => /(?:^|[-_. ])(?:x64|amd64|x86_64)(?=[-_. ]|$)/.test(nome));
    const escolhido = setup ?? x64 ?? instaladores[0];
    if (escolhido) return escolhido.url;
  }
  return validarUrlAtualizacao(releaseUrl);
}

function resumirNotas(body: string) {
  const texto = body
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[ \t]*(?:#+[ \t]+|[-*][ \t]+|>[ \t]*)/gm, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ').trim();
  const caracteres = Array.from(texto);
  return caracteres.length > 240 ? caracteres.slice(0, 239).join('').trimEnd() + '…' : texto;
}

const erros = {
  rateLimit: { status: 503, erro: 'O GitHub limitou a consulta de atualizações. Tente novamente mais tarde.' },
  offline: { status: 503, erro: 'Não foi possível conectar ao GitHub. Verifique a conexão e tente novamente.' },
  timeout: { status: 504, erro: 'O GitHub demorou para responder. Tente novamente.' },
  invalidRelease: { status: 502, erro: 'O GitHub retornou dados inválidos para a versão mais recente.' },
  githubUnavailable: { status: 502, erro: 'O GitHub não conseguiu informar a versão mais recente. Tente novamente mais tarde.' }
} as const;

type ErroConsulta = keyof typeof erros;

function falha(code: ErroConsulta) {
  const { status, erro } = erros[code];
  return { status, payload: { ok: false as const, code, erro }, release: null };
}

export async function consultarAtualizacoes(currentVersion: string, {
  timeoutMs = 8000, platform = process.platform, arch = process.arch, signal: cancelamento
}: { timeoutMs?: number; platform?: string; arch?: string; signal?: AbortSignal } = {}) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = cancelamento ? AbortSignal.any([timeout, cancelamento]) : timeout;
  try {
    const response = await fetch(API_RELEASE_URL, {
      headers: { 'User-Agent': 'Ayllu', Accept: 'application/vnd.github+json' },
      redirect: 'error',
      signal
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 404) {
        return { status: 200 as const, payload: { currentVersion, updateAvailable: false }, release: null };
      }
      return falha(response.status === 403 || response.status === 429 ? 'rateLimit' : 'githubUnavailable');
    }

    const parsed = releaseSchema.safeParse(await response.json());
    if (!parsed.success) return falha('invalidRelease');

    const { tag_name, html_url, published_at, body, draft, prerelease, assets } = parsed.data;
    const tag = semver.parse(tag_name);
    const installed = semver.parse(currentVersion);
    const releaseUrl = validarUrlAtualizacao(html_url);
    if (!tag || !installed || !releaseUrl?.startsWith(`https://github.com${RELEASE_PATH}`)) {
      return falha('invalidRelease');
    }
    if (draft || prerelease || tag.prerelease.length) {
      return { status: 200 as const, payload: { currentVersion, updateAvailable: false }, release: null };
    }
    const updateAvailable = semver.gt(tag, installed);
    const latestVersion = tag.version;
    const downloadUrl = selecionarDownload(assets, releaseUrl, platform, arch) ?? releaseUrl;
    return {
      status: 200 as const,
      payload: { currentVersion, latestVersion, updateAvailable, releaseUrl, publishedAt: published_at ?? null },
      release: updateAvailable ? { version: latestVersion, releaseUrl, downloadUrl, notes: resumirNotas(body ?? '') } : null
    };
  } catch (err) {
    if (timeout.aborted) return falha('timeout');
    if (err instanceof SyntaxError) return falha('invalidRelease');
    return falha('offline');
  }
}
