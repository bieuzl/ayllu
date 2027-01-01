// Teste opcional via OpenSSH e servidor de teste ssh2 sem shell. Ver docs/segundo-plano.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as esperar } from 'node:timers/promises';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import net from 'node:net';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';

test('Servidor, monitor e cliente OpenSSH com chaves e perfil descartáveis', {
  skip:!process.getuid || !process.getuid() || !fs.existsSync('/usr/bin/ssh'), timeout:30000
}, async t=>{
  const base=fs.mkdtempSync('/tmp/ay-ssh-');
  const filhos=[];
  t.after(async()=>{
    for (const f of filhos.reverse()) {
      if (f.exitCode===null && !f.signalCode) {
        const fim=once(f,'exit');
        f.kill('SIGTERM');
        await fim;
      }
    }
    fs.rmSync(base,{recursive:true,force:true});
  });
  for(const nome of ['dados','controle','leitura']) fs.mkdirSync(path.join(base,nome),{mode:0o700});
  for(const nome of ['cliente','server']) {
    execFileSync('/usr/bin/ssh-keygen',['-q','-t','ed25519','-N','','-f',path.join(base,nome)]);
  }
  const db=abrirBancoAyllu({dataDir:base+'/dados'});
  db.salvarPreferenciasAtualizacao({autoCheckUpdates:false});
  db.fechar();
  const backend=spawn(process.execPath,['server.js','--servico'],{
    env:{PATH:process.env.PATH,HOME:base,AYLLU_DATA_DIR:base+'/dados',AYLLU_SOCKET_DIR:base+'/controle',
      AYLLU_MONITOR_DIR:base+'/leitura'},stdio:'ignore'
  });
  filhos.push(backend);
  const socket=base+'/leitura/ayllu.sock';
  for(let i=0;i<100 && !fs.existsSync(socket);i++) await esperar(100);
  assert.ok(fs.existsSync(socket));
  const { Server,utils }=createRequire(import.meta.url)(process.env.AYLLU_SSH2_TEST || 'ssh2');
  const publica=utils.parseKey(fs.readFileSync(base+'/cliente.pub'));
  let erro='', encaminhados=0;
  const servidor=new Server({hostKeys:[fs.readFileSync(base+'/server')]}, cliente=>{
    cliente.on('error',e=>{erro+=e.message;});
    cliente.on('authentication',ctx=>{
      if (ctx.method!=='publickey' || !ctx.key.data.equals(publica.getPublicSSH())) return ctx.reject();
      if (ctx.signature && publica.verify(ctx.blob,ctx.signature)!==true) return ctx.reject();
      ctx.accept();
    });
    cliente.on('openssh.streamlocal',(aceitar,recusar,info)=>{
      if (info.socketPath!==socket) return recusar();
      const destino=net.connect(socket);
      const canal=aceitar();
      encaminhados++;
      destino.on('error',()=>canal.destroy());
      canal.on('error',()=>destino.destroy());
      canal.on('close',()=>destino.destroy());
      canal.pipe(destino).pipe(canal);
    });
  });
  t.after(()=>servidor.close());
  servidor.listen(0,'127.0.0.1');
  await once(servidor,'listening');
  const porta=servidor.address().port;
  fs.writeFileSync(base+'/hosts','[127.0.0.1]:'+porta+' '+fs.readFileSync(base+'/server.pub','utf8'));
  const ssh=spawn('/usr/bin/ssh',['-F','/dev/null','-o','BatchMode=yes','-o','IdentitiesOnly=yes',
    '-o','IdentityAgent=none','-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile='+base+'/hosts',
    '-p',String(porta),'-o','ExitOnForwardFailure=yes',
    '-i',base+'/cliente','-N','-L','127.0.0.1:14761:'+socket,'127.0.0.1'],{stdio:['ignore','ignore','pipe']});
  filhos.push(ssh);
  ssh.stderr.on('data',d=>erro+=d);
  const url='http://127.0.0.1:14761';
  for(let i=0;i<40;i++){
    await esperar(150);
    assert.equal(ssh.exitCode,null,erro);
    const res=await fetch(url+'/estado',{signal:AbortSignal.timeout(1200)}).catch(()=>null);
    if(!res) continue;
    assert.ok(encaminhados>0);
    assert.equal(res.status,200);
    assert.deepEqual(await res.json(),[]);
    assert.equal((await fetch(url+'/api/health')).status,404);
    assert.equal((await fetch(url+'/estado',{method:'POST'})).status,405);
    return;
  }
  assert.fail('Túnel indisponível. '+erro);
});
