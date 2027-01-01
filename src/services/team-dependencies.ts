import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { lerTextoContexto } from '../security/context-files.js';

type Ligacao = { arquivo: string; dependeDe: string };
const extensao = /\.[cm]?[jt]sx?$/i;
const limite = 32;

// Reconhece literais sem carregar o módulo ou executar o TypeScript do projeto.
// A leitura é deliberadamente conservadora: aliases, templates e expressões
// calculadas não são afirmações confiáveis sobre um arquivo local.
function* referencias(texto: string) {
  const tokens = /\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*(?:"|$)|'(?:\\[\s\S]|[^'\\])*(?:'|$)|`(?:\\[\s\S]|[^`\\])*(?:`|$)|[\w$]+|\S/g;
  let anterior = '', antes = '', declaracao = false;
  for (const trecho of texto.matchAll(tokens)) {
    const token = trecho[0];
    if (token.startsWith('//') || token.startsWith('/*')) continue;
    const literal = token[0] === '"' || token[0] === "'";
    if (literal) {
      const chamada = anterior === '(' && (antes === 'require' || antes === 'import');
      if ((chamada && /^\s*\)/.test(texto.slice(trecho.index + token.length))) || (declaracao && (anterior === 'import' || anterior === 'from'))) {
        const nome = token.slice(1, -1);
        if (token.at(-1) === token[0] && /^\.\.?\//.test(nome) && !/[\\?#\x00-\x1f]/.test(nome) && nome.length <= 220) {
          yield nome;
        }
      }
      declaracao = false;
    }
    if (token === 'import' || token === 'export') declaracao = anterior !== '.';
    if (token === ';' || token === '=') declaracao = false;
    antes = anterior;
    anterior = anterior === '.' ? '' : token;
  }
}

function candidatos(arquivo: string, ref: string) {
  const base = path.posix.join(path.posix.dirname(arquivo), ref);
  if (base === '..' || base.startsWith('../') || base.startsWith('/')) return [];
  if (/\.js$/i.test(base)) return [base.replace(/js$/i,'ts'),base.replace(/js$/i,'tsx'),base];
  if (/\.[cm]js$/i.test(base)) return [base.replace(/js$/i,'ts'),base];
  if (/\.jsx$/i.test(base)) return [base.replace(/jsx$/i,'tsx'),base];
  if (extensao.test(base)) return [base];
  return [base,base + '/index'].flatMap(s => ['.ts','.tsx','.js','.jsx'].map(ext => s + ext));
}

export async function dependenciasLocais(cwd: string, arquivos: string[], novos: string,
  git: (...args: string[]) => Promise<string>, permitido: (nome: string) => boolean) {
  const pedidos: { arquivo:string; opcoes:string[] }[] = [];
  const nomes = new Set<string>();
  let bytes = 0;
  // Limite total de leitura de fontes de 512 KiB e consultas Git em lote.
  fontes: for (const arquivo of arquivos.filter(a => extensao.test(a)).slice(0,16)) {
    const texto = lerTextoContexto(cwd, arquivo, 32 * 1024);
    if (!texto) continue;
    for (const ref of new Set(referencias(texto))) {
      const opcoes = candidatos(arquivo,ref).filter(permitido);
      for (const nome of opcoes) {
        if (nomes.has(nome)) continue;
        bytes += Buffer.byteLength(nome) + 3;
        if (bytes > 16000 || nomes.size >= 384) break fontes;
        nomes.add(nome);
      }
      if (opcoes.length) pedidos.push({arquivo,opcoes});
      if (pedidos.length >= 96) break fontes;
    }
  }
  const saida: Ligacao[] = [];
  if (!pedidos.length) return saida;
  const listar = (...args: string[]) => git('--literal-pathspecs', 'ls-files', '--cached', '-z', ...args, '--', ...nomes);
  const [rastreados, ignorados] = await Promise.all([listar(), listar('--ignored', '--exclude-standard')]);
  const existentes = new Set([...rastreados.split('\0'), ...novos.split('\0')]);
  for (const nome of ignorados.split('\0')) existentes.delete(nome);
  const verificados = new Map<string,boolean>();
  for (const {arquivo,opcoes} of pedidos) {
    const dependeDe = opcoes.find(opcao => existentes.has(opcao));
    if (!dependeDe || dependeDe === arquivo) continue;
    if (!verificados.has(dependeDe)) {
      const destino = path.join(cwd,dependeDe);
      const st = await lstat(destino).catch(() => undefined);
      verificados.set(dependeDe, !!st?.isFile() && st.nlink === 1 && await realpath(destino).catch(() => '') === destino);
    }
    if (!verificados.get(dependeDe) || saida.some(v => v.arquivo === arquivo && v.dependeDe === dependeDe)) continue;
    saida.push({arquivo,dependeDe});
    if (saida.length >= limite) break;
  }
  return saida;
}
