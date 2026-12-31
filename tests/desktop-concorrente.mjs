import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
test('três instâncias desktop simultâneas abrem origens distintas com perfis vazios', {timeout:75000},async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ayllu-origens-'));
  const apps=new Set();
  t.after(()=>{
    for (const app of apps) app.kill();
    fs.rmSync(dir,{force:true,recursive:true,maxRetries:4});
  });
  const portas=await Promise.all([0,1,2].map(async i=>{
    const perfil=path.join(dir,String(i));
    const env={...process.env,AYLLU_SMOKE_TEST:'1',AYLLU_DATA_DIR:perfil};
    const app=spawn(process.env.AYLLU_TEST_BIN || require('electron'),['--user-data-dir='+perfil+'-desktop',...(process.env.AYLLU_TEST_BIN?[]:['.'])],{env});
    apps.add(app);
    let saida='';
    app.stdout.on('data',s=>{saida+=s});
    app.stderr.resume();
    const [codigo]=await once(app,'close');
    apps.delete(app);
    assert.equal(codigo,0);
    const db=new DatabaseSync(path.join(perfil,'ayllu.db'),{readOnly:true});
    try {
      assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM projects').get().n,0);
    } finally {db.close();}
    const url=saida.match(/Backend pronto em (http:\/\/127\.0\.0\.1:\d+)/);
    assert.ok(url);
    return url[1];
  }));
  assert.equal(new Set(portas).size,3);
  t.diagnostic(portas.join(', '));
});
