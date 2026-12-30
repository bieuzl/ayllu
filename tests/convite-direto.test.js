import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import criarRede from 'hyperdht/testnet.js';
import { hospedar, participar, interpretarConvite } from '../electron/sala-direta.js';

const local = { host: '127.0.0.1' };
const opcoes = { nome: 'Estúdio', apelido: 'Ana', rede: 'local', papel: 'observador' };
const evento = { agente:randomUUID(), funcao:'frontend', estado:'executando', sequencia:1 };
const controle = t => {
  const ctrl = new AbortController();
  t.after(() => ctrl.abort());
  return ctrl;
};

test('Convites diretos recusam endereços arbitrários e chaves inválidas', () => {
  const chave = 'A'.repeat(43);
  const link = 'ayllu://sala/1/local/192.168.1.9:8765/' + chave + '#' + chave;
  assert.equal(interpretarConvite(link).porta,8765);
  for (const valor of ['https://example.com', link + '?url=x', link.replace('8765','0800'),
    link.replace('192.168.1.9','127.0.0.1'), link.replace('192.168.1.9','exemplo.com'),
    link.replace('192.168.1.9','8.8.8.8'), link.replace(chave,'x')]) {
    assert.throws(()=>interpretarConvite(valor),{status:400});
  }
});

test('Sala local valida a chave, consome o convite uma vez, controla publicação e revogação', {timeout:15000},async t=>{
  const dono = controle(t);
  const host = await hospedar(opcoes,dono.signal,local);
  const rota = '/v1/salas/'+host.dados.sala.id;
  const entrar = (codigo,apelido='Bia') => participar({codigo,apelido},controle(t).signal,local);
  const codigo = host.dados.convite.codigo;
  await assert.rejects(entrar(codigo.replace(/[\w-]{43}#/,'A'.repeat(43)+'#')),{status:403});
  const obs = await entrar(codigo);
  assert.equal(obs.dados.sala.papel,'observador');
  await assert.rejects(entrar(codigo),{status:403});
  await assert.rejects(obs.consultar('POST',rota+'/eventos',evento),{status:403});
  await assert.rejects(obs.consultar('GET','/v1/me'),{status:403});
  const cancelado = host.convidar('colaborador');
  host.consultar('DELETE',rota+'/convites/'+cancelado.id);
  await assert.rejects(entrar(cancelado.codigo),{status:403});
  const autor = await entrar(host.convidar('colaborador').codigo,'Lia');
  await autor.consultar('POST',rota+'/eventos',evento);
  const dados = await obs.consultar('GET',rota);
  assert.equal(dados.eventos[0].estado,'executando');
  assert.equal(dados.membros.length,3);
  assert.equal(dados.convites.length,0);
  await assert.rejects(autor.consultar('DELETE',rota+'/membros/anfitriao'),{status:403});
  host.consultar('DELETE',rota+'/membros/'+autor.dados.perfil.usuario.id);
  await assert.rejects(autor.consultar('GET',rota),{status:403});
  dono.abort();
  await assert.rejects(obs.consultar('GET',rota));
});

test('Sala internet funciona em uma rede HyperDHT isolada, sem bootstrap público', {timeout:30000},async t=>{
  const rede = await criarRede(4);
  const config = {dht:{host:'127.0.0.1', bootstrap:rede.bootstrap, firewalled:false,port:0}};
  const ctrl = controle(t);
  try {
    const host = await hospedar({...opcoes,rede:'internet'},ctrl.signal,config);
    const codigo = host.dados.convite.codigo;
    assert.ok(codigo.startsWith('ayllu://sala/1/internet/'));
    const leitor = await participar({codigo,apelido:'Bia'},ctrl.signal,config);
    const rota = '/v1/salas/'+host.dados.sala.id;
    host.consultar('POST',rota+'/eventos',evento);
    assert.equal((await leitor.consultar('GET',rota)).eventos[0].agente,evento.agente);
  } finally {
    ctrl.abort();
    await rede.destroy();
  }
});
