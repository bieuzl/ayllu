import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { criarConfigLimpa } from '../build-ts/src/config/settings.js';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { criarCofreSegredos } from '../build-ts/src/security/secretVault.js';
import { criarRuntimeServidor } from '../build-ts/src/server/runtime.js';
import { criarPersistenciaFilas } from '../build-ts/src/services/project-queue-store.js';
import { adicionarPedido, alterarFila, cancelarFilaProjeto, criarFilaProjeto } from '../build-ts/src/services/project-queue.js';

const pedido = texto => ({ texto, modo:'tarefa', revisarPrompt:true, salaAlvo:'auto', agenteAlvo:'' });

function ambiente(t) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-pedidos-'));
  const dataDir = path.join(raiz, 'dados');
  const pasta = path.join(raiz, 'loja');
  fs.mkdirSync(pasta);
  const vault = criarCofreSegredos({ dataDir, masterKeyHex: randomBytes(32).toString('hex') });
  const abrir = () => abrirBancoAyllu({ dataDir, vault, criarConfigPadrao:criarConfigLimpa });
  const banco = abrir();
  const projeto = (id = 'loja', WD = pasta) => {
    const rt = { id, WD, pastaFisica:fs.realpathSync(WD), fila:[], filaVersao:0, rodando:false, abortAtual:null };
    criarPersistenciaFilas(banco.db, vault)(rt);
    return rt;
  };
  t.after(() => {
    banco.fechar();
    fs.rmSync(raiz, { recursive:true, force:true });
  });
  return { raiz, dataDir, pasta, banco, projeto, abrir };
}

test('fila local protege o conteúdo, conserva a ordem e recusa uma segunda retirada obsoleta', async t => {
  const { projeto, banco } = ambiente(t);
  const primeiro = projeto();
  adicionarPedido(primeiro, pedido('A'));
  adicionarPedido(primeiro, pedido('Texto privado para teste'));
  adicionarPedido(primeiro, pedido('Excluir'));
  const [, segundo, terceiro] = primeiro.fila;
  assert.equal(alterarFila(primeiro, segundo.id, primeiro.filaVersao, 'subir'), '');
  assert.equal(alterarFila(primeiro, terceiro.id, primeiro.filaVersao, 'cancelar'), '');
  const dados = banco.db.prepare('SELECT dados FROM project_pending_queue').get().dados;
  assert.match(dados, /^enc:v1:/);
  assert.ok(!dados.includes('Texto privado'));
  assert.ok(!JSON.stringify(banco.db.prepare('SELECT * FROM sync_queue').all()).includes('Texto privado'));
  const outra = projeto();
  assert.deepEqual(outra.fila, primeiro.fila);
  assert.equal(outra.filaVersao, primeiro.filaVersao);
  assert.deepEqual(projeto('outro').fila, []);
  const chamadas = [], falhas = [];
  const processar = criarFilaProjeto({
    executar:async (_, item) => chamadas.push(item.texto),
    aoAtualizar:()=>{},
    aoFalhar:(_, erro)=>falhas.push(erro.message)
  });
  await Promise.all([processar(primeiro), processar(outra)]);
  assert.deepEqual(chamadas, ['Texto privado para teste', 'A']);
  assert.match(falhas[0], /outra instância/);
  assert.deepEqual(projeto().fila, []);
});

test('fila não executa pedidos na pasta substituída, com conteúdo alterado ou sem confirmar a retirada', async t => {
  const { projeto, pasta, banco } = ambiente(t);
  const original = projeto();
  adicionarPedido(original, pedido('Verificar'));
  fs.renameSync(pasta, pasta + '-anterior');
  fs.mkdirSync(pasta);
  assert.ok(projeto().bloqueioFila);
  assert.deepEqual(projeto().fila, []);
  const falhas = [], chamadas = [];
  const processar = criarFilaProjeto({
    executar:async (_, item)=>chamadas.push(item),
    aoAtualizar:()=>{},
    aoFalhar:(_, erro)=>falhas.push(erro.message)
  });
  await processar(original);
  assert.match(falhas[0], /pasta/);
  fs.rmdirSync(pasta);
  fs.renameSync(pasta + '-anterior', pasta);
  assert.equal(projeto().fila[0].texto, 'Verificar');
  banco.db.exec("CREATE TEMP TRIGGER falhar BEFORE DELETE ON project_pending_queue BEGIN SELECT RAISE(ABORT, 'falha'); END;");
  await processar(original);
  assert.match(falhas[1], /armazenamento/);
  assert.deepEqual(chamadas, []);
  assert.equal(projeto().fila.length, 1);
  assert.throws(() => cancelarFilaProjeto(original), /armazenamento/);
  assert.ok(original.bloqueioFila);
  assert.equal(original.fila.length, 1);
  banco.db.exec('DROP TRIGGER falhar');
  await processar(original);
  assert.deepEqual(chamadas, []);
  banco.db.prepare('UPDATE project_pending_queue SET dados=?').run(JSON.stringify(original.fila));
  const bloqueado = projeto();
  assert.deepEqual(bloqueado.fila, []);
  assert.throws(() => adicionarPedido(bloqueado, pedido('Novo')), /bloqueada/);
  cancelarFilaProjeto(bloqueado);
  adicionarPedido(bloqueado, pedido('Novo'));
  cancelarFilaProjeto(bloqueado);
  assert.deepEqual(projeto().fila, []);
});

test('reinício do servidor retoma uma só vez os pendentes e preserva a aprovação humana', { timeout:20000 }, async t => {
  const { banco, pasta, dataDir, raiz, abrir } = ambiente(t);
  const cfg = criarConfigLimpa();
  cfg.orquestracao.usarPrompter = false;
  cfg.projetos = [{ id:'loja', nome:'Loja', lote:0, porte:'agencia', pasta, agentes:[] }];
  banco.salvarConfigCompleta(cfg);
  const revisoes = [];
  const criar = db => criarRuntimeServidor({
    appVersion:'2.4.0', versao:'v2.4.0', db,
    send:e=>{ if (e.t === 'revisar') revisoes.push(e.pedidoOriginal); },
    armazenamento:{ dataDir, homeDir:raiz, vault:db.vault, raizesBloqueadasProjeto:[dataDir] },
    logger:{ warn() {} }
  });
  const primeiro = criar(banco);
  const loja = primeiro.projetos.PROJETOS.get('loja');
  const espera = primeiro.orquestrador.enfileirarPedidoProjeto(loja, pedido('Interrompido'));
  primeiro.orquestrador.enfileirarPedidoProjeto(loja, pedido('Pendente'));
  assert.throws(() => primeiro.projetos.removerProjeto('loja'), /pendentes/);
  assert.throws(() => primeiro.projetos.alterarArquivoProjeto('loja', true), /tarefas/);
  const outraPasta = path.join(raiz, 'outra');
  fs.mkdirSync(outraPasta);
  assert.throws(() => primeiro.projetos.atualizarProjeto({ projetoId:'loja', pasta:outraPasta }), /trocar a pasta/);
  await primeiro.encerrarProcessos();
  await espera;
  banco.fechar();
  assert.deepEqual(revisoes, ['Interrompido']);
  const reaberto = abrir();
  const segundo = criar(reaberto);
  try {
    await segundo.atualizarEstadoInicial();
    const retomada = segundo.projetos.PROJETOS.get('loja');
    assert.equal(retomada.revisaoAtiva?.pedidoOriginal, 'Pendente');
    await segundo.orquestrador.retomarFilasPendentes();
    assert.deepEqual(revisoes, ['Interrompido', 'Pendente']);
    assert.equal(reaberto.db.prepare('SELECT count(*) AS n FROM project_pending_queue').get().n, 0);
  } finally {
    await segundo.encerrarProcessos();
    reaberto.fechar();
  }
});
