import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirPiloto } from '../collaboration/store.js';
import { iniciarColaboracao } from '../collaboration/server.js';
import { novaReserva, reservasDaSala } from '../collaboration/coordenacao.js';
import { hospedar, participar } from '../electron/sala-direta.js';
import { registrarColaboracao } from '../electron/colaboracao.js';

const reserva = (...arquivos) => ({
  id:randomUUID(), agente:randomUUID(), funcao:'frontend', repositorio:'equipe/loja', arquivos
});
const liberar = r => ({id:r.id});

function preparar(t, arquivo=':memory:') {
  let agora=100000;
  const banco=abrirPiloto(arquivo,()=>agora);
  t.after(()=>banco.fechar());
  const dono=banco.provisionar('dono','Dono');
  const sala='/v1/salas/'+banco.responder(dono,'POST','/v1/salas',{nome:'Loja'}).id;
  const pedir=(autor,metodo,recurso,dados,confirmar)=>banco.responder(autor,metodo,sala+recurso,dados,confirmar);
  function entrar(usuario,papel='colaborador') {
    const token=banco.provisionar(usuario,usuario);
    const {codigo}=pedir(dono,'POST','/convites',{usuario,papel});
    banco.responder(token,'POST','/v1/entrar',{codigo});
    return token;
  }
  return {
    banco,sala,dono,pedir,entrar,avancar:ms=>{agora+=ms;},
    ler:(autor=dono)=>reservasDaSala.parse(pedir(autor,'GET','/reservas')).itens,
    reservar:(autor,grupo)=>pedir(autor,'POST','/reservas',grupo),
    soltar:(autor,grupo)=>pedir(autor,'POST','/liberar',liberar(grupo))
  };
}

test('Reservas · ordem FIFO por interseção, grupos indivisíveis e promoção após liberar',t=>{
  const { dono, reservar, ler, entrar, soltar, avancar }=preparar(t);
  const ana=entrar('ana'), leo=entrar('leo');
  const a=reserva('src/Café.js'), b=reserva('src/cafe\u0301.js','src/menu.ts'), c=reserva('src/MENU.ts');
  const d=reserva('src/fora.ts'), e={...reserva('src/menu.ts'),repositorio:'equipe/outro'};
  reservar(dono,a);
  reservar(ana,b);
  reservar(leo,c);
  reservar(dono,d);
  reservar(dono,e);
  avancar(500);
  reservar(dono,a);
  const lista=ler();
  assert.deepEqual(lista.map(i=>i.id),[a.id,b.id,c.id,d.id,e.id]);
  assert.deepEqual(lista.map(i=>i.estado),['ativa','fila','fila','ativa','ativa']);
  assert.deepEqual(lista.map(i=>i.bloqueios),[[],[a.id],[b.id],[],[]]);
  assert.equal(lista[0].em,100500);
  soltar(dono,a);
  soltar(dono,a);
  assert.deepEqual(ler().map(i=>i.estado),['ativa','fila','ativa','ativa']);
  soltar(ana,b);
  assert.deepEqual(ler().map(i=>i.estado),['ativa','ativa','ativa']);
});

test('Reservas · expiração e cancelamento não permitem reativação por pacotes atrasados',t=>{
  const { dono, reservar, ler, entrar, soltar, avancar, banco }=preparar(t);
  const ana=entrar('ana');
  const a=reserva('a'), b=reserva('b'), c=reserva('a','b'), d=reserva('a');
  reservar(dono,a);
  reservar(dono,b);
  reservar(ana,c);
  reservar(ana,d);
  assert.deepEqual(ler().map(r=>r.bloqueios),[[],[],[a.id,b.id],[a.id,c.id]]);
  assert.throws(()=>reservar(ana,{...c,arquivos:['outro']}),{status:409});
  assert.throws(()=>reservar(ana,{...c,id:randomUUID()}),{status:409});
  assert.throws(()=>reservar(dono,c),{status:409});
  assert.throws(()=>soltar(dono,c),{status:403});
  soltar(ana,c);
  assert.deepEqual(ler().at(-1).bloqueios,[a.id]);
  assert.throws(()=>reservar(ana,c),{status:409});
  avancar(89999);
  reservar(ana,d);
  assert.equal(ler().at(-1).estado,'fila');
  avancar(1);
  assert.throws(()=>reservar(dono,a),{status:409});
  assert.deepEqual(ler().map(r=>r.estado),['ativa']);
  avancar(90000);
  banco.limpar();
  assert.deepEqual(ler(),[]);
  assert.throws(()=>reservar(ana,d),{status:409});
});

test('Reservas · pausa, revogação e rebaixamento liberam arquivos. Falha do cofre mantém a posição',t=>{
  const { dono, reservar, ler, entrar, soltar, pedir }=preparar(t);
  const ana=entrar('ana'), leo=entrar('leo','observador');
  const a=reserva('a'), b=reserva('a');
  reservar(ana,a);
  reservar(dono,b);
  const antes=ler(leo);
  assert.equal(antes[1].estado,'fila');
  assert.throws(()=>reservar(leo,reserva('b')),{status:403});
  assert.throws(()=>soltar(leo,a),{status:403});
  assert.throws(()=>pedir(dono,'DELETE','/membros/ana',undefined,()=>{throw new Error('falha cofre');}),/falha cofre/);
  assert.deepEqual(ler(),antes);
  pedir(ana,'POST','/pausar',{});
  assert.deepEqual(ler().map(i=>i.estado),['ativa']);
  assert.throws(()=>reservar(ana,a),{status:409});
  const c=reserva('c');
  reservar(ana,c);
  pedir(dono,'POST','/membros/ana',{papel:'observador'});
  assert.deepEqual(ler().map(i=>i.id),[b.id]);
  assert.throws(()=>reservar(ana,reserva('d')),{status:403});
  pedir(dono,'POST','/membros/ana',{papel:'colaborador'});
  assert.throws(()=>reservar(ana,c),{status:409});
  reservar(ana,reserva('c'));
  pedir(dono,'DELETE','/membros/ana');
  assert.throws(()=>ler(ana),{status:403});
  assert.deepEqual(ler().map(i=>i.id),[b.id]);
});

test('Reservas · listas inválidas, nomes inseguros, dados privados e estados inconsistentes não passam',t=>{
  const { dono, reservar, ler, pedir }=preparar(t);
  const a=reserva('src/app.ts');
  for (const extra of [
    {autor:'outro'},{pedido:'privado'},{agente:'alpha'},{funcao:'terminal'},{repositorio:'https://github.com/loja'},
    {arquivos:[]},{arquivos:['a','A']},{arquivos:['a','a']},{arquivos:[dono]},
    {arquivos:Array.from({length:13},(_,i)=>''+i)},{arquivos:Array.from({length:5},(_,i)=>i+'x'.repeat(200))},
    ...['src/.env','..','/home/teste','C:\\dados','src/.git/config','../x','chave.pem','src/credenciais.key','\u202ejs'].map(x=>({arquivos:[x]}))
  ]) assert.throws(()=>reservar(dono,{...a,...extra}),{status:400});
  assert.throws(()=>pedir(dono,'GET','/reservas',{}),{status:400});
  assert.throws(()=>pedir(dono,'POST','/liberar',a),{status:400});
  reservar(dono,a);
  reservar(dono,reserva('src/app.ts'));
  const [ativa,fila]=ler();
  assert.equal(reservasDaSala.safeParse({itens:[ativa,{...fila,estado:'ativa',bloqueios:[]}]}).success,false);
  assert.equal(reservasDaSala.safeParse({itens:[ativa,ativa]}).success,false);
  assert.equal(reservasDaSala.safeParse({itens:[ativa,{...fila,bloqueios:[randomUUID()]}]}).success,false);
  assert.equal(reservasDaSala.safeParse({itens:[ativa,{...fila,agente:ativa.agente}]}).success,false);
});

test('Reservas · escopo de sala e banco em memória com capacidade limitada',t=>{
  const dir=mkdtempSync(join(tmpdir(),'ayllu-reservas-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const arquivo=join(dir,'piloto.sqlite');
  const { dono,sala,banco,reservar,ler }=preparar(t,arquivo);
  const nomes=Array.from({length:5},(_,i)=>i+'x'.repeat(189));
  const a=reserva(...nomes);
  reservar(dono,a);
  for(let i=1;i<32;i++) reservar(dono,reserva(...nomes));
  assert.equal(ler().at(-1).bloqueios.length,31);
  assert.throws(()=>reservar(dono,reserva('a')),{status:429});
  reservar(dono,a);
  assert.equal(novaReserva.safeParse(a).success,true);
  assert.ok(Buffer.byteLength(JSON.stringify(ler()))<256*1024);
  const outra='/v1/salas/'+banco.responder(dono,'POST','/v1/salas',{nome:'Outro'}).id;
  assert.deepEqual(banco.responder(dono,'GET',outra+'/reservas'),{itens:[]});
  assert.throws(()=>banco.responder(dono,'POST',outra+'/liberar',liberar(a)),{status:403});
  const reaberto=abrirPiloto(arquivo);
  try {
    assert.deepEqual(reaberto.responder(dono,'GET',sala+'/reservas'),{itens:[]});
    for(const campo of [a.id,a.agente,a.repositorio,...nomes]) assert.equal(readFileSync(arquivo).includes(campo),false);
  } finally { reaberto.fechar(); }
});

test('Reservas · duas conexões diretas concorrentes e saída voluntária', {timeout:15000}, async t=>{
  const op={host:'127.0.0.1'};
  const sinal=()=>{
    const ctrl=new AbortController();
    t.after(()=>ctrl.abort());
    return ctrl.signal;
  };
  const host=await hospedar({nome:'Loja',apelido:'Dono',rede:'local',papel:'colaborador'},sinal(),op);
  const sala='/v1/salas/'+host.dados.sala.id;
  const criar=(apelido,codigo)=>participar({apelido,codigo},sinal(),op);
  const membros=await Promise.all([criar('Ana',host.dados.convite.codigo),criar('Leo',host.convidar('colaborador').codigo)]);
  const pedidos=[reserva('src/menu.ts'),reserva('src/menu.ts')];
  await Promise.all(membros.map((m,i)=>m.consultar('POST',sala+'/reservas',pedidos[i])));
  const itens=reservasDaSala.parse(host.consultar('GET',sala+'/reservas')).itens;
  assert.deepEqual(itens.map(i=>i.estado),['ativa','fila']);
  const [primeiro,segundo]=itens.map(i=>membros.find(m=>m.dados.perfil.usuario.id===i.autor));
  await assert.rejects(segundo.consultar('POST',sala+'/liberar',liberar(itens[0])),{status:403});
  await primeiro.encerrar();
  const lista=await segundo.consultar('GET',sala+'/reservas');
  assert.deepEqual(lista.itens.map(i=>[i.id,i.estado]),[[itens[1].id,'ativa']]);
  await segundo.consultar('POST',sala+'/liberar',liberar(itens[1]));
  assert.deepEqual(host.consultar('GET',sala+'/reservas'),{itens:[]});
});

test('Reservas · validação de entrada e de resposta entre Electron e servidor HTTP',async t=>{
  const piloto=await iniciarColaboracao({arquivo:':memory:'});
  t.after(()=>piloto.fechar());
  const token=piloto.provisionar('dono','Dono');
  const frame={url:'http://127.0.0.1:1234'};
  let enviar, malformada=false;
  const ipc={removeHandler(){},handle(_,fn){enviar=dados=>fn({sender:{mainFrame:frame},senderFrame:frame},dados);}};
  t.after(registrarColaboracao(ipc,()=>{},(...args)=>malformada ? Response.json({itens:[{comando:'git'}]}) : fetch(...args)));
  assert.equal((await enviar({acao:'conectar',url:piloto.url,token})).ok,true);
  const chamar=(metodo,rota,corpo)=>enviar({acao:'consultar',metodo,rota,corpo});
  const sala='/v1/salas/'+(await chamar('POST','/v1/salas',{nome:'Loja'})).dados.id;
  const caminho=sala+'/reservas';
  const grupo=reserva('src/tema.js');
  assert.equal((await chamar('POST',caminho,grupo)).ok,true);
  assert.equal((await chamar('POST',caminho,{...grupo,comando:'git'})).ok,false);
  assert.equal((await chamar('GET',caminho)).dados.itens[0].id,grupo.id);
  malformada=true;
  assert.equal((await chamar('GET',caminho)).ok,false);
  malformada=false;
  assert.equal((await chamar('POST',sala+'/liberar',liberar(grupo))).ok,true);
  assert.deepEqual((await chamar('GET',caminho)).dados,{itens:[]});
});
