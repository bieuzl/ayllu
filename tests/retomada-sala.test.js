import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import criarRede from 'hyperdht/testnet.js';
import { hospedar, participar, interpretarConvite } from '../electron/sala-direta.js';

const local = { host: '127.0.0.1' };
const opcoes = { nome: 'Estúdio', apelido: 'José Lima', rede: 'local', papel: 'colaborador' };
const retomar = { retomar: true };
const atividade = () => ({ agente:randomUUID(), funcao:'frontend', estado:'executando', sequencia:1, rotulo:'Rótulo público' });

function iniciar(t) {
  const ctrl = new AbortController();
  t.after(() => ctrl.abort());
  return ctrl;
}

// Simula exclusivamente a interface interna do cofre. O armazenamento do Electron
// é validado separadamente e as chaves de teste permanecem na memória do processo.
function memoria() {
  let texto = 'null';
  return {
    ler: () => JSON.parse(texto),
    salvar: dados => { texto = JSON.stringify(dados); },
    apagar: () => { texto = 'null'; }
  };
}

test('Retomada local preserva participantes e endereço, sem reutilizar convites ou publicar histórico', {timeout: 15000}, async t => {
  const anfitriao = {...local, memoria: memoria()};
  const convidado = {...local, memoria: memoria()};
  const ctrl = iniciar(t);
  const sala = await hospedar(opcoes, ctrl.signal, anfitriao);
  const rota = '/v1/salas/' + sala.dados.sala.id;
  const codigo = sala.dados.convite.codigo;
  const destino = interpretarConvite(codigo, true);
  const entrar = (codigo, apelido) => participar({codigo, apelido}, iniciar(t).signal, convidado);
  await assert.rejects(entrar(codigo, 'JOSE\u0301  LIMA'), {status:409});
  const membro = await entrar(codigo, 'Ana');
  const segundo = sala.convidar('observador');
  await assert.rejects(entrar(segundo.codigo, 'ANA'), {status:409});
  const evento = atividade();
  await membro.consultar('POST', rota + '/eventos', evento);
  const cofre = JSON.stringify([anfitriao.memoria.ler(), convidado.memoria.ler()]);
  for (const privado of [destino.codigo, 'ayllu://', evento.agente, evento.rotulo, 'executando', 'token']) {
    assert.equal(cofre.includes(privado), false);
  }

  ctrl.abort();
  const outra = await hospedar(retomar, iniciar(t).signal, anfitriao);
  assert.deepEqual(outra.dados.sala, sala.dados.sala);
  assert.equal(outra.dados.convite, undefined);
  const dados = outra.consultar('GET', rota);
  assert.equal(dados.membros.length, 2);
  assert.equal(dados.membros.find(m => m.nome === 'Ana').online, false);
  assert.deepEqual(dados.convites, []);
  assert.deepEqual(dados.eventos, []);
  const novo = interpretarConvite(outra.convidar('observador').codigo, true);
  assert.deepEqual(novo.chave, destino.chave);
  assert.equal(novo.porta, destino.porta);
  await assert.rejects(entrar(codigo, 'Outra'), {status:403});
  await assert.rejects(entrar(segundo.codigo, 'Outra'), {status:403});
  const volta = await participar(retomar, iniciar(t).signal, convidado);
  assert.deepEqual(volta.dados.perfil, membro.dados.perfil);
  assert.deepEqual((await volta.consultar('GET', rota)).eventos, []);
});

test('O convidado conectado se recupera de uma queda e não recupera permissões removidas', {timeout: 15000}, async t => {
  const anfitriao = {...local, memoria: memoria()};
  const convidado = {...local, memoria: memoria()};
  const a = iniciar(t);
  const sala = await hospedar(opcoes, a.signal, anfitriao);
  const rota = '/v1/salas/' + sala.dados.sala.id;
  const membro = await participar({codigo:sala.dados.convite.codigo, apelido:'Ana'}, iniciar(t).signal, convidado);
  const autorizacao = rota + '/membros/' + membro.dados.perfil.usuario.id;
  await membro.consultar('POST', rota + '/eventos', atividade());
  sala.consultar('POST', autorizacao, {papel:'observador'});
  assert.deepEqual((await membro.consultar('GET', rota)).eventos, []);
  a.abort();
  // Há um período real de indisponibilidade antes de reabrir.
  await esperar(25);
  await assert.rejects(membro.consultar('GET', rota), {status:503});
  const b = iniciar(t);
  const outra = await hospedar(retomar, b.signal, anfitriao);
  assert.equal((await membro.consultar('GET', rota)).papel, 'observador');
  await assert.rejects(membro.consultar('POST', rota + '/eventos', atividade()), {status:403});
  const reaberto = await participar(retomar, iniciar(t).signal, convidado);
  assert.equal(reaberto.dados.sala.papel, 'observador');
  outra.consultar('DELETE', autorizacao);
  await assert.rejects(reaberto.consultar('GET', rota), {status:403});
  b.abort();
  const final = await hospedar(retomar, iniciar(t).signal, anfitriao);
  assert.equal(final.consultar('GET', rota).membros.length, 1);
  await assert.rejects(participar(retomar, iniciar(t).signal, convidado), {status:403});
});

test('Falha no cofre cancela a admissão e a alteração de acesso sem anunciar sucesso', {timeout: 15000}, async t => {
  const cofre = memoria();
  const sala = await hospedar(opcoes, iniciar(t).signal, {...local, memoria:cofre});
  const rota = '/v1/salas/' + sala.dados.sala.id;
  const salvar = cofre.salvar;
  cofre.salvar = () => { throw new Error('Indisponível'); };
  const entrar = () => participar({codigo:sala.dados.convite.codigo, apelido:'Ana'}, iniciar(t).signal, local);
  await assert.rejects(entrar(), {status:503});
  assert.equal(sala.consultar('GET', rota).membros.length, 1);
  cofre.salvar = salvar;
  const membro = await entrar();
  const autorizacao = rota + '/membros/' + membro.dados.perfil.usuario.id;
  cofre.salvar = () => { throw new Error('Indisponível'); };
  assert.throws(() => sala.consultar('DELETE', autorizacao), {status:503});
  assert.throws(() => sala.consultar('POST', autorizacao, {papel:'observador'}), {status:503});
  assert.equal((await membro.consultar('GET', rota)).papel, 'colaborador');
});

test('Sem cofre ou com dados inválidos a retomada não cria outra sala', async t => {
  const ctrl = iniciar(t);
  const op = {...local, memoria:memoria()};
  await assert.rejects(hospedar(retomar, ctrl.signal, op), {status:404});
  await hospedar(opcoes, ctrl.signal, op);
  const registro = op.memoria.ler();
  await assert.rejects(participar(retomar, iniciar(t).signal, op), {status:503});
  await assert.rejects(hospedar(retomar, iniciar(t).signal, op), {status:503});
  assert.deepEqual(op.memoria.ler(), registro);
  op.memoria.salvar({...registro, host:'8.8.8.8'});
  await assert.rejects(hospedar(retomar, iniciar(t).signal, op), {status:503});
  op.memoria.salvar({...registro, semente:'x'});
  await assert.rejects(hospedar(retomar, iniciar(t).signal, op), {status:503});
});

test('Outro anfitrião no mesmo endereço não invalida a identidade salva. Encerrar impede novas gravações', async t => {
  const op = {...local, memoria:memoria()}, convidado = {...local, memoria:memoria()};
  const sala = await hospedar(opcoes, iniciar(t).signal, op);
  await participar({codigo:sala.dados.convite.codigo, apelido:'Ana'}, iniciar(t).signal, convidado);
  const anterior = convidado.memoria.ler();
  convidado.memoria.salvar({...anterior, anfitriao:'A'.repeat(43)});
  await assert.rejects(participar(retomar, iniciar(t).signal, convidado), {status:503});
  convidado.memoria.salvar(anterior);
  const membro = await participar(retomar, iniciar(t).signal, convidado);
  op.memoria.apagar();
  const fechando = sala.encerrar();
  assert.throws(() => sala.convidar('observador'), {status:410});
  const rota = '/v1/salas/' + sala.dados.sala.id;
  assert.throws(() => sala.consultar('DELETE', rota + '/membros/' + membro.dados.perfil.usuario.id), {status:410});
  await fechando;
  assert.equal(op.memoria.ler(), null);
  await assert.rejects(membro.consultar('GET', rota), {status:410});
});

test('Internet experimental retoma a identidade da sala em rede HyperDHT isolada', {timeout:30000}, async t => {
  const rede = await criarRede(4);
  const dht = {host:'127.0.0.1', bootstrap:rede.bootstrap, firewalled:false, port:0};
  const anfitriao = { dht, memoria:memoria() }, convidado = { dht, memoria:memoria() };
  const a = iniciar(t), b = iniciar(t);
  try {
    const sala = await hospedar({...opcoes, rede:'internet'}, a.signal, anfitriao);
    const membro = await participar({codigo:sala.dados.convite.codigo, apelido:'Ana'}, a.signal, convidado);
    a.abort();
    const outra = await hospedar(retomar, b.signal, anfitriao);
    const reaberto = await participar(retomar, b.signal, convidado);
    assert.deepEqual(outra.dados.sala, sala.dados.sala);
    assert.deepEqual(reaberto.dados.perfil, membro.dados.perfil);
  } finally {
    a.abort();
    b.abort();
    await rede.destroy();
  }
});

test('Retomar pausa o último estado. Sair libera o apelido e remove apenas o próprio acesso', {timeout:15000}, async t => {
  const anfitriao = {...local, memoria: memoria()};
  const convidado = {...local, memoria: memoria()};
  const sala = await hospedar(opcoes, iniciar(t).signal, anfitriao);
  const rota = '/v1/salas/' + sala.dados.sala.id;
  const ctrl = iniciar(t);
  const ana = await participar({codigo:sala.dados.convite.codigo, apelido:'Ana'}, ctrl.signal, convidado);
  await participar({codigo:sala.convidar('observador').codigo, apelido:'Bia'}, iniciar(t).signal, local);
  await ana.consultar('POST', rota + '/eventos', atividade());
  ctrl.abort();
  const volta = await participar(retomar, iniciar(t).signal, convidado);
  assert.equal(sala.consultar('GET', rota).eventos.at(-1).estado, 'pausado');
  await volta.encerrar();
  const dados = sala.consultar('GET', rota);
  assert.deepEqual(dados.membros.map(m=>m.nome), ['José Lima','Bia']);
  assert.deepEqual(anfitriao.memoria.ler().membros.map(m=>m.nome), ['Bia']);
  assert.deepEqual(dados.eventos, []);
  await assert.rejects(participar(retomar, iniciar(t).signal, convidado), {status:403});
  const nova = await participar({codigo:sala.convidar('observador').codigo, apelido:'Ana'}, iniciar(t).signal, local);
  assert.notEqual(nova.dados.perfil.usuario.id, ana.dados.perfil.usuario.id);
});
