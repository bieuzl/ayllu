import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { registrarColaboracao } from '../electron/colaboracao.js';
import { atividadePublica, agruparAtividade } from '../public/shared-activity.js';

test('Somente o estado e a função saem da representação local do agente',()=>{
  const agente={nome:'Eng. Frontend',estado:'trabalhando',promptSistema:'PRIVADO',statusTexto:'PRIVADO',token:'SEGREDO',id:'/projeto/local'};
  assert.deepEqual(atividadePublica(agente),{funcao:'frontend',estado:'executando'});
  assert.equal(atividadePublica({...agente,papel:'lider'},true).estado,'aguardando');
  const evento={agente:randomUUID(),autor:'ana',sequencia:20,estado:'executando'};
  const grupo=agruparAtividade([evento,evento,{...evento,autor:'leo'},{...evento,sequencia:19,estado:'concluido'}]);
  assert.equal(grupo.size,2);
  assert.deepEqual(grupo.get('ana/'+evento.agente),[evento]);
});

test('Ponte de colaboração restringe origem, caminho, remetente, corpo e resposta',async()=>{
  let executar, chamadas=0;
  const ipc={removeHandler(){},handle(_,f){executar=f;}};
  const frame={url:'http://127.0.0.1:4760'};
  const origem={sender:{mainFrame:frame},senderFrame:frame};
  const token='T'.repeat(43);
  const perfil={usuario:{id:'ana',nome:'Ana'},salas:[]};
  let resposta=perfil;
  const sair=registrarColaboracao(ipc,()=>{},async(url,opts)=>{
    chamadas++;
    assert.equal(url,'https://piloto.example.org/v1/me');
    assert.equal(opts.headers.Authorization,'Bearer '+token);
    assert.equal(opts.redirect,'error');
    return Response.json(resposta);
  });
  const conectar=url=>executar(origem,{acao:'conectar',url,token});
  const me={acao:'consultar',metodo:'GET',rota:'/v1/me'};
  for(const url of ['http://example.org','https://server.example/x','http://127.0.0.1:4760','http://127.0.0.1:81','https://a.example/?id=1']){
    assert.equal((await conectar(url)).ok,false);
  }
  assert.equal(chamadas,0);
  assert.deepEqual((await conectar('https://piloto.example.org')).dados,perfil);
  assert.equal((await executar({...origem,senderFrame:{...frame}},me)).ok,false);
  assert.equal((await executar(origem,{...me,rota:'/v1/terminal'})).ok,false);
  const publicar={acao:'consultar',metodo:'POST',rota:'/v1/salas/'+randomUUID()+'/eventos'};
  const evento={funcao:'qa',estado:'disponivel',agente:randomUUID(),sequencia:1};
  for(const campo of [{prompt:'segredo'},{rotulo:token},{rotulo:'/Users/pessoa'},{autor:'ana'}]){
    assert.equal((await executar(origem,{...publicar,corpo:{...evento,...campo}})).ok,false);
  }
  assert.equal(chamadas,1);
  resposta={...perfil,comando:'alterar'};
  assert.equal((await executar(origem,me)).ok,false);
  sair();
  assert.equal((await executar(origem,me)).ok,false);
  assert.equal(chamadas,2);
});
