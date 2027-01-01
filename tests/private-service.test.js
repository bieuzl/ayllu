import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { setTimeout as esperar } from 'node:timers/promises';
import { prepararSocket } from '../build-ts/src/server/private-socket.js';
import { reservarPerfil } from '../build-ts/src/server/profile-lock.js';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';

function pasta(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ay-bg-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test('Apenas uma instância pode executar agendamentos por perfil',t=>{
  const dir=pasta(t);
  const liberar=reservarPerfil(dir);
  try { assert.throws(()=>reservarPerfil(dir),/já está em uso/); }
  finally { liberar(); }
  reservarPerfil(dir)();
});

test('Serviço · preserva arquivos existentes e recusa diretórios públicos',{skip:!process.getuid},t=>{
  const dir=pasta(t);
  fs.chmodSync(dir,0o755);
  assert.throws(()=>prepararSocket(dir),/privado/);
  fs.chmodSync(dir,0o700);
  fs.writeFileSync(path.join(dir,'ayllu.sock'),'não apagar');
  assert.throws(()=>prepararSocket(dir),/arquivo inesperado/);
  assert.equal(fs.readFileSync(path.join(dir,'ayllu.sock'),'utf8'),'não apagar');
});

test('Serviço · backend isolado via socket Unix, autenticação e retomada após queda',{
  timeout:30000,skip: !process.getuid || process.getuid()===0
},async t=>{
  const dataDir=pasta(t), dir=pasta(t);
  const banco=abrirBancoAyllu({dataDir});
  banco.salvarPreferenciasAtualizacao({autoCheckUpdates:false});
  banco.fechar();
  const socketPath=path.join(dir,'ayllu.sock');
  const env={...process.env, AYLLU_DATA_DIR:dataDir, AYLLU_SOCKET_DIR:dir, AYLLU_HOST:'0.0.0.0'};
  delete env.AYLLU_ELECTRON_IMPORT;
  const chamar=(url,host='127.0.0.1:14760')=>new Promise((resolve,reject)=>{
    const req=http.get({socketPath,path:url,headers:{Host:host},agent:false},res=>{
      let corpo='';
      res.setEncoding('utf8');
      res.on('data',chunk=>corpo+=chunk);
      res.on('end',()=>resolve({status:res.statusCode,corpo}));
    });
    req.on('error',reject);
  });
  async function iniciar() {
    const filho=spawn(process.execPath,['server.js','--servico'],{env,stdio:'ignore'});
    t.after(()=>{ if (filho.exitCode===null && !filho.signalCode) filho.kill('SIGKILL'); });
    for(let i=0;i<120;i++) {
      if(filho.exitCode!==null) assert.fail('O serviço saiu antes de iniciar.');
      if((await chamar('/api/health').catch(()=>null))?.status===200) return filho;
      await esperar(80);
    }
    assert.fail('O serviço não ficou disponível.');
  }
  const filho=await iniciar();
  assert.throws(()=>reservarPerfil(dataDir),/já está em uso/);
  assert.throws(()=>prepararSocket(dir),/já está em uso/);
  assert.equal((await chamar('/api/db/info')).status,401);
  assert.equal((await chamar('/','invalido.com:14760')).status,403);
  assert.equal((await chamar('/')).status,200);
  const caiu=once(filho,'exit');
  filho.kill('SIGKILL');
  await caiu;
  const outro=await iniciar();
  const saiu=once(outro,'exit');
  outro.kill('SIGTERM');
  assert.equal((await saiu)[0],0);
  assert.equal(fs.existsSync(socketPath),false);
});
