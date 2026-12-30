import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listaPublica, compararListas } from '../public/shared-code.js';

const local = {repositorio:'empresa/vitrine', branch:'feat/menu', commit:'b'.repeat(40), arquivos:['src/menu.ts','docs/guia.md'], parcial:false};

test('A prévia envia somente campos públicos e caminhos selecionados',()=>{
  const p = {...local,fichaId:'Interna',agenteId:'interno',fichas:['Apenas local'],pasta:'/pasta',pr:27};
  const lista=listaPublica(p,new Set(['src/menu.ts','outro.ts']),'frontend');
  assert.deepEqual(lista,{...local,pr:27,funcao:'frontend',arquivos:['src/menu.ts'],parcial:true});
  p.arquivos.push('nao-publicado.txt');
  assert.deepEqual(lista.arquivos,['src/menu.ts']);
  p.arquivos.pop();
  assert.deepEqual(listaPublica(local,new Set(local.arquivos)),local);
});

test('A comparação agrupa pessoas pelo caminho relativo exato e exige o mesmo origin',()=>{
  const lista = [
    {...local,autor:'ana',branch:'feat/lista'},
    {...local,autor:'maria',commit:'a'.repeat(40),arquivos:['src/menu.ts','src/outra.ts']},
    {...local,autor:'joao',repositorio:'outro/vitrine'},
    {...local,autor:'ivan',arquivos:['menu.ts','SRC/menu.ts']}
  ];
  assert.deepEqual(compararListas(local,lista),[
    {arquivo:'src/menu.ts',autores:['ana','maria']},
    {arquivo:'docs/guia.md',autores:['ana']}
  ]);
  assert.deepEqual(compararListas(null,lista),[]);
});
