import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import {criarConta,perfilGithub} from '../electron/conta.js';

test('conta pessoal via GitHub CLI real, retomada e saída apenas do Ayllu',{timeout:40000,skip:!process.env.AYLLU_TEST_GH},async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ayllu-conta-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const bin=process.env.AYLLU_TEST_GH;
  const esperado=await perfilGithub(bin);
  const criar=()=>criarConta({dir,config:null,localizar:()=>bin});
  const primeiro=criar();
  const login=await primeiro.executar({acao:'github'});
  assert.ok(login.ok && login.dados.perfil.id===esperado.id);
  assert.deepEqual(Object.keys(login.dados.perfil).sort(),['id','nome','origem']);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(dir,'conta-usuario.json')))).sort(),['id','origem']);
  const volta=criar();
  assert.ok((await volta.executar({acao:'estado'})).dados.perfil.id===esperado.id);
  const {id:espaco}=(await volta.executar({acao:'criar',nome:'Escritório'})).dados;
  assert.equal((await volta.executar({acao:'convidar',espaco,papel:'admin'})).ok,false);
  await volta.executar({acao:'vincular',espaco,local:'ayllu'});
  assert.deepEqual((await volta.executar({acao:'consultar',espaco})).dados.projetos,['ayllu']);
  assert.equal((await volta.executar({acao:'listar'})).dados.espacos[0].id,espaco);
  await volta.executar({acao:'sair'});
  assert.equal((await criar().executar({acao:'estado'})).dados.perfil,null);
  assert.ok((await perfilGithub(bin)).id===esperado.id);
});
