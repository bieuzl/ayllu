import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { abrirPiloto } from '../collaboration/store.js';
import { iniciarColaboracao } from '../collaboration/server.js';
import { registrarColaboracao } from '../electron/colaboracao.js';
import { hospedar, participar } from '../electron/sala-direta.js';

const repositorio = 'ayllu/loja-web';
const outro = 'ayllu/estoque';
const local = { host:'127.0.0.1' };

function ipc(t, solicitar) {
  let atender;
  const frame = {url:'http://127.0.0.1:410/'};
  const evento = {senderFrame:frame, sender:{mainFrame:frame}};
  const sair = registrarColaboracao({ removeHandler() {}, handle(_, fn) { atender = fn; } }, ()=>{}, solicitar);
  t.after(sair);
  const enviar = pedido => atender(evento, pedido);
  const consultar = (metodo, rota, corpo) => enviar({acao:'consultar', metodo, rota, corpo});
  return { enviar, consultar, oferta:sair.ofertaGithub };
}

test('Sugestão individual só acompanha o convite de colaborador e some após rebaixamento', t => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'ayllu-repo-sala-'));
  const arquivo = path.join(tmp, 'piloto.db');
  let banco = abrirPiloto(arquivo);
  t.after(()=>{ banco.fechar(); rmSync(tmp,{recursive:true,force:true}); });
  const dono = banco.provisionar('dono', 'Dono');
  const ana = banco.provisionar('ana','Ana');
  const bia = banco.provisionar('bia','Bia');
  const sala = '/v1/salas/' + banco.responder(dono, 'POST', '/v1/salas', {nome:'Loja'}).id;
  const convidar = (papel, repositorio, usuario='ana', token=dono) =>
    banco.responder(token,'POST',sala+'/convites',{usuario,papel,repositorio});
  const entrar = (token, convite) => banco.responder(token, 'POST', '/v1/entrar', {codigo:convite.codigo});
  for (const invalido of ['https://github.com/ayllu/loja','org/.git','org/..','org/repo/extra','ghp_abcdefghijkl/teste',
    'org/ghp_1234567890abcdef','org/repo?token=a', 'org/repo#ref', 'org/repo\n', '-opcao', '.', '/Users/teste/projeto']) {
    assert.throws(()=>convidar('colaborador',invalido),{status:400});
  }
  assert.throws(()=>convidar('observador',repositorio),{status:400});
  const antigo = convidar('colaborador',outro);
  const convite = convidar('colaborador',repositorio);
  assert.throws(()=>entrar(ana,antigo),{status:403});
  assert.equal(JSON.stringify(banco.responder(dono,'GET',sala)).includes(repositorio),false);
  const observador = entrar(bia,convidar('observador',undefined,'bia'));
  assert.equal(Object.hasOwn(observador,'repositorio'),false);
  assert.throws(()=>convidar('colaborador',outro,'ana',bia),{status:403});
  banco.fechar();
  banco = abrirPiloto(arquivo);
  assert.equal(entrar(ana,convite).repositorio,repositorio);
  assert.throws(()=>entrar(ana,convite),{status:403});
  banco.fechar();
  banco = abrirPiloto(arquivo);
  assert.equal(banco.responder(ana,'GET','/v1/me').salas[0].repositorio,repositorio);
  assert.equal(banco.responder(ana,'GET',sala).repositorio,repositorio);
  for (const token of [dono,bia]) assert.equal(JSON.stringify(banco.responder(token,'GET',sala)).includes(repositorio),false);
  banco.responder(dono,'POST',sala+'/membros/ana',{papel:'observador'});
  banco.responder(dono,'POST',sala+'/membros/ana',{papel:'colaborador'});
  assert.equal(banco.responder(ana,'GET',sala).repositorio,undefined);
  banco.responder(dono,'DELETE',sala+'/membros/ana');
  assert.equal(entrar(ana,convidar('colaborador',outro)).repositorio,outro);
  banco.responder(dono,'DELETE',sala+'/membros/ana');
  assert.equal(entrar(ana,convidar('colaborador')).repositorio,undefined);
});

test('Sala direta entrega o repositório depois da entrada, nunca no link, e retoma a sugestão por membro', {timeout:15000}, async t=>{
  const ctrl = () => {
    const c = new AbortController();
    t.after(()=>c.abort());
    return c;
  };
  function cofre() {
    let registro;
    return {...local, memoria:{ler:()=>structuredClone(registro), salvar:r=>{registro=structuredClone(r);}}};
  }
  const anfitriao=cofre(), convidado=cofre();
  const desconectado = Promise.withResolvers();
  convidado.aoDesconectar = desconectado.resolve;
  const a = ctrl();
  const host = await hospedar({nome:'Loja',apelido:'Dono',rede:'local',papel:'colaborador',repositorio},a.signal,anfitriao);
  const rota = '/v1/salas/' + host.dados.sala.id;
  const codigo = host.dados.convite.codigo;
  assert.equal(codigo.includes(repositorio),false);
  assert.throws(()=>host.convidar('observador',repositorio),{status:400});
  const ana = await participar({apelido:'Ana',codigo},ctrl().signal,convidado);
  const bia = await participar({apelido:'Bia',codigo:host.convidar('colaborador',outro).codigo},ctrl().signal,local);
  assert.equal(ana.dados.sala.repositorio,repositorio);
  assert.equal(bia.dados.sala.repositorio,outro);
  assert.equal(JSON.stringify(await bia.consultar('GET',rota)).includes(repositorio),false);
  assert.equal(JSON.stringify(convidado.memoria.ler()).includes(repositorio),false);
  assert.equal(JSON.stringify(anfitriao.memoria.ler()).includes(codigo),false);
  a.abort();
  await desconectado.promise;
  const retomada = await hospedar({retomar:true},ctrl().signal,anfitriao);
  const volta = await participar({retomar:true},ctrl().signal,convidado);
  assert.equal(volta.dados.sala.repositorio,repositorio);
  retomada.consultar('POST',rota+'/membros/'+volta.dados.perfil.usuario.id,{papel:'observador'});
  assert.equal((await volta.consultar('GET',rota)).repositorio,undefined);
  assert.equal(JSON.stringify(anfitriao.memoria.ler()).includes(repositorio),false);
});

test('Autorização no processo principal depende da oferta exata, da sala e do papel atual', async t => {
  const piloto = await iniciarColaboracao({arquivo:':memory:'});
  t.after(()=>piloto.fechar());
  const conectar = async usuario => {
    const c = ipc(t);
    const token = piloto.provisionar(usuario,usuario);
    assert.ok((await c.enviar({acao:'conectar',url:piloto.url,token})).ok);
    return c;
  };
  const dono = await conectar('dono');
  const ana = await conectar('ana');
  const {id} = (await dono.consultar('POST','/v1/salas',{nome:'Loja'})).dados;
  const sala = '/v1/salas/'+id;
  const convidar = papel=>dono.consultar('POST',sala+'/convites',{usuario:'ana',papel,repositorio});
  assert.equal((await convidar('observador')).ok,false);
  const {codigo} = (await convidar('colaborador')).dados;
  assert.equal(ana.oferta(id,repositorio),null);
  assert.equal((await ana.consultar('POST','/v1/entrar',{codigo})).dados.repositorio,repositorio);
  assert.equal(dono.oferta(id,repositorio),null);
  assert.equal(ana.oferta(id,outro),null);
  assert.equal(ana.oferta(randomUUID(),repositorio),null);
  const primeiro=ana.oferta(id,repositorio);
  assert.equal(primeiro.aborted,false);
  assert.ok((await ana.consultar('GET',sala)).ok);
  assert.equal(ana.oferta(id,repositorio),primeiro);
  await ana.consultar('POST',sala+'/pausar',{});
  assert.equal(primeiro.aborted,true);
  assert.equal(ana.oferta(id,repositorio),null);
  await ana.consultar('GET',sala);
  const segundo=ana.oferta(id,repositorio);
  assert.equal(segundo.aborted,false);
  await dono.consultar('POST',sala+'/membros/ana',{papel:'observador'});
  await ana.consultar('GET',sala);
  assert.equal(segundo.aborted,true);
  assert.equal(ana.oferta(id,repositorio),null);
  await dono.consultar('DELETE',sala+'/membros/ana');
  await ana.consultar('POST','/v1/entrar',{codigo:(await convidar('colaborador')).dados.codigo});
  const terceiro=ana.oferta(id,repositorio);
  assert.equal(terceiro.aborted,false);
  await dono.consultar('DELETE',sala+'/membros/ana');
  assert.equal((await ana.consultar('GET',sala)).status,403);
  assert.equal(terceiro.aborted,true);
});

test('Resposta inválida, antiga ou de outra sala não restabelece autorização para clonar', async t=>{
  const id = randomUUID(), rota = '/v1/salas/'+id;
  const atual = {id,nome:'Loja',papel:'colaborador',repositorio,eventos:[],convites:[],membros:[]};
  let responder = () => Response.json({usuario:{id:'ana',nome:'Ana'},salas:[]});
  const ana = ipc(t, ()=>responder());
  assert.ok((await ana.enviar({acao:'conectar',token:'a'.repeat(43),url:'https://example.org'})).ok);
  const ler = () => ana.consultar('GET',rota);
  responder = () => Response.json(atual);
  assert.ok((await ler()).ok);
  const primeira=ana.oferta(id,repositorio);
  let concluir;
  responder = () => new Promise(resolve=>{concluir=resolve;});
  const atrasada = ler();
  responder = () => Response.json({...atual,papel:'observador'});
  assert.equal((await ler()).ok,false);
  assert.equal(primeira.aborted,true);
  concluir(Response.json(atual));
  await atrasada;
  assert.equal(ana.oferta(id,repositorio),null);
  responder = () => Response.json({...atual,id:randomUUID()});
  assert.equal((await ler()).ok,false);
  assert.equal(ana.oferta(id,repositorio),null);
  responder = () => Response.json(atual);
  await ler();
  const segunda=ana.oferta(id,repositorio);
  await ana.enviar({acao:'sair'});
  assert.equal(segunda.aborted,true);
  assert.equal(ana.oferta(id,repositorio),null);
});
