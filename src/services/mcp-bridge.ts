import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

type Ferramenta = { name: string; description: string; inputSchema: Record<string, unknown> };
type Resultado = { content: { type: 'text'; text: string }[]; isError?: boolean };
export const falhaMcp = (text: string): Resultado => ({ isError: true, content: [{ type: 'text', text }] });

export function nomePonte(id: string, nome: string) {
  const hash = createHash('sha256').update(JSON.stringify([id, nome])).digest('hex').slice(0, 10);
  return nome.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 35) + '_' + hash;
}

const mensagem = z.discriminatedUnion('method', [
  z.object({ method: z.literal('tools/list') }).strict(),
  z.object({ method: z.literal('tools/call'), name: z.string().max(64), args: z.record(z.string(), z.unknown()).optional() }).strict()
]);

// Uma porta efêmera por execução. A CLI recebe uma capacidade restrita a esta tarefa.
export async function abrirPonteMcp(signal: AbortSignal, listar: () => Ferramenta[],
  executar: (nome: string, args: Record<string, unknown>, sig: AbortSignal) => Promise<Resultado>) {
  signal.throwIfAborted();
  const token = randomUUID();
  const fim = new AbortController();
  let host = '';
  let ativas = 0;
  const servidor = createServer({ maxHeaderSize: 4096, requestTimeout: 10000, headersTimeout: 5000 }, async (req, res) => {
    const negar = (status: number) => { res.writeHead(status, { connection: 'close' }); res.end(); };
    if (req.method !== 'POST' || req.url !== '/mcp' || req.headers.host !== host || req.headers.origin !== undefined
      || req.headers.authorization !== 'Bearer ' + token || req.headers['content-type'] !== 'application/json') return negar(403);
    if (ativas >= 4) return negar(429);
    const ctrl = new AbortController();
    res.once('close', () => ctrl.abort());
    ativas++;
    try {
      const partes: Buffer[] = [];
      let bytes = 0;
      for await (const bloco of req) {
        bytes += bloco.length;
        if (bytes > 96 * 1024) return negar(413);
        partes.push(bloco);
      }
      const msg = mensagem.parse(JSON.parse(Buffer.concat(partes).toString('utf8')));
      const sig = AbortSignal.any([signal, fim.signal, ctrl.signal, AbortSignal.timeout(90000)]);
      sig.throwIfAborted();
      const dados = msg.method === 'tools/list' ? { tools: listar() } : await executar(msg.name, msg.args || {}, sig);
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(dados));
    } catch {
      if (!res.headersSent && !res.destroyed) negar(400);
    } finally { ativas--; }
  });
  servidor.maxConnections = 12;
  servidor.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  const encerrar = () => {
    if (fim.signal.aborted) return;
    signal.removeEventListener('abort', encerrar);
    fim.abort();
    servidor.close();
    servidor.closeAllConnections();
  };
  const endereco = servidor.address();
  if (!endereco || typeof endereco === 'string' || signal.aborted) {
    encerrar();
    signal.throwIfAborted();
    throw new Error('Ponte MCP indisponível.');
  }
  host = '127.0.0.1:' + endereco.port;
  signal.addEventListener('abort', encerrar, { once: true });
  const script = fileURLToPath(new URL('../../../scripts/ayllu-mcp.mjs', import.meta.url)).replace(/([\\/])app\.asar([\\/])scripts([\\/])ayllu-mcp\.mjs$/, '$1app.asar.unpacked$2scripts$3ayllu-mcp.mjs');
  return { encerrar, config: { comando: process.execPath, args: [script],
    env: { AYLLU_MCP_URL: 'http://' + host + '/mcp', AYLLU_MCP_TOKEN: token, ELECTRON_RUN_AS_NODE: '1' } } };
}
