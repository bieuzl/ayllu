import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import { sanitizarTexto } from '../logging/logger.js';
import { criarRastreadorProcessos } from './process-tracker.js';
import type { McpConfig } from './project-runtime.js';

type Objeto = Record<string, unknown>;
export interface ContextoMcp {
  cwd: string;
  localizar: (comando: string) => string;
  path: string;
  signal: AbortSignal;
  conferir?: (ferramenta: FerramentaMcp) => boolean;
}
export interface FerramentaMcp {
  name: string;
  description?: string;
  inputSchema: Objeto;
}
type Resultado = { content: { type: 'text'; text: string }[]; isError?: boolean };
type Mensagem = { jsonrpc: '2.0'; id?: number; method: string; params: Objeto };
interface Canal {
  enviar(msg: Mensagem, versao: string): Promise<Objeto>;
  fechar(): Promise<void>;
}

const CLIENTE = { name: 'ayllu', version: '1.0.0' };
const MODERNA = '2026-07-28';
const VERSOES = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const LIMITE = 2 * 1024 * 1024;
const NOME = /^[a-zA-Z0-9_.-]{1,128}$/;
class ErroMcp extends Error {}
class TentarDescoberta extends ErroMcp {}

function objeto(v: unknown): v is Objeto {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function validar(condicao: unknown, erro = 'Resposta MCP inválida.'): asserts condicao {
  if (!condicao) throw new ErroMcp(erro);
}

// Uma requisição por vez. Não aceite respostas de outra chamada nem execute
// pedidos do servidor (leitura de roots, sampling, elicitação, etc.).
function resposta(linha: string, pedido: Mensagem): Objeto | undefined {
  const msg: unknown = JSON.parse(linha);
  validar(objeto(msg) && msg.jsonrpc === '2.0');
  if (typeof msg.method === 'string' && msg.id === undefined) return;
  validar(msg.method === undefined && pedido.id !== undefined && pedido.id === msg.id);
  if (objeto(msg.error)) {
    const codigo = msg.error.code;
    if (pedido.method === 'initialize' && (codigo === -32601 || codigo === -32022)) {
      throw new TentarDescoberta();
    }
    throw new ErroMcp('Servidor MCP recusou ' + pedido.method + (Number.isSafeInteger(codigo) ? ' (' + codigo + ')' : '') + '.');
  }
  validar(msg.error === undefined && objeto(msg.result));
  return msg.result;
}

function ambiente(m: McpConfig, ctx: ContextoMcp) {
  const env: NodeJS.ProcessEnv = { PATH: ctx.path.split(path.delimiter).filter(p => path.isAbsolute(p)).join(path.delimiter) };
  for (const k of ['HOME', 'USERPROFILE', 'SystemRoot', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'TMPDIR', 'LANG']) {
    if (process.env[k]) env[k] = process.env[k];
  }
  for (const [k, v] of Object.entries(m.env || {})) {
    validar(/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/.test(k) && typeof v === 'string' && !v.includes('\0') &&
      !/^(?:AYLLU_|EQUIPE_AYLLU_|LD_|DYLD_|NODE_|ELECTRON_|NPM_CONFIG_|PYTHON|BASH_FUNC_|__proto__$|PATH$|HOME$|USERPROFILE$|SYSTEMROOT$|COMSPEC$|PATHEXT$|BASH_ENV$|ENV$)/i.test(k),
    'Variável de ambiente não permitida no servidor MCP.');
    env[k] = v;
  }
  return env;
}

function stdio(m: McpConfig, ctx: ContextoMcp): Canal {
  let bin = ctx.localizar(m.comando);
  let args = m.args;
  validar(bin && path.isAbsolute(bin), 'Executável MCP não encontrado. Confira o comando e o PATH.');
  validar(Array.isArray(args) && args.length <= 64 && args.every(a => typeof a === 'string' && !a.includes('\0')), 'Argumentos do servidor MCP inválidos.');
  // No Windows, npx.cmd exige cmd.exe. Use diretamente o arquivo JavaScript
  // fornecido pelo npm, sem interpretar os argumentos em nenhum shell.
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(bin)) {
    const js = path.join(path.dirname(bin), 'node_modules', 'npm', 'bin', 'npx-cli.js');
    validar(path.basename(bin).toLowerCase() === 'npx.cmd' && existsSync(js), 'Use um executável nativo para iniciar o MCP.');
    bin = ctx.localizar('node.exe');
    validar(path.isAbsolute(bin) && /\.exe$/i.test(bin), 'Node.js não encontrado.');
    args = [js, ...args];
  }
  const rastreador = criarRastreadorProcessos();
  const { env, marcador } = rastreador.prepararAmbiente(ambiente(m, ctx));
  const proc = spawn(bin, args, {
    cwd: ctx.cwd, env, shell: false, windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'ignore']
  });
  rastreador.registrar(proc, marcador, true);
  const fim = new Promise<void>(resolve => proc.once('close', () => resolve()));
  const interromper = () => { proc.stdout.destroy(); proc.stdin.destroy(); };
  proc.on('error', interromper);
  proc.stdin.on('error', interromper);
  ctx.signal.addEventListener('abort', interromper, { once: true });
  const leitor = proc.stdout[Symbol.asyncIterator]();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let pendente = '', bytes = 0;

  return {
    async enviar(msg) {
      ctx.signal.throwIfAborted();
      await new Promise<void>((resolve, reject) => proc.stdin.write(JSON.stringify(msg) + '\n', erro => erro ? reject(erro) : resolve()));
      if (msg.id === undefined) return {};
      for (;;) {
        ctx.signal.throwIfAborted();
        const pos = pendente.indexOf('\n');
        if (pos < 0) {
          const bloco = await leitor.next();
          validar(!bloco.done, 'O processo MCP encerrou antes de responder.');
          bytes += bloco.value.length;
          validar(bytes <= LIMITE, 'Resposta MCP grande demais.');
          pendente += decoder.decode(bloco.value, { stream: true });
          continue;
        }
        const linha = pendente.slice(0, pos).trim();
        pendente = pendente.slice(pos + 1);
        if (!linha) continue;
        const retorno = resposta(linha, msg);
        if (retorno) return retorno;
      }
    },
    async fechar() {
      ctx.signal.removeEventListener('abort', interromper);
      proc.stdin.end();
      // O processo pode já ter saído com dados ainda no pipe. Mantenha a
      // limpeza viva até o evento close ou o limite de encerramento.
      const prazo = new AbortController();
      try { await Promise.race([fim, esperar(150, undefined, { signal: prazo.signal })]); }
      finally { prazo.abort(); }
      interromper();
      await rastreador.parar(proc);
    }
  };
}

function http(m: McpConfig, ctx: ContextoMcp): Canal {
  const url = new URL(m.url);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  validar((url.protocol === 'https:' || (local && url.protocol === 'http:')) && !url.username && !url.password && !url.hash,
    'Use HTTPS ou HTTP local sem credenciais no endereço.');
  const token = m.env?.MCP_BEARER_TOKEN;
  validar(!token || /^[A-Za-z0-9._~+/=-]+$/.test(token), 'Token MCP inválido.');
  const headers: Record<string, string> = { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  let bytes = 0;
  return {
    async enviar(msg, versao) {
      if (versao) headers['MCP-Protocol-Version'] = versao;
      const h = { ...headers };
      if (versao === MODERNA) {
        h['Mcp-Method'] = msg.method;
        if (msg.method === 'tools/call') h['Mcp-Name'] = String(msg.params.name);
      }
      const res = await fetch(url, { method: 'POST', headers: h, signal: ctx.signal, redirect: 'error', body: JSON.stringify(msg) });
      const leitor = res.body?.getReader();
      try {
        if (msg.method === 'initialize' && (res.status === 400 || res.status === 404)) throw new TentarDescoberta();
        validar(res.ok, 'O servidor MCP respondeu HTTP ' + res.status + '.');
        if (msg.id === undefined) return {};
        const sessao = res.headers.get('Mcp-Session-Id');
        if (sessao && msg.method === 'initialize') {
          validar(/^[\x21-\x7e]{1,256}$/.test(sessao), 'Identificador de sessão MCP inválido.');
          headers['Mcp-Session-Id'] = sessao;
        }
        const tipo = res.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase();
        validar(leitor && (tipo === 'application/json' || tipo === 'text/event-stream'), 'O endereço não respondeu pelo protocolo MCP.');
        let texto = '';
        const decoder = new TextDecoder('utf-8', { fatal: true });
        for (;;) {
          const bloco = await leitor.read();
          if (bloco.done) break;
          bytes += bloco.value.byteLength;
          validar(bytes <= LIMITE, 'Resposta MCP grande demais.');
          texto += decoder.decode(bloco.value, { stream: true });
          if (tipo === 'text/event-stream') {
            // Encerrar assim que a resposta correspondente chegar, mesmo se o SSE continuar aberto.
            const eventos = texto.split(/\r?\n\r?\n/);
            texto = eventos.pop() || '';
            for (const evento of eventos) {
              const dados = evento.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n');
              if (!dados.trim()) continue;
              const retorno = resposta(dados, msg);
              if (retorno) return retorno;
            }
          }
        }
        validar(tipo === 'application/json');
        const retorno = resposta(texto + decoder.decode(), msg);
        validar(retorno);
        return retorno;
      } finally { await leitor?.cancel().catch(() => {}); }
    },
    async fechar() {
      if (!headers['Mcp-Session-Id']) return;
      await fetch(url, { method: 'DELETE', headers, redirect: 'error', signal: AbortSignal.timeout(1200) })
        .then(r => r.body?.cancel()).catch(() => {});
    }
  };
}

type Rpc = (metodo: string, params: Objeto) => Promise<Objeto>;

async function sessao<T>(m: McpConfig, ctx: ContextoMcp, prazo: number, usar: (rpc: Rpc) => Promise<T>): Promise<T> {
  const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(prazo)]);
  let canal: Canal | undefined;
  try {
    signal.throwIfAborted();
    validar(m.transporte === 'stdio' || m.transporte === 'http', 'Transporte MCP inválido.');
    const conexao = m.transporte === 'stdio' ? stdio(m, { ...ctx, signal }) : http(m, { ...ctx, signal });
    canal = conexao;
    let id = 0, versao = '';
    const rpc: Rpc = (method, params) => {
      signal.throwIfAborted();
      if (versao === MODERNA) params._meta = {
        'io.modelcontextprotocol/protocolVersion': versao,
        'io.modelcontextprotocol/clientInfo': CLIENTE,
        'io.modelcontextprotocol/clientCapabilities': {}
      };
      return conexao.enviar({ jsonrpc: '2.0', id: ++id, method, params }, versao);
    };
    let info: Objeto;
    // Os perfis 2024/25 usam inicialização com estado. Se recusada, detectar
    // servidores sem sessão. Nenhuma ferramenta é chamada durante esta negociação.
    try {
      info = await rpc('initialize', { protocolVersion: VERSOES[0], capabilities: {}, clientInfo: CLIENTE });
      validar(typeof info.protocolVersion === 'string' && VERSOES.includes(info.protocolVersion), 'Versão do protocolo MCP incompatível.');
      versao = info.protocolVersion;
    } catch (erro) {
      if (!(erro instanceof TentarDescoberta)) throw erro;
      versao = MODERNA;
      info = await rpc('server/discover', {});
      validar(Array.isArray(info.supportedVersions) && info.supportedVersions.includes(versao), 'Versão do protocolo MCP incompatível.');
    }
    validar(objeto(info.capabilities) && objeto(info.capabilities.tools), 'O servidor não anunciou suporte a ferramentas MCP.');
    if (versao !== MODERNA) await conexao.enviar({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }, versao);
    return await usar(rpc);
  } catch (erro) {
    if (ctx.signal.aborted) throw new ErroMcp('Operação MCP cancelada.');
    if (signal.aborted) throw new ErroMcp('O servidor MCP não respondeu dentro do prazo.');
    if (erro instanceof ErroMcp) throw erro;
    // Não propagar argv, stderr, variáveis, URL ou texto cru vindo do servidor.
    throw new ErroMcp('Falha na comunicação MCP. Confira o transporte e a configuração do servidor.');
  } finally { await canal?.fechar(); }
}

function textoSeguro(texto: string, m: McpConfig) {
  let limpo = sanitizarTexto(texto).replace(/[\0-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '');
  for (const [chave, valor] of Object.entries(m.env || {})) {
    if (valor && /token|secret|senha|pass|key|credential|auth/i.test(chave)) limpo = limpo.replaceAll(valor, '[REDACTED]');
  }
  return limpo;
}

function validarSchema(schema: unknown, profundidade = 0) {
  validar(profundidade <= 24, 'Esquema MCP complexo demais.');
  if (schema !== null && typeof schema === 'object') {
    for (const [chave, valor] of Object.entries(schema)) {
      validar(chave !== '__proto__', 'Esquema MCP inválido.');
      validarSchema(valor, profundidade + 1);
    }
  }
}

async function descobrir(m: McpConfig, rpc: Rpc) {
  const ferramentas: FerramentaMcp[] = [];
  const nomes = new Set<string>();
  const cursores = new Set<string>();
  let cursor: string | undefined, tamanho = 0;
  for (let pagina = 0; pagina < 16; pagina++) {
    const lista = await rpc('tools/list', cursor ? { cursor } : {});
    validar(Array.isArray(lista.tools) && lista.tools.length + ferramentas.length <= 256, 'Lista de ferramentas MCP inválida ou maior que 256 itens.');
    for (const item of lista.tools) {
      validar(objeto(item) && typeof item.name === 'string' && NOME.test(item.name) && !nomes.has(item.name),
        'Nome de ferramenta MCP inválido ou duplicado.');
      validar(objeto(item.inputSchema) && item.inputSchema.type === 'object', 'Esquema de ferramenta MCP inválido.');
      validarSchema(item.inputSchema);
      const ferramenta: FerramentaMcp = { name: item.name, inputSchema: item.inputSchema };
      if (typeof item.description === 'string') ferramenta.description = textoSeguro(item.description.slice(0, 2048), m);
      tamanho += Buffer.byteLength(JSON.stringify(ferramenta));
      validar(tamanho <= 512 * 1024, 'Catálogo MCP maior que 512 KiB.');
      nomes.add(ferramenta.name);
      ferramentas.push(ferramenta);
    }
    if (lista.nextCursor == null || lista.nextCursor === '') return ferramentas;
    validar(typeof lista.nextCursor === 'string' && lista.nextCursor.length <= 4096 && !cursores.has(lista.nextCursor),
      'Paginação MCP inválida.');
    cursor = lista.nextCursor;
    cursores.add(cursor);
  }
  throw new ErroMcp('O catálogo MCP excede 16 páginas.');
}

export function listarFerramentasMcp(m: McpConfig, ctx: ContextoMcp): Promise<FerramentaMcp[]> {
  return sessao(m, ctx, 30_000, rpc => descobrir(m, rpc));
}

export async function executarFerramentaMcp(m: McpConfig, nome: string, args: Objeto, ctx: ContextoMcp): Promise<Resultado> {
  validar(NOME.test(nome) && objeto(args) && Buffer.byteLength(JSON.stringify(args)) <= 65536, 'Nome ou argumentos MCP inválidos.');
  return sessao(m, ctx, 60_000, async rpc => {
    const ferramenta = (await descobrir(m, rpc)).find(f => f.name === nome);
    validar(ferramenta && (!ctx.conferir || ctx.conferir(ferramenta) === true),
      'Ferramenta MCP indisponível ou alterada. Atualize a lista e confira as permissões.');
    const retorno = await rpc('tools/call', { name: nome, arguments: args });
    validar(Array.isArray(retorno.content) && (retorno.isError === undefined || typeof retorno.isError === 'boolean'));
    const content: Resultado['content'] = [];
    let bytes = 0;
    for (const bloco of retorno.content) {
      if (!objeto(bloco) || bloco.type !== 'text' || typeof bloco.text !== 'string') continue;
      bytes += Buffer.byteLength(bloco.text);
      validar(bytes <= 65536 && content.length < 128, 'Resultado MCP grande demais para exibir.');
      content.push({ type: 'text', text: textoSeguro(bloco.text, m) });
    }
    if (!content.length && objeto(retorno.structuredContent)) {
      const texto = JSON.stringify(retorno.structuredContent);
      validar(Buffer.byteLength(texto) <= 65536, 'Resultado MCP grande demais para exibir.');
      content.push({ type: 'text', text: textoSeguro(texto, m) });
    }
    if (!content.length) content.push({ type: 'text', text: 'O servidor MCP não retornou conteúdo textual.' });
    return { content, isError: retorno.isError === true };
  });
}
