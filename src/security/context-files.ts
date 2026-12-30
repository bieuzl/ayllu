import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import ignore from 'ignore';
import { sanitizarTexto } from '../logging/logger.js';

const privados = /^(?:\.git|\.ayllu|\.ssh|\.aws|\.azure|\.gnupg|\.kube|\.docker|\.config|\.npmrc|\.pypirc|\.netrc|\.authinfo|\.gitconfig|\.git-credentials|\.htpasswd|\.pgpass|\.env(?:rc)?|id_(?:rsa|dsa|ecdsa|ed25519)|kubeconfig|google-services|googleservice-info|service[-_]?account|credentials?|secrets?|passwords?|tokens?)(?:$|[._-])/i;
const extensaoPrivada = /\.(?:env|pem|key|p8|p12|pfx|ppk|jks|keystore|keychain|mobileprovision|kdbx?|gpg|asc|der|crt|cer|db|sqlite3?|tfstate|tfvars|bak)(?:[.-]|$)/i;
const binario = /\.(?:png|jpe?g|gif|webp|avif|heic|ico|pdf|docx?|xlsx?|pptx?|zip|7z|tar|gz|xz|bz2|rar|woff2?|ttf|otf|eot|mp[34]|mov|avi|wav|exe|dmg|bin|dll|a|o|so|node|dylib|wasm|class|jar|pyc|pyo|parquet|lockb)$/i;
const gerados = /^(?:node_modules|bower_components|dist|build|out|target|coverage|vendor|venv|__pycache__|logs?)$/i;
const utf8 = new TextDecoder('utf-8', { fatal: true });

export function nomeSensivel(caminho: string): boolean {
  return caminho.normalize('NFKC').split(/[\\/]/).some(parte => {
    const nome = parte.trim().replace(/[. ]+$/, '');
    return !nome || /[\x00-\x1f:\x7f\u202a-\u202e\u2066-\u2069]/.test(parte) ||
      privados.test(nome) || extensaoPrivada.test(nome) ||
      /[._-](?:secrets?|credentials?|private[-_]?key|service[-_]?account)(?:$|[._-])/i.test(nome);
  });
}

export function conteudoSensivel(texto: string): boolean {
  return /-----BEGIN [^\r\n-]*PRIVATE KEY-----/i.test(texto) ||
    /\b(?:gh[pousr]_|github_pat_|glpat-|xox[baprs]-|sk_live_|rk_live_|AKIA|ASIA)[\w-]{12,}/.test(texto) ||
    /\b[\w+.-]+:\/\/[^/\s:@]+:[^/\s@]+@/.test(texto) ||
    /\b[\w-]*(?:api[_-]?key|token|password|senha|secret|access[_-]?key|private[_-]?key)["']?\s*[:=]\s*["'@]?[^\s,;}]{4,}/i.test(texto) ||
    sanitizarTexto(texto) !== texto;
}

// A raiz já é física. Não siga links intermediários nem aceite um arquivo
// trocado entre a inspeção e a abertura. O limite também vale para arquivos que crescem.
function lerRegular(raiz: string, relativo: string, limite: number): string | undefined {
  const arquivo = path.join(raiz, relativo);
  let fd: number | undefined;
  try {
    const st = fs.lstatSync(arquivo);
    if (!st.isFile() || st.size > limite || st.nlink !== 1 || fs.realpathSync(arquivo) !== arquivo) return;
    fd = fs.openSync(arquivo, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
    const atual = fs.fstatSync(fd);
    if (!atual.isFile() || atual.dev !== st.dev || atual.ino !== st.ino || atual.nlink !== 1 || atual.size !== st.size) return;
    const dados = Buffer.alloc(st.size);
    if (fs.readSync(fd, dados, 0, dados.length, 0) !== dados.length) return;
    const texto = utf8.decode(dados);
    if (!/[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(texto)) return texto;
  } catch { return; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}

export function lerTextoContexto(raiz: string, relativo: string, limite = 32768) {
  if (nomeSensivel(relativo) || binario.test(relativo)) return;
  const txt = lerRegular(raiz, relativo, limite);
  if (txt !== undefined && !conteudoSensivel(txt)) return txt;
}

type Regra = { prefixo: string; matcher: ignore.Ignore };
function ignorado(regras: Regra[], relativo: string) {
  for (const { prefixo, matcher } of regras) {
    const resultado = matcher.test(relativo.slice(prefixo.length));
    if (resultado.ignored || resultado.unignored) return resultado.ignored;
  }
  return false;
}

// A regra mais próxima prevalece. Se não pudermos ler a política, omitimos a
// subárvore correspondente. A listagem da interface nunca inicia subprocessos.
export function listarCandidatos(raiz: string, limite: number, omitir: string[] = []) {
  const saida: string[] = [];
  const excluidos = new Set(omitir.map(p => path.posix.normalize(p.replaceAll('\\', '/')).normalize('NFC').toLowerCase()));
  let examinados = 0;
  function visitar(prefixo: string, herdadas: Regra[], nivel: number) {
    if (nivel > 64 || examinados >= 200000) return;
    try {
      const pasta = path.join(raiz, prefixo);
      const entradas = fs.readdirSync(pasta, { withFileTypes: true });
      if (prefixo && entradas.some(e => e.name === '.git')) return;
      let regras = herdadas;
      const politicas = prefixo ? [] : ['.git/info/exclude'];
      if (entradas.some(e => e.name === '.gitignore')) politicas.push(prefixo + '.gitignore');
      for (const arquivo of politicas) {
        if (arquivo === '.git/info/exclude' && !fs.existsSync(path.join(raiz, arquivo))) continue;
        const texto = lerRegular(raiz, arquivo, 256 * 1024);
        if (texto === undefined) return;
        if (texto) regras = [{ prefixo, matcher: ignore({ ignorecase: process.platform !== 'linux' }).add(texto) }, ...regras];
      }
      // Uma árvore grande antes de AGENTS.md não deve ocultar as instruções da raiz.
      if (!prefixo) {
        for (const e of entradas) {
          if (e.isFile() && /^(?:AGENTS|CLAUDE)\.md$/i.test(e.name) &&
              !excluidos.has(e.name.toLowerCase()) && !ignorado(regras, e.name)) saida.push(e.name);
        }
      }
      for (const ent of entradas) {
        if (++examinados > 200000 || saida.length >= limite) break;
        const nome = ent.name;
        if ((!prefixo && /^(?:AGENTS|CLAUDE)\.md$/i.test(nome)) || (!ent.isFile() && !ent.isDirectory()) || nome.includes('\\') || nome.includes('\ufffd') ||
          (nome.startsWith('.') && nome !== '.github') || nomeSensivel(nome)) continue;
        const rel = prefixo + nome;
        if (excluidos.has(rel.normalize('NFC').toLowerCase())) continue;
        if (ent.isDirectory()) {
          if (!gerados.test(nome) && !ignorado(regras, rel + '/')) visitar(rel + '/', regras, nivel + 1);
        } else if (!binario.test(nome) && !ignorado(regras, rel)) saida.push(rel);
      }
    } catch { /* Um diretório inacessível não impede o uso dos demais. */ }
  }
  visitar('', [], 0);
  return saida;
}

// Confirma os candidatos em lote com o Git local, inclusive arquivos rastreados
// que passaram a ser ignorados e exclusões pessoais de fora do repositório.
export function confirmarExclusoesGit(raiz: string, candidatos: string[]) {
  if (!candidatos.length) return [];
  let pasta = raiz;
  while (!fs.existsSync(path.join(pasta, '.git'))) {
    if (pasta === path.dirname(pasta)) return candidatos;
    pasta = path.dirname(pasta);
  }
  // Não permita que a busca automática do Windows execute git.exe da pasta do projeto.
  const executavel = process.platform === 'win32' ? 'git.exe' : 'git';
  const git = (process.env.PATH || '').split(path.delimiter).filter(dir => path.isAbsolute(dir))
    .map(dir => path.join(dir, executavel)).find(bin => fs.existsSync(bin));
  if (!git) return [];
  const check = spawnSync(git, ['--no-optional-locks', '-c', 'core.fsmonitor=false',
    'check-ignore', '--no-index', '--stdin', '-z'], {
    cwd: raiz, encoding: 'utf8', input: candidatos.join('\0') + '\0',
    windowsHide: true, timeout: 2000, maxBuffer: 2 * 1024 * 1024
  });
  if (check.error || check.stderr || (check.status !== 0 && check.status !== 1)) return [];
  const ignorados = new Set(check.stdout.split('\0'));
  return candidatos.filter(nome => !ignorados.has(nome));
}
