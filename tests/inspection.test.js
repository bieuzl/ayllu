import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { abrirPiloto } from '../collaboration/store.js';
import { criarInspecaoLocal } from '../build-ts/src/services/inspection.js';

function salaTeste(t) {
  let hora=100000;
  const db=abrirPiloto(':memory:',()=>hora);
  t.after(()=>db.fechar());
  const dono=db.provisionar('dono','Dono');
  const sala='/v1/salas/'+db.responder(dono,'POST','/v1/salas',{nome:'Loja'}).id;
  const post=(token,rota,corpo)=>db.responder(token,'POST',sala+'/'+rota,corpo);
  const get=token=>db.responder(token,'GET',sala+'/inspecao').atual;
  function convidar(nome,papel){
    const token=db.provisionar(nome,nome);
    const {codigo}=post(dono,'convites',{usuario:nome,papel});
    db.responder(token,'POST','/v1/entrar',{codigo});
    return token;
  }
  const ana=convidar('ana','observador'), leo=convidar('leo','colaborador');
  const id=randomUUID(), caminho='src/loja/pedido.ts';
  const pasta={id,observadores:false,arquivos:[{caminho,conteudo:'const a=1;\nconst b=2;'}]};
  const nota={id,caminho,linha:2,nota:randomUUID(),texto:'Por que 2?'};
  return {get,post,pasta,nota,ana,leo,dono,tempo:n=>hora+=n,
    remover:()=>db.responder(dono,'DELETE',sala+'/membros/ana')};
}
test('Inspeção · só o responsável publica, o observador lê e o colaborador comenta sem alterar a cópia',t=>{
  const {post,get,ana,leo,dono,pasta,nota}=salaTeste(t);
  const {id,caminho}=nota;
  for (const token of [ana,leo]) assert.throws(()=>post(token,'inspecao',pasta),{status:403});
  post(dono,'inspecao',pasta);
  assert.deepEqual(get(ana).caminhos,[caminho]);
  assert.throws(()=>post(ana,'anotar',nota),{status:403});
  assert.throws(()=>post(leo,'anotar',{...nota,linha:3}),{status:400});
  assert.throws(()=>post(leo,'anotar',{...nota,autor:'dono'}),{status:400});
  post(leo,'anotar',nota);
  assert.equal(get(dono).notas[0].autor,'leo');
  assert.throws(()=>post(leo,'resolver-nota',{id,nota:nota.nota}),{status:403});
  post(dono,'resolver-nota',{id,nota:nota.nota});
  assert.equal(get(ana).notas[0].resolvido,true);
  assert.deepEqual(post(ana,'ver-arquivo',{id,caminho}),pasta.arquivos[0]);
  assert.throws(()=>post(leo,'ver-arquivo',{id,caminho:'src/outro.ts'}),{status:403});
  post(dono,'retirar-inspecao',{id});
  assert.equal(get(ana),null);
  assert.throws(()=>post(dono,'inspecao',pasta),{status:409});
});
test('Inspeção · autorização de comentários, remoção, renovação, expiração e pausa',t=>{
  const {post,get,ana,leo,dono,pasta,nota,tempo,remover}=salaTeste(t);
  post(dono,'inspecao',{...pasta,observadores:true});
  post(ana,'anotar',nota);
  remover();
  assert.throws(()=>get(ana),{status:403});
  tempo(80000);
  post(dono,'renovar-inspecao',{id:nota.id});
  tempo(80000);
  assert.equal(get(leo).notas[0].texto,nota.texto);
  tempo(10000);
  assert.equal(get(leo),null);
  post(dono,'inspecao',{...pasta,id:randomUUID()});
  assert.deepEqual(get(leo).notas,[]);
  post(dono,'pausar',{});
  assert.equal(get(leo),null);
});
test('Inspeção · rejeita caminhos privados, travessia, segredos comuns e arquivos grandes',t=>{
  const {post,dono,pasta}=salaTeste(t);
  for(const caminho of ['.env','/fora','../../test','src/.git/config','keys.pem','C:\\dados','docs/credentials.json']) {
    assert.throws(()=>post(dono,'inspecao',{...pasta,arquivos:[{caminho,conteudo:'abc'}]}),{status:400});
  }
  for (const conteudo of ['token = "segredo"','\u0000','a'.repeat(65537)]) {
    assert.throws(()=>post(dono,'inspecao',{...pasta,arquivos:[{caminho:'src/a.js',conteudo}]}),{status:400});
  }
});
test('Inspeção local · filtra arquivos, guarda apenas notas do projeto, sinaliza outra versão e mantém resolução',t=>{
  const raiz=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'ayllu-insp-')));
  const db=new DatabaseSync(':memory:');
  t.after(()=>{db.close(); fs.rmSync(raiz,{force:true,recursive:true});});
  const rt={id:'loja',WD:raiz,pastaFisica:raiz};
  const servico=criarInspecaoLocal(db);
  const executar=(acao,extra={})=>servico.executar(rt,{acao,...extra});
  fs.writeFileSync(path.join(raiz,'.gitignore'),'oculto.ts\n');
  for(const f of ['loja.ts','oculto.ts','.env']) fs.writeFileSync(path.join(raiz,f),'abc');
  if (process.platform!=='win32') fs.symlinkSync(path.join(raiz,'loja.ts'),path.join(raiz,'link.ts'));
  assert.deepEqual(executar('listar').caminhos,['loja.ts']);
  for (const c of ['.env','oculto.ts','link.ts','../loja.ts']) assert.throws(()=>executar('prever',{caminhos:[c]}));
  const ler=()=>executar('prever',{caminhos:['loja.ts']}).arquivos[0];
  const {versao}=ler();
  const nota={id:randomUUID(),nota:randomUUID(),linha:1,versao,caminho:'loja.ts',autor:'Ana',texto:'Verificar',em:10,resolvido:false};
  executar('guardar',{notas:[nota]});
  assert.deepEqual(executar('pendencias').notas,[nota]);
  assert.deepEqual(servico.executar({...rt,id:'outro'},{acao:'pendencias'}).notas,[]);
  fs.writeFileSync(path.join(raiz,'loja.ts'),'def');
  assert.notEqual(ler().versao,versao);
  executar('resolver',{id:nota.id,nota:nota.nota});
  executar('guardar',{notas:[nota]});
  assert.deepEqual(executar('pendencias').notas,[]);
});

