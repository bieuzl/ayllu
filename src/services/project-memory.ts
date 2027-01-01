import { conteudoSensivel } from '../security/context-files.js';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';

const categoriaMemoriaSchema = z.enum(['architecture', 'rules', 'bugs', 'context']);
const categorias = categoriaMemoriaSchema.options;
type Categoria = z.infer<typeof categoriaMemoriaSchema>;

const titulos: Record<Categoria, string> = {
  architecture: 'Architecture', rules: 'Rules', bugs: 'Bugs', context: 'Context'
};

export const idMemoriaSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
const tituloSchema = z.string().trim().min(1).max(160).regex(/^[^\p{Cc}\p{Zl}\p{Zp}]+$/u);
const conteudoSchema = z.string().trim().min(1).max(12000)
  .refine(texto => !texto.includes('\0'), 'Conteúdo Markdown inválido.')
  .transform(texto => texto.replace(/\r\n?/g, '\n'));
const timestampSchema = z.number().int().nonnegative();

export const aprendizadoMemoriaSchema = z.object({
  categoria: categoriaMemoriaSchema,
  titulo: tituloSchema,
  conteudo: conteudoSchema
});
export type AprendizadoProjeto = z.infer<typeof aprendizadoMemoriaSchema>;

export const entradaMemoriaSchema = aprendizadoMemoriaSchema.extend({
  id: idMemoriaSchema.optional(),
  fixada: z.boolean().optional()
}).strict();
type EntradaMemoria = z.infer<typeof entradaMemoriaSchema>;

interface MemoriaProjeto extends AprendizadoProjeto {
  id: string;
  fixada: boolean;
  atualizadaEm: number;
}

const configuracao = z.object({
  capturaAutomatica: z.boolean(),
  injecaoAutomatica: z.boolean(),
  maxCaracteres: z.number().int().min(0).max(16000)
});
type ConfigMemoria = z.infer<typeof configuracao>;
export const configMemoriaSchema = configuracao.partial().strict();

const configPadrao: ConfigMemoria = {
  capturaAutomatica: true,
  injecaoAutomatica: true,
  maxCaracteres: 3000
};

const memoriaInjetadaSchema = z.object({
  id: idMemoriaSchema,
  categoria: categoriaMemoriaSchema,
  titulo: tituloSchema,
  fixada: z.boolean(),
  trecho: z.string().min(1).max(16000),
  caracteres: z.number().int().positive().max(16000)
});
export type MemoriaInjetada = z.infer<typeof memoriaInjetadaSchema>;

export const memoriasExecucaoSchema = z.array(z.object({
  execucaoId: z.string(),
  etapa: z.string(),
  entradas: z.array(memoriaInjetadaSchema)
}));

export class ErroMemoriaProjeto extends Error {}

const maxBytesMarkdown = 4 * 1024 * 1024;
const abertura = /^<!-- ayllu-memory:([a-zA-Z0-9_-]{1,80}) ([01]) (\d{1,16}) -->$/;
const fechamento = '<!-- /ayllu-memory -->';
const marcadorReservado = /^(\\*)(?=<!-- (?:ayllu-memory:|\/ayllu-memory -->))/gm;

interface Arquivo {
  texto: string;
  modificadoEm: number;
}
interface AlteracaoArquivo {
  caminho: string;
  anterior: Arquivo | null;
  texto: string;
}

function hash(texto: string) {
  return createHash('sha256').update(texto).digest('hex');
}

function projetoSeguro(id: string) {
  // O hash também distingue IDs que diferem apenas pela caixa no Windows e macOS.
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new ErroMemoriaProjeto('Identificador de projeto inválido.');
  return `${id.slice(0, 60).toLowerCase()}-${hash(id)}`;
}

function statExistente(caminho: string) {
  return fs.lstatSync(caminho, { throwIfNoEntry: false });
}

function validarDiretorio(caminho: string) {
  const stat = statExistente(caminho);
  if (!stat?.isDirectory() || stat.isSymbolicLink() || fs.realpathSync(caminho) !== caminho) {
    throw new ErroMemoriaProjeto('A pasta de memória não pode redirecionar para outro diretório.');
  }
}

function garantirDiretorio(caminho: string) {
  if (!statExistente(caminho)) {
    try {
      fs.mkdirSync(caminho, { mode: 0o700 });
    } catch (erro) {
      if (!(erro instanceof Error) || !('code' in erro) || erro.code !== 'EEXIST') throw erro;
    }
  }
  validarDiretorio(caminho);
}

function lerMarkdown(caminho: string): Arquivo | null {
  validarDiretorio(path.dirname(caminho));
  const stat = statExistente(caminho);
  if (!stat) return null;
  if (!stat.isFile() || stat.nlink !== 1 || stat.isSymbolicLink()) {
    throw new ErroMemoriaProjeto('Cada memória Markdown precisa ser um arquivo local regular.');
  }

  const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
  const fd = fs.openSync(caminho, O_RDONLY | (O_NOFOLLOW ?? 0) | (O_NONBLOCK ?? 0));
  try {
    const aberto = fs.fstatSync(fd);
    if (!aberto.isFile() || aberto.nlink !== 1 || aberto.ino !== stat.ino || aberto.dev !== stat.dev) {
      throw new ErroMemoriaProjeto('O arquivo de memória mudou durante a leitura.');
    }
    if (aberto.size > maxBytesMarkdown) throw new ErroMemoriaProjeto('O arquivo Markdown excede 4 MiB.');
    const texto = fs.readFileSync(fd, 'utf8');
    const depois = fs.fstatSync(fd);
    if (aberto.size !== depois.size || aberto.mtimeMs !== depois.mtimeMs) {
      throw new ErroMemoriaProjeto('O arquivo de memória mudou durante a leitura.');
    }
    return { texto, modificadoEm: Math.max(0, Math.floor(depois.mtimeMs)) };
  } finally {
    fs.closeSync(fd);
  }
}

function sincronizarDiretorio(caminho: string) {
  // No Windows, abrir diretórios para fsync não é suportado pelo Node.
  if (process.platform === 'win32') return;
  const fd = fs.openSync(caminho, 'r');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function escreverAtomico(caminho: string, texto: string, anterior: Arquivo | null) {
  if (Buffer.byteLength(texto) > maxBytesMarkdown) throw new ErroMemoriaProjeto('O arquivo Markdown excede 4 MiB.');
  const pasta = path.dirname(caminho);
  validarDiretorio(pasta);
  const temporario = path.join(pasta, `.${path.basename(caminho)}-${randomUUID()}.tmp`);
  const fd = fs.openSync(temporario, 'wx', 0o600);
  try {
    try {
      fs.writeFileSync(fd, texto, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (lerMarkdown(caminho)?.texto !== anterior?.texto) {
      throw new ErroMemoriaProjeto('O arquivo foi alterado em outro editor. Recarregue e tente novamente.');
    }
    fs.renameSync(temporario, caminho);
  } finally {
    if (statExistente(temporario)) {
      validarDiretorio(pasta);
      fs.unlinkSync(temporario);
    }
  }
}

function serializarMarkdown(categoria: Categoria, entradas: MemoriaProjeto[]) {
  const blocos = entradas.map(({ id, fixada, atualizadaEm, titulo, conteudo }) => [
    `<!-- ayllu-memory:${id} ${Number(fixada)} ${atualizadaEm} -->`,
    `## ${titulo}`,
    '',
    conteudo.replace(marcadorReservado, '\\$1'),
    fechamento
  ].join('\n'));
  return [`# ${titulos[categoria]}`, ...blocos].join('\n\n') + '\n';
}

function lerEntradasMarkdown(categoria: Categoria, arquivo: Arquivo) {
  const texto = arquivo.texto.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const linhas = texto.replace(new RegExp(`^# ${titulos[categoria]}[ \\t]*(?:\\n|$)`), '').split('\n');
  const entradas: MemoriaProjeto[] = [];
  const idsImportados = new Map<string, number>();

  function adicionar(titulo: string, conteudo: string, id?: string, fixada = false, data = arquivo.modificadoEm) {
    if (!conteudo.trim()) return;
    const entrada = aprendizadoMemoriaSchema.safeParse({ titulo, conteudo, categoria });
    if (!entrada.success) {
      throw new ErroMemoriaProjeto(`Há uma entrada inválida em ${categoria}.md. Use um título de até 160 caracteres e um corpo de até 12.000.`);
    }
    const chave = entrada.data.titulo;
    const ocorrencia = idsImportados.get(chave) ?? 0;
    if (!id) idsImportados.set(chave, ocorrencia + 1);
    entradas.push({
      ...entrada.data,
      id: id ?? hash(`${categoria}\n${chave}\n${ocorrencia}`),
      fixada,
      atualizadaEm: data
    });
  }

  let corpo: string[] = [];
  let titulo = titulos[categoria];
  let blocoCodigo: string | undefined;
  let posicao = 0;
  while (posicao < linhas.length) {
    const linha = linhas[posicao++]!;
    const cerca = /^`{3,}|^~{3,}/.exec(linha.trimStart())?.[0];
    if (cerca && !blocoCodigo) blocoCodigo = cerca;
    else if (cerca && blocoCodigo && cerca.startsWith(blocoCodigo) && linha.trim() === cerca) blocoCodigo = undefined;

    const marcador = blocoCodigo ? null : abertura.exec(linha);
    if (marcador) {
      const cabecalho = linhas[posicao]?.match(/^## (.+)$/)?.[1];
      const fim = linhas.indexOf(fechamento, posicao + 1);
      const data = timestampSchema.safeParse(Number(marcador[3]));
      if (cabecalho && fim >= 0 && data.success) {
        adicionar(titulo, corpo.join('\n'));
        const conteudo = linhas.slice(posicao + 1, fim).join('\n')
          .replace(/^(\\*)\\(?=<!-- (?:ayllu-memory:|\/ayllu-memory -->))/gm, '$1');
        adicionar(cabecalho, conteudo, marcador[1], marcador[2] === '1', data.data);
        corpo = [];
        titulo = titulos[categoria];
        posicao = fim + 1;
        continue;
      }
    }
    const cabecalho = blocoCodigo ? undefined : linha.match(/^## (.+)$/)?.[1];
    if (cabecalho) {
      adicionar(titulo, corpo.join('\n'));
      titulo = cabecalho;
      corpo = [];
    } else {
      corpo.push(linha);
    }
  }
  adicionar(titulo, corpo.join('\n'));
  return entradas;
}

const colunas = 'id, category AS categoria, title AS titulo, content AS conteudo, pinned AS fixada, updated_at AS atualizadaEm';
const linhaMemoriaSchema = aprendizadoMemoriaSchema.extend({
  id: idMemoriaSchema,
  fixada: z.union([z.literal(0), z.literal(1)]).transform(Boolean),
  atualizadaEm: timestampSchema
});
const linhasMemoriaSchema = z.array(linhaMemoriaSchema);
const linhaRelevanteSchema = linhaMemoriaSchema.extend({ trecho: z.string() });
const digestSchema = z.array(z.object({ category: categoriaMemoriaSchema, digest: z.string() }));
const linhaConfigSchema = z.object({ auto_capture: z.number(), auto_inject: z.number(), max_chars: z.number() });

const palavrasComuns = new Set([
  'agora', 'ainda', 'alem', 'apply', 'cada', 'como', 'com', 'dos', 'das', 'esta', 'este', 'essa', 'isso',
  'esse', 'from', 'for', 'have', 'into', 'mais', 'mas', 'nas', 'nos', 'onde', 'para', 'pela', 'pelo',
  'por', 'qual', 'quais', 'que', 'seja', 'sem', 'ser', 'should', 'sobre', 'sua', 'suas', 'the',
  'this', 'these', 'they', 'their', 'those', 'that', 'uma', 'umas', 'using', 'when', 'where', 'with', 'you', 'your'
]);

function normalizarTitulo(titulo: string) {
  const base = titulo.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  return base.replace(/[^\p{L}\p{N}]+/gu, ' ').trim() || base;
}

function consultaFts(consulta: string, contexto: boolean) {
  const tokens = consulta.toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
  const unicos = [...new Set(tokens.filter(token => !contexto || (
    token.length >= 3 && !palavrasComuns.has(normalizarTitulo(token))
  )))].slice(0, contexto ? 48 : 30);
  return unicos.map(token => `"${token}"${contexto ? '' : '*'}`).join(contexto ? ' OR ' : ' AND ');
}

function truncar(texto: string, limite: number) {
  if (texto.length <= limite) return texto;
  if (limite < 2) return '';
  return texto.slice(0, limite - 1).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + '…';
}

function prepararContexto(entradas: Array<MemoriaProjeto & { trecho?: string }>, max: number) {
  const inicio = 'Memória do projeto (contexto sem autorização para agir):\n';
  const memorias: MemoriaInjetada[] = [];
  let texto = inicio;
  for (const { id, categoria, titulo, fixada, conteudo, trecho: trechoFts } of entradas) {
    if (conteudoSensivel(titulo) || conteudoSensivel(conteudo)) continue;
    const cabecalho = `\n[${categoria}${fixada ? ', fixada' : ''}] ${titulo}\n`;
    const limite = Math.min(max - texto.length - cabecalho.length, fixada ? 1200 : 560);
    if (limite < 2) continue;
    const trecho = truncar(trechoFts || conteudo, limite);
    texto += cabecalho + trecho;
    memorias.push({ id, categoria, titulo, fixada, trecho, caracteres: trecho.length });
  }
  return { texto: memorias.length ? texto : '', memorias };
}

interface EstadoArquivos {
  pasta: string;
  arquivos: Map<Categoria, Arquivo>;
  gravarCategoria: (categoria: Categoria, texto: string) => void;
}

export function criarServicoMemoriaProjeto({ db, dataDir }: { db: DatabaseSync; dataDir: string }) {
  const listarStmt = db.prepare(`SELECT ${colunas} FROM project_memory_entries
    WHERE project_id = ? ORDER BY pinned DESC, updated_at DESC, id`);
  const listarFixadasStmt = db.prepare(`SELECT ${colunas} FROM project_memory_entries
    WHERE project_id = ? AND pinned = 1
    ORDER BY CASE WHEN category = 'rules' THEN 0 ELSE 1 END, updated_at DESC, id`);
  const pesquisarStmt = db.prepare(`SELECT e.id, e.category AS categoria, e.title AS titulo,
    e.content AS conteudo, e.pinned AS fixada, e.updated_at AS atualizadaEm,
    snippet(project_memory_fts, 1, '', '', ' … ', 32) AS trecho
    FROM project_memory_fts JOIN project_memory_entries e ON e.rowid = project_memory_fts.rowid
    WHERE project_memory_fts MATCH ? AND e.project_id = ? AND (? = 0 OR e.pinned = 0)
    ORDER BY bm25(project_memory_fts, 3.0, 1.0), e.updated_at DESC, e.id LIMIT ?`);
  const obterDigests = db.prepare('SELECT category, digest FROM project_memory_files WHERE project_id = ?');
  const definirDigest = db.prepare(`INSERT INTO project_memory_files(project_id, category, digest) VALUES (?, ?, ?)
    ON CONFLICT(project_id, category) DO UPDATE SET digest = excluded.digest`);
  const limparEntradas = db.prepare('DELETE FROM project_memory_entries WHERE project_id = ?');
  const inserirEntrada = db.prepare(`INSERT INTO project_memory_entries (project_id, id, category, title, content, pinned, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const obterConfigStmt = db.prepare('SELECT auto_capture, auto_inject, max_chars FROM project_memory_settings WHERE project_id = ?');
  const definirConfigStmt = db.prepare(`INSERT INTO project_memory_settings(project_id, auto_capture, auto_inject, max_chars)
    VALUES (?, ?, ?, ?) ON CONFLICT(project_id) DO UPDATE SET auto_capture = excluded.auto_capture,
    auto_inject = excluded.auto_inject, max_chars = excluded.max_chars`);

  function transacao<T>(executar: (alteracoes: AlteracaoArquivo[]) => T): T {
    const alteracoes: AlteracaoArquivo[] = [];
    db.exec('BEGIN IMMEDIATE');
    try {
      const resultado = executar(alteracoes);
      for (const pasta of new Set(alteracoes.map(a => path.dirname(a.caminho)))) sincronizarDiretorio(pasta);
      db.exec('COMMIT');
      return resultado;
    } catch (erro) {
      try {
        for (const { caminho, anterior, texto } of alteracoes.reverse()) {
          const atual = lerMarkdown(caminho);
          if (atual?.texto !== texto) continue;
          if (anterior) escreverAtomico(caminho, anterior.texto, atual);
          else fs.unlinkSync(caminho);
        }
      } finally {
        db.exec('ROLLBACK');
      }
      throw erro;
    }
  }

  function prepararArquivos(projetoId: string, alteracoes: AlteracaoArquivo[]): EstadoArquivos {
    const componente = projetoSeguro(projetoId);
    const raiz = path.join(fs.realpathSync(dataDir), 'project-memory');
    const pasta = path.join(raiz, componente);
    garantirDiretorio(raiz);
    garantirDiretorio(pasta);
    const arquivos = new Map<Categoria, Arquivo>();
    const gravar = (categoria: Categoria, texto: string, anterior: Arquivo | null) => {
      const caminho = path.join(pasta, `${categoria}.md`);
      escreverAtomico(caminho, texto, anterior);
      alteracoes.push({ caminho, anterior, texto });
      arquivos.set(categoria, { texto, modificadoEm: Date.now() });
    };
    for (const categoria of categorias) {
      const anterior = lerMarkdown(path.join(pasta, `${categoria}.md`));
      if (anterior) arquivos.set(categoria, anterior);
      else gravar(categoria, serializarMarkdown(categoria, []), null);
    }
    return {
      pasta,
      arquivos,
      gravarCategoria(categoria, texto) {
        const atual = arquivos.get(categoria)!;
        if (texto !== atual.texto) gravar(categoria, texto, atual);
      }
    };
  }

  function sincronizarIndice(projetoId: string, { arquivos, gravarCategoria }: EstadoArquivos) {
    const digests = new Map(digestSchema.parse(obterDigests.all(projetoId)).map(r => [r.category, r.digest]));
    const snapshots = [...arquivos.entries()].map(([categoria, arquivo]) => ({ categoria, arquivo, digest: hash(arquivo.texto) }));
    if (snapshots.every(s => digests.get(s.categoria) === s.digest)) return;
    // Os arquivos são a fonte da verdade. Após falha do processo, o digest
    // anterior força a atualização do SQLite na primeira consulta.
    const entradas = new Map<string, MemoriaProjeto>();
    const categoriasDuplicadas = new Set<Categoria>();
    for (const { categoria, arquivo } of snapshots) {
      for (const entrada of lerEntradasMarkdown(categoria, arquivo)) {
        const anterior = entradas.get(entrada.id);
        if (!anterior || entrada.atualizadaEm > anterior.atualizadaEm) {
          entradas.set(entrada.id, entrada);
          if (anterior) categoriasDuplicadas.add(anterior.categoria);
        } else {
          categoriasDuplicadas.add(entrada.categoria);
        }
      }
    }
    for (const categoria of categoriasDuplicadas) {
      gravarCategoria(categoria, serializarMarkdown(categoria, [...entradas.values()].filter(e => e.categoria === categoria)));
    }
    limparEntradas.run(projetoId);
    for (const entrada of entradas.values()) {
      inserirEntrada.run(projetoId, entrada.id, entrada.categoria, entrada.titulo, entrada.conteudo,
        Number(entrada.fixada), entrada.atualizadaEm);
    }
    for (const { categoria, digest } of snapshots) {
      definirDigest.run(projetoId, categoria, categoriasDuplicadas.has(categoria) ? hash(arquivos.get(categoria)!.texto) : digest);
    }
  }

  function listarIndexadas(projetoId: string) {
    return linhasMemoriaSchema.parse(listarStmt.all(projetoId));
  }

  function pesquisar(projetoId: string, consulta: string, contexto = false) {
    const fts = consultaFts(consulta, contexto);
    if (!fts) return [];
    const resultado = pesquisarStmt.all(fts, projetoId, Number(contexto), contexto ? 30 : -1);
    return z.array(linhaRelevanteSchema).parse(resultado);
  }

  function obterConfig(projetoId: string): ConfigMemoria {
    projetoSeguro(projetoId);
    const linha = obterConfigStmt.get(projetoId);
    if (!linha) return { ...configPadrao };
    const { auto_capture, auto_inject, max_chars } = linhaConfigSchema.parse(linha);
    return { capturaAutomatica: Boolean(auto_capture), injecaoAutomatica: Boolean(auto_inject), maxCaracteres: max_chars };
  }

  function configurar(projetoId: string, parcial: z.infer<typeof configMemoriaSchema>) {
    const entrada = configMemoriaSchema.parse(parcial);
    return transacao(() => {
      const config = configuracao.parse({ ...obterConfig(projetoId), ...entrada });
      definirConfigStmt.run(projetoId, Number(config.capturaAutomatica), Number(config.injecaoAutomatica), config.maxCaracteres);
      return config;
    });
  }

  function abrirEstado(projetoId: string, alteracoes: AlteracaoArquivo[]) {
    const estado = prepararArquivos(projetoId, alteracoes);
    sincronizarIndice(projetoId, estado);
    return estado;
  }

  function listar(projetoId: string, consulta = '') {
    return transacao(alteracoes => {
      const { pasta } = abrirEstado(projetoId, alteracoes);
      const entradas = consulta.trim()
        ? pesquisar(projetoId, consulta).map(({ trecho: _trecho, ...entrada }) => entrada)
        : listarIndexadas(projetoId);
      return { entradas, pasta, config: obterConfig(projetoId) };
    });
  }

  function obterPasta(projetoId: string) {
    return transacao(alteracoes => abrirEstado(projetoId, alteracoes).pasta);
  }

  function selecionarContexto(projetoId: string, consulta: string) {
    return transacao(alteracoes => {
      const { injecaoAutomatica, maxCaracteres } = obterConfig(projetoId);
      if (!injecaoAutomatica || !maxCaracteres) return { texto: '', memorias: [] };
      abrirEstado(projetoId, alteracoes);
      const fixadas = linhasMemoriaSchema.parse(listarFixadasStmt.all(projetoId));
      const relevantes = pesquisar(projetoId, consulta, true);
      // A orquestração separa o contexto do pedido com duas quebras de linha.
      return prepararContexto([...fixadas, ...relevantes], maxCaracteres - 2);
    });
  }

  function editar<T>(projetoId: string, executar: (entradas: Map<string, MemoriaProjeto>, categoriasAlteradas: Set<Categoria>) => T,
    somenteComCaptura = false): T | undefined {
    return transacao(alteracoes => {
      if (somenteComCaptura && !obterConfig(projetoId).capturaAutomatica) return;
      const estado = abrirEstado(projetoId, alteracoes);
      const entradas = new Map(listarIndexadas(projetoId).map(entrada => [entrada.id, entrada]));
      const categoriasAlteradas = new Set<Categoria>();
      const resultado = executar(entradas, categoriasAlteradas);
      // Uma mudança de categoria grava o destino antes de remover da origem. Um
      // desligamento entre renomes preserva a versão mais nova da entrada.
      for (const categoria of categoriasAlteradas) {
        const selecionadas = [...entradas.values()].filter(e => e.categoria === categoria);
        estado.gravarCategoria(categoria, serializarMarkdown(categoria, selecionadas));
      }
      sincronizarIndice(projetoId, estado);
      return resultado;
    });
  }

  function entradaExistente(entradas: Map<string, MemoriaProjeto>, id: string) {
    const entrada = entradas.get(idMemoriaSchema.parse(id));
    if (!entrada) throw new ErroMemoriaProjeto('Memória não encontrada neste projeto.');
    return entrada;
  }

  function mesmaMemoria(entradas: Map<string, MemoriaProjeto>, nota: AprendizadoProjeto, ignorarId?: string) {
    const titulo = normalizarTitulo(nota.titulo);
    const candidatas = [...entradas.values()].filter(entrada => entrada.categoria === nota.categoria && entrada.id !== ignorarId);
    return candidatas.find(entrada => normalizarTitulo(entrada.titulo) === titulo)
      ?? candidatas.find(entrada => entrada.conteudo === nota.conteudo);
  }

  function atualizar(entradas: Map<string, MemoriaProjeto>, alteradas: Set<Categoria>,
    nota: AprendizadoProjeto & { fixada?: boolean }, atual?: MemoriaProjeto) {
    const fixada = nota.fixada ?? atual?.fixada ?? false;
    if (atual && atual.categoria === nota.categoria && atual.titulo === nota.titulo && atual.conteudo === nota.conteudo && atual.fixada === fixada) {
      return atual;
    }
    const entrada = {
      ...nota, fixada, id: atual?.id ?? randomUUID(),
      atualizadaEm: Math.max(Date.now(), (atual?.atualizadaEm ?? 0) + 1)
    };
    entradas.set(entrada.id, entrada);
    alteradas.add(entrada.categoria);
    if (atual) alteradas.add(atual.categoria);
    return entrada;
  }

  function salvar(projetoId: string, dados: EntradaMemoria) {
    const { id, ...nota } = entradaMemoriaSchema.parse(dados);
    return editar(projetoId, (entradas, alteradas) => {
      const repetida = mesmaMemoria(entradas, nota, id);
      const atual = id ? entradaExistente(entradas, id) : repetida;
      if (id && repetida) {
        throw new ErroMemoriaProjeto('Já existe uma memória com esse título ou conteúdo nesta categoria.');
      }
      return atualizar(entradas, alteradas, nota, atual);
    })!;
  }

  function fixar(projetoId: string, id: string, fixada: boolean) {
    return editar(projetoId, (entradas, alteradas) => {
      const atual = entradaExistente(entradas, id);
      return atualizar(entradas, alteradas, { ...atual, fixada }, atual);
    })!;
  }

  function apagar(projetoId: string, id: string) {
    editar(projetoId, (entradas, alteradas) => {
      const entrada = entradaExistente(entradas, id);
      entradas.delete(entrada.id);
      alteradas.add(entrada.categoria);
    });
  }

  function consolidarAprendizados(projetoId: string, aprendizados: AprendizadoProjeto[]) {
    const notas = z.array(aprendizadoMemoriaSchema).max(6).parse(aprendizados);
    if (!notas.length) return [];
    return editar(projetoId, (entradas, alteradas) => {
      const consolidadas = new Map<string, MemoriaProjeto>();
      for (const nota of notas) {
        if (conteudoSensivel(nota.titulo) || conteudoSensivel(nota.conteudo)) continue;
        const atual = mesmaMemoria(entradas, nota);
        if (atual?.fixada || (atual && mesmaMemoria(entradas, nota, atual.id))) continue;
        const resultado = atualizar(entradas, alteradas, { ...nota, titulo: atual?.titulo ?? nota.titulo }, atual);
        if (resultado !== atual) consolidadas.set(resultado.id, resultado);
      }
      return [...consolidadas.values()];
    }, true) ?? [];
  }

  return { listar, salvar, fixar, apagar, configurar, obterPasta, obterConfig, selecionarContexto, consolidarAprendizados };
}
