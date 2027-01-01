import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { correspondeRegraRoteamento, detectarModoRegexLegado } from '../build-ts/src/config/routing.js';
import { Cancelado } from '../build-ts/src/services/ai-adapters.js';
import { backupImportBodySchema } from '../build-ts/src/security/validators.js';
import { criarServicoGit } from '../build-ts/src/services/git.js';
import { criarOrquestradorProjetos, resolverModoPedido } from '../build-ts/src/services/orchestrator.js';
import { adicionarPedido, alterarFila, consultarFila, cancelarFilaProjeto, criarFilaProjeto } from '../build-ts/src/services/project-queue.js';
import { cancelarExecucoesProjeto, criarRuntimeProjetos } from '../build-ts/src/services/project-runtime.js';
import { obterGeometriaPredio, obterLotesCidade } from '../public/world.js';

const pedido = (texto, modo = 'auto', revisarPrompt = false) => ({ texto, modo, revisarPrompt, salaAlvo: 'auto', agenteAlvo: '' });
const fila = (...itens) => ({ fila: itens, pedidoAtual: null, filaVersao: 0, rodando: false, abortAtual: null });

test('Auto direciona perguntas e explicações ao Chat e ações explícitas à Tarefa', () => {
  for (const texto of [
    'qual seu modelo ?', 'qual modelo é voce ?', 'o que você faz?', 'Olá!', 'Boa tarde! Como vai?',
    'Como corrigir o bug no arquivo X?', 'Você pode me explicar como rodar os testes?',
    'Explique o que é um PR', 'Crie um exemplo de código em JS', 'Liste as diferenças entre Git e SVN'
  ]) {
    assert.equal(resolverModoPedido({ ...pedido(texto, 'auto', true), salaAlvo: 'core' }), 'chat', texto);
  }
  for (const texto of [
    'corrija o bug no arquivo X', 'Olá! Pode editar o README?', 'Rode os testes', 'Revise o PR #42',
    'Quero que você implemente um filtro', 'Precisamos refatorar o componente', 'Please run npm test',
    'Crie um exemplo no arquivo X'
  ]) {
    assert.equal(resolverModoPedido(pedido(texto)), 'tarefa', texto);
  }
  assert.equal(resolverModoPedido({ ...pedido('corrija o bug', 'chat', true), agenteAlvo: 'dev' }), 'chat');
  assert.equal(resolverModoPedido(pedido('qual seu modelo ?', 'tarefa')), 'tarefa');
});

test('fila limita prévias, mascara segredos e só permite operações válidas sobre pendentes', () => {
  const rt = { ...fila(), A: { dev: { nome: 'Dev' } }, SALAS: {} };
  const texto = 'token=segredo ' + 'x'.repeat(300);
  adicionarPedido(rt, { ...pedido(texto), agenteAlvo: 'dev' });
  adicionarPedido(rt, pedido(texto));
  const inicio = consultarFila(rt);
  const [a, b] = inicio.pendentes;
  assert.equal(a.destino, 'Dev');
  assert.equal(a.resumo, '');
  assert.doesNotMatch(JSON.stringify(inicio), /segredo/);
  assert.notEqual(a.id, b.id);
  assert.ok(alterarFila(rt, a.id, inicio.versao, 'subir'));
  assert.ok(alterarFila(rt, b.id, inicio.versao, 'descer'));
  assert.ok(alterarFila(rt, b.id, inicio.versao, 'outra'));
  assert.deepEqual(consultarFila(rt), inicio);
  assert.equal(alterarFila(rt, a.id, inicio.versao, 'descer'), '');
  assert.equal(rt.fila[1].id, a.id);
  assert.equal(rt.fila[1].texto, texto);
  adicionarPedido(rt, pedido('a'.repeat(240)));
  assert.equal(consultarFila(rt).pendentes[2].resumo.length, 180);
});

test('fila executa em ordem por projeto e continua depois de uma falha', async () => {
  const a = fila(pedido('a1'), pedido('a2'), pedido('a3'));
  const b = fila(pedido('b1'));
  const chamadas = [];
  const erros = [];
  const bloqueio = Promise.withResolvers();
  const processar = criarFilaProjeto({
    aoAtualizar: () => {},
    aoFalhar: (rt, erro) => erros.push([rt, erro.message]),
    executar: async (_rt, item) => {
      chamadas.push(item.texto);
      if (item.texto === 'a1') await bloqueio.promise;
      if (item.texto === 'a2') throw new Error('falhou');
    }
  });

  const execucao = processar(a);
  await processar(a);
  await processar(b);
  assert.deepEqual(chamadas, ['a1', 'b1']);
  assert.equal(a.rodando, true);
  assert.equal(b.rodando, false);

  bloqueio.resolve();
  await execucao;
  assert.deepEqual(chamadas, ['a1', 'b1', 'a2', 'a3']);
  assert.deepEqual(erros, [[a, 'falhou']]);
  assert.deepEqual(a, { ...fila(), filaVersao: 4 });
});

test('cancelar a fila aborta o pedido ativo, descarta os pendentes e permite novos pedidos', async () => {
  const rt = fila(pedido('ativo'), pedido('pendente'));
  const chamadas = [];
  const processar = criarFilaProjeto({
    aoAtualizar: () => {},
    aoFalhar: (_rt, erro) => assert.fail(erro),
    executar: async (_rt, item, sig) => {
      chamadas.push(item.texto);
      if (item.texto === 'ativo') {
        await new Promise((_, reject) => sig.addEventListener('abort', () => reject(sig.reason), { once: true }));
      }
    }
  });

  const execucao = processar(rt);
  const { signal } = rt.abortAtual;
  cancelarFilaProjeto(rt);
  await execucao;
  assert.ok(signal.reason instanceof Cancelado);
  assert.deepEqual(rt, { ...fila(), filaVersao: 3 });

  rt.fila.push(pedido('novo'));
  await processar(rt);
  assert.deepEqual(chamadas, ['ativo', 'novo']);
});

function criarFixtureProjetos(t, mcps = []) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-project-services-'));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  // Use os caminhos normais do seletor, sem o prefixo de namespace que
  // mkdirSync recursivo pode devolver no Windows.
  const a = path.join(raiz, 'a');
  const b = path.join(raiz, 'b');
  fs.mkdirSync(a);
  fs.mkdirSync(b);
  const cfg = {
    projetos: [{ id: 'a', pasta: a }, { id: 'b', pasta: b }],
    contas: [{ id: 'teste', adapter: 'openai', apiKey: 'chave-de-teste' }]
  };
  const persistencias = [];
  const db = {
    listarMensagensChat: () => [],
    salvarConfigCompleta: dados => persistencias.push(structuredClone(dados))
  };
  const estatisticas = { tarefasConcluidas: 0, tempoTotalMs: 0, tokensTotais: 0, passagensBastao: 0 };
  const iniciar = () => criarRuntimeProjetos({
    obterConfig: () => cfg, db, estatisticas, skillsLista: () => [], mcpsLista: () => mcps,
    gerarSalasPorPorte: () => [{ id: 'core', nome: 'Core' }],
    portesValidos: new Set(['sede']), motoresBloqueados: new Set(['git']),
    homeDir: raiz, dataDir: path.join(raiz, 'dados')
  });
  const runtime = iniciar();
  runtime.sincronizarCidade();
  return { runtime, cfg, db, estatisticas, persistencias, iniciar };
}

test('malha urbana preserva os índices na expansão e separa os projetos com entorno e vias', () => {
  const seis = obterLotesCidade(6);
  const nove = obterLotesCidade(9);
  const doze = obterLotesCidade(12);
  assert.deepEqual(nove.lotes.slice(0, 6), seis.lotes);
  assert.equal(nove.largura, seis.largura);
  assert.ok(nove.altura > seis.altura);
  assert.deepEqual(doze.lotes.slice(0, 9), nove.lotes);
  assert.ok(doze.largura > nove.largura);
  assert.equal(doze.altura, nove.altura);
  assert.equal(obterLotesCidade(1).lotes.length, 6);

  for (const qtd of [6, 7, 9, 10, 12, 30]) {
    const { lotes, quadras, viasVerticais, viasHorizontais } = obterLotesCidade(qtd);
    assert.equal(lotes.length, qtd);
    for (const [i, lt] of lotes.entries()) {
      assert.equal(lt.idx, i);
      const quadra = quadras.find(q => q.lote === lt);
      assert.ok(quadra);
      assert.ok(quadra.x < lt.x && lt.x + lt.w < quadra.x + quadra.w);
      assert.ok(quadra.y < lt.y && lt.y + lt.h < quadra.y + quadra.h);
      for (const outra of lotes.slice(i + 1)) {
        const a = lt.x < outra.x ? lt : outra;
        const b = a === lt ? outra : lt;
        const c = lt.y < outra.y ? lt : outra;
        const d = c === lt ? outra : lt;
        const entreX = (x, w) => a.x + a.w <= x && x + w <= b.x;
        const entreY = (y, h) => c.y + c.h <= y && y + h <= d.y;
        const separaX = viasVerticais.filter(v => entreX(v.x, v.w)).length >= 2 &&
          quadras.some(q => !q.lote && entreX(q.x, q.w));
        const separaY = viasHorizontais.filter(v => entreY(v.y, v.h)).length >= 2 &&
          quadras.some(q => !q.lote && entreY(q.y, q.h));
        assert.ok(separaX || separaY, `lotes ${lt.idx} e ${outra.idx}`);
        if (lt.linha === outra.linha) assert.notEqual(lt.y, outra.y);
        if (lt.col === outra.col) assert.notEqual(lt.x, outra.x);
      }
    }
  }

  for (const qtd of [6, 7, 9, 12, 20, 30]) {
    const ocupados = new Map([[0, { porte: 'sede' }], [3, { porte: 'estudio' }], [qtd-1, { porte: 'agencia' }]]);
    const cidade = obterLotesCidade(qtd, ocupados);
    assert.ok(cidade.largura / cidade.altura > 1.30 && cidade.largura / cidade.altura < 1.8);
    assert.deepEqual(cidade.visiveis.map(lt => lt.idx), [0, 1, 3, qtd - 1]);
    assert.equal(cidade.livre.idx, 1);
    assert.deepEqual(cidade.visiveis.at(-1), obterGeometriaPredio(qtd - 1).lote);
    assert.equal(cidade.quadras.filter(q => q.lote).length, ocupados.size + 1);
  }

  const larguraPorPorte = ['estudio', 'agencia', 'sede'].map(porte => {
    const { lote, predioBox, salasMundo } = obterGeometriaPredio(11, porte);
    assert.deepEqual(lote, doze.lotes[11]);
    assert.ok(predioBox.y + predioBox.h < lote.y + lote.h - 60);
    assert.ok(salasMundo.presidencia.portaY > predioBox.y);
    return predioBox.w;
  });
  assert.ok(larguraPorPorte[0] < larguraPorPorte[1] && larguraPorPorte[1] < larguraPorPorte[2]);
});

test('fundação e sincronização do runtime preservam lotes expandidos e permitem reocupar índices livres', t => {
  const { runtime, cfg } = criarFixtureProjetos(t);
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-lot-'));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  assert.throws(() => runtime.criarProjetoLote({ lote: 6, nome: 'Prematuro', pasta }), /Lote indisponível/);

  for (let lote = 2; lote <= 12; lote++) {
    assert.equal(runtime.criarProjetoLote({ lote, nome: `Projeto ${lote}`, pasta }).lote, lote);
  }
  runtime.sincronizarCidade();
  assert.deepEqual([...runtime.PROJETOS.values()].map(p => p.lote), Array.from({ length: 13 }, (_, i) => i));
  assert.equal(backupImportBodySchema.parse({ config: cfg }).config.projetos.length, 13);
  assert.throws(() => runtime.criarProjetoLote({ lote: 12, nome: 'Duplicado', pasta }), /já possui/);

  runtime.removerProjeto('b');
  const { id } = runtime.criarProjetoLote({ lote: 1, nome: 'Novo no lote 2', pasta });
  runtime.sincronizarCidade();
  assert.equal(runtime.localizarProjeto(id).lote, 1);
  assert.equal(cfg.projetos.find(p => p.nome === 'Projeto 12').lote, 12);
});

test('cancelar o projeto libera aprovação pendente sem despachar o agente', { timeout: 2000 }, async t => {
  const { runtime, cfg, db, estatisticas } = criarFixtureProjetos(t);
  const rt = runtime.localizarProjeto('a');
  const eventos = [];
  const execucoes = [];
  const orquestrador = criarOrquestradorProjetos({
    ...runtime,
    obterConfig: () => cfg,
    orq: () => ({ usarPrompter: false }),
    estatisticas,
    db: {
      ...db,
      registrarMensagemChat: () => {},
      registrarExecucaoTarefa: item => execucoes.push(item)
    },
    send: evento => eventos.push(evento),
    snap: () => {}
  });

  const execucao = orquestrador.enfileirarPedidoProjeto(rt, pedido('para revisar', 'tarefa', true));
  const revisao = rt.revisaoAtiva;
  assert.equal(eventos.find(e => e.t === 'revisar').id, revisao.id);
  orquestrador.enfileirarPedidoProjeto(rt, pedido('na fila'));
  cancelarExecucoesProjeto(rt);
  assert.equal(rt.revisaoAtiva, null);
  await execucao;

  orquestrador.resolverRevisao(revisao.id, 'aprovação atrasada');
  assert.deepEqual(execucoes.map(x => x.status), ['running', 'cancelled']);
  assert.equal(rt.rodando, false);
  assert.equal(rt.abortAtual, null);
  assert.deepEqual(rt.fila, []);
  assert.deepEqual(rt.estado, { objetivo: '', feitos: [], ultimo: '' });
  assert.ok(!eventos.some(e => e.t === 'passagem'));
});

test('pasta legada registrada por link é reaberta pelo mesmo projeto', t => {
  const { runtime, cfg } = criarFixtureProjetos(t);
  const pasta = cfg.projetos[0].pasta;
  const link = pasta + '-atalho';
  fs.symlinkSync(pasta, link, 'junction');
  cfg.projetos[0].pasta = link;
  runtime.sincronizarCidade();
  const resultado = runtime.criarProjetoLote({ lote: 2, pasta, nome: 'Outro', abrirExistente: true });
  assert.deepEqual(resultado, { id: 'a', lote: 0, existente: true });
  assert.equal(cfg.projetos.length, 2);
});

test('o Ayllu não exporta servidores ou segredos e preserva configurações manuais após reinício', t => {
  const mcps = [{ id: 'local', ativo: true, escopo: 'global', transporte: 'stdio', comando: 'mcp', args: [], env: { TOKEN: 'secreto' } }];
  const { runtime, iniciar } = criarFixtureProjetos(t, mcps);
  const local = path.join(runtime.localizarProjeto('a').HB, 'mcps.json');
  const gerado = path.join(runtime.localizarProjeto('b').HB, 'mcps.json');
  const manual = JSON.stringify({ mcpServers: { local: { url: 'https://local.example.test', env: {} } } });
  fs.writeFileSync(local, manual);
  runtime.persistirConfigDisco();
  const novo = iniciar();
  novo.sincronizarCidade();
  novo.persistirConfigDisco();
  assert.equal(fs.existsSync(gerado), false);
  assert.equal(fs.readFileSync(local, 'utf8'), manual);
});

test('a sincronização MCP não escreve por links em .ayllu e mcps.json', t => {
  const { runtime, cfg } = criarFixtureProjetos(t, [
    { id: 'global', ativo: true, escopo: 'global', transporte: 'http', url: 'https://mcp.example.test', env: {} }
  ]);
  const a = runtime.localizarProjeto('a');
  const b = runtime.localizarProjeto('b');
  const pasta = a.WD + '-nova';
  const externa = a.WD + '-externa';
  fs.mkdirSync(pasta);
  fs.mkdirSync(externa);
  fs.symlinkSync(externa, path.join(pasta, '.ayllu'), 'junction');
  cfg.projetos[0].pasta = pasta;
  const original = path.join(b.WD, 'original.json');
  fs.writeFileSync(original, '{}');
  fs.linkSync(original, path.join(b.HB, 'mcps.json'));
  runtime.sincronizarCidade();
  runtime.persistirConfigDisco();
  assert.deepEqual(fs.readdirSync(externa), []);
  assert.equal(fs.readFileSync(original, 'utf8'), '{}');
});

test('persistência mantém o escopo no banco sem gravar nos projetos', t => {
  const mcps = [
    { id: 'global', ativo: true, escopo: 'global', transporte: 'http', url: 'https://mcp.example.test', env: {} },
    { id: 'local', ativo: true, escopo: 'a', transporte: 'stdio', comando: 'mcp', args: ['--local'], env: { MODO: 'local' } },
    { id: 'inativo', ativo: false, escopo: 'global', transporte: 'stdio', comando: 'mcp', args: [], env: {} }
  ];
  const { runtime, persistencias } = criarFixtureProjetos(t, mcps);
  runtime.CONTAS.teste.tokensUsados = 25;
  runtime.persistirConfigDisco();

  assert.deepEqual(persistencias[0].mcps, mcps);
  assert.ok(!Object.hasOwn(persistencias[0].contas[0], 'tokensUsados'));
  assert.equal(runtime.CONTAS.teste.tokensUsados, 25);
  for (const id of ['a','b']) assert.equal(fs.existsSync(path.join(runtime.localizarProjeto(id).HB, 'mcps.json')), false);
});

test('Git consulta o projeto e só reverte quando o histórico tem dois commits', async t => {
  const WD = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-project-git-'));
  t.after(() => fs.rmSync(WD, { recursive: true, force: true }));
  const rt = { WD };
  const chamadas = [];
  let sujo = true;
  let historico = ['abc', 'Checkpoint | build', 'há 1 minuto'].join('\0');
  const executarGit = async (cwd, args) => {
    assert.equal(cwd, WD);
    chamadas.push(args);
    if (args[0] === 'symbolic-ref') return 'main';
    if (args[0] === 'status') return sujo ? ' M arquivo.txt\r\n?? novo.txt\n' : '';
    if (args[0] === 'log') return historico;
    if (args[0] === 'reset') historico = ['def', 'Base', 'há 1 hora'].join('\0');
    return '';
  };
  const git = criarServicoGit(executarGit, executarGit);

  assert.equal(await git.reverterCheckpoint(rt), null);
  assert.deepEqual(chamadas, []);
  fs.mkdirSync(path.join(WD, '.git'));
  assert.equal(await git.reverterCheckpoint(rt), null);
  assert.deepEqual(rt.gitInfo, {
    inicializado: true, branch: 'main', alterados: ['M arquivo.txt', '?? novo.txt'],
    commits: [{ hash: 'abc', msg: 'Checkpoint | build', tempo: 'há 1 minuto' }]
  });
  assert.ok(!chamadas.some(([cmd]) => cmd === 'reset'));

  historico += '\n' + ['def', 'Base', 'há 1 hora'].join('\0');
  await assert.rejects(git.reverterCheckpoint(rt), /alterações locais/);
  sujo = false;
  await assert.rejects(git.reverterCheckpoint(rt, 'antigo'), /commit mudou/);
  assert.ok(!chamadas.some(([cmd]) => cmd === 'reset'));
  assert.deepEqual(await git.reverterCheckpoint(rt, 'abc'), { hash: 'abc', msg: 'Checkpoint | build', tempo: 'há 1 minuto' });
  assert.deepEqual(chamadas.slice(-4), [
    ['reset', '--keep', 'abc~1'], ['symbolic-ref', '--quiet', '--short', 'HEAD'],
    ['status', '--short'], ['log', '-n', '8', '--pretty=format:%h%x00%s%x00%cr']
  ]);
  assert.deepEqual(rt.gitInfo.commits, [{ hash: 'def', msg: 'Base', tempo: 'há 1 hora' }]);
});


test('roteamento literal ignora acentos e preserva pontuação como texto, com modo Regex explícito', () => {
  assert.equal(correspondeRegraRoteamento('corrigir o BOTÃO', 'botao|página', false), true);
  assert.equal(correspondeRegraRoteamento('corrigir v2x1', 'v2.1', false), false);
  assert.equal(correspondeRegraRoteamento('corrigir v2x1', 'v2.1', true), true);
  assert.equal(correspondeRegraRoteamento('texto qualquer', ' | ', false), false);
  assert.equal(correspondeRegraRoteamento('corrigir o botão', '[', true), false);
  assert.equal(detectarModoRegexLegado([{ sala: 'frontend', palavras: 'botao|botão' }]), false);
  assert.equal(detectarModoRegexLegado([{ sala: 'frontend', palavras: '^botão' }]), true);
  assert.equal(detectarModoRegexLegado([{ sala: 'frontend', palavras: 'literal', regex: true }]), true);
});
