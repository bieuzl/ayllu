import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {iniciarMonitor} from '../build-ts/src/server/monitor.js';

test('monitor privado só informa totais e recusa origem externa e escrita',{skip:process.platform==='win32'},async t=>{
  const dir=fs.mkdtempSync('/tmp/ayllu-monitor-');
  let fechar;
  t.after(async()=>{await fechar?.();fs.rmSync(dir,{recursive:true,force:true});});
  fs.chmodSync(dir,0o755);
  await assert.rejects(iniciarMonitor(dir,()=>[]),/privado/);
  fs.chmodSync(dir,0o700);
  const p={nome:'Segredo',WD:'/Users/Privado',rodando:true,fila:['mensagem privada'],revisaoAtiva:null,
    A:{a:{estado:'trabalhando',usados:11,tokensEstimados:3},b:{estado:'dormindo',usados:4}}};
  fechar=await iniciarMonitor(dir,()=>[p]);
  const ler=(rota,method='GET',headers={})=>new Promise((resolve,reject)=>{
    const req=http.request({socketPath:path.join(dir,'ayllu.sock'),method,path:rota,headers:{host:'127.0.0.1:14761',...headers}},res=>{
      let texto='';
      res.on('data',d=>texto+=d);
      res.on('end',()=>resolve({status:res.statusCode,texto,cache:res.headers['cache-control']}));
    });
    req.on('error',reject);
    req.end();
  });
  const resposta=await ler('/estado');
  assert.equal(resposta.cache,'no-store');
  assert.deepEqual(JSON.parse(resposta.texto),[{executando:true,revisao:false,fila:1,ativos:1,descanso:1,agentes:2,tokens:15,estimados:3}]);
  assert.equal((await ler('/estado','GET',{origin:'https://other.example'})).status,403);
  assert.equal((await ler('/estado','GET',{host:'example.org'})).status,403);
  assert.equal((await ler('/estado','POST')).status,405);
  assert.equal((await ler('/api/config')).status,404);
  assert.match((await ler('/')).texto,/Somente leitura/);
  const script=await ler('/monitor.js');
  assert.doesNotThrow(()=>new Function(script.texto));
});
