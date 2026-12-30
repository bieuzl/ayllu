import { test } from 'node:test';
import assert from 'node:assert/strict';
import {analisarTrabalho, validarEscopo, arquivosCitados} from '../public/shared-coordination.js';

test('Coordenação local identifica o primeiro responsável e sugere trabalho livre no mesmo repositório',()=>{
  const r={id:'ana',repositorio:'org/loja',arquivos:['SRC/CATÁLOGO.ts']};
  const outras=[{...r,repositorio:'org/outro',arquivos:['outra.ts']},r,{...r,id:'joao'}];
  const selecao=['src/cata\u0301logo.ts','outra.ts'];
  const relacao={arquivo:'outra.ts',dependeDe:'src/catálogo.ts'};
  assert.deepEqual(analisarTrabalho(r.repositorio,selecao,[relacao],outras),{
    livres:['outra.ts'],ocupados:[{nome:selecao[0],dono:r}],avisos:[{...relacao,dono:r}]
  });
  assert.deepEqual(analisarTrabalho(r.repositorio,['outra.ts'],[],outras).ocupados,[]);
});

test('Escopo local limita a seleção por quantidade, Unicode e tamanho em bytes',()=>{
  assert.equal(validarEscopo([]),false);
  assert.equal(validarEscopo(['Café','cafe\u0301']),false);
  assert.equal(validarEscopo(['a','b']),true);
  assert.equal(validarEscopo(Array.from({length:13},(_,i)=>String(i))),false);
  assert.equal(validarEscopo(Array.from({length:5},(_,i)=>'é'.repeat(150)+i)),false);
});

test('Fichas identificam citações de caminhos relativos sem confundir diretórios ou extensões',()=>{
  const nomes=['src/app.ts','app.ts','app','ui/login.js','arquivo com espaço.ts'];
  assert.deepEqual(arquivosCitados('Edite ./src/app.ts. Teste (ui/login.js) e "arquivo com espaço.ts".',nomes),[nomes[0],nomes[3],nomes[4]]);
  assert.deepEqual(arquivosCitados('Alterar test/src/app.ts, xapp.ts e ui/login.json',nomes),[]);
  assert.deepEqual(arquivosCitados('Altere SRC/APP.ts — src/app.ts',nomes),[nomes[0]]);
});
