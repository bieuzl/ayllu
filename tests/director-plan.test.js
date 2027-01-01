import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {ordenarResponsaveis} from '../public/director-plan.js';
import {abrirBancoAyllu} from '../build-ts/src/db/database.js';
import {criarExecutorCli} from '../build-ts/src/services/cli-runner.js';
import {criarServicoEntregas} from '../build-ts/src/services/delivery-cards.js';
import {criarLeitorCheckoutEntrega} from '../build-ts/src/services/delivery-worktree.js';
import {pedidoEntregaSchema} from '../build-ts/src/services/delivery-schema.js';

test('simulação considera especialidade, ociosidade e saldo da conta disponível',()=>{
  const equipe=['Eng. Backend','Eng. Frontend','Eng. Frontend','Eng. Frontend'].map((nome,i)=>({id:String(i),nome,conta:String(i),disponivel:i!==3}));
  const planos=ordenarResponsaveis('Crie uma página e um botão',equipe,equipe,{contas:{1:{orcamentoTokens:100,tokensUsados:98}}});
  assert.deepEqual(planos.map(a=>a.id),['2','1','0']);
  assert.equal(planos[0].saldo,null);
});

for (const aprovar of [false,true]) test('plano isolado limita a uma correção e respeita aprovação '+aprovar,{timeout:35000},async t=>{
  const raiz=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'ayllu-plano-')));
  const cwd=path.join(raiz,'repo'), dataDir=path.join(raiz,'dados');
  fs.mkdirSync(cwd);
  const git=(...args)=>execFileSync('git',['-c','core.hooksPath=/dev/null','-c','commit.gpgsign=false','-c','user.name=Teste','-c','user.email=dev@example.invalid',...args],{cwd,stdio:'pipe'});
  git('init','-b','main');
  fs.writeFileSync(path.join(cwd,'teste.cjs'),"process.exit(require('node:fs').existsSync('ok.txt')?0:2)");
  git('add','teste.cjs');
  git('commit','-m','Inicial');
  fs.writeFileSync(path.join(cwd,'teste.cjs'),'rascunho');
  const db=abrirBancoAyllu({dataDir});
  const executor=criarExecutorCli({homeDir:os.homedir(),obterExtraPath:()=>path.dirname(process.execPath)});
  const dev={id:'dev',motor:'local',conta:'a',nome:'Dev',disponivel:true};
  const qa={...dev,id:'qa',nome:'QA',papel:'revisor'};
  const rt={id:'loja',WD:cwd,pastaValida:true,A:{dev,qa}};
  let tentativas=0,consultas=0;
  const entregas=criarServicoEntregas({db,dataDir,executor,exigirAprovacao:()=>aprovar,analisarComando:()=>({destrutivo:false}),
    prune:{prepararComando:()=>null},git:criarLeitorCheckoutEntrega((dir,args)=>executor.executarCliTextoEstrito(dir,'git',args)),
    alterada(){},orquestrador:{
      agentesEntrega:(_,consulta)=>consulta?[qa]:[dev],
      async executarAgenteEntrega(_rt,_id,prompt,_run,_de,_signal,opts){
        tentativas++;
        assert.notEqual(opts.cwd,cwd);
        if(tentativas===2) {
          assert.match(prompt,/código 2/);
          fs.writeFileSync(path.join(opts.cwd,'ok.txt'),'ok');
        }
        return 'Concluído';
      },
      async consultarAgenteEntrega(){consultas++;return 'Revisado';}
    }});
  t.after(async()=>{await entregas.encerrar();db.fechar();fs.rmSync(raiz,{recursive:true,force:true});});
  const pedido=pedidoEntregaSchema.parse({agenteId:'dev',pedido:'Ajustar teste',criterios:['arquivo presente'],comando:'node teste.cjs',
    plano:{verificar:true,corrigir:true,revisor:{id:'qa',conta:'a',motor:'local'}}});
  const ficha=await entregas.iniciar(rt,pedido);
  while(entregas.emExecucao(rt.id)) await delay(30);
  const salvo=db.lerFichaEntrega(rt.id,ficha.id);
  assert.equal(salvo.estado,'revisao',JSON.stringify(salvo.historicoPlano));
  assert.equal(tentativas,aprovar?1:2);
  assert.equal(consultas,1);
  assert.equal(salvo.verificacao?.situacao,aprovar?undefined:'aprovada');
  assert.equal(salvo.aceiteEm,null);
  assert.equal(fs.readFileSync(path.join(cwd,'teste.cjs'),'utf8'),'rascunho');
});
