import test from 'node:test';
import assert from 'node:assert/strict';
import { agentesRemotos } from '../public/shared-map.js';

const sala = {
  usuarioId: 'eu',
  membros: [
    {id:'eu', nome:'Dono', online:true},
    {id:'uma', nome:'Ana', online:true},
    {id:'outra', nome:'Bia', online:false}
  ],
  eventos: [
    {autor:'eu', agente:'x', funcao:'diretor', estado:'disponivel', em:1, sequencia:1},
    {autor:'uma', agente:'x', funcao:'frontend', estado:'executando', em:2, sequencia:2},
    {autor:'outra', agente:'x', funcao:'qa', estado:'executando', em:3, sequencia:3},
    {autor:'uma', agente:'x', funcao:'frontend', estado:'concluido', em:4, sequencia:4},
    {autor:'uma', agente:'y', funcao:'backend', estado:'aguardando', rotulo:'Loja', em:5, sequencia:5, pasta:'privada'},
    {autor:'removido', agente:'y', funcao:'backend', estado:'executando', em:6, sequencia:6},
  ]
};

test('Mapa prioriza pessoas distintas, separa autores e exibe só o estado público mais recente', () => {
  assert.deepEqual(agentesRemotos(sala), [
    {nome:'Ana', funcao:'backend', estado:'aguardando', rotulo:'Loja'},
    {nome:'Bia', funcao:'qa', estado:'ausente', rotulo:''},
    {nome:'Ana', funcao:'frontend', estado:'concluido', rotulo:''}
  ]);
});

test('Mapa deixa de exibir atividade como atual se a sala perde sinal ou a sessão é revogada', () => {
  assert.deepEqual(agentesRemotos({...sala, semSinal:true}).map(a => a.estado), ['semSinal','semSinal','semSinal']);
  assert.deepEqual(agentesRemotos({...sala, usuarioId:null}), []);
  assert.deepEqual(agentesRemotos({...sala, usuarioId:'revogado'}), []);
  assert.deepEqual(agentesRemotos({...sala, membros:[sala.membros[0]]}), []);
});
