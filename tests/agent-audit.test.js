import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { criarAuditoriaAgentes } from '../build-ts/src/services/agent-audit.js';

function criar(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => { if (db.isOpen) db.close(); });
  const alteracoes = [];
  return { db, alteracoes, audit: criarAuditoriaAgentes(db, id => alteracoes.push(id)) };
}

function execucao(execucaoId, projetoId = 'loja') {
  return { execucaoId, projetoId, agenteId: 'ui', agente: 'Designer', motor: 'Codex', tipo: 'tarefa', inicio: Date.now() };
}

const evento = { servidor: 'Logística', ferramenta: 'consultar_frete', acao: 'solicitada' };
const arquivo = { caminho: 'src/prazo.ts', estado: 'alterado' };

test('auditoria registra decisões, soma o consumo, preserva tokens indisponíveis e aceita coleta após o fim', t => {
  const { audit, alteracoes } = criar(t);
  const dados = execucao('a');
  audit.iniciar(dados);
  const [inicio] = audit.listar('loja');
  assert.deepEqual(inicio, { ...dados, tokens: null, estimado: false, simultanea: false, fim: null, estado: 'executando',
    arquivos: [], cobertura: 'pendente', eventos: [], eventosOmitidos: 0 });
  audit.evento('a', evento);
  audit.evento('a', { ...evento, acao: 'aprovada' });
  audit.evento('a', { ...evento, acao: 'executada' });
  audit.consumo('a', 25, true);
  audit.consumo('a', 100, false);
  audit.finalizar('a', 'ok');
  audit.arquivos('a', { arquivos: [arquivo], cobertura: 'completa' });
  audit.consumo('a', 1000);
  audit.finalizar('a', 'erro');
  audit.arquivos('a', { arquivos: [], cobertura: 'indisponivel' });
  const [fim] = audit.listar('loja');
  assert.equal(fim.estado, 'ok');
  assert.ok(fim.fim >= fim.inicio);
  assert.equal(fim.tokens, 125);
  assert.equal(fim.estimado, true);
  assert.deepEqual(fim.eventos.map(e => e.acao), ['solicitada', 'aprovada', 'executada']);
  assert.deepEqual(fim.arquivos, [arquivo]);
  assert.equal(fim.cobertura, 'completa');
  assert.deepEqual(alteracoes, Array(8).fill('loja'));
});

test('auditoria separa os projetos, marca concorrência, recupera interrupções e limpa o escopo correto', t => {
  const { audit, db } = criar(t);
  audit.iniciar(execucao('a'));
  audit.iniciar(execucao('b'));
  audit.iniciar(execucao('c', 'app'));
  audit.finalizar('b', 'cancelado');
  audit.evento('b', { ...evento, acao: 'cancelada' });
  audit.iniciar(execucao('b', 'app'));
  audit.arquivos('c', { arquivos: [arquivo], cobertura: 'completa' });
  const reinicio = criarAuditoriaAgentes(db, () => {});
  const [b, a] = reinicio.listar('loja');
  assert.equal(a.simultanea && b.simultanea, true);
  assert.equal(a.estado, 'interrompido');
  assert.equal(a.fim, null);
  assert.equal(b.estado, 'cancelado');
  assert.equal(b.eventos[0].acao, 'cancelada');
  assert.equal(b.cobertura, 'indisponivel');
  assert.equal(reinicio.listar('app').length, 1);
  assert.equal(reinicio.listar('app')[0].simultanea, false);
  assert.deepEqual(reinicio.listar('app')[0].arquivos, [arquivo]);
  reinicio.limpar('app');
  assert.equal(reinicio.listar('loja').length, 2);
  assert.deepEqual(reinicio.listar('app'), []);
  reinicio.limpar();
  assert.deepEqual(reinicio.listar('loja'), []);
});

test('auditoria não persiste conteúdo livre, segredos, caminhos privados nem caracteres de controle', t => {
  const { audit, db } = criar(t);
  audit.iniciar({ ...execucao('1'), agente: '\x1b[31mDev\nAlpha', motor: '/Users/privado/codex', prompt: 'privado',
    origem: 'token=privado', motivo: 'texto privado' });
  audit.evento('1', { ...evento, servidor: 'senha=privado', argumentos: 'privado', resposta: 'privado' });
  const caminhos = ['../privado', '/Users/privado', '.env.privado', 'pasta/privado.pem', 'C:\\privado', 'privado\n', 'token=privado'];
  audit.arquivos('1', { arquivos: [{ ...arquivo, conteudo: 'privado' }, ...caminhos.map(caminho => ({ ...arquivo, caminho }))],
    cobertura: 'completa' });
  const [linha] = audit.listar('loja');
  assert.equal(linha.agente, 'Dev Alpha');
  assert.equal(linha.origem, '[oculto]');
  assert.equal(linha.motivo, undefined);
  assert.deepEqual(linha.arquivos, [arquivo]);
  assert.equal(linha.cobertura, 'parcial');
  assert.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM agent_audit').all()), /privado/i);
});

test('auditoria migra histórico sem inventar origens e mantém as passagens entre reinícios', t => {
  const { audit, db } = criar(t);
  audit.iniciar(execucao('antiga'));
  audit.finalizar('antiga', 'ok');
  db.exec('ALTER TABLE agent_audit DROP COLUMN origem; ALTER TABLE agent_audit DROP COLUMN motivo;');
  const atual = criarAuditoriaAgentes(db, () => {});
  const motivos = ['delegacao', 'consulta', 'limite', 'revisao', 'retorno', 'refinamento', 'transferencia'];
  for (const motivo of motivos) {
    atual.iniciar({ ...execucao(motivo), origem: '\x1b[35mDiretor\nExecutivo', motivo });
    atual.finalizar(motivo, 'ok');
  }
  const registros = criarAuditoriaAgentes(db, () => {}).listar('loja').reverse();
  assert.equal(registros[0].execucaoId, 'antiga');
  assert.equal(registros[0].estado, 'ok');
  assert.equal('origem' in registros[0], false);
  assert.equal('motivo' in registros[0], false);
  assert.deepEqual(registros.slice(1).map(r => r.motivo), motivos);
  assert.ok(registros.slice(1).every(r => r.origem === 'Diretor Executivo'));
});

test('retenção da auditoria limita eventos, arquivos e execuções sem apagar tarefas ativas', t => {
  const { audit, db } = criar(t);
  audit.iniciar(execucao('longa'));
  audit.iniciar(execucao('fora', 'app'));
  for (let i = 0; i < 104; i++) {
    audit.iniciar(execucao(String(i)));
    audit.finalizar(String(i), 'ok');
    audit.evento('longa', { ...evento, ferramenta: 'consulta_' + i });
  }
  const lista = audit.listar('loja');
  assert.equal(lista.length, 100);
  assert.equal(lista[0].execucaoId, '103');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM agent_audit WHERE projetoId = 'loja'").get().n, 101);
  const longa = db.prepare("SELECT * FROM agent_audit WHERE execucaoId = 'longa'").get();
  assert.equal(longa.eventosOmitidos, 4);
  assert.equal(JSON.parse(longa.eventos)[0].ferramenta, 'consulta_4');
  audit.arquivos('fora', { arquivos: Array(105).fill(arquivo), cobertura: 'completa' });
  assert.equal(audit.listar('app')[0].cobertura, 'parcial');
  assert.equal(audit.listar('app')[0].arquivos.length, 100);
});

test('falhas na notificação ou no banco não interrompem o agente', t => {
  t.mock.method(console, 'warn', () => {});
  const { db } = criar(t);
  const audit = criarAuditoriaAgentes(db, () => { throw new Error('desconectado'); });
  audit.iniciar(execucao('x'));
  assert.equal(audit.listar('loja').length, 1);
  db.close();
  audit.evento('x', evento);
  audit.consumo('x', 10);
  audit.arquivos('x', { arquivos: [], cobertura: 'completa' });
  audit.finalizar('x', 'erro');
  audit.limpar();
  assert.throws(() => audit.listar('loja'), /Auditoria local indisponível/);
  assert.doesNotThrow(() => criarAuditoriaAgentes(db, () => {}).iniciar(execucao('y')));
});
