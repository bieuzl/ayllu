import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AutomacaoAgendada } from './automations.js';
import type { criarComunicacaoProjeto } from './project-comms.js';
import type { AgenteRuntime, ContaRuntime, ProjetoRuntime } from './project-runtime.js';

interface MemoriaResumo {
  id: string;
  categoria: string;
  titulo: string;
  conteudo: string;
  fixada?: boolean;
}

interface DependenciasDespacho {
  PROJETOS: ReadonlyMap<string, ProjetoRuntime>;
  CONTAS: Record<string, ContaRuntime>;
  dataDir: string;
  comunicacao?: ReturnType<typeof criarComunicacaoProjeto>;
  consultarColega?: (rt: ProjetoRuntime, de: AgenteRuntime, para: AgenteRuntime, pergunta: string, sinal: AbortSignal) => Promise<string>;
  delegarParaAgente: (
    rt: ProjetoRuntime,
    agente: AgenteRuntime,
    tarefa: string,
    remetenteNome: string,
    remetenteId?: string,
    sinalEscolha?: AbortSignal
  ) => Promise<{ texto: string; motor: string }>;
  registrarUsoTerminal?: (projetoId: string, agenteId: string, sessaoId: string, dados: unknown) => void;
  listarMemorias?: (projetoId: string, consulta?: string) => MemoriaResumo[];
  salvarMemoria?: (projetoId: string, entrada: { categoria: string; titulo: string; conteudo: string }) => MemoriaResumo;
  salvarSkillAprendida?: (dados: {
    projetoId: string;
    agenteId?: string;
    titulo: string;
    conteudo: string;
    categoria?: string;
  }) => { id: string; titulo: string; atualizada: boolean };
  listarAutomacoes?: (projetoId: string) => AutomacaoAgendada[];
  criarAutomacao?: (dados: {
    titulo: string;
    projetoId: string;
    agenteId: string;
    cron: string;
    tarefa: string;
  }) => AutomacaoAgendada;
}

function normalizar(texto: string) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\balpha\b/g, 'alfa')
    .trim();
}

export function resolverAgenteAlvo(
  rt: ProjetoRuntime,
  alvoBruto: string,
  remetenteId?: string,
  permitirLider = false
): AgenteRuntime | null {
  const q = normalizar(alvoBruto);
  if (!q) return null;
  const candidatos = Object.values(rt.A || {}).filter(a =>
    permitirLider ? true : (a.id !== remetenteId && a.papel !== 'lider')
  );
  if (!candidatos.length) return null;

  // 1. ID exato ou sufixo de ID (ex.: "kimi_ui" ou "ui" / "dev1")
  const porId = candidatos.find(a => normalizar(a.id) === q)
    || candidatos.find(a => normalizar(a.id).endsWith('_' + q));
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

  return pontuados[0] && pontuados[0].pontos !== pontuados[1]?.pontos ? pontuados[0].agente : null;
}

const SCRIPT_CLIENTE_JS = `#!/usr/bin/env node
const [,, acao, ...resto] = process.argv;
const urlBase = process.env.EQUIPE_AYLLU_URL;
const token = process.env.EQUIPE_AYLLU_TOKEN;
const tokenComunicacao = process.env.EQUIPE_AYLLU_COM_TOKEN;
const projetoId = process.env.EQUIPE_AYLLU_PROJECT_ID;
const remetenteId = process.env.EQUIPE_AYLLU_AGENT_ID || '';

function uso() {
  console.error([
    'Uso:',
    '  ayllu-equipe listar',
    '  ayllu-equipe delegar <agente> "<tarefa>"',
    '  ayllu-equipe colegas',
    '  ayllu-equipe caixa',
    '  ayllu-equipe mensagem <agente> "<recado>"',
    '  ayllu-equipe consultar <agente> "<pergunta com contexto>"',
    '  ayllu-equipe responder <id-da-mensagem> "<resposta>"',
    '  ayllu-equipe aprender "<titulo>" "<conteudo>" [rules|architecture|bugs|context]',
    '  ayllu-equipe skill "<titulo>" "<conteudo>" [categoria]',
    '  ayllu-equipe memoria [termo]',
    '  ayllu-equipe agendar "<cron>" "<agente>" "<tarefa>" [titulo]',
    '  ayllu-equipe agendamentos'
  ].join('\\n'));
  process.exit(2);
}

if (!urlBase || (!token && !tokenComunicacao) || !projetoId) {
  console.error('Erro: ambiente do Ayllu indisponível neste terminal.');
  process.exit(1);
}

async function main() {
  const headers = { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' };
  if (['colegas', 'caixa', 'mensagem', 'consultar', 'responder'].includes(acao)) {
    const alvo = (resto[0] || '').trim();
    const texto = resto.slice(1).join(' ').trim();
    if (!['caixa', 'colegas'].includes(acao) && (!alvo || !texto)) uso();
    const res = await fetch(urlBase + '/comunicacao', {
      method: 'POST',
      headers: { ...headers, 'Authorization': 'Bearer ' + tokenComunicacao },
      signal: AbortSignal.timeout(40000),
      body: JSON.stringify({ projetoId, remetenteId, acao, alvo, texto })
    });
    const dados = await res.json();
    if (!res.ok || !dados.ok) throw new Error(dados.erro || 'Falha na comunicação.');
    if (acao === 'colegas') {
      for (const a of dados.agentes) console.log(a.id + ' | ' + a.nome + ' | ' + a.especialidade);
    } else if (acao === 'caixa') {
      if (!dados.mensagens.length) console.log('Nenhuma mensagem nesta caixa.');
      else console.log(JSON.stringify(dados.mensagens, null, 2));
    } else if (acao === 'consultar') {
      console.log(JSON.stringify(dados.mensagem, null, 2));
    } else {
      console.log('Mensagem enviada (' + dados.mensagem.id + ').');
    }
    return;
  }
  if (acao === 'telemetria') {
    const sessaoId = process.env.AYLLU_TERMINAL_SESSION_ID;
    if (!sessaoId) return;
    let entrada = '';
    for await (const parte of process.stdin) {
      entrada += parte;
      if (entrada.length > 128 * 1024) return;
    }
    const { conversation_id, model, agent_state, context_window } = JSON.parse(entrada);
    await fetch(urlBase + '/uso-terminal', {
      method: 'POST', headers, signal: AbortSignal.timeout(2000),
      body: JSON.stringify({ projetoId, remetenteId, sessaoId, dados: {
        conversa: conversation_id, modelo: model?.id, estado: agent_state,
        entrada: context_window?.total_input_tokens, saida: context_window?.total_output_tokens
      } })
    });
    return;
  }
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
  if (acao === 'aprender') {
    const [titulo, conteudo, categoria] = resto;
    if (!titulo || !conteudo) uso();
    const res = await fetch(urlBase + '/aprender', {
      method: 'POST',
      headers,
      body: JSON.stringify({ projetoId, titulo, conteudo, categoria: categoria || 'context' })
    });
    const dados = await res.json();
    if (!res.ok || !dados.ok) throw new Error(dados.erro || 'Falha ao salvar memória.');
    console.log('Memória salva [' + dados.memoria.categoria + ']: ' + dados.memoria.titulo);
    return;
  }
  if (acao === 'skill') {
    const [titulo, conteudo, categoria] = resto;
    if (!titulo || !conteudo) uso();
    const res = await fetch(urlBase + '/skill', {
      method: 'POST',
      headers,
      body: JSON.stringify({ projetoId, agenteId: remetenteId, titulo, conteudo, categoria: categoria || 'Aprendida' })
    });
    const dados = await res.json();
    if (!res.ok || !dados.ok) throw new Error(dados.erro || 'Falha ao salvar skill.');
    console.log((dados.skill.atualizada ? 'Skill refinada: ' : 'Skill criada: ') + dados.skill.titulo + ' (' + dados.skill.id + ')');
    return;
  }
  if (acao === 'memoria') {
    const q = resto.join(' ').trim();
    const res = await fetch(urlBase + '/memoria?projetoId=' + encodeURIComponent(projetoId) + '&q=' + encodeURIComponent(q), { headers });
    const dados = await res.json();
    if (!res.ok || !dados.ok) throw new Error(dados.erro || 'Falha ao consultar memórias.');
    if (!dados.memorias.length) { console.log('Nenhuma memória registrada neste projeto.'); return; }
    for (const m of dados.memorias) {
      console.log('[' + m.categoria + '] ' + m.titulo + ': ' + m.conteudo.replace(/\\s+/g, ' ').slice(0, 180));
    }
    return;
  }
  if (acao === 'agendar') {
    const [cron, alvo, tarefa, titulo] = resto;
    if (!cron || !alvo || !tarefa) uso();
    const res = await fetch(urlBase + '/agendar', {
      method: 'POST',
      headers,
      body: JSON.stringify({ projetoId, remetenteId, cron, alvo, tarefa, titulo })
    });
    const dados = await res.json();
    if (!res.ok || !dados.ok) throw new Error(dados.erro || 'Falha ao criar agendamento.');
    console.log('Automação agendada [' + dados.automacao.cron + '] para ' + dados.agente + ': ' + dados.automacao.titulo);
    return;
  }
  if (acao === 'agendamentos') {
    const res = await fetch(urlBase + '/agendamentos?projetoId=' + encodeURIComponent(projetoId), { headers });
    const dados = await res.json();
    if (!res.ok || !dados.ok) throw new Error(dados.erro || 'Falha ao listar agendamentos.');
    if (!dados.automacoes.length) { console.log('Nenhuma automação agendada neste projeto.'); return; }
    for (const a of dados.automacoes) {
      console.log(a.id + ' | [' + a.cron + '] ' + (a.ativa ? 'ativa' : 'pausada') + ' | ' + a.titulo);
    }
    return;
  }
  uso();
}

main().catch(err => {
  if (acao === 'telemetria') return;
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

async function lerCorpoJson(req: http.IncomingMessage) {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 128 * 1024) throw new Error('Payload muito extenso.');
    chunks.push(buf);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

export function criarDespachoEquipe({
  PROJETOS,
  CONTAS,
  dataDir,
  comunicacao,
  consultarColega,
  delegarParaAgente,
  registrarUsoTerminal,
  listarMemorias,
  salvarMemoria,
  salvarSkillAprendida,
  listarAutomacoes,
  criarAutomacao
}: DependenciasDespacho) {
  const token = randomBytes(32).toString('hex');
  const tokenBuf = Buffer.from(token, 'utf8');
  const chaveComunicacao = randomBytes(32);
  const binDir = prepararBinariosDespacho(dataDir);
  let porta = 0;

  function autorizado(authHeader: string | undefined, esperado = tokenBuf) {
    if (!authHeader?.startsWith('Bearer ')) return false;
    const recebido = Buffer.from(authHeader.slice(7), 'utf8');
    return recebido.length === esperado.length && timingSafeEqual(recebido, esperado);
  }

  function credencialComunicacao(projetoId: string, agenteId: string) {
    return createHmac('sha256', chaveComunicacao).update(JSON.stringify([projetoId, agenteId])).digest('hex');
  }

  function responder(res: http.ServerResponse, status: number, corpo: unknown) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(corpo));
  }

  const servidor = http.createServer(async (req, res) => {
    let urlObj: URL;
    try {
      urlObj = new URL(req.url || '/', 'http://127.0.0.1');
    } catch {
      return responder(res, 400, { ok: false, erro: 'Rota inválida.' });
    }
    if (req.method === 'POST' && urlObj.pathname === '/comunicacao' && comunicacao) {
      try {
        const { projetoId, remetenteId, acao, alvo, texto } = await lerCorpoJson(req);
        if (typeof projetoId !== 'string' || typeof remetenteId !== 'string' ||
            !autorizado(req.headers.authorization, Buffer.from(credencialComunicacao(projetoId, remetenteId)))) {
          return responder(res, 401, { ok: false, erro: 'Não autorizado.' });
        }
        const rt = PROJETOS.get(projetoId);
        const de = rt && Object.values(rt.A).find(a => a.id === remetenteId);
        if (!rt || !de) return responder(res, 404, { ok: false, erro: 'Agente ou projeto indisponível.' });
        if (acao === 'colegas') {
          const agentes = Object.values(rt.A).filter(a => a.id !== de.id)
            .map(a => ({ id: a.id, nome: a.nome, especialidade: a.especializacao || a.papel }));
          return responder(res, 200, { ok: true, agentes });
        }
        if (acao === 'caixa') {
          return responder(res, 200, { ok: true, mensagens: comunicacao.caixa(projetoId, de.id) });
        }
        if (!['mensagem', 'responder', 'consultar'].includes(acao) || typeof alvo !== 'string' ||
            typeof texto !== 'string' || !texto.trim() || texto.length > 4000) {
          return responder(res, 400, { ok: false, erro: 'Informe o destinatário e um texto de até 4.000 caracteres.' });
        }
        if (acao === 'responder') {
          const mensagem = comunicacao.responder(rt, de, alvo, texto);
          return responder(res, 200, { ok: true, mensagem });
        }
        const para = resolverAgenteAlvo(rt, alvo, de.id, true);
        if (!para || para.id === de.id) {
          return responder(res, 404, { ok: false, erro: 'Colega não encontrado. Use ayllu-equipe colegas para conferir os IDs.' });
        }
        if (acao === 'mensagem') {
          return responder(res, 200, { ok: true, mensagem: comunicacao.enviar(rt, de, para, texto) });
        }
        if (!consultarColega) return responder(res, 503, { ok: false, erro: 'Consultas indisponíveis.' });
        const { mensagem, pergunta } = await comunicacao.consultar(rt, de, para, texto,
          (pergunta, sinal) => consultarColega(rt, de, para, pergunta, sinal));
        if (!mensagem) return responder(res, 409, { ok: false, erro: 'O colega não pôde responder agora. A pergunta ficou na caixa dele (' + pergunta.id + ').' });
        return responder(res, 200, { ok: true, mensagem });
      } catch (err) {
        return responder(res, 400, { ok: false, erro: err instanceof Error ? err.message : String(err) });
      }
    }
    if (!autorizado(req.headers.authorization)) {
      return responder(res, 401, { ok: false, erro: 'Não autorizado.' });
    }

    if (req.method === 'POST' && urlObj.pathname === '/uso-terminal') {
      try {
        const { projetoId, remetenteId, sessaoId, dados } = await lerCorpoJson(req);
        if (typeof projetoId === 'string' && typeof remetenteId === 'string' && typeof sessaoId === 'string') {
          registrarUsoTerminal?.(projetoId, remetenteId, sessaoId, dados);
        }
        return responder(res, 200, { ok: true });
      } catch {
        return responder(res, 400, { ok: false });
      }
    }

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
          motor: CONTAS[a.conta]?.nome || CONTAS[a.conta]?.cliId || 'Escolha automática se houver uma única IA',
          estado: a.estado
        }));
      return responder(res, 200, { ok: true, agentes });
    }

    if (req.method === 'GET' && urlObj.pathname === '/memoria') {
      const projetoId = urlObj.searchParams.get('projetoId') || '';
      const q = urlObj.searchParams.get('q') || '';
      if (!PROJETOS.has(projetoId)) return responder(res, 404, { ok: false, erro: 'Projeto não encontrado.' });
      const memorias = listarMemorias ? listarMemorias(projetoId, q) : [];
      return responder(res, 200, { ok: true, memorias });
    }

    if (req.method === 'GET' && urlObj.pathname === '/agendamentos') {
      const projetoId = urlObj.searchParams.get('projetoId') || '';
      if (!PROJETOS.has(projetoId)) return responder(res, 404, { ok: false, erro: 'Projeto não encontrado.' });
      const automacoes = listarAutomacoes ? listarAutomacoes(projetoId) : [];
      return responder(res, 200, { ok: true, automacoes });
    }

    if (req.method === 'POST' && urlObj.pathname === '/aprender') {
      try {
        if (!salvarMemoria) return responder(res, 501, { ok: false, erro: 'Serviço de memória indisponível.' });
        const body = await lerCorpoJson(req);
        const projetoId = String(body.projetoId || '');
        if (!PROJETOS.has(projetoId)) return responder(res, 404, { ok: false, erro: 'Projeto não encontrado.' });
        const categoria = ['architecture', 'rules', 'bugs', 'context'].includes(String(body.categoria))
          ? String(body.categoria) : 'context';
        const memoria = salvarMemoria(projetoId, {
          categoria,
          titulo: String(body.titulo || '').trim(),
          conteudo: String(body.conteudo || '').trim()
        });
        return responder(res, 200, { ok: true, memoria });
      } catch (err) {
        return responder(res, 400, { ok: false, erro: err instanceof Error ? err.message : String(err) });
      }
    }

    if (req.method === 'POST' && urlObj.pathname === '/skill') {
      try {
        if (!salvarSkillAprendida) return responder(res, 501, { ok: false, erro: 'Biblioteca de skills indisponível.' });
        const body = await lerCorpoJson(req);
        const projetoId = String(body.projetoId || '');
        if (!PROJETOS.has(projetoId)) return responder(res, 404, { ok: false, erro: 'Projeto não encontrado.' });
        const skill = salvarSkillAprendida({
          projetoId,
          agenteId: String(body.agenteId || ''),
          titulo: String(body.titulo || '').trim(),
          conteudo: String(body.conteudo || '').trim(),
          categoria: String(body.categoria || 'Aprendida').trim()
        });
        return responder(res, 200, { ok: true, skill });
      } catch (err) {
        return responder(res, 400, { ok: false, erro: err instanceof Error ? err.message : String(err) });
      }
    }

    if (req.method === 'POST' && urlObj.pathname === '/agendar') {
      try {
        if (!criarAutomacao) return responder(res, 501, { ok: false, erro: 'Serviço de automações indisponível.' });
        const body = await lerCorpoJson(req);
        const projetoId = String(body.projetoId || '');
        const remetenteId = String(body.remetenteId || '');
        const rt = PROJETOS.get(projetoId);
        if (!rt) return responder(res, 404, { ok: false, erro: 'Projeto não encontrado.' });
        const agente = resolverAgenteAlvo(rt, String(body.alvo || ''), remetenteId, true);
        if (!agente) return responder(res, 404, { ok: false, erro: `Agente "${body.alvo}" não encontrado.` });
        const tarefa = String(body.tarefa || '').trim();
        const titulo = String(body.titulo || tarefa.slice(0, 60)).trim();
        const automacao = criarAutomacao({
          titulo,
          projetoId,
          agenteId: agente.id,
          cron: String(body.cron || '').trim(),
          tarefa
        });
        return responder(res, 200, { ok: true, automacao, agente: agente.nome });
      } catch (err) {
        return responder(res, 400, { ok: false, erro: err instanceof Error ? err.message : String(err) });
      }
    }

    if (req.method === 'POST' && urlObj.pathname === '/delegar') {
      try {
        const body = await lerCorpoJson(req);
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

        const remetente = remetenteId ? rt.A?.[remetenteId] : Object.values(rt.A).find(a => a.papel === 'lider');
        const remetenteNome = remetente?.nome || 'Diretor Executivo';
        const sala = rt.SALAS?.[agente.sala]?.nome || agente.sala || 'Escritório';
        const escolha = new AbortController();
        res.once('close', () => { if (!res.writableEnded) escolha.abort(); });
        const resultado = await delegarParaAgente(rt, agente, tarefa, remetenteNome, remetente?.id || remetenteId, escolha.signal);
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
      servidor.unref();
      const addr = servidor.address();
      if (addr && typeof addr === 'object') porta = addr.port;
    });
  } catch {}

  return {
    obterInfo() {
      const addr = servidor.address();
      const p = porta || (addr && typeof addr === 'object' ? addr.port : 0);
      if (!p || !binDir) return undefined;
      return { url: `http://127.0.0.1:${p}`, token, binDir, credencialComunicacao };
    },
    encerrar() {
      return new Promise<void>(resolve => {
        if (!servidor.listening) return resolve();
        servidor.close(() => resolve());
      });
    }
  };
}
