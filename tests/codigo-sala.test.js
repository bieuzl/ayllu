import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirPiloto } from '../collaboration/store.js';
import { iniciarColaboracao } from '../collaboration/server.js';
import { hospedar, participar } from '../electron/sala-direta.js';
import { registrarColaboracao } from '../electron/colaboracao.js';
import { codigoDaSala, publicacaoCodigo } from '../collaboration/codigo.js';

const item = () => ({
  id:randomUUID(), repositorio:'equipe/loja', branch:'feature/carrinho', commit:'b'.repeat(40),
  arquivos:['src/páginas/Carrinho.tsx','src/carrinho.test.js'], parcial:false, pr:47, funcao:'frontend'
});
const aprovar = ({ id }) => ({ id, decisao:'aprovado' });

function abrir(t, arquivo = ':memory:') {
  let agora = 100000;
  const banco = abrirPiloto(arquivo, () => agora);
  t.after(() => banco.fechar());
  const dono = banco.provisionar('dono','Dono');
  const sala = '/v1/salas/' + banco.responder(dono,'POST','/v1/salas',{nome:'Loja'}).id;
  const chamar = (token, metodo, recurso, dados, gravar) => banco.responder(token, metodo, sala+recurso, dados, gravar);
  function convidar(usuario, papel='colaborador') {
    const token = banco.provisionar(usuario,usuario);
    const {codigo} = chamar(dono,'POST','/convites',{usuario,papel});
    banco.responder(token,'POST','/v1/entrar',{codigo});
    return token;
  }
  return {
    dono, sala, chamar, convidar, banco,
    listar: () => codigoDaSala.parse(chamar(dono,'GET','/codigo')).itens,
    avancar: ms => { agora += ms; }
  };
}

test('Código · parecer acompanha versão e autor, nunca um apelido ou só a branch', t => {
  const { dono, chamar, convidar, listar, avancar } = abrir(t);
  const ana = convidar('ana'), observador = convidar('leo','observador');
  const publicado = item();
  chamar(ana,'POST','/codigo',publicado);
  assert.deepEqual(chamar(observador,'GET','/codigo'), {itens:[{...publicado, autor:'ana', em:100000, pareceres:[]}]});
  assert.throws(() => chamar(observador,'POST','/codigo',item()), {status:403});
  assert.throws(() => chamar(observador,'POST','/pareceres',aprovar(publicado)), {status:403});
  assert.throws(() => chamar(ana,'POST','/pareceres',aprovar(publicado)), {status:403});
  assert.throws(() => chamar(dono,'POST','/pareceres',{...aprovar(publicado), autor:'ana'}), {status:400});
  assert.throws(() => chamar(dono,'POST','/codigo',publicado), {status:409});
  assert.throws(() => chamar(ana,'POST','/codigo',{...publicado, arquivos:[]}), {status:409});
  chamar(dono,'POST','/pareceres',aprovar(publicado));
  avancar(89999);
  chamar(ana,'POST','/codigo',publicado);
  assert.deepEqual(listar()[0].pareceres, [{autor:'dono', em:100000, decisao:'aprovado'}]);
  chamar(dono,'POST','/pareceres',{id:publicado.id,decisao:'ajustes'});
  assert.deepEqual(listar()[0].pareceres, [{autor:'dono', em:189999, decisao:'ajustes'}]);
  const novo = item();
  chamar(ana,'POST','/codigo',novo);
  assert.deepEqual(listar()[0].pareceres, []);
  assert.throws(() => chamar(dono,'POST','/pareceres',aprovar(publicado)), {status:409});
  assert.throws(() => chamar(ana,'POST','/codigo',publicado), {status:409});
  avancar(90000);
  assert.deepEqual(listar(), []);
  assert.throws(() => chamar(ana,'POST','/codigo',novo), {status:409});
});

test('Código · pausa, retirada, mudança de papel, revogação e falha de gravação mantêm as garantias da sala', t => {
  const { dono, chamar, convidar, listar, banco, sala } = abrir(t);
  const ana = convidar('ana');
  const a = item(), b = item();
  chamar(dono,'POST','/codigo',a);
  chamar(ana,'POST','/codigo',b);
  chamar(ana,'POST','/pareceres',aprovar(a));
  chamar(dono,'POST','/pareceres',aprovar(b));
  const antes = listar();
  assert.throws(() => chamar(dono,'DELETE','/membros/ana',undefined,()=>{ throw new Error('bloqueado'); }), /bloqueado/);
  assert.deepEqual(listar(), antes);
  const outra = '/v1/salas/' + banco.responder(dono,'POST','/v1/salas',{nome:'Outra'}).id;
  assert.deepEqual(banco.responder(dono,'GET',outra+'/codigo'), {itens:[]});
  assert.throws(() => banco.responder(dono,'POST',outra+'/pareceres',aprovar(b)), {status:409});
  chamar(dono,'POST','/membros/ana',{papel:'observador'});
  assert.equal(listar().length,1);
  assert.deepEqual(listar()[0].pareceres,[]);
  assert.throws(() => chamar(ana,'POST','/codigo',item()), {status:403});
  chamar(dono,'POST','/membros/ana',{papel:'colaborador'});
  chamar(ana,'POST','/codigo',item());
  chamar(ana,'POST','/pausar',{});
  assert.equal(listar().length,1);
  chamar(ana,'POST','/codigo',item());
  chamar(ana,'POST','/pareceres',aprovar(a));
  chamar(dono,'DELETE','/membros/ana');
  assert.deepEqual(listar()[0].pareceres,[]);
  assert.throws(() => banco.responder(ana,'GET',sala+'/codigo'), {status:403});
  chamar(dono,'DELETE','/codigo');
  assert.deepEqual(listar(),[]);
});

test('Código · dados sensíveis, caminhos indevidos, campos inesperados e listas grandes são recusados', t => {
  const { dono, chamar, listar } = abrir(t);
  for (const arquivo of ['../fora','/etc/passwd','C:\\dados','./segredo','a//b','src/.env.local','x/.git/config',
    'segredo.pem','src/credentials.json','src/.. /x','a/\u202eb','a/\uff0e\uff0e/b','ghp_'+'1'.repeat(24),dono]) {
    assert.throws(() => chamar(dono,'POST','/codigo',{...item(),arquivos:[arquivo]}), {status:400}, arquivo);
  }
  for (const alteracao of [{autor:'leo'},{funcao:'console'},{conteudo:'texto'},{pr:-1},{repositorio:'https://github.com/org/repo'},
    {branch:'a/../b'},{branch:'main\n'},{branch:'refs/x.lock'},{commit:'abc'},{arquivos:['a','a']},
    {arquivos:Array.from({length:33},(_,i)=>''+i)},{arquivos:Array.from({length:12},(_,i)=>i+'x'.repeat(100))}]) {
    assert.equal(publicacaoCodigo.safeParse({...item(),...alteracao}).success,false);
  }
  assert.deepEqual(listar(),[]);
});

test('Código · somente em memória mesmo com servidor persistente', t => {
  const dir = mkdtempSync(join(tmpdir(),'ayllu-codigo-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const arquivo = join(dir,'piloto.sqlite');
  const {dono,chamar,convidar,sala} = abrir(t,arquivo);
  const ana = convidar('ana');
  const dado = item();
  chamar(dono,'POST','/codigo',dado);
  chamar(ana,'POST','/pareceres',aprovar(dado));
  const outro = abrirPiloto(arquivo);
  try {
    assert.deepEqual(outro.responder(dono,'GET',sala+'/codigo'),{itens:[]});
    for (const campo of [dado.id,dado.branch,dado.repositorio,...dado.arquivos]) assert.equal(readFileSync(arquivo).includes(campo),false);
  } finally { outro.fechar(); }
});

test('Código · HTTP e IPC validam os dois sentidos sem entregar rotas ou conteúdo arbitrários', async t => {
  const piloto = await iniciarColaboracao({arquivo:':memory:'});
  t.after(()=>piloto.fechar());
  const token = piloto.provisionar('maria','Maria');
  let enviar, respostaMalformada=false;
  const evento={senderFrame:{url:'http://127.0.0.1:333'},sender:{}};
  evento.sender.mainFrame=evento.senderFrame;
  const ipc={removeHandler(){},handle(_,fn){enviar=dados=>fn(evento,dados);}};
  t.after(registrarColaboracao(ipc,()=>{},(...args)=>respostaMalformada ?
    Response.json({itens:[{...item(),em:1,autor:'maria',pareceres:[],diff:'privado'}]}) : fetch(...args)));
  assert.equal((await enviar({acao:'conectar',url:piloto.url,token})).ok,true);
  const chamada=(metodo,rota,corpo)=>enviar({acao:'consultar',metodo,rota,corpo});
  const sala='/v1/salas/'+(await chamada('POST','/v1/salas',{nome:'Loja'})).dados.id;
  const caminho=sala+'/codigo';
  const publicar=item();
  assert.equal((await chamada('POST',caminho,publicar)).ok,true);
  assert.equal((await chamada('GET',caminho)).dados.itens[0].id,publicar.id);
  assert.equal((await chamada('POST',sala+'/pareceres',aprovar(publicar))).status,403);
  assert.equal((await chamada('POST',caminho,{...item(),conteudo:'texto'})).ok,false);
  assert.equal((await chamada('GET',caminho+'/../codigo')).ok,false);
  respostaMalformada=true;
  assert.equal((await chamada('GET',caminho)).ok,false);
  respostaMalformada=false;
  assert.equal((await chamada('DELETE',caminho)).ok,true);
  assert.deepEqual((await chamada('GET',caminho)).dados,{itens:[]});
});

test('Código · transporte direto entrega mais de 16 KiB e permite nova consulta', {timeout:15000}, async t => {
  const local={host:'127.0.0.1'};
  const sinal=()=>{
    const ctrl=new AbortController();
    t.after(()=>ctrl.abort());
    return ctrl.signal;
  };
  const host=await hospedar({nome:'Loja',apelido:'Dono',rede:'local',papel:'colaborador'},sinal(),local);
  const sala = '/v1/salas/'+host.dados.sala.id;
  const codigo = sala+'/codigo';
  const publicado = item();
  host.consultar('POST',codigo,publicado);
  let visita;
  for(let i=0;i<14;i++) {
    visita=await participar({apelido:'Pessoa '+i,codigo:host.convidar('colaborador').codigo},sinal(),local);
    await visita.consultar('POST',codigo,{...item(),arquivos:Array.from({length:5},(_,j)=>j+'x'.repeat(210))});
  }
  const {itens} = codigoDaSala.parse(await visita.consultar('GET',codigo));
  assert.equal(itens.length,15);
  assert.ok(Buffer.byteLength(JSON.stringify(itens))>16384);
  await visita.consultar('POST',sala+'/pareceres',aprovar(publicado));
  await visita.consultar('DELETE',codigo);
  const outra = await visita.consultar('GET',codigo);
  assert.equal(outra.itens.length,14);
  assert.equal(outra.itens.find(i=>i.id===publicado.id).pareceres[0].decisao,'aprovado');
});

test('Código · sala cheia cabe em uma resposta e restringe novas publicações e pareceres', t => {
  const { dono, chamar, convidar, listar } = abrir(t);
  const autores = [dono,...Array.from({length:32},(_,i)=>convidar('autor'+i+'x'.repeat(31)))];
  const lista = autores.slice(0,32).map(()=>({
    ...item(), arquivos:Array.from({length:6},(_,i)=>i+'x'.repeat(195)),
    branch:'á'.repeat(160), repositorio:'owner/'+'r'.repeat(96)
  }));
  for (const [i,publicado] of lista.entries()) {
    chamar(autores[i],'POST','/codigo',publicado);
    for (const revisor of autores) {
      if (revisor !== autores[i]) chamar(revisor,'POST','/pareceres',aprovar(publicado));
    }
  }
  const itens = listar();
  assert.equal(itens.length,32);
  assert.equal(itens[0].pareceres.length,32);
  assert.ok(Buffer.byteLength(JSON.stringify({itens})) + 96 < 256 * 1024);
  assert.throws(()=>chamar(autores.at(-1),'POST','/codigo',item()),{status:429});
  assert.throws(()=>chamar(convidar('extra'),'POST','/pareceres',aprovar(lista[0])),{status:429});
  chamar(autores.at(-1),'POST','/pareceres',{id:lista[0].id, decisao:'ajustes'});
  chamar(dono,'POST','/codigo',item());
  assert.equal(listar().length,32);
});
