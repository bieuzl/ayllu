import assert from 'node:assert/strict';
import {once} from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

test('o desktop inicia mesmo com a porta ocupada e publica a origem realmente vinculada', async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ayllu-porta-'));
  const ocupado=net.createServer();
  ocupado.listen(0,'127.0.0.1');
  await once(ocupado,'listening');
  const porta=ocupado.address().port;
  let servidor;
  t.after(async()=>{
    ocupado.close();
    await servidor?.encerrarServidorAyllu();
    fs.rmSync(dir,{force:true,recursive:true,maxRetries:3});
  });
  process.env.AYLLU_ELECTRON_IMPORT='1';
  process.env.AYLLU_HOST='127.0.0.1';
  process.env.AYLLU_DATA_DIR=dir;
  servidor=await import('../server.js');
  const info=await servidor.iniciarServidorAyllu(porta,{selecionarPorta:true});
  assert.notEqual(info.porta,porta);
  assert.equal(info.url,'http://127.0.0.1:'+info.porta);
  const res=await fetch(info.url);
  assert.equal(res.status,200);
  assert.match(res.headers.get('content-security-policy'),new RegExp(':'+info.porta+'\\b'));
  await res.text();
});
