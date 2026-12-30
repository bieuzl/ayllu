import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { criarUsoDiario } from '../build-ts/src/services/daily-usage.js';
import { criarFilaProjeto, adicionarPedido } from '../build-ts/src/services/project-queue.js';

test('Limites diários persistem, incluem falhas e separam chamadas que atravessam a meia-noite',t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  let hora=new Date(2026,11,31,23,59);
  const limites={chamadasDia:2,tokensDia:100};
  const iniciar=()=>criarUsoDiario(db,()=>limites,()=>hora);
  let uso=iniciar();
  uso.reservar();
  const concluir=uso.reservar();
  assert.throws(()=>uso.reservar(),/diário/);
  assert.equal(iniciar().resumo().chamadas,2);
  hora=new Date(2027,0,1,0,0);
  assert.equal(uso.resumo().bloqueado,false);
  concluir(120);
  assert.equal(uso.resumo().tokens,0);
  uso.reservar()(100);
  uso=iniciar();
  assert.equal(uso.resumo().tokens,100);
  assert.throws(()=>uso.reservar(),/diário/);
  limites.tokensDia=0;
  uso.reservar()(300);
  assert.equal(uso.resumo().bloqueado,true);
  uso.limpar();
  assert.equal(uso.resumo().chamadas,0);
});

test('Fila mantém o próximo pedido intacto até a renovação do limite',async t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const cfg={chamadasDia:1};
  const uso=criarUsoDiario(db,()=>cfg);
  const rt={fila:[],filaVersao:0,rodando:false};
  const executados=[];
  const iniciar=criarFilaProjeto({
    executar:async(_,item)=>{uso.reservar()(10); executados.push(item.texto);},
    podeIniciar:()=>!uso.resumo().bloqueado,
    aoAtualizar:()=>{},aoFalhar:()=>assert.fail('falha inesperada')
  });
  adicionarPedido(rt,{texto:'primeiro'});
  adicionarPedido(rt,{texto:'segundo'});
  await iniciar(rt);
  assert.deepEqual(executados,['primeiro']);
  assert.equal(rt.fila[0].texto,'segundo');
  cfg.chamadasDia=2;
  await iniciar(rt);
  assert.deepEqual(executados,['primeiro','segundo']);
  db.exec('DROP TABLE uso_diario');
  cfg.chamadasDia=0;
  assert.throws(()=>uso.reservar(),/gravar/);
  assert.equal(uso.resumo().falha,true);
});
