import fs from 'node:fs';
import path from 'node:path';
import { devNull } from 'node:os';
import { conteudoSensivel, lerTextoContexto, nomeSensivel } from '../security/context-files.js';
import { obterRaizesSensiveisSistema, resolverCaminhoSeguro } from '../security/pathGuard.js';
import type { CheckoutEntrega } from './delivery-worktree.js';

type OutraFicha = {
  cwd: string;
  base: CheckoutEntrega;
  origem: string;
  id: string;
  worktree: { projeto: string; branch: string; origem: string; commit: string };
};

const maxArquivos = 48;
const maxFichas = 12;
const maxTexto = 128 * 1024;
const maxDiff = 64 * 1024;
const maxLinhas = 1500;
const sha = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const opcoesDiff = ['--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--ignore-submodules=all'];

export function selecionarCaminhosRevisao(caminhos: string[]) {
  const nomes = new Set<string>();
  let parcial = caminhos.length > maxArquivos;
  let bytes = 0;
  for (const arquivo of caminhos.slice(0, maxArquivos)) {
    if (arquivo.length > 1024 || arquivo.includes('\\') || nomeSensivel(arquivo) || conteudoSensivel(arquivo)) {
      parcial = true;
      continue;
    }
    bytes += Buffer.byteLength(arquivo);
    if (bytes > 16_384) { parcial = true; break; }
    nomes.add(arquivo);
  }
  return { nomes: [...nomes], parcial };
}

// Sem gravar no índice (nem mesmo com add -N). Um arquivo novo não rastreado
// não aparece no git diff e é renderizado com as mesmas coordenadas de linha.
function novoArquivo(nome: string, texto: string, modo: number) {
  const cabecalho = `diff --git a/${nome} b/${nome}\nnew file mode ${modo & 0o100 ? '100755' : '100644'}\n--- /dev/null\n+++ b/${nome}\n`;
  if (!texto) return cabecalho;
  const linhas = texto.split('\n');
  const quebra = texto.endsWith('\n');
  if (quebra) linhas.pop();
  return cabecalho + `@@ -0,0 +1,${linhas.length} @@\n+` +
    linhas.join('\n+') + (quebra ? '\n' : '\n\\ No newline at end of file\n');
}

export function criarRevisaoWorktree(
  ler: (cwd: string, args: readonly string[]) => Promise<string>,
  conferirWorktree: (wt: OutraFicha['worktree'], id: string, cwd: string) => Promise<void>
) {
  const git = (cwd: string, args: string[]) => ler(cwd, [
    '--literal-pathspecs', '--no-replace-objects', '-c', 'core.fsmonitor=false', '-c', `core.hooksPath=${devNull}`,
    '-c', 'core.quotepath=false', ...args
  ]);

  // Git pode chamar um filtro clean até ao consultar o estado local. Descarte
  // esses caminhos antes de pedir ao Git que inspecione a árvore de trabalho.
  async function regulares(cwd: string, nomes: string[]) {
    const attrs = (await git(cwd, ['check-attr', '-z', 'filter', '--', ...nomes])).split('\0');
    const blockedRoots = obterRaizesSensiveisSistema();
    return nomes.filter((nome, i) => {
      if (attrs[i * 3] !== nome || attrs[i * 3 + 1] !== 'filter' ||
        !['unspecified', 'unset'].includes(attrs[i * 3 + 2] ?? '')) return false;
      const alvo = resolverCaminhoSeguro(nome, cwd, { blockedRoots });
      if (!alvo.ok || alvo.realPath !== path.join(cwd, nome)) return false;
      const st = fs.lstatSync(alvo.realPath, { throwIfNoEntry: false });
      return !st || (st.isFile() && st.nlink === 1);
    });
  }

  async function patchArquivo(cwd: string, head: string, nome: string, anterior: string | undefined, visivel: boolean) {
    const st = fs.lstatSync(path.join(cwd, nome), { throwIfNoEntry: false });
    if (st) {
      if (!visivel) return;
      const texto = lerTextoContexto(cwd, nome, maxTexto);
      if (texto === undefined) return;
      if (!anterior) return novoArquivo(nome, texto, st.mode);
    }
    if (!anterior) return;
    const [modo, tipo, oid, tamanho] = anterior.split(/\s+/);
    if (!modo?.startsWith('100') || tipo !== 'blob' || !oid || !sha.test(oid) || !(Number(tamanho) <= maxTexto)) return;

    // Mesmo que o trecho exiba só parte de uma chave, o arquivo original
    // precisa passar integralmente pela mesma política aplicada ao texto atual.
    const original = await git(cwd, ['cat-file', 'blob', oid]);
    if (/[\x00-\x08\x0b\x0e-\x1f\x7f\ufffd]/.test(original) || conteudoSensivel(original)) return;
    return git(cwd, ['diff', ...opcoesDiff, '--src-prefix=a/', '--dst-prefix=b/', '-U3', head, '--', nome]);
  }

  async function diffRevisao(cwd: string, base: CheckoutEntrega, caminhos: string[]) {
    const aviso = 'Prévia parcial. Alguns arquivos são protegidos, binários, grandes ou indisponíveis.';
    if (!caminhos.length) return { diff: '', aviso: '' };
    const selecao = selecionarCaminhosRevisao(caminhos);
    if (!selecao.nomes.length || !sha.test(base.head)) return { diff: '', aviso };
    let diff = '';
    try {
      const nomes = await regulares(cwd, selecao.nomes);
      if (!nomes.length) return { diff, aviso };
      let parcial = selecao.parcial || nomes.length !== selecao.nomes.length;
      const [arvore, candidatos] = await Promise.all([
        git(cwd, ['ls-tree', '-lz', base.head, '--', ...nomes]),
        git(cwd, ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', ...nomes])
      ]);
      const originais = new Map<string, string>();
      for (const linha of arvore.split('\0')) {
        const tab = linha.indexOf('\t');
        if (tab > 0) originais.set(linha.slice(tab + 1), linha.slice(0, tab));
      }
      const visiveis = new Set(candidatos.split('\0'));
      // Paralelismo limitado, mantendo a ordem e sem cortar um trecho pela metade.
      let bytes = 0, linhas = 0;
      for (let i = 0; i < nomes.length; i += 3) {
        const trechos = await Promise.all(nomes.slice(i, i + 3).map(nome =>
          patchArquivo(cwd, base.head, nome, originais.get(nome), visiveis.has(nome)).catch(() => undefined)));
        for (const trecho of trechos) {
          if (!trecho || conteudoSensivel(trecho) || trecho.includes('\0')) { parcial = true; continue; }
          const tamanho = Buffer.byteLength(trecho);
          const total = trecho.split('\n').length - Number(trecho.endsWith('\n'));
          if (bytes + tamanho > maxDiff || linhas + total > maxLinhas) { parcial = true; continue; }
          linhas += total;
          bytes += tamanho;
          diff += trecho;
        }
      }
      return { diff, aviso: parcial ? aviso : '' };
    } catch { return { diff, aviso }; }
  }

  async function caminhosEmComum(projeto: string, base: CheckoutEntrega, arquivos: string[], outras: OutraFicha[]) {
    const selecao = selecionarCaminhosRevisao(arquivos);
    const conflitos: { arquivo: string; origem: string; fichaId?: string }[] = [];
    let parcial = selecao.parcial || outras.length > maxFichas;
    async function comparar(cwd: string, inicio: string, origem: string, fichaId?: string) {
      if (!sha.test(inicio)) { parcial = true; return; }
      const nomes = await regulares(cwd, selecao.nomes);
      if (nomes.length !== selecao.nomes.length) parcial = true;
      if (!nomes.length) return;
      // Separe histórico, stage e disco. Uma alteração que desfaz localmente
      // um commit ainda precisa ser sinalizada na revisão da ficha.
      const diff = ['diff', ...opcoesDiff, '-z', '--name-only'];
      const resultados = await Promise.all([
        git(cwd, [...diff, inicio, 'HEAD', '--', ...nomes]),
        git(cwd, [...diff, '--cached', 'HEAD', '--', ...nomes]),
        git(cwd, ['ls-files', '--modified', '--others', '--exclude-standard', '-z', '--', ...nomes])
      ]);
      const tocados = new Set(resultados.flatMap(saida => saida.split('\0')));
      for (const arquivo of nomes) if (tocados.has(arquivo)) conflitos.push(fichaId ? { arquivo, origem, fichaId } : { arquivo, origem });
    }
    if (selecao.nomes.length) {
      try { await comparar(projeto, base.head, 'Pasta principal'); }
      catch { parcial = true; }
      for (const outra of outras.slice(0, maxFichas)) {
        if (outra.worktree.projeto !== projeto || outra.worktree.commit !== outra.base.head) { parcial = true; continue; }
        try {
          await conferirWorktree(outra.worktree, outra.id, outra.cwd);
          await comparar(outra.cwd, outra.base.head, outra.origem, outra.id);
        } catch { parcial = true; }
      }
    }
    const aviso = parcial ? 'Comparação parcial. Não foi possível conferir todos os arquivos ou fichas.' : '';
    return { conflitos, aviso };
  }
  return { diffRevisao, caminhosEmComum };
}
