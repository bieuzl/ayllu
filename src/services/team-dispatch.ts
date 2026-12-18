import { randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AgenteRuntime, ContaRuntime, ProjetoRuntime } from './project-runtime.js';

interface DependenciasDespacho {
  PROJETOS: ReadonlyMap<string, ProjetoRuntime>;
  CONTAS: Record<string, ContaRuntime>;
  dataDir: string;
  delegarParaAgente: (
    rt: ProjetoRuntime,
    agente: AgenteRuntime,
    tarefa: string,
    remetenteNome: string,
    remetenteId?: string
  ) => Promise<{ texto: string; motor: string }>;
}

function normalizar(texto: string) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function resolverAgenteAlvo(rt: ProjetoRuntime, alvoBruto: string, remetenteId?: string): AgenteRuntime | null {
  const q = normalizar(alvoBruto);
  if (!q) return null;
  const candidatos = Object.values(rt.A || {}).filter(a => a.id !== remetenteId && a.papel !== 'lider');
  if (!candidatos.length) return null;

  // 1. ID exato ou sufixo de ID (ex.: "kimi_ui" ou "ui" / "dev1")
  const porId = candidatos.find(a => normalizar(a.id) === q || normalizar(a.id).endsWith('_' + q));
  if (porId) return porId;

  // 2. Nome exato normalizado
  const porNomeExato = candidatos.find(a => normalizar(a.nome) === q);
  if (porNomeExato) return porNomeExato;

  // 3. Substring inequívoca em nome, especialização ou sala
  const palavras = q.split(/\s+/).filter(Boolean);
  const pontuados = candidatos.map(a => {
    const salaNome = rt.SALAS?.[a.sala]?.nome || a.sala || '';
    const nomeN = normalizar(a.nome);
    const espN = normalizar(a.especializacao || '');
    const salaN = normalizar(`${a.sala} ${salaNome}`);
    let pontos = 0;
    if (nomeN.includes(q)) pontos += 8;
    if (espN.includes(q)) pontos += 5;
    if (salaN === q) pontos += 6;
    for (const p of palavras) {
      if (p.length < 2) continue;
      if (nomeN.split(/[^a-z0-9]+/).includes(p)) pontos += 5;
      else if (nomeN.includes(p)) pontos += 3;
      if (espN.includes(p)) pontos += 2;
      if (salaN.includes(p)) pontos += 1;
    }
    return { agente: a, pontos };
  }).filter(item => item.pontos > 0).sort((a, b) => b.pontos - a.pontos);

  return pontuados[0]?.agente || null;
}

const SCRIPT_CLIENTE_JS = `#!/usr/bin/env node
const [,, acao, ...resto] = process.argv;
const urlBase = process.env.EQUIPE_AYLLU_URL;
const token = process.env.EQUIPE_AYLLU_TOKEN;
const projetoId = process.env.EQUIPE_AYLLU_PROJECT_ID;
const remetenteId = process.env.EQUIPE_AYLLU_AGENT_ID || '';

function uso() {
  console.error('Uso:\\n  ayllu-equipe listar\\n  ayllu-equipe delegar <id-ou-nome-do-agente> "<tarefa>"');
  process.exit(2);
}

if (!urlBase || !token || !projetoId) {
  console.error('Erro: ambiente do Ayllu indisponível neste terminal.');
  process.exit(1);
}

async function main() {
  const headers = { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' };
  if (acao === 'listar' || acao === 'status') {
    const res = await fetch(urlBase + '/equipe?projetoId=' + encodeURIComponent(projetoId) + '&remetenteId=' + encodeURIComponent(remetenteId), { headers });
    const dados = await res.json();
    if (!res.ok || !dados.ok) throw new Error(dados.erro || 'Falha ao consultar equipe.');
    for (const a of dados.agentes) {
      console.log(a.id + ' | ' + a.nome + ' | ' + a.papel + ' (' + a.sala + ') | CLI: ' + a.motor + ' | ' + a.estado);
    }
    return;
  }
  if (acao === 'delegar' || acao === 'pedir') {
    const alvo = (resto[0] || '').trim();
    const tarefa = resto.slice(1).join(' ').trim();
    if (!alvo || !tarefa) uso();
    const res = await fetch(urlBase + '/delegar', {
      method: 'POST',
      headers,
      body: JSON.stringify({ projetoId, remetenteId, alvo, tarefa })
    });
    const dados = await res.json();
    if (!res.ok || !dados.ok) throw new Error(dados.erro || 'Falha na delegação.');
    console.log('[' + dados.agente + ' · ' + dados.motor + ' · ' + dados.sala + ']');
    console.log(dados.resposta || '(Tarefa concluída sem texto adicional)');
    return;
  }
  uso();
}

main().catch(err => {
  console.error('Erro ayllu-equipe:', err.message || err);
  process.exit(1);
});
`;

function prepararBinariosDespacho(baseDir: string) {
  try {
    if (!baseDir || (fs.existsSync(baseDir) && !fs.statSync(baseDir).isDirectory())) return '';
    const binDir = path.join(baseDir, 'terminais', 'bin');
    fs.mkdirSync(binDir, { recursive: true, mode: 0o700 });
    const clienteJs = path.join(binDir, 'ayllu-equipe-client.mjs');
    fs.writeFileSync(clienteJs, SCRIPT_CLIENTE_JS, { encoding: 'utf8', mode: 0o600 });

    if (process.platform === 'win32') {
      const cmdPath = path.join(binDir, 'ayllu-equipe.cmd');
      const conteudoCmd = `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${process.execPath}" "${clienteJs}" %*\r\n`;
      fs.writeFileSync(cmdPath, conteudoCmd, { encoding: 'utf8' });
    } else {
      const shPath = path.join(binDir, 'ayllu-equipe');
      const execEscapado = process.execPath.replace(/'/g, "'\\''");
      const jsEscapado = clienteJs.replace(/'/g, "'\\''");
      const conteudoSh = `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec '${execEscapado}' '${jsEscapado}' "$@"\n`;
      fs.writeFileSync(shPath, conteudoSh, { encoding: 'utf8', mode: 0o700 });
      try { fs.chmodSync(shPath, 0o700); } catch {}
    }
    return binDir;
  } catch {
    return '';
  }
}

export function criarDespachoEquipe({ PROJETOS, CONTAS, dataDir, delegarParaAgente }: DependenciasDespacho) {
  const token = randomBytes(32).toString('hex');
  const tokenBuf = Buffer.from(token, 'utf8');
  const binDir = prepararBinariosDespacho(dataDir);
  let porta = 0;

  function autorizado(authHeader?: string) {
    if (!authHeader?.startsWith('Bearer ')) return false;
    const recebido = Buffer.from(authHeader.slice(7), 'utf8');
    return recebido.length === tokenBuf.length && timingSafeEqual(recebido, tokenBuf);
  }

  function responder(res: http.ServerResponse, status: number, corpo: unknown) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(corpo));
  }

  const servidor = http.createServer(async (req, res) => {
    if (!autorizado(req.headers.authorization)) {
      return responder(res, 401, { ok: false, erro: 'Não autorizado.' });
    }
    const urlObj = new URL(req.url || '/', 'http://127.0.0.1');

    if (req.method === 'GET' && urlObj.pathname === '/equipe') {
      const projetoId = urlObj.searchParams.get('projetoId') || '';
      const remetenteId = urlObj.searchParams.get('remetenteId') || '';
      const rt = PROJETOS.get(projetoId);
      if (!rt) return responder(res, 404, { ok: false, erro: 'Projeto não encontrado.' });
      const agentes = Object.values(rt.A || {})
        .filter(a => a.id !== remetenteId && a.papel !== 'lider')
        .map(a => ({
          id: a.id,
          nome: a.nome,
          papel: a.especializacao || a.papel,
          sala: rt.SALAS?.[a.sala]?.nome || a.sala,
          motor: CONTAS[a.conta]?.nome || CONTAS[a.conta]?.cliId || 'Padrão do projeto',
          estado: a.estado
        }));
      return responder(res, 200, { ok: true, agentes });
    }

    if (req.method === 'POST' && urlObj.pathname === '/delegar') {
      try {
        const chunks: Buffer[] = [];
        let total = 0;
        for await (const chunk of req) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          total += buf.length;
          if (total > 128 * 1024) return responder(res, 413, { ok: false, erro: 'Tarefa muito extensa.' });
          chunks.push(buf);
        }
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        const projetoId = String(body.projetoId || '');
        const remetenteId = String(body.remetenteId || '');
        const alvoBruto = String(body.alvo || '').trim();
        const tarefa = String(body.tarefa || '').trim();
        const rt = PROJETOS.get(projetoId);
        if (!rt) return responder(res, 404, { ok: false, erro: 'Projeto não encontrado.' });
        if (!alvoBruto || !tarefa) return responder(res, 400, { ok: false, erro: 'Informe o agente alvo e a tarefa.' });

        const agente = resolverAgenteAlvo(rt, alvoBruto, remetenteId);
        if (!agente) {
          const opcoes = Object.values(rt.A || {})
            .filter(a => a.id !== remetenteId && a.papel !== 'lider')
            .map(a => `${a.id} (${a.nome})`)
            .join(', ');
          return responder(res, 404, { ok: false, erro: `Agente "${alvoBruto}" não encontrado. Disponíveis: ${opcoes}` });
        }

        const remetenteNome = rt.A?.[remetenteId]?.nome || 'Diretor Executivo';
        const sala = rt.SALAS?.[agente.sala]?.nome || agente.sala || 'Escritório';
        const resultado = await delegarParaAgente(rt, agente, tarefa, remetenteNome, remetenteId);
        return responder(res, 200, {
          ok: true,
          agenteId: agente.id,
          agente: agente.nome,
          sala,
          motor: resultado.motor,
          resposta: resultado.texto
        });
      } catch (err) {
        return responder(res, 500, { ok: false, erro: err instanceof Error ? err.message : String(err) });
      }
    }

    return responder(res, 404, { ok: false, erro: 'Rota inválida.' });
  });

  servidor.unref();
  try {
    servidor.listen(0, '127.0.0.1', () => {
      const addr = servidor.address();
      if (addr && typeof addr === 'object') porta = addr.port;
    });
  } catch {}

  return {
    obterInfo() {
      const addr = servidor.address();
      const p = porta || (addr && typeof addr === 'object' ? addr.port : 0);
      if (!p || !binDir) return undefined;
      return { url: `http://127.0.0.1:${p}`, token, binDir };
    },
    encerrar() {
      return new Promise<void>(resolve => {
        if (!servidor.listening) return resolve();
        servidor.close(() => resolve());
      });
    }
  };
}
