import { caminhoInterno } from '../security/project-state.js';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { confirmarExclusoesGit, lerTextoContexto, listarCandidatos, nomeSensivel } from '../security/context-files.js';
import path from 'node:path';
import { obterRaizesSensiveisSistema, resolverCaminhoSeguro, validarCwdProjetoSeguro } from '../security/pathGuard.js';
import type { ProjetoRuntime } from './project-runtime.js';

type FluxoContexto = { injetarAgentesMd?: boolean };
type OpcoesContexto = { incluirArquivosContexto?: boolean; limiteContextoKb?: number };

export function resolverPastaReal(pastaBruta: unknown, homeDir: string, dataDir: string) {
  const txt = String(pastaBruta || '').trim();
  if (!txt) return '';
  const exp = (txt.startsWith('~/') || txt.startsWith('~\\')) ? path.join(homeDir, txt.slice(2))
    : txt.startsWith('$HOME/') ? path.join(homeDir, txt.slice(6))
    : /^%USERPROFILE%[\\/]/i.test(txt) ? path.join(homeDir, txt.slice(14))
    : txt;
  return path.resolve(dataDir, exp);
}

export function validarPastaExistente(pastaBruta: unknown, homeDir: string, dataDir: string) {
  const abs = resolverPastaReal(pastaBruta, homeDir, dataDir);
  if (!abs) throw new Error('Informe o caminho de uma pasta local existente no computador.');
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
    throw new Error(`Pasta não encontrada no disco: ${abs}`);
  }
  const guard = validarCwdProjetoSeguro(abs, dataDir);
  if (!guard.ok) {
    throw new Error(guard.erro || 'Pasta bloqueada por política de segurança.');
  }
  return guard.cwd || abs;
}

export function criarPastaProjeto(pasta: string, homeDir: string, dataDir: string) {
  const abs = resolverPastaReal(pasta, homeDir, dataDir);
  const guard = resolverCaminhoSeguro(abs, path.parse(abs).root, {
    blockedRoots: obterRaizesSensiveisSistema([dataDir])
  });
  if (!guard.realPath) throw new Error(guard.erro || 'Informe um caminho válido para a pasta.');
  fs.mkdirSync(guard.realPath, { recursive: true });
  return validarPastaExistente(guard.realPath, homeDir, dataDir);
}

export function carregarEstadoProjeto(rt: ProjetoRuntime) {
  rt.estado = { objetivo: '', feitos: [], ultimo: '' };
  if (!fs.existsSync(rt.ARQ_ESTADO)) return;
  let txt: string;
  try {
    const estado = caminhoInterno(rt, rt.ARQ_ESTADO);
    if (fs.statSync(estado).size > 1024 * 1024) return;
    txt = fs.readFileSync(estado, 'utf8');
  } catch { return; }
  rt.estado.objetivo = txt.match(/^Objetivo:\s*(.*)$/m)?.[1] ?? '';
  rt.estado.ultimo = txt.match(/^Último pedido:\s*(.*)$/m)?.[1] ?? '';
  const secao = txt.match(/## Feito\n([\s\S]*?)(?:\n## |\nÚltimo pedido:|$)/)?.[1] ?? '';
  rt.estado.feitos = secao.split('\n').filter(l => l.startsWith('- ') && l !== '- (nada ainda)').map(l => l.slice(2));
}

export function limparEstadoProjeto(rt: ProjetoRuntime, blockedRoots: string[]) {
  const guard = resolverCaminhoSeguro(rt.ARQ_ESTADO, rt.WD, { blockedRoots });
  if (!guard.ok) throw new Error(guard.erro);
  if (fs.existsSync(rt.ARQ_ESTADO)) fs.rmSync(caminhoInterno(rt, rt.ARQ_ESTADO), { force: true });
  rt.estado = { objetivo: '', feitos: [], ultimo: '' };
}

export function listarArquivosDir(baseDir: string) {
  if (!baseDir) return [];
  try { return listarCandidatos(fs.realpathSync(baseDir), 80); }
  catch { return []; }
}

export function listarInstrucoesProjeto(rt: ProjetoRuntime) {
  return ['AGENTS.md', 'CLAUDE.md', '.ayllu/estado.md'].map(arquivo => {
    const full = path.join(rt.WD, arquivo);
    try {
      const st = fs.lstatSync(full, { throwIfNoEntry: false });
      if (st?.isFile() && st.nlink === 1 && fs.realpathSync(full) === path.join(fs.realpathSync(rt.WD), arquivo)) {
        return { arquivo, existe: true, bytes: st.size };
      }
    } catch {}
    return { arquivo, existe: false, bytes: 0 };
  });
}

export function listarArtefatosProjeto(rt: ProjetoRuntime) {
  if (!fs.existsSync(rt.ARQ_ARTEFATOS)) return [];
  try {
    caminhoInterno(rt, path.join(rt.ARQ_ARTEFATOS, '.check'));
    return fs.readdirSync(rt.ARQ_ARTEFATOS, { withFileTypes: true })
      .filter(e => e.isFile() && !e.name.startsWith('.'))
      .map(e => {
        const st = fs.statSync(caminhoInterno(rt, path.join(rt.ARQ_ARTEFATOS, e.name)));
        return { nome: e.name, bytes: st.size, criadoEm: new Date(st.mtimeMs).toISOString(), _m: st.mtimeMs };
      })
      .sort((a, b) => b._m - a._m)
      .slice(0, 20)
      .map(({ _m, ...r }) => r);
  } catch { return []; }
}

export const INSTRUCAO_ARQ = '\n\nPara criar ou editar arquivos no projeto, inclua o conteúdo completo em blocos neste formato:\n```arquivo:caminho/relativo.ext\nconteúdo\n```';

export function salvarArquivosProjeto(rt: ProjetoRuntime, texto: string, permitirEscritaApi: boolean | undefined, blockedRoots: string[],
  aoSalvar?: (caminho: string, estado: 'novo' | 'alterado') => void) {
  if (permitirEscritaApi === false) return [];
  const salvos: string[] = [];
  for (const [, bruto, conteudo] of texto.matchAll(/```(?:arquivo|file):([^\r\n`]+)\r?\n([\s\S]*?)```/gi)) {
    const rel = (bruto ?? '').trim().replaceAll('\\', '/');
    if (nomeSensivel(rel)) continue;
    const guard = resolverCaminhoSeguro(rel, rt.WD, { blockedRoots });
    if (!guard.ok || !guard.realPath || !guard.realRoot || !guard.relPath ||
        (rt.pastaFisica && guard.realRoot !== rt.pastaFisica) ||
        guard.realPath !== path.join(guard.realRoot, rel) || nomeSensivel(guard.relPath)) continue;
    const st = fs.lstatSync(guard.realPath, { throwIfNoEntry: false });
    if (st && (!st.isFile() || st.nlink !== 1)) continue;
    const pasta = path.dirname(guard.realPath);
    fs.mkdirSync(pasta, { recursive: true });
    if (fs.realpathSync(pasta) !== pasta) continue;
    // A substituição atômica evita escrever através de links criados durante a tarefa.
    const temp = path.join(pasta, '.ayllu-' + randomUUID() + '.tmp');
    fs.writeFileSync(temp, conteudo ?? '', { flag: 'wx', mode: st ? st.mode & 0o777 : 0o600 });
    try { fs.renameSync(temp, guard.realPath); }
    finally { fs.rmSync(temp, { force: true }); }
    salvos.push(guard.relPath);
    aoSalvar?.(guard.relPath.split(path.sep).join('/'), st ? 'alterado' : 'novo');
  }
  return salvos;
}

export function mdProjeto(rt: ProjetoRuntime) {
  const arqs = listarArquivosDir(rt.WD);
  return `# Projeto: ${rt.nome}\nObjetivo: ${rt.estado.objetivo}\n## Feito\n${rt.estado.feitos.map(x => '- ' + x).join('\n') || '- (nada ainda)'}\n## Arquivos atuais\n${arqs.map(x => '- ' + x).join('\n') || '- (pasta vazia)'}\nÚltimo pedido: ${rt.estado.ultimo}`;
}

export function lerContextoProjeto(rt: Pick<ProjetoRuntime, 'WD' | 'pastaFisica'>, fluxo: FluxoContexto, opcoes: OpcoesContexto,
  ignorarArquivos: string[] = [], priorizar?: (caminhos: string[]) => string[]) {
  const regras = fluxo.injetarAgentesMd !== false;
  const anexar = opcoes.incluirArquivosContexto !== false;
  if (!rt.WD || (!regras && !anexar)) return '';
  let raiz: string;
  try { raiz = fs.realpathSync(rt.WD); } catch { return ''; }

  if (rt.pastaFisica && raiz !== rt.pastaFisica) return '';
  const instrucao = (nome: string) => /^(?:AGENTS|CLAUDE)\.md$/i.test(nome);
  const candidatos = listarCandidatos(raiz, anexar && priorizar ? 100000 : 80, ignorarArquivos);
  const arquivos = candidatos.filter(f => !instrucao(path.posix.basename(f)));
  const permitidos = new Set(arquivos);
  const ordenados = anexar ? (priorizar ? priorizar(arquivos) : arquivos) : [];
  const selecao = regras ? candidatos.filter(instrucao) : [];
  // Mesmo um índice desatualizado não pode reintroduzir caminhos não autorizados.
  for (const rel of ordenados) {
    if (permitidos.delete(rel)) selecao.push(rel);
    if (selecao.length >= 256) break;
  }
  const maxBytes = Math.max(2, Math.min(256, Number(opcoes.limiteContextoKb) || 24)) * 1024;
  const cabecalho = '\n## Arquivos existentes\n';
  let contexto = '', anexos = '', usado = Buffer.byteLength(cabecalho);
  for (const rel of confirmarExclusoesGit(raiz, selecao)) {
    const txt = lerTextoContexto(raiz, rel);
    if (!txt) continue;
    if (instrucao(rel)) {
      contexto += `\n## Regras de ${rel}\n${txt.slice(0, 8000)}\n`;
      continue;
    }
    const bloco = `\n### ${rel}\n\`\`\`\n${txt}\n\`\`\`\n`;
    const bytes = Buffer.byteLength(bloco);
    if (usado + bytes > maxBytes) continue;
    anexos += bloco;
    usado += bytes;
    if (usado + 24 > maxBytes) break;
  }
  return contexto + (anexos ? cabecalho + anexos : '');
}

export function buscarSessoesCidade(projetos: Iterable<ProjetoRuntime>, termo: unknown) {
  const q = String(termo || '').trim().toLowerCase();
  if (!q) return [];
  const res = [];
  for (const rt of projetos) {
    for (const l of [...rt.logs].reverse()) {
      if (`${l.nome} ${l.salaNome} ${l.msg}`.toLowerCase().includes(q)) {
        res.push({ projetoId: rt.id, projetoNome: rt.nome, origem: 'Atividade', titulo: `${l.nome} · ${l.salaNome}`, trecho: l.msg.slice(0, 180), hora: l.h });
        if (res.length >= 40) return res;
      }
    }
    for (const art of listarArtefatosProjeto(rt)) {
      const full = path.join(rt.ARQ_ARTEFATOS, art.nome);
      try {
        if (art.bytes > 1024 * 1024) continue;
        const txt = fs.readFileSync(caminhoInterno(rt, full), 'utf8');
        const idx = txt.toLowerCase().indexOf(q);
        if (idx >= 0) {
          const ini = Math.max(0, idx - 40);
          res.push({ projetoId: rt.id, projetoNome: rt.nome, origem: 'Artefato', titulo: art.nome, trecho: txt.slice(ini, ini + 180).replace(/\s+/g, ' '), hora: art.criadoEm.slice(11, 19) });
          if (res.length >= 40) return res;
        }
      } catch {}
    }
  }
  return res;
}

export function criarAgentesMd(rt: ProjetoRuntime) {
  const arq = path.join(rt.WD, 'AGENTS.md');
  try {
    fs.writeFileSync(arq, `# ${rt.nome} — Diretrizes de Agentes\n\n- Mantenha código modular, legível e sem dependências desnecessárias.\n- Valide entradas e preserve compatibilidade com os arquivos existentes.\n`, { flag: 'wx' });
    return true;
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code === 'EEXIST' && fs.lstatSync(arq).isFile()) return false;
    throw erro;
  }
}

export function lerArquivoProjeto(rt: ProjetoRuntime | undefined, caminho: string, blockedRoots: string[]) {
  if (!rt || !rt.pastaValida) return;
  const guard = resolverCaminhoSeguro(caminho, rt.WD, { blockedRoots });
  if (!guard.ok || !guard.realPath || !guard.relPath || !fs.existsSync(guard.realPath) || !fs.statSync(guard.realPath).isFile()) return;
  return { caminho: `${rt.nome}/${guard.relPath.split(path.sep).join('/')}`, conteudo: fs.readFileSync(guard.realPath, 'utf8').slice(0, 25000) };
}

export function lerArtefatoProjeto(rt: ProjetoRuntime | undefined, nome: string, blockedRoots: string[]) {
  if (!rt || !rt.ARQ_ARTEFATOS || !nome || path.basename(nome) !== nome) return;
  const raiz = resolverCaminhoSeguro(rt.ARQ_ARTEFATOS, rt.WD, { blockedRoots });
  if (!raiz.ok || !raiz.realPath) return;
  const guard = resolverCaminhoSeguro(nome, raiz.realPath, { blockedRoots });
  if (!guard.ok || !guard.realPath || !fs.existsSync(guard.realPath) || !fs.statSync(guard.realPath).isFile()) return;
  return { caminho: `${rt.nome}/.ayllu/artefatos/${nome}`, conteudo: fs.readFileSync(guard.realPath, 'utf8').slice(0, 25000) };
}
