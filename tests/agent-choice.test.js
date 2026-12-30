import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarOrquestradorProjetos } from '../build-ts/src/services/orchestrator.js';
import { criarServicoEntregas } from '../build-ts/src/services/delivery-cards.js';
import { cancelarExecucoesProjeto, criarRuntimeProjetos } from '../build-ts/src/services/project-runtime.js';
import { criarEscolhasIa } from '../build-ts/src/services/agent-choice.js';
import { Cancelado } from '../build-ts/src/services/ai-adapters.js';

function fixture() {
  const contas = {
    a: { id: 'a', adapter: 'cli', nome: 'Codex', comando: '/privado/codex', args: ['privado'] },
    b: { id: 'b', adapter: 'openai', nome: 'API', apiKey: 'privado', modelo: 'teste' },
    c: { id: 'c', adapter: 'cli', nome: 'Desconectada', desligada: true }
  };
  const ag = { id: 'frontend', nome: 'Eng. Frontend', conta: '' };
  const rt = { id: 'loja', nome: 'Loja', A: { frontend: ag } };
  const eventos = [], salvas = [];
  const controle = criarEscolhasIa({
    PROJETOS: new Map([[rt.id, rt]]), CONTAS: contas, contaEstaPronta: c => !c.desligada,
    send: evento => eventos.push(evento), persistirConfigDisco: () => salvas.push(ag.conta), snap: () => {}
  });
  return { contas, ag, rt, eventos, salvas, controle };
}

test('um provedor pronto é automático, sem converter a sugestão em escolha persistente', async () => {
  const { contas, ag, rt, eventos, salvas, controle } = fixture();
  contas.a.desligada = true;
  assert.equal(await controle.resolver(rt, ag), contas.b);
  assert.equal(ag.conta, '');
  contas.b.desligada = true;
  await assert.rejects(controle.resolver(rt, ag), /Conecte uma IA/);
  assert.deepEqual(eventos, []);
  assert.deepEqual(salvas, []);
});

test('apenas uma resposta válida por agente e projeto salva a conta, sem publicar credenciais', async () => {
  const { contas, ag, rt, eventos, salvas, controle } = fixture();
  const execucao = controle.resolver(rt, ag);
  const pedido = eventos[0];
  assert.deepEqual(controle.pendentes(), [pedido]);
  assert.deepEqual(pedido.opcoes.map(c => c.id), ['a', 'b']);
  assert.doesNotMatch(JSON.stringify(pedido), /privado|apiKey|args|comando/);
  await assert.rejects(controle.resolver(rt, ag), /já aguarda/);
  controle.responder({ ...pedido, projetoId: 'outra', contaId: 'a' });
  controle.responder({ ...pedido, agenteId: 'outro', contaId: 'a' });
  controle.responder({ ...pedido, contaId: 'c' });
  controle.responder({ ...pedido, contaId: 'b' });
  controle.responder({ ...pedido, contaId: 'a' });
  assert.equal(await execucao, contas.b);
  assert.deepEqual(controle.pendentes(), []);
  assert.deepEqual(salvas, ['b']);
  assert.equal(await controle.resolver(rt, ag), contas.b);
  assert.deepEqual(eventos.map(e => e.t), ['escolhaIa', 'escolhaIaEncerrada']);
});

test('cancelamento, desconexão, conta substituída ou agente alterado não iniciam tarefa', async () => {
  for (const motivo of ['cancelar', 'abortar', 'projeto', 'conta', 'agente', 'desconectar']) {
    const { contas, ag, rt, eventos, salvas, controle } = fixture();
    const ctrl = new AbortController();
    const execucao = controle.resolver(rt, ag, ctrl.signal);
    if (motivo === 'abortar') ctrl.abort(new Cancelado());
    if (motivo === 'projeto') cancelarExecucoesProjeto({ ...rt, fila: [] });
    if (motivo === 'conta') contas.a = { ...contas.a };
    if (motivo === 'agente') rt.A.frontend = { ...ag };
    if (motivo === 'desconectar') contas.a.desligada = true;
    controle.responder({ ...eventos[0], contaId: motivo === 'cancelar' ? null : 'a' });
    await assert.rejects(execucao, ['cancelar', 'abortar', 'projeto'].includes(motivo) ? Cancelado : /mudou/);
    assert.deepEqual(controle.pendentes(), []);
    assert.deepEqual(salvas, []);
    assert.equal(ag.conta, '');
  }
});

test('em projeto novo só o Diretor herda a escolha inicial e a ficha registra a IA antes de agendar', async t => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-ia-ficha-'));
  t.after(() => fs.rmSync(raiz, { force: true, recursive: true }));
  const dataDir = path.join(raiz, 'dados');
  const pasta = path.join(raiz, 'loja');
  fs.mkdirSync(pasta);
  const cfg = { projetos: [], contas: [
    { id: 'a', adapter: 'openai', nome: 'Conta A' },
    { id: 'b', adapter: 'openai', nome: 'Conta B' }
  ] };
  const deps = {
    obterConfig: () => cfg, estatisticas: {}, skillsLista: () => [], mcpsLista: () => [],
    db: { listarMensagensChat: () => [], salvarConfigCompleta() {}, registrarExecucaoTarefa: () => true },
    gerarSalasPorPorte: () => [{ id: 'core', nome: 'Core' }], portesValidos: new Set(['agencia']),
    motoresBloqueados: new Set(), homeDir: raiz, dataDir
  };
  const runtime = criarRuntimeProjetos(deps);
  runtime.sincronizarCidade();
  const { id } = runtime.criarProjetoLote({ pasta, nome: 'Loja', equipeInicial: 'estrutura', porte: 'agencia', contaPadrao: 'b' });
  runtime.sincronizarCidade();
  const rt = runtime.PROJETOS.get(id);
  for (const a of Object.values(rt.A)) assert.equal(a.conta, a.papel === 'lider' ? 'b' : '');
  const orquestrador = criarOrquestradorProjetos({
    ...deps, ...runtime, ad: { openai: () => assert.fail('A ficha ainda não deve executar') },
    contaEstaPronta: () => true, orq: () => ({}), send() {}, snap() {}
  });
  const entregas = criarServicoEntregas({
    orquestrador, dataDir, db: deps.db, alterada() {}, analisarComando: () => ({ destrutivo: false }),
    git: { referencia: async () => ({ branch: 'main', head: 'a'.repeat(40) }), pastaWorktree: (cwd, id) => path.join(cwd, id) }
  });
  const dev = orquestrador.agentesEntrega(rt).find(a => a.nome === 'Eng. Frontend');
  assert.ok(dev.disponivel && dev.escolherIa);
  const agendar = entregas.agendar(rt, { agenteId: dev.id, pedido: 'Menu', criterios: ['Acessível'], comando: 'npm test' }, Date.now() + 60000);
  const [pedido] = orquestrador.escolhasIa.pendentes();
  orquestrador.escolhasIa.responder({ ...pedido, contaId: 'a' });
  const ficha = await agendar;
  assert.equal(ficha.agendamento.conta, 'a');
  assert.equal(ficha.agendamento.motor, 'Conta A');
  assert.equal(cfg.projetos[0].agentes.find(a => a.id === dev.id).conta, 'a');
});
