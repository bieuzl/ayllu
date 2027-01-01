import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lerCodigoEquipe } from '../build-ts/src/services/team-code.js';
import { criarLeitorCheckoutEntrega } from '../build-ts/src/services/delivery-worktree.js';
import { criarLeituraGitLocal } from '../build-ts/src/services/git-read.js';
import { publicacaoCodigo } from '../collaboration/codigo.js';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding:'utf8' }).trim();
const escrever = (cwd, nome, texto = 'novo texto') => fs.writeFileSync(path.join(cwd, nome), texto);
function preparar(t) {
  const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'ayllu-git-equipe-')));
  t.after(() => fs.rmSync(raiz, {force:true, recursive:true}));
  const cwd = path.join(raiz,'Projeto');
  fs.mkdirSync(cwd);
  git(cwd, 'init','-q','-b','main');
  git(cwd,'config','user.name','Ayllu');
  git(cwd,'config','user.email','test@example.invalid');
  git(cwd,'config','commit.gpgsign','false');
  git(cwd,'config','core.autocrlf','false');
  git(cwd,'remote','add','origin','git@github.com:Org/Projeto.git');
  escrever(cwd, 'nota.txt','inicial');
  escrever(cwd, 'remover.js','antes');
  escrever(cwd, '.gitignore','pessoal.txt\n');
  git(cwd,'add','.');
  git(cwd,'commit','-qm','início');
  return cwd;
}

test('Git da equipe lê alterações staged, no disco e novas, ocultando arquivos internos, ignorados e sensíveis',async t=>{
  const cwd=preparar(t);
  const commit=git(cwd,'rev-parse','HEAD');
  assert.deepEqual(await lerCodigoEquipe(cwd), {repositorio:'org/projeto',branch:'main',commit,arquivos:[],parcial:false});
  git(cwd,'rm','-q','remover.js');
  escrever(cwd,'nota.txt','alteração');
  escrever(cwd,'ação do menu.js');
  escrever(cwd,'pessoal.txt');
  escrever(cwd,'.env.local');
  escrever(cwd,'passwords.csv');
  escrever(cwd,'id_rsa');
  fs.mkdirSync(path.join(cwd,'.ayllu'));
  escrever(cwd,'.ayllu/atividade.md');
  const indice = () => fs.readFileSync(path.join(cwd,'.git/index'));
  const antes=indice();
  const dados=await lerCodigoEquipe(cwd);
  assert.deepEqual(dados,{repositorio:'org/projeto',branch:'main',commit,arquivos:['ação do menu.js','nota.txt','remover.js'],parcial:true});
  assert.deepEqual(indice(),antes);
  assert.equal(publicacaoCodigo.safeParse({...dados,id:randomUUID()}).success,true);
});

test('Git da equipe recusa origin com credencial, remotos não GitHub, subpasta e branch sensível',async t=>{
  const cwd=preparar(t);
  fs.mkdirSync(path.join(cwd,'sub'));
  await assert.rejects(lerCodigoEquipe(path.join(cwd,'sub')));
  for(const origin of ['https://token:senha@github.com/org/repo.git','https://example.com/org/repo.git','https://github.com/org/repo.git?token=senha']) {
    git(cwd,'remote','set-url','origin',origin);
    await assert.rejects(lerCodigoEquipe(cwd),e=>/origin/.test(e.message) && !e.message.includes('senha'));
  }
  git(cwd,'remote','set-url','origin','https://github.com/Org/Projeto.git');
  assert.equal((await lerCodigoEquipe(cwd)).repositorio,'org/projeto');
  git(cwd,'checkout','-qb','dev/credentials.local');
  await assert.rejects(lerCodigoEquipe(cwd),/branch/);
});

test('Git da equipe restringe a publicação às alterações da tarefa e ao PR validado na mesma revisão',async t=>{
  const projeto=preparar(t);
  const leitor=criarLeitorCheckoutEntrega(criarLeituraGitLocal(projeto));
  const base=await leitor.referencia(projeto);
  const id='run_'+randomUUID(),cwd=leitor.pastaWorktree(projeto,id);
  const worktree={ projeto, branch:'ayllu/'+id, origem:base.branch, commit:base.head };
  await leitor.prepararWorktree(worktree,id,cwd);
  escrever(projeto,'principal.md');
  escrever(cwd,'nota.txt','da tarefa');
  git(cwd,'commit','-qam','teste');
  escrever(cwd,'local.txt');
  escrever(cwd,'feito.js');
  const commit=git(cwd,'rev-parse','HEAD');
  const pr={numero:22,repositorio:'Org/Projeto',url:'https://github.com/Org/Projeto/pull/22',revisao:commit,ci:'passou'};
  const ficha={id,cwd,base,worktree,preparo:{concluido:true,arquivosLocais:['local.txt']},tentativas:[{agenteId:'front'}],pr};
  const dados=await lerCodigoEquipe(projeto,ficha);
  assert.deepEqual(dados,{repositorio:'org/projeto',branch:worktree.branch,commit,arquivos:['feito.js','nota.txt'],parcial:true,pr:22,agenteId:'front'});
  assert.equal((await lerCodigoEquipe(projeto,{...ficha,pr:{...pr,revisao:base.head}})).pr,undefined);
  assert.equal((await lerCodigoEquipe(projeto,{...ficha,pr:{...pr,url:'https://example.com/Org/Projeto/pull/22'}})).pr,undefined);
  await assert.rejects(lerCodigoEquipe(projeto,{...ficha,cwd:projeto}));
});

test('Git da equipe não executa filtros do projeto e respeita o limite de bytes mesmo com nomes Unicode',async t=>{
  const cwd=preparar(t);
  escrever(cwd,'.gitattributes','nota.txt filter=teste\n');
  git(cwd,'config','filter.teste.clean','echo chamado > marcador; cat');
  git(cwd,'config','filter.teste.required','true');
  escrever(cwd,'nota.txt','arquivo alterado');
  for(let i=0;i<45;i++) escrever(cwd,i+'-á'.repeat(38)+'.md');
  const dados=await lerCodigoEquipe(cwd);
  assert.equal(fs.existsSync(path.join(cwd,'marcador')),false);
  assert.equal(dados.parcial,true);
  assert.ok(dados.arquivos.length<32 && dados.arquivos.length>0);
  assert.equal(publicacaoCodigo.safeParse({...dados,id:randomUUID()}).success,true);
});

test('WS da equipe restringe a leitura a projetos cadastrados, sem aceitar pastas ou opções da rede',async ()=>{
  const { criarHandlersWs } = await import('../build-ts/src/ws/handlers.js');
  const { criarConexoesWs } = await import('../build-ts/src/ws/connections.js');
  const { gerarTokenSessao } = await import('../build-ts/src/security/auth.js');
  const sessionToken=gerarTokenSessao();
  const projeto={id:'loja'}, eventos=[], chamadas=[];
  const runtime={
    config:{}, projetos:{PROJETOS:new Map([[projeto.id,projeto]])},
    orquestrador:{escolhasIa:{pendentes:()=>[]}}, cli:{}, integracoes:{}, conexoesIa:{}, git:{}, notas:{},
    selecoes:new Map(), prune:{estado:()=>({})}, automacoes:{listar:()=>[]}, snap(){}, mcp:{pendentes:()=>[]},
    entregas:{async codigoEquipe(rt,id) {
      chamadas.push([rt,id]);
      if (id) throw new Error('erro interno da CLI');
      return {arquivos:[]};
    },async githubEquipe(rt,repositorio) {
      chamadas.push([rt,repositorio]);
      return {repositorio,parcial:false,prs:[]};
    }}
  };
  const conectar=criarHandlersWs({
    runtime, conexoes:{...criarConexoesWs(),send:e=>assert.fail('A prévia não deve ser transmitida ' + e.t)},
    obterSessao:()=>({porta:4760,hostBind:'127.0.0.1',sessionToken})
  });
  let enviar;
  const ws={readyState:1, on:(evento,fn)=>{if(evento==='message') enviar=dados=>fn(JSON.stringify(dados));},
    send:dados=>eventos.push(JSON.parse(dados))};
  conectar(ws,{url:'/',headers:{host:'127.0.0.1:4760',origin:'http://127.0.0.1:4760','x-ayllu-token':sessionToken}});
  const pedido={t:'lerCodigoEquipe',projetoId:projeto.id,requisicao:randomUUID()};
  for(const dados of [{cwd:'/tmp'},{projetoId:'ausente'},{fichaId:'../outra'},{args:['push']}]) {
    await enviar({...pedido,...dados});
    assert.ok(eventos.at(-1).erro);
  }
  assert.deepEqual(chamadas,[]);
  await enviar(pedido);
  assert.deepEqual(eventos.at(-1),{...pedido,t:'codigoEquipe',codigo:{arquivos:[]}});
  const fichaId='run_'+randomUUID();
  await enviar({...pedido,fichaId});
  assert.doesNotMatch(eventos.at(-1).erro,/erro interno/);
  const pedidoGitHub={...pedido,t:'consultarGithubEquipe',repositorio:'org/projeto'};
  await enviar({...pedidoGitHub,token:'não usar'});
  assert.ok(eventos.at(-1).erro);
  await enviar(pedidoGitHub);
  assert.deepEqual(eventos.at(-1),{t:'githubEquipe',projetoId:'loja',requisicao:pedido.requisicao,
    github:{repositorio:'org/projeto',parcial:false,prs:[]}});
  assert.deepEqual(chamadas,[[projeto,undefined],[projeto,fichaId],[projeto,'org/projeto']]);
  assert.equal(projeto.operacoesPendentes,0);
});

const exemploPr = {number:42,state:'OPEN',baseRefName:'main',headRefName:'feat/menu',
  headRefOid:'a'.repeat(40),isCrossRepository:false,isDraft:false,reviewDecision:'APPROVED'};
const respostaPr = (nodes, nameWithOwner='Org/Projeto', hasNextPage=false) => JSON.stringify({
  data:{repository:{nameWithOwner,pullRequests:{pageInfo:{hasNextPage},nodes}}}
});

test('GitHub da equipe usa apenas o origin revalidado, ignora forks e mapeia pareceres no gh CLI',async t=>{
  const { consultarGithubEquipe }=await import('../build-ts/src/services/team-github.js');
  const cwd=preparar(t);
  let chamadas=0;
  const gh=async(args,signal)=>{
    chamadas++;
    assert.ok(signal instanceof AbortSignal);
    assert.deepEqual(args.slice(0,5),['api','graphql','--hostname','github.com','-f']);
    assert.deepEqual(args.slice(6),['-f','owner=org','-f','repo=projeto']);
    assert.match(args[5],/query AylluEquipe/);
    assert.match(args[5],/first: 20, states: \[OPEN\]/);
    assert.doesNotMatch(args[5],/title|body|files|mutation/i);
    return respostaPr([
      {...exemploPr,title:'privado',body:'texto'},
      {...exemploPr,number:43,isCrossRepository:true},
      {...exemploPr,number:44,reviewDecision:'CHANGES_REQUESTED'},
      {...exemploPr,number:45,reviewDecision:'REVIEW_REQUIRED'},
      {...exemploPr,number:46,reviewDecision:null,isDraft:true}
    ]);
  };
  const consultar = repo => consultarGithubEquipe(cwd,repo,{metodo:'cli',token:'privado'},gh,()=>assert.fail());
  await assert.rejects(consultar('outra/conta'),/origin/);
  assert.equal(chamadas,0);
  const r=await consultar('org/projeto');
  assert.equal(chamadas,1);
  assert.equal(r.parcial,true);
  assert.deepEqual(r.prs.map(x=>[x.numero,x.revisao]),[[42,'aprovado'],[44,'ajustes'],[45,'pendente'],[46,'semParecer']]);
  assert.deepEqual(r.prs[0],{numero:42,branch:'feat/menu',base:'main',commit:exemploPr.headRefOid,rascunho:false,revisao:'aprovado'});
  assert.equal(r.prs.at(-1).rascunho,true);
});

test('GitHub da equipe limita o PAT à API fixa. Erros de API, origem alterada, branches e OIDs inválidos não vazam dados',async t=>{
  const { consultarGithubEquipe }=await import('../build-ts/src/services/team-github.js');
  const cwd=preparar(t);
  const token='token-de-teste';
  let conteudo=respostaPr([exemploPr],'Org/Projeto',true);
  let status=200;
  const solicitar=async(url,init)=>{
    assert.equal(url,'https://api.github.com/graphql');
    assert.equal(init.redirect,'error');
    assert.equal(init.method,'POST');
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(init.headers.authorization,'Bearer '+token);
    assert.deepEqual(JSON.parse(init.body).variables,{owner:'org',repo:'projeto'});
    assert.ok(!init.body.includes(token));
    return new Response(conteudo,{status});
  };
  const consulta=()=>consultarGithubEquipe(cwd,'org/projeto',{metodo:'token',token,host:'invalid.example'},()=>assert.fail(),solicitar);
  const r=await consulta();
  assert.equal(r.prs.length,1);
  assert.equal(r.parcial,true);
  for (conteudo of [
    respostaPr([exemploPr],'outro/projeto'),respostaPr([exemploPr,exemploPr]),
    respostaPr([{...exemploPr,headRefName:'foo/../bar'}]),respostaPr([{...exemploPr,headRefOid:'inválido'}]),
    respostaPr([{...exemploPr,state:'MERGED'}]),respostaPr([{...exemploPr,reviewDecision:'INVALID'}]),
    respostaPr([exemploPr]).replace('{"data":','{"errors":[{"message":"'+token+'"}],"data":'),
    ' '.repeat(98000)+respostaPr([exemploPr]),token
  ]) await assert.rejects(consulta(),e=>!e.message.includes(token) && /Integrações/.test(e.message));
  status=302;
  conteudo=respostaPr([exemploPr]);
  await assert.rejects(consulta(),/Integrações/);
  await assert.rejects(consultarGithubEquipe(cwd,'org/projeto',undefined,async()=>{
    git(cwd,'remote','set-url','origin','git@github.com:outra/pasta.git');
    return respostaPr([]);
  },()=>assert.fail()),/origin/);
});
