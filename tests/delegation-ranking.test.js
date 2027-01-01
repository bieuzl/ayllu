import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recomendar } from '../public/delegation-ranking.js';

const repositorio = 'org/loja';
const oferta = (autor,funcao='frontend',agente=funcao) => ({autor,agente,funcao,repositorio,disponivel:true,em:42});
const ana = oferta('ana');
const bia = oferta('bia','backend');
const base = {usuario:'eu',repositorio,agentes:[ana,bia]};

test('A sugestão exige presença, disponibilidade, outra pessoa e o mesmo repositório', () => {
  const agentes = [oferta('eu'),{...ana,repositorio:'org/outro'},{...bia,disponivel:false},
    {...ana,disponivel:undefined},oferta('ana','frontend','web')];
  assert.deepEqual(recomendar({...base,agentes}).map(a=>a.agente),['web']);
  assert.deepEqual(recomendar({...base,usuario:''}),[]);
  assert.deepEqual(recomendar({...base,repositorio:''}),[]);
});

test('A escolha explícita é obrigatória, mesmo quando o resumo sugere outra área', () => {
  const pedido = {...base,resumo:'Ajustar a API e o banco de dados',arquivos:['db/seed.sql']};
  assert.deepEqual(recomendar({...pedido,funcao:'frontend'}).map(a=>a.autor),['ana']);
  assert.deepEqual(recomendar({...pedido,funcao:'design'}),[]);
  assert.equal(recomendar(pedido)[0].autor,'bia');
});

test('Reconhece especialidades pelo pedido e pelos caminhos sem depender de um modelo', () => {
  const agentes = ['agente','backend','qa','release','frontend','prompt','diretor','integracao','design']
    .map(funcao=>oferta('ana',funcao));
  for (const [resumo,arquivo,esperada] of [
    ['Ajuste o BOTA\u0303O','src/Catalogo.tsx','frontend'],
    ['Corrigir','components/Login.test.tsx','qa'],
    ['Corrigir','server/controllers/precos.ts','backend'],
    ['Corrigir','.github/workflows/publicar.yml','release'],
    ['Ajuste a paleta','src/App.tsx','design'],
    ['Rever instruções','AGENTS.md','prompt'],
    ['Corrigir integração','lib/utils.js','integracao'],
    ['Planejar a entrega','docs/etapas.md','diretor']
  ]) {
    const [sugestao] = recomendar({...base,agentes,arquivos:[arquivo],resumo});
    assert.equal(sugestao.funcao,esperada,arquivo);
    assert.ok(sugestao.motivo && Number.isFinite(sugestao.pontos));
  }
});

test('Ignora agentes ocupados sem bloquear arquivos reservados por outra pessoa', () => {
  const arquivos = ['src/app.tsx'];
  for (const estado of ['pendente','aceita','executando']) {
    const itens = [{destino:'ana',agente:ana.agente,estado}];
    assert.deepEqual(recomendar({...base,itens}).map(a=>a.autor),['bia']);
  }
  for (const estado of ['ativa','fila']) {
    const reservas = [{...ana,arquivos,estado}];
    assert.deepEqual(recomendar({...base,arquivos,reservas}).map(a=>a.autor),['bia']);
  }
  const itens = ['concluida','recusada','cancelada','falhou'].map(estado=>({destino:'ana',agente:ana.agente,estado}));
  assert.equal(recomendar({...base,itens}).length,2);
});

test('Compara carga por participante, sem contar duas vezes delegação e reserva do mesmo agente', () => {
  const agentes = [ana,oferta('bia'),oferta('caio')];
  const reservas = [oferta('ana','qa'),oferta('bia','qa'),oferta('bia','backend')];
  const itens = [{destino:'ana',agente:'qa',estado:'executando'}];
  const resultado = recomendar({...base,agentes,reservas,itens});
  assert.deepEqual(resultado.map(a=>a.autor),['caio','ana','bia']);
  assert.match(resultado[1].motivo,/1 agente ocupado/);
  assert.ok(resultado[0].pontos > resultado[1].pontos && resultado[1].pontos > resultado[2].pontos);
});

test('Resultado determinístico, sem alterar a entrada ou mudar em renovações', () => {
  const agentes = Object.freeze([oferta('bia'),oferta('ana','frontend','z'),oferta('ana','frontend','a')].map(Object.freeze));
  const resumo = 'Ajustar front-end';
  const ordem = (lista) => recomendar({...base,agentes:lista,resumo}).map(a=>a.agente);
  assert.deepEqual(ordem(agentes),['a','z','frontend']);
  assert.deepEqual(ordem([...agentes].reverse().map((a,i)=>({...a,em:i}))),ordem(agentes));
});
