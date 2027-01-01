import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { on, once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import WebSocket from 'ws';
import { gerarEquipePorPorte } from '../build-ts/src/config/project-presets.js';
import { criarConfigLimpa } from '../build-ts/src/config/settings.js';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import {
  HEADER_TOKEN_AYLLU, WS_SUBPROTOCOL_APP, WS_SUBPROTOCOL_TOKEN_PREFIX, gerarTokenSessao
} from '../build-ts/src/security/auth.js';
import { criarFiltroSaidaMemoria, separarAprendizadosDaEntrega } from '../build-ts/src/services/project-memory-capture.js';
import { criarServicoMemoriaProjeto, ErroMemoriaProjeto } from '../build-ts/src/services/project-memory.js';

const projetoId = 'projeto-memoria';
const regra = { categoria: 'rules', titulo: 'Validação do projeto', conteudo: 'Rode node --test antes da entrega.' };
const marcadores = ['<<<AYLLU_MEMORY>>>', '<<<END_AYLLU_MEMORY>>>'];

function abrirMemoria(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-memoria-'));
  const banco = abrirBancoAyllu({ dataDir });
  t.after(() => {
    banco.fechar();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  return { ...banco, dataDir, memoria: criarServicoMemoriaProjeto({ db: banco.db, dataDir }) };
}

function respostaComMemoria(texto, ...notas) {
  return [texto, marcadores[0], JSON.stringify(notas), marcadores[1]].join('\n');
}

test('grava Markdown, sincroniza edição externa no FTS5 e recupera o índice após reabrir', t => {
  const { dataDir, memoria, fechar } = abrirMemoria(t);
  const { pasta, entradas } = memoria.listar(projetoId);
  assert.deepEqual(entradas, []);
  assert.deepEqual(fs.readdirSync(pasta).sort(), ['architecture.md', 'bugs.md', 'context.md', 'rules.md']);
  const arquivo = path.join(pasta, 'rules.md');
  const original = memoria.salvar(projetoId, regra);
  assert.match(fs.readFileSync(arquivo, 'utf8'), /## Validação do projeto\n\nRode node --test/);
  assert.equal(memoria.listar(projetoId, 'validacao').entradas[0].id, original.id);
  assert.deepEqual(memoria.listar('outro-projeto', 'validacao').entradas, []);

  fs.writeFileSync(arquivo, fs.readFileSync(arquivo, 'utf8').replace('node --test', 'Vitest') + '\n## Verificação externa\n\nUse o relógio monotônico.\n');
  assert.equal(memoria.listar(projetoId, 'vitest').entradas[0].id, original.id);
  assert.deepEqual(memoria.listar(projetoId, 'node').entradas, []);
  const externo = memoria.listar(projetoId, 'monoton').entradas[0];
  assert.equal(externo.titulo, 'Verificação externa');

  fechar();
  const reaberto = abrirBancoAyllu({ dataDir });
  try {
    const segundaInstancia = criarServicoMemoriaProjeto({ db: reaberto.db, dataDir });
    assert.equal(segundaInstancia.listar(projetoId, 'monoton').entradas[0].id, externo.id);
    segundaInstancia.apagar(projetoId, externo.id);
    assert.deepEqual(segundaInstancia.listar(projetoId, 'monoton').entradas, []);
    assert.doesNotMatch(fs.readFileSync(arquivo, 'utf8'), /relógio monotônico/);
  } finally {
    reaberto.fechar();
  }
});

test('consolida aprendizados repetidos, protege notas fixadas e respeita o teto de injeção', t => {
  const { memoria } = abrirMemoria(t);
  const nota = memoria.salvar(projetoId, regra);
  const conteudo = 'Rode a verificação de tipos e os testes.';
  const consolidada = memoria.consolidarAprendizados(projetoId, [
    { ...regra, titulo: 'VALIDACAO DO PROJETO', conteudo: 'Execute a verificação de tipos.' },
    { ...regra, conteudo }
  ]);
  assert.equal(consolidada.length, 1);
  assert.equal(consolidada[0].id, nota.id);
  assert.equal(consolidada[0].titulo, nota.titulo);
  assert.equal(consolidada[0].conteudo, conteudo);
  assert.equal(memoria.listar(projetoId).entradas.length, 1);
  assert.deepEqual(memoria.consolidarAprendizados(projetoId, [{ ...regra, conteudo }]), []);
  memoria.fixar(projetoId, nota.id, true);
  assert.deepEqual(memoria.consolidarAprendizados(projetoId, [{ ...regra, conteudo: 'Substituição sugerida pelo agente.' }]), []);
  const fixada = memoria.listar(projetoId).entradas[0];
  assert.equal(fixada.conteudo, conteudo);
  assert.equal(fixada.fixada, true);
  const editada = memoria.salvar(projetoId, { ...regra, id: nota.id, conteudo: 'Confirme também os testes de integração.' });
  assert.equal(editada.conteudo, 'Confirme também os testes de integração.');
  assert.equal(editada.fixada, true);

  const relevante = memoria.salvar(projetoId, { categoria: 'bugs', titulo: 'Conexão resiliente', conteudo: 'Idempotência '.repeat(100) });
  memoria.salvar(projetoId, { categoria: 'context', titulo: 'Nome do projeto', conteudo: 'Oficina Atlas' });
  memoria.configurar(projetoId, { maxCaracteres: 220, capturaAutomatica: false });
  const contexto = memoria.selecionarContexto(projetoId, 'idempotencia');
  assert.ok(contexto.texto.length <= 220);
  assert.deepEqual(contexto.memorias.map(entrada => entrada.id), [nota.id, relevante.id]);
  for (const entrada of contexto.memorias) {
    assert.ok(contexto.texto.includes(entrada.trecho));
    assert.equal(entrada.caracteres, entrada.trecho.length);
  }
  assert.doesNotMatch(contexto.texto, /Oficina Atlas/);
  assert.deepEqual(memoria.consolidarAprendizados(projetoId, [{ ...regra, conteudo: 'Não deve substituir a entrada.' }]), []);
  memoria.configurar(projetoId, { injecaoAutomatica: false });
  assert.deepEqual(memoria.selecionarContexto(projetoId, 'idempotencia'), { texto: '', memorias: [] });
});

test('reverte Markdown e FTS quando o SQLite rejeita uma edição', t => {
  const { memoria, db } = abrirMemoria(t);
  const salvo = memoria.salvar(projetoId, regra);
  const arquivo = path.join(memoria.obterPasta(projetoId), 'rules.md');
  const anterior = fs.readFileSync(arquivo, 'utf8');
  db.exec(`CREATE TRIGGER rejeitar_edicao BEFORE INSERT ON project_memory_entries
    WHEN NEW.content = 'edição rejeitada' BEGIN SELECT RAISE(ABORT, 'teste de rollback'); END;`);
  assert.throws(() => memoria.salvar(projetoId, { ...regra, id: salvo.id, conteudo: 'edição rejeitada' }), /teste de rollback/);
  assert.equal(fs.readFileSync(arquivo, 'utf8'), anterior);
  assert.equal(memoria.listar(projetoId, 'validacao').entradas[0].id, salvo.id);
  assert.deepEqual(memoria.listar(projetoId, 'rejeitada').entradas, []);
  assert.deepEqual(fs.readdirSync(path.dirname(arquivo)).sort(), ['architecture.md', 'bugs.md', 'context.md', 'rules.md']);
});

test('dois processos consolidam a mesma memória sem duplicar nem perder outras entradas', async t => {
  const { dataDir, memoria, db } = abrirMemoria(t);
  memoria.obterPasta(projetoId);
  const bancoUrl = new URL('../build-ts/src/db/database.js', import.meta.url).href;
  const memoriaUrl = new URL('../build-ts/src/services/project-memory.js', import.meta.url).href;
  const programa = `
    import { abrirBancoAyllu } from ${JSON.stringify(bancoUrl)};
    import { criarServicoMemoriaProjeto } from ${JSON.stringify(memoriaUrl)};
    const [dataDir, projetoId, participante] = process.argv.slice(1);
    const banco = abrirBancoAyllu({ dataDir });
    try {
      const memoria = criarServicoMemoriaProjeto({ db: banco.db, dataDir });
      for (let volta = 0; volta < 5; volta++) {
        memoria.consolidarAprendizados(projetoId, [
          { categoria: 'bugs', titulo: 'Retentativa idempotente', conteudo: \`Ajuste do participante \${participante}: \${volta}\` },
          { categoria: 'bugs', titulo: \`Registro \${participante}\`, conteudo: \`Resultado \${participante}: \${volta}\` }
        ]);
      }
    } finally {
      banco.fechar();
    }
  `;
  const executar = promisify(execFile);
  await Promise.all(['alfa', 'beta'].map(participante =>
    executar(process.execPath, ['--input-type=module', '-e', programa, dataDir, projetoId, participante], { timeout: 12000 })));
  const titulos = memoria.listar(projetoId).entradas.map(entrada => entrada.titulo).sort();
  assert.deepEqual(titulos, ['Registro alfa', 'Registro beta', 'Retentativa idempotente']);
  assert.equal(memoria.listar(projetoId, 'retentativa').entradas.length, 1);
  db.exec("INSERT INTO project_memory_fts(project_memory_fts, rank) VALUES('integrity-check', 1)");
});

test('rejeita IDs inseguros e garante que memórias não sigam links externos', t => {
  const { dataDir, memoria } = abrirMemoria(t);
  for (const id of ['../externo', '..\\externo', path.resolve(dataDir), 'invalido\0id']) {
    assert.throws(() => memoria.obterPasta(id), ErroMemoriaProjeto);
  }
  const pasta = memoria.obterPasta(projetoId);
  const externo = path.join(dataDir, 'fora-da-memoria.md');
  fs.writeFileSync(externo, 'conteúdo externo');
  const caminho = path.join(pasta, 'rules.md');
  fs.unlinkSync(caminho);
  fs.linkSync(externo, caminho);
  assert.throws(() => memoria.salvar(projetoId, regra), ErroMemoriaProjeto);
  assert.equal(fs.readFileSync(externo, 'utf8'), 'conteúdo externo');
  fs.unlinkSync(caminho);
  if (process.platform !== 'win32') {
    fs.symlinkSync(externo, caminho);
    assert.throws(() => memoria.listar(projetoId), ErroMemoriaProjeto);
    assert.equal(fs.readFileSync(externo, 'utf8'), 'conteúdo externo');
  }
});

test('separa o bloco estruturado e preserva a resposta visível mesmo com marcadores divididos', () => {
  const resposta = `A documentação também menciona ${marcadores[0]} como texto literal.\nEntrega concluída.`;
  for (const quebra of ['\n', '\r\n']) {
    const completa = respostaComMemoria(resposta, regra).replaceAll('\n', quebra);
    const visivelEsperado = resposta.replaceAll('\n', quebra);
    assert.deepEqual(separarAprendizadosDaEntrega(completa), { texto: visivelEsperado, aprendizados: [regra], invalida: false });
    const filtro = criarFiltroSaidaMemoria();
    let visivel = '';
    for (const letra of completa) visivel += filtro.receber(letra);
    visivel += filtro.finalizar();
    assert.equal(visivel.trimEnd(), visivelEsperado);
    assert.equal(separarAprendizadosDaEntrega(`${completa}${quebra}texto extra`).invalida, true);
  }
  assert.deepEqual(separarAprendizadosDaEntrega(respostaComMemoria('Entrega', { ...regra, categoria: 'inválida' })).aprendizados, []);
});

async function iniciarHttp(servidor) {
  servidor.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  return servidor.address().port;
}

async function fecharHttp(servidor) {
  if (servidor.listening) await new Promise(resolve => servidor.close(resolve));
}

test('WebSocket e API autenticados persistem CRUD, preferências e injeção por tarefa sem capturar chat', { timeout: 25000 }, async t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-memoria-ws-'));
  const dataDir = path.join(base, 'dados');
  const pastaProjeto = path.join(base, 'projeto');
  fs.mkdirSync(pastaProjeto);
  const env = { AYLLU_DATA_DIR: dataDir, AYLLU_ELECTRON_IMPORT: '1', AYLLU_VAULT_KEY: randomBytes(32).toString('hex'), AYLLU_HOST: '127.0.0.1' };
  const ambienteAnterior = Object.fromEntries(Object.keys(env).map(chave => [chave, process.env[chave]]));
  Object.assign(process.env, env);
  let servidorAyllu;
  let ws;
  const pedidosEnviados = [];
  const aprendido = { categoria: 'architecture', titulo: 'Contrato confirmado', conteudo: 'O processamento oficial usa fila FIFO.' };
  const fixture = http.createServer(async (req, res) => {
    const partes = [];
    for await (const chunk of req) partes.push(chunk);
    if (req.url !== '/api/generate' || req.method !== 'POST') return res.writeHead(404).end();
    const { prompt } = JSON.parse(Buffer.concat(partes).toString('utf8'));
    pedidosEnviados.push(prompt);
    if (prompt.includes('Falhe propositalmente')) return res.writeHead(500).end();
    const chat = { ...aprendido, titulo: 'Marcador vindo do chat' };
    const nota = prompt.includes('Converse sobre o contrato') ? chat : aprendido;
    const response = prompt.includes('\n\nPedido: Verifique o contrato')
      ? 'Verifique o contrato'
      : respostaComMemoria('Contrato verificado.', nota);
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ response, eval_count: 12 }));
  });
  t.after(async () => {
    ws?.terminate();
    await servidorAyllu?.encerrarServidorAyllu();
    await fecharHttp(fixture);
    for (const [chave, valor] of Object.entries(ambienteAnterior)) {
      if (valor === undefined) delete process.env[chave];
      else process.env[chave] = valor;
    }
    fs.rmSync(base, { recursive: true, force: true });
  });
  const portaFixture = await iniciarHttp(fixture);
  const cfg = criarConfigLimpa();
  cfg.orquestracao.usarQA = false;
  cfg.permitirEscritaApi = false;
  cfg.contas = [{ id: 'A', nome: 'Ollama de integração', adapter: 'ollama', url: `http://127.0.0.1:${portaFixture}`, modelo: 'contrato-de-teste' }];
  cfg.projetos = [{ id: projetoId, lote: 0, nome: 'Teste de memória', pasta: pastaProjeto, porte: 'estudio', agentes: gerarEquipePorPorte('estudio', projetoId, 'A', 'A') }];
  const banco = abrirBancoAyllu({ dataDir });
  try {
    banco.salvarConfigCompleta(cfg);
  } finally {
    banco.fechar();
  }
  const reserva = http.createServer();
  const porta = await iniciarHttp(reserva);
  await fecharHttp(reserva);
  const origin = `http://127.0.0.1:${porta}`;
  const token = gerarTokenSessao();
  servidorAyllu = await import('../server.js');
  await servidorAyllu.iniciarServidorAyllu(porta, { sessionToken: token });
  ws = new WebSocket(`ws://127.0.0.1:${porta}`, [WS_SUBPROTOCOL_APP, `${WS_SUBPROTOCOL_TOKEN_PREFIX}${token}`], { origin });
  await once(ws, 'open', { signal: AbortSignal.timeout(5000) });
  const eventos = [];
  ws.on('message', raw => eventos.push(JSON.parse(String(raw))));
  async function pedir(dados, aceita) {
    const mensagens = on(ws, 'message', { signal: AbortSignal.timeout(6000) });
    try {
      ws.send(JSON.stringify(dados));
      for await (const [raw] of mensagens) {
        const msg = JSON.parse(String(raw));
        if (aceita(msg)) return msg;
      }
    } finally {
      await mensagens.return();
    }
  }
  const memoria = (acao, dados = {}) => {
    const requestId = randomUUID();
    return pedir({ t: 'memoriaProjeto', acao, projetoId, requestId, ...dados }, msg => msg.t === 'memoriaProjetoResultado' && msg.requestId === requestId);
  };
  const { pasta, ok } = await memoria('listar');
  assert.equal(ok, true);
  assert.equal((await memoria('listar', { projetoId: '../externo' })).ok, false);
  assert.equal((await memoria('salvar', { entrada: { ...regra, categoria: '../rules' } })).ok, false);
  const { entrada } = await memoria('salvar', { entrada: regra });
  assert.equal((await memoria('fixar', { id: entrada.id, fixada: true })).entrada.fixada, true);
  assert.deepEqual((await memoria('listar', { consulta: 'validac' })).entradas.map(nota => nota.id), [entrada.id]);
  assert.equal((await memoria('configurar', { config: { maxCaracteres: 700 } })).config.maxCaracteres, 700);
  assert.ok(eventos.some(msg => msg.t === 'memoriaProjetoAlterada' && msg.projetoId === projetoId));

  const comando = (modo, texto, revisarPrompt = false) => ({ t: 'comando', modo, projetoId, texto, revisarPrompt });
  const desdeChat = eventos.length;
  await pedir(comando('chat', 'Converse sobre o contrato'), msg => msg.t === 'execucaoIa' && msg.tipo === 'fim' && msg.estado === 'ok');
  assert.doesNotMatch(pedidosEnviados[0], /Rode node --test|AYLLU_MEMORY/);
  assert.ok(!eventos.slice(desdeChat).some(msg => msg.t === 'execucaoIa' && msg.tipo === 'memorias'));
  assert.deepEqual((await memoria('listar', { consulta: 'Marcador vindo' })).entradas, []);
  assert.deepEqual((await memoria('execucoes')).execucoes, []);

  await pedir(comando('auto', 'Com base em quê?'), msg => msg.t === 'execucaoIa' && msg.tipo === 'fim' && msg.estado === 'ok');
  assert.match(pedidosEnviados[1], /Converse sobre o contrato/);
  assert.match(pedidosEnviados[1], /Contrato verificado/);
  assert.match(pedidosEnviados[1], /Com base em quê\?/);
  const revisar = await pedir(comando('tarefa', 'Verifique o contrato', true), msg => msg.t === 'revisar');
  assert.doesNotMatch(pedidosEnviados.at(-1), /Converse sobre o contrato|Com base em quê/);
  assert.deepEqual((await memoria('listar', { consulta: 'Contrato confirmado' })).entradas, []);
  const desdeTarefa = eventos.length;
  await pedir({ t: 'aprovar', id: revisar.id, prompt: revisar.prompt }, msg => msg.t === 'memoriaProjetoAlterada');
  const { execucoes: [execucao] } = await memoria('execucoes');
  assert.equal(execucao.status, 'completed');
  assert.deepEqual(execucao.memorias.map(item => item.etapa), ['Refinando escopo', 'Executando no projeto']);
  const injetada = execucao.memorias.find(item => item.etapa === 'Executando no projeto');
  assert.equal(injetada.entradas[0].id, entrada.id);
  assert.ok(pedidosEnviados.some(prompt => prompt.includes(injetada.entradas[0].trecho) && prompt.includes(marcadores[0])));
  assert.ok(eventos.slice(desdeTarefa).some(msg => msg.tipo === 'memorias' && msg.runId === execucao.id && msg.execucaoId === injetada.execucaoId));
  assert.ok(eventos.slice(desdeTarefa).some(msg => msg.tipo === 'chat-resposta' && msg.msg === 'Contrato verificado.'));
  assert.match(fs.readFileSync(path.join(pasta, 'architecture.md'), 'utf8'), /fila FIFO/);

  const info = await fetch(`${origin}/api/db/info`, { headers: { [HEADER_TOKEN_AYLLU]: token } });
  assert.equal(info.status, 200);
  assert.deepEqual((await info.json()).execucoesRecentes.find(run => run.id === execucao.id).memorias, execucao.memorias);
  await pedir(comando('tarefa', 'Falhe propositalmente'), msg => msg.t === 'memoriaProjetoExecucaoAtualizada' && eventos.some(evento => evento.tipo === 'fim' && evento.estado === 'erro'));
  const { execucoes: [falhou] } = await memoria('execucoes');
  assert.equal(falhou.status, 'failed');
  assert.equal((await memoria('listar', { consulta: 'Contrato confirmado' })).entradas.length, 1);
  assert.equal((await memoria('apagar', { id: entrada.id })).ok, true);
  assert.deepEqual((await memoria('listar', { consulta: 'validacao' })).entradas, []);
});

test('Memória automática exclui credenciais mesmo em notas fixadas e mantém isolamento por projeto', t => {
  const { memoria } = abrirMemoria(t);
  const privada = { ...regra, conteudo: 'API_KEY=exemplo-ficticio-123' };
  assert.deepEqual(memoria.consolidarAprendizados(projetoId, [privada]), []);
  const manual = memoria.salvar(projetoId, privada);
  memoria.fixar(projetoId, manual.id, true);
  const outra = memoria.salvar('outro', regra);
  memoria.fixar('outro', outra.id, true);
  assert.deepEqual(memoria.selecionarContexto(projetoId, 'Validação'), { texto: '', memorias: [] });
  assert.match(memoria.selecionarContexto('outro', 'Validação').texto, /Rode node/);
  assert.equal(memoria.listar(projetoId).entradas.length, 1);
});
