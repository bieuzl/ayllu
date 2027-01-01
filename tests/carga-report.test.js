import test from 'node:test';
import assert from 'node:assert/strict';
import { avaliar } from '../scripts/avaliar-carga.mjs';

function dados(n, fim={}) {
  const cabeçalho={modo:'8h',projetos:20,agentes:100,linhasP00:100000,provedoresSimulados:['a','b','c','d','e']};
  const linhas=Array.from({length:n},(_,i)=>({rodada:i+1,pico:100,ms:2000,p95Ms:1900,rssMiB:100,
    chamadasAcumuladas:(i+1)*100,tokensSimuladosAcumulados:(i+1)*1200}));
  const resumo=fim===null ? [] : [{concluido:true,rodadas:n,tarefas:n*100,segundos:28800,...fim}];
  return [cabeçalho,...linhas,...resumo].map(x=>JSON.stringify(x)).join('\n');
}
test('carga só é aprovada com duração, contadores e cobertura confirmados',()=>{
  assert.equal(avaliar(dados(480)).estado,'Aprovado');
  assert.equal(avaliar(dados(480,null)).estado,'Em andamento');
  assert.equal(avaliar(dados(47)).estado,'Concluído com cobertura parcial');
  assert.equal(avaliar(dados(11,{concluido:false,segundos:700})).estado,'Interrompido');
  assert.throws(()=>avaliar(dados(480,{segundos:100})),/Duração/);
  assert.throws(()=>avaliar(dados(480,{tarefas:1})),/Resumo/);
  assert.throws(()=>avaliar(dados(480).replace('"pico":100','"pico":99')),/Contadores/);
});
