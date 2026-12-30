import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { abrirPiloto, ErroPiloto } from './store.js';

import { limiteInspecao } from './inspecao.js';

async function lerJson(req) {
  const limite = /^\/v1\/salas\/[a-f0-9-]{36}\/inspecao$/.test(req.url) ? limiteInspecao : 2048;
  if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type'] ?? '')) {
    throw new ErroPiloto(415, 'Use JSON.');
  }
  let total = 0;
  const partes = [];
  for await (const parte of req.iterator({ destroyOnReturn: false })) {
    total += parte.length;
    if (total > limite) throw new ErroPiloto(413, 'Mensagem grande demais.');
    partes.push(parte);
  }
  try {
    return JSON.parse(Buffer.concat(partes).toString('utf8'));
  } catch {
    throw new ErroPiloto(400, 'Mensagem inválida.');
  }
}

function atender(banco) {
  return async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      // Apenas o backend do cliente. Nenhum site recebe autorização via CORS.
      if ('origin' in req.headers) throw new ErroPiloto(403, 'Origem inválida.');
      const chave = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization ?? '');
      if (!chave) throw new ErroPiloto(401, 'Credencial inválida.');
      const dados = req.method === 'POST' ? await lerJson(req) : undefined;
      const comNotas = req.headers.prefer === 'return=representation';
      res.end(JSON.stringify(banco.responder(chave[1], req.method, req.url, dados, undefined, { comNotas })));
    } catch (e) {
      req.resume();
      if (!(e instanceof ErroPiloto)) {
        res.writeHead(500).end(JSON.stringify({ erro: 'Serviço indisponível.' }));
        return;
      }
      res.writeHead(e.status).end(JSON.stringify({ erro: e.message }));
    }
  };
}

export async function iniciarColaboracao({ arquivo, porta = 0, agora }) {
  const banco = abrirPiloto(arquivo, agora);
  const http = createServer({ requestTimeout: 10_000, headersTimeout: 5_000, maxHeaderSize: 8192 }, atender(banco));
  try {
    banco.limpar();
    await new Promise((ok, erro) => {
      http.once('error', erro);
      http.listen(porta, '127.0.0.1', () => {
        http.off('error', erro);
        ok();
      });
    });
  } catch (e) {
    banco.fechar();
    throw e;
  }
  const rotina = setInterval(() => {
    try { banco.limpar(); }
    catch { console.error('Falha na limpeza de registros expirados.'); }
  }, 60 * 60_000);
  rotina.unref();
  return {
    url: 'http://127.0.0.1:' + http.address().port,
    provisionar: banco.provisionar,
    renovar: banco.renovar,
    async fechar() {
      clearInterval(rotina);
      await new Promise(ok => http.close(ok));
      banco.fechar();
    }
  };
}

async function cli([acao, arquivo, id, apelido]) {
  process.umask(0o077);
  if (acao === 'servir' && arquivo) {
    const piloto = await iniciarColaboracao({ arquivo, porta: Number(id || '8765') });
    console.log('Ayllu · colaboração local em ' + piloto.url);
    const sair = () => piloto.fechar();
    process.once('SIGINT', sair);
    process.once('SIGTERM', sair);
  } else if ((acao === 'criar' || acao === 'renovar') && arquivo && id) {
    const banco = abrirPiloto(arquivo);
    try {
      console.log(acao === 'criar' ? banco.provisionar(id, apelido) : banco.renovar(id));
    } finally {
      banco.fechar();
    }
  } else {
    throw new Error('Uso: node collaboration/server.js servir BANCO [PORTA] | criar BANCO ID NOME | renovar BANCO ID');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  cli(process.argv.slice(2)).catch(e => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
