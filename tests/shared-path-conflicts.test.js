import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {novaReserva, ordenarReservas, reservasDaSala} from '../collaboration/coordenacao.js';
import {analisarTrabalho, arquivosCitados, validarEscopo} from '../public/shared-coordination.js';
import {compararListas, riscosDeCaminho} from '../public/shared-code.js';
import {hospedar, participar} from '../electron/sala-direta.js';

const repositorio='equipe/loja';
const reserva=(...arquivos)=>({id:randomUUID(), agente:randomUUID(), funcao:'frontend', repositorio, arquivos});
const membro=(autor,...arquivos)=>({...reserva(...arquivos), autor, em:100});

test('Sala direta ordena pedidos simultâneos de duas pessoas e promove só após liberar', {timeout:10000}, async t=>{
  const ctrl=new AbortController();
  t.after(()=>ctrl.abort());
  const opcoes={host:'127.0.0.1'};
  const dono=await hospedar({rede:'local',nome:'Loja',apelido:'Dono',papel:'colaborador'},ctrl.signal,opcoes);
  const entrar=(apelido,codigo)=>participar({apelido,codigo},ctrl.signal,opcoes);
  const clientes=await Promise.all([
    entrar('Ana',dono.dados.convite.codigo),entrar('Bia',dono.convidar('colaborador').codigo)
  ]);
  const base='/v1/salas/'+dono.dados.sala.id;
  const pedidos=[reserva('src/Café'),reserva('src/cafe\u0301/index.ts','src/menu.ts')];
  await Promise.all(clientes.map((c,i)=>c.consultar('POST',base+'/reservas',pedidos[i])));
  const ler=async c=>reservasDaSala.parse(await c.consultar('GET',base+'/reservas')).itens;
  const fila=await ler(clientes[0]);
  assert.deepEqual(fila,await ler(clientes[1]));
  assert.deepEqual(fila.map(r=>r.estado),['ativa','fila']);
  const i=pedidos.findIndex(p=>p.id===fila[0].id);
  assert.deepEqual(fila[1].bloqueios,[pedidos[i].id]);
  const soltar=c=>c.consultar('POST',base+'/liberar',{id:pedidos[i].id});
  await assert.rejects(soltar(clientes[1-i]),{status:403});
  await clientes[i].consultar('POST',base+'/reservas',pedidos[i]);
  assert.equal((await ler(clientes[1-i]))[1].estado,'fila');
  await soltar(clientes[i]);
  const unica=await ler(clientes[1-i]);
  assert.equal(unica.length,1);
  assert.equal(unica[0].id,pedidos[1-i].id);
  assert.equal(unica[0].estado,'ativa');
});

test('Fila bloqueia renomeações sem bloquear arquivos irmãos ou outros repositórios',()=>{
  const a=membro('ana','src/menu/index.ts');
  const b=membro('bia','src/Menu/component.ts');
  const c=membro('caio','src/menu','src/menu/index.ts');
  const d=membro('davi','src/menu./tela.ts');
  const e=membro('eva','src/menu.ts','src/menus/tela.ts');
  const f={...membro('fernando','src/menu'),repositorio:'outra/loja'};
  const itens=ordenarReservas([a,b,c,d,e,f]);
  assert.deepEqual(itens.map(r=>r.bloqueios),[[],[],[a.id,b.id],[c.id],[],[]]);
  assert.ok(reservasDaSala.safeParse({itens}).success);
  itens[2]={...itens[2],estado:'ativa',bloqueios:[]};
  assert.equal(reservasDaSala.safeParse({itens}).success,false);
});

test('Prévia da fila respeita nomes equivalentes, fronteiras de pasta e dependências',()=>{
  const ana=membro('ana','src/menu','src/logo.svg.');
  const pedido=['src/MENU/a.ts','src/menus/a.ts','src/logo.svg','src/menu.css'];
  const relacao={arquivo:'src/menu.css',dependeDe:'src/menu/tokens.ts'};
  assert.deepEqual(analisarTrabalho(repositorio,pedido,[relacao],[ana]),{
    livres:[pedido[1],pedido[3]],ocupados:[{nome:pedido[0],dono:ana},{nome:pedido[2],dono:ana}],
    avisos:[{...relacao,dono:ana}]
  });
  const duplicado=['src/menu./app.ts','src/menu/app.ts'];
  assert.equal(validarEscopo(duplicado),false);
  assert.equal(novaReserva.safeParse(reserva(...duplicado)).success,false);
  assert.deepEqual(arquivosCitados('edite .\\src\\Menu\\index.ts e src/menus/a.ts', ['src/menu','src/men','src/menu.ts']), ['src/menu']);
});

test('Código distingue sobreposição exata de risco entre plataformas ou entre arquivo e pasta',()=>{
  const local=reserva('src/Café.ts','src/menu','app.css');
  const outros=[membro('ana','src/cafe\u0301.ts','src/menu/index.ts','app.css','src/menus'),
    {...membro('bia','SRC/menu'),repositorio:'outra/loja'}];
  assert.deepEqual(compararListas(local,outros),[{arquivo:'app.css',autores:['ana']}]);
  assert.deepEqual(riscosDeCaminho(local,outros),[
    {autor:'ana',arquivo:'src/Café.ts',remoto:'src/cafe\u0301.ts',pasta:false},
    {autor:'ana',arquivo:'src/menu',remoto:'src/menu/index.ts',pasta:true}
  ]);
  assert.deepEqual(riscosDeCaminho(null,outros),[]);
});
