import assert from 'node:assert/strict';
import test from 'node:test';
import { distribuir, filtrarProjetos } from '../public/regions.js';

test('endereços visuais de 0 a 100 projetos, vagas, conflitos e restauração', () => {
  for (const n of [0,1,6,7,12,30,50,100]) {
    const lista = Array.from({length:n}, (_,lote)=>({id:String(lote),lote}));
    const antes = structuredClone(lista);
    const padrao = distribuir(lista);
    assert.equal(padrao.indices.length, Math.ceil(n/6));
    assert.equal(padrao.sugestao(0), Math.floor(n/6));
    const editado = distribuir(lista, new Map([['0',7],['2',7],['3',-1]]));
    assert.equal(new Set(editado.posicoes.values()).size,n);
    if(n) assert.equal(editado.posicoes.get('0'),7);
    for (const projetos of editado.regioes.values()) assert.ok(projetos.length<=6);
    assert.deepEqual(lista,antes);
    assert.deepEqual(distribuir(lista.slice().reverse(),editado.posicoes).posicoes,editado.posicoes);
  }
});
test('busca desambigua pastas, nomes de cidade, acentos e atividades',()=>{
  const ps=[{nome:'Café',pasta:'/app/loja',id:'a',trabalhandoQtd:1},
    {nome:'Café',pasta:'/api/loja',id:'b',precisamDeVoce:1}];
  const buscar=(q,f)=>filtrarProjetos(ps,q,f,new Set(['a']),p=>p.id==='a'?'Vila':'Baía',id=>id==='b');
  assert.deepEqual(buscar('cafe'),ps);
  assert.deepEqual(buscar('api'),[ps[1]]);
  assert.deepEqual(buscar('baia'),[ps[1]]);
  for(const f of ['favoritos','ativos','meus']) assert.deepEqual(buscar('',f),[ps[0]]);
  for(const f of ['revisao','equipe']) assert.deepEqual(buscar('',f),[ps[1]]);
});
