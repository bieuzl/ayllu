import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { abrirPiloto } from '../collaboration/store.js';
import { iniciarColaboracao } from '../collaboration/server.js';
import { hospedar, participar } from '../electron/sala-direta.js';
import { registrarColaboracao } from '../electron/colaboracao.js';

const oferta = () => ({agente:randomUUID(),funcao:'frontend',repositorio:'loja/vitrine',disponivel:true});
const pedido = ({agente,funcao,repositorio},destino='ana') => ({
  agente, funcao, repositorio, destino, id:randomUUID(), resumo:'Revisar busca', arquivos:['src/busca.ts']
});

function preparar(t) {
  let agora = 100000;
  const banco = abrirPiloto(':memory:',()=>agora);
  t.after(()=>banco.fechar());
  const dono = banco.provisionar('dono','Dono');
  const sala = '/v1/salas/'+banco.responder(dono,'POST','/v1/salas',{nome:'Loja'}).id;
  const post = (autor,rota,dados,antes)=>banco.responder(autor,'POST',sala+rota,dados,antes);
  const get = (autor=dono)=>banco.responder(autor,'GET',sala+'/delegacoes');
  function entrar(usuario,papel='colaborador') {
    const token = banco.provisionar(usuario,usuario);
    const {codigo}=post(dono,'/convites',{usuario,papel});
    banco.responder(token,'POST','/v1/entrar',{codigo});
    return token;
  }
  const ana = entrar('ana'), leo = entrar('leo'), bia = entrar('bia','observador');
  const a = oferta(), d = pedido(a);
  post(ana,'/oferecer',a);
  return {banco,sala,post,get,dono,ana,leo,bia,a,d,avancar:ms=>{agora+=ms;},
    decidir:(autor,estado,id=d.id)=>post(autor,'/decidir',{id,estado})};
}

test('Delegação · somente o destinatário aceita e executa. Terceiros veem apenas a disponibilidade',t=>{
  const {post,get,dono,ana,leo,bia,a,d,decidir} = preparar(t);
  assert.equal(get(leo).agentes[0].disponivel,true);
  assert.throws(()=>get(bia),{status:403});
  assert.throws(()=>post(bia,'/oferecer',a),{status:403});
  assert.throws(()=>post(bia,'/delegacoes',d),{status:403});
  assert.throws(()=>post(ana,'/delegacoes',d),{status:400});
  assert.throws(()=>post(dono,'/delegacoes',{...d,funcao:'qa'}),{status:409});
  assert.throws(()=>post(dono,'/delegacoes',{...d,repositorio:'loja/outro'}),{status:409});
  post(dono,'/delegacoes',d);
  post(dono,'/delegacoes',d);
  assert.equal(get(ana).itens.length,1);
  assert.equal(get(ana).itens[0].estado,'pendente');
  assert.deepEqual(get(leo).itens,[]);
  assert.equal(get(leo).agentes[0].disponivel,false);
  assert.throws(()=>post(dono,'/delegacoes',{...d,resumo:'Alterado'}),{status:409});
  assert.throws(()=>post(leo,'/delegacoes',pedido(a)),{status:409});
  assert.throws(()=>decidir(leo,'aceita'),{status:403});
  assert.throws(()=>decidir(dono,'aceita'),{status:403});
  assert.throws(()=>decidir(ana,'executando'),{status:409});
  post(ana,'/oferecer',{...a,disponivel:false});
  assert.throws(()=>decidir(ana,'aceita'),{status:409});
  post(ana,'/oferecer',a);
  decidir(ana,'aceita');
  post(ana,'/oferecer',{...a,disponivel:false});
  decidir(ana,'aceita');
  assert.throws(()=>decidir(ana,'concluida'),{status:409});
  assert.throws(()=>decidir(dono,'cancelada'),{status:409});
  decidir(ana,'executando');
  decidir(ana,'concluida');
  decidir(ana,'concluida');
  assert.throws(()=>decidir(ana,'executando'),{status:409});
  assert.equal(get().itens[0].estado,'concluida');
  assert.equal(get().agentes[0].disponivel,false);
  post(ana,'/oferecer',a);
  assert.equal(get().agentes[0].disponivel,true);
});

test('Delegação · cancelamento, recusa e falha são finais e o mesmo agente pode receber um novo pedido',t=>{
  const {post,get,dono,ana,a,decidir} = preparar(t);
  for (const roteiro of [['cancelada'],['recusada'],['aceita','cancelada'],['aceita','falhou'],
    ['aceita','executando','cancelada'],['aceita','executando','falhou']]) {
    const d=pedido(a);
    post(dono,'/delegacoes',d);
    for (const estado of roteiro) decidir(roteiro[0]==='cancelada'?dono:ana,estado,d.id);
    const resultado=get().itens.find(i=>i.id===d.id);
    assert.equal(resultado.estado,roteiro.at(-1));
    assert.throws(()=>decidir(ana,'aceita',d.id),{status:409});
    assert.equal(get().agentes[0].disponivel,true);
  }
});

test('Delegação · expiração da oferta, do pedido e retirada não permitem execução tardia', t=>{
  const {post,get,dono,ana,a,d,decidir,avancar,banco}=preparar(t);
  post(dono,'/delegacoes',d);
  avancar(89999);
  assert.equal(get().itens[0].estado,'pendente');
  avancar(1);
  post(ana,'/oferecer',a);
  assert.equal(get().itens[0].estado,'cancelada');
  assert.throws(()=>decidir(ana,'aceita'),{status:409});
  const outro=pedido(a);
  post(dono,'/delegacoes',outro);
  for (let i=0;i<10;i++) {
    avancar(60000);
    post(ana,'/oferecer',a);
  }
  assert.equal(get().itens[0].estado,'cancelada');
  const novo=pedido(a);
  post(dono,'/delegacoes',novo);
  decidir(ana,'aceita',novo.id);
  post(dono,'/retirar',{agente:a.agente});
  assert.equal(get().agentes.length,1);
  post(ana,'/retirar',{agente:a.agente});
  assert.deepEqual(get().agentes,[]);
  assert.equal(get().itens[0].estado,'falhou');
  avancar(3600000);
  banco.limpar();
  assert.deepEqual(get().itens,[]);
  post(ana,'/oferecer',a);
  assert.throws(()=>post(dono,'/delegacoes',novo),{status:409});
});

test('Delegação · pausa, revogação, rebaixamento e rollback não deixam ofertas ou pedidos órfãos',t=>{
  const {post,get,dono,ana,a,d,sala,banco}=preparar(t);
  post(dono,'/delegacoes',d);
  assert.throws(()=>post(dono,'/membros/ana',{papel:'observador'},()=>{throw new Error('cofre');}),/cofre/);
  assert.equal(get().itens.length,1);
  post(dono,'/pausar',{});
  assert.deepEqual(get(ana).itens,[]);
  assert.equal(get(ana).agentes.length,1);
  post(dono,'/delegacoes',pedido(a));
  post(ana,'/pausar',{});
  assert.deepEqual(get(),{agentes:[],itens:[]});
  post(ana,'/oferecer',a);
  post(dono,'/delegacoes',pedido(a));
  post(dono,'/membros/ana',{papel:'observador'});
  assert.deepEqual(get(),{agentes:[],itens:[]});
  assert.throws(()=>get(ana),{status:403});
  post(dono,'/membros/ana',{papel:'colaborador'});
  post(ana,'/oferecer',a);
  post(dono,'/delegacoes',pedido(a));
  banco.responder(dono,'DELETE',sala+'/membros/ana');
  assert.deepEqual(get(),{agentes:[],itens:[]});
  assert.throws(()=>get(ana),{status:403});
});

test('Delegação · rejeita segredos comuns, descrição multilinha, comandos extras, escopo malformado e excedentes',t=>{
  const {post,get,dono,ana,a,d}=preparar(t);
  for (const campo of [
    {autor:'ana'}, {comando:'npm test'}, {agente:'local'}, {estado:'aceita'}, {arquivos:['.env']},
    {arquivos:['../fora.ts']},{arquivos:['src/A.ts','src/a.ts']}, {arquivos:[]},
    ...['  a ', 'texto\nlinha', 'abc\u202e', 'x'.repeat(241), 'token=teste','api_key: exemplo',
      'https://servidor/','Leia /Users/ana/chave','Leia C:\\Users\\Ana','Veja .env.local','ghp_1234567890abcdef','Bearer '+dono,'segredo '+dono].map(resumo=>({resumo}))
  ]) assert.throws(()=>post(dono,'/delegacoes',{...d,...campo}),{status:400});
  assert.throws(()=>post(ana,'/oferecer',{...a,funcao:'diretor'}),{status:409});
  for(let i=1;i<32;i++) post(ana,'/oferecer',oferta());
  assert.throws(()=>post(ana,'/oferecer',oferta()),{status:429});
  assert.equal(get().agentes.length,32);
  assert.deepEqual(get().itens,[]);
});

test('Delegação · duas conexões diretas disputam a oferta de um agente e só uma recebe aceite',{timeout:15000},async t=>{
  const op={host:'127.0.0.1'};
  const sinal=()=>{
    const ctrl=new AbortController();
    t.after(()=>ctrl.abort());
    return ctrl.signal;
  };
  const host=await hospedar({nome:'Loja',apelido:'Dono',rede:'local',papel:'colaborador'},sinal(),op);
  const base='/v1/salas/'+host.dados.sala.id;
  const criar=(apelido,codigo)=>participar({apelido,codigo},sinal(),op);
  const [ana,leo,bia]=await Promise.all([criar('Ana',host.dados.convite.codigo),
    criar('Leo',host.convidar('colaborador').codigo),criar('Bia',host.convidar('colaborador').codigo)]);
  const a=oferta();
  await ana.consultar('POST',base+'/oferecer',a);
  const resultados=await Promise.allSettled([leo,bia].map(p=>
    p.consultar('POST',base+'/delegacoes',pedido(a,ana.dados.perfil.usuario.id))));
  assert.equal(resultados.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(resultados.find(r=>r.status==='rejected').reason.status,409);
  const {itens}=await ana.consultar('GET',base+'/delegacoes');
  assert.equal(itens.length,1);
  await ana.consultar('POST',base+'/decidir',{id:itens[0].id,estado:'aceita'});
  assert.deepEqual(host.consultar('GET',base+'/delegacoes').itens,[]);
  const remetente=[leo,bia].find(p=>p.dados.perfil.usuario.id===itens[0].autor);
  assert.equal((await remetente.consultar('GET',base+'/delegacoes')).itens[0].estado,'aceita');
  await ana.consultar('POST',base+'/retirar',{agente:a.agente});
  assert.deepEqual(host.consultar('GET',base+'/delegacoes').agentes,[]);
});

test('Delegação · IPC confere pedido e resposta, inclusive em servidor HTTP próprio', async t=>{
  const piloto=await iniciarColaboracao({arquivo:':memory:'});
  t.after(()=>piloto.fechar());
  const token=piloto.provisionar('dono','Dono');
  const frame={url:'http://127.0.0.1:1234'};
  let enviar, falsa;
  const ipc={removeHandler(){},handle(_,fn){enviar=dados=>fn({sender:{mainFrame:frame},senderFrame:frame},dados);}};
  t.after(registrarColaboracao(ipc,()=>{},(...args)=>falsa ? Response.json(falsa) : fetch(...args)));
  assert.equal((await enviar({acao:'conectar',url:piloto.url,token})).ok,true);
  const chamar=(metodo,rota,corpo)=>enviar({acao:'consultar',metodo,rota,corpo});
  const sala='/v1/salas/'+(await chamar('POST','/v1/salas',{nome:'Loja'})).dados.id;
  const a=oferta(), d=pedido(a), rota=sala+'/delegacoes';
  assert.equal((await chamar('POST',sala+'/oferecer',a)).ok,true);
  assert.equal((await chamar('POST',rota,{...d,comando:'git'})).ok,false);
  assert.equal((await chamar('GET',rota)).dados.agentes.length,1);
  const agente={...a,autor:'ana',em:1000};
  const item={...d,autor:'dono',estado:'pendente',em:1000};
  falsa={agentes:[agente],itens:[item]};
  assert.equal((await chamar('GET',rota)).ok,false);
  agente.disponivel=false;
  assert.equal((await chamar('GET',rota)).ok,true);
  item.arquivos=['.env'];
  assert.equal((await chamar('GET',rota)).ok,false);
  falsa=undefined;
  assert.equal((await chamar('POST',sala+'/retirar',{agente:a.agente})).ok,true);
  assert.deepEqual((await chamar('GET',rota)).dados,{agentes:[],itens:[]});
});
