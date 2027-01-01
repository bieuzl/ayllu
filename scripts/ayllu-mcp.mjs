// Servidor stdio da tarefa. Só o processo local do Ayllu conhece as credenciais dos servidores.
const { AYLLU_MCP_URL: url, AYLLU_MCP_TOKEN: token } = process.env;
if (!/^http:\/\/127\.0\.0\.1:\d{1,5}\/mcp$/.test(url || '') || !token) process.exit(1);
const enviar = msg => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
const pendentes = new Map();
const versoes = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const servidor = { serverInfo: { name: 'ayllu', version: '1.0.0' }, capabilities: { tools: {} } };
let iniciado = false;
async function receber(linha) {
  let msg;
  try { msg = JSON.parse(linha); } catch { return; }
  if (msg?.jsonrpc !== '2.0') return;
  const { method, params, id } = msg;
  if (method === 'notifications/cancelled') return pendentes.get(params?.requestId)?.abort();
  if (typeof id !== 'string' && !Number.isSafeInteger(id)) return;
  const ok = result => enviar({ id, result });
  const erro = (code, message) => enviar({ id, error: { code, message } });
  if (method === 'ping') return ok({});
  if (method === 'initialize') {
    iniciado = true;
    return ok({ ...servidor, protocolVersion: versoes.includes(params?.protocolVersion) ? params.protocolVersion : versoes[0] });
  }
  if (!iniciado || !['tools/list','tools/call'].includes(method)) return erro(-32601, 'Método indisponível.');
  if (pendentes.size >= 4 || pendentes.has(id)) return erro(-32600, 'Solicitação em andamento.');
  const ctrl = new AbortController();
  pendentes.set(id, ctrl);
  try {
    const resposta = await fetch(url, { method: 'POST', redirect: 'error',
      signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(95000)]),
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ method, name: params?.name, args: params?.arguments }) });
    if (!resposta.ok) throw new Error();
    ok(await resposta.json());
  } catch { erro(-32603, 'Sessão MCP encerrada ou indisponível.'); }
  finally { pendentes.delete(id); }
}
let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  buffer += chunk;
  let fim;
  while ((fim = buffer.indexOf('\n')) !== -1) {
    if (fim > 131072) process.exit(1);
    if (fim) void receber(buffer.slice(0, fim));
    buffer = buffer.slice(fim + 1);
  }
  if (buffer.length > 131072) process.exit(1);
});
process.stdin.on('end', () => { for (const ctrl of pendentes.values()) ctrl.abort(); });
process.stdout.on('error', () => process.exit(1));
