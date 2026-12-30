// Servidor MCP para experimentar as permissões sem credenciais, arquivos ou rede.
import { createInterface } from 'node:readline';

const tools = [
  { name: 'somar', description: 'Soma dois números.', inputSchema: { type: 'object',
    properties: { a: { type: 'number' }, b: { type: 'number' } }, required: ['a', 'b'], additionalProperties: false } },
  { name: 'contar_caracteres', description: 'Conta os pontos de código Unicode de um texto.', inputSchema: { type: 'object',
    properties: { texto: { type: 'string' } }, required: ['texto'], additionalProperties: false } }
];
for await (const line of createInterface({ input: process.stdin })) {
  let msg;
  try { msg = JSON.parse(line); } catch { continue; }
  if (msg?.jsonrpc !== '2.0' || msg.id == null) continue;
  const reply = { jsonrpc: '2.0', id: msg.id };
  switch (msg.method) {
    case 'initialize':
      reply.result = { protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'ayllu-demo', version: '1.0.0' } };
      break;
    case 'ping': reply.result = {}; break;
    case 'tools/list': reply.result = { tools }; break;
    case 'tools/call': {
      const { name, arguments: args } = msg.params || {};
      let value;
      if (name === 'somar' && Number.isFinite(args?.a) && Number.isFinite(args.b)) value = args.a + args.b;
      if (name === 'contar_caracteres' && typeof args?.texto === 'string') value = Array.from(args.texto).length;
      const isError = !Number.isFinite(value);
      reply.result = { isError, content: [{ type: 'text', text: isError ? 'Ferramenta ou argumentos inválidos.' : String(value) }] };
      break;
    }
    default: reply.error = { code: -32601, message: 'Método desconhecido.' };
  }
  console.log(JSON.stringify(reply));
}
