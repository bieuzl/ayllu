import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { iniciarColaboracao } from '../collaboration/server.js';

async function testar(t, arquivo = ':memory:') {
  let instante = Date.now();
  let piloto = await iniciarColaboracao({ arquivo, agora: () => instante });
  t.after(() => piloto.fechar());
  const dono = piloto.provisionar('gabriel', 'Gabriel');
  const ana = piloto.provisionar('ana', 'Ana');
  const leo = piloto.provisionar('leo', 'Leonardo');

  async function chamar(token, metodo, rota, corpo, status = 200, cabecalhos = {}) {
    const res = await fetch(piloto.url + '/v1' + rota, {
      method: metodo,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...cabecalhos },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    assert.equal(res.headers.get('Cache-Control'), 'no-store');
    const resposta = await res.json();
    if (status === 'concorrente') return res.status;
    assert.equal(res.status, status, metodo + ' ' + rota);
    if (status !== 200) assert.deepEqual(Object.keys(resposta), ['erro']);
    return resposta;
  }

  const { id } = await chamar(dono, 'POST', '/salas', { nome: 'Loja' });
  const sala = '/salas/' + id;
  const convidar = (usuario = 'ana', papel = 'colaborador') => chamar(dono, 'POST', sala + '/convites', { usuario, papel });
  const entrar = (token, codigo, status) => chamar(token, 'POST', '/entrar', { codigo }, status);
  return {
    dono, ana, leo, chamar, convidar, entrar, sala, avancar: ms => { instante += ms; },
    renovar: id => piloto.renovar(id),
    async reiniciar() {
      await piloto.fechar();
      piloto = await iniciarColaboracao({ arquivo, agora: () => instante });
    }
  };
}

const evento = { agente: randomUUID(), funcao: 'frontend', estado: 'executando', sequencia: 10 };

test('Colaboração · convite individual, revogável, expira em 24h e só entra uma vez', async t => {
  const { dono, ana, leo, sala, chamar, convidar, entrar, avancar } = await testar(t);
  await chamar(ana, 'GET', sala, undefined, 403);
  const antigo = await convidar();
  await entrar(leo, antigo.codigo, 403);
  avancar(24 * 3600000);
  await entrar(ana, antigo.codigo, 403);
  const cancelado = await convidar();
  await chamar(dono, 'DELETE', sala + '/convites/' + cancelado.id);
  await entrar(ana, cancelado.codigo, 403);
  const anterior = await convidar();
  const atual = await convidar('ana', 'observador');
  await entrar(ana, anterior.codigo, 403);
  assert.deepEqual((await chamar(dono, 'GET', sala)).convites, [
    { id: atual.id, expiraEm: atual.expiraEm, usuario: 'ana', papel: 'observador' }
  ]);
  assert.equal((await entrar(ana, atual.codigo)).papel, 'observador');
  await entrar(ana, atual.codigo, 403);
  await convidar('leo');
  assert.deepEqual((await chamar(ana, 'GET', sala)).convites, []);
  await chamar(ana, 'POST', sala + '/eventos', evento, 403);
  await chamar(ana, 'POST', sala + '/convites', { usuario: 'leo', papel: 'colaborador' }, 403);
  await chamar(ana, 'DELETE', sala + '/membros/gabriel', undefined, 403);
  await chamar(dono, 'DELETE', sala + '/membros/gabriel', undefined, 403);
  const outra = await chamar(dono, 'POST', '/salas', { nome: 'App' });
  await chamar(ana, 'GET', '/salas/' + outra.id, undefined, 403);
});

test('Colaboração · separa autores, rejeita comandos, duplicatas conflitantes e eventos fora de ordem', async t => {
  const { dono, ana, sala, chamar, convidar, entrar, avancar } = await testar(t);
  await entrar(ana, (await convidar()).codigo);
  const postar = (token, campos = {}, status) => chamar(token, 'POST', sala + '/eventos', { ...evento, ...campos }, status);
  await postar(dono);
  await postar(ana);
  await postar(ana);
  await postar(ana, { sequencia: 9 }, 409);
  await postar(ana, { estado: 'concluido' }, 409);
  for (const campos of [
    { autor: 'gabriel' }, { prompt: 'SEGREDO' }, { funcao: '/Users/ana' },
    { estado: 'iniciarTerminal' }, { comando: 'SEGREDO' }, { agente: 'SEGREDO' }, { sequencia: 1.5 }
  ]) await postar(ana, campos, 400);
  const { eventos } = await chamar(dono, 'GET', sala);
  assert.deepEqual(eventos.map(({ em, ...e }) => e), [
    { ...evento, autor: 'gabriel' }, { ...evento, autor: 'ana' }
  ]);
  await chamar(ana, 'POST', sala + '/pausar', {});
  const buscar = () => chamar(dono, 'GET', sala);
  const online = async () => (await buscar()).membros.find(m => m.id === 'ana').online;
  assert.equal(await online(), false);
  assert.equal((await buscar()).eventos.at(-1).estado, 'pausado');
  await postar(ana, { sequencia: 12 });
  assert.equal(await online(), true);
  avancar(45_000);
  assert.equal(await online(), false);
  assert.equal((await buscar()).eventos.at(-1).estado, 'executando');
  await chamar(dono, 'DELETE', sala + '/membros/ana');
  await chamar(ana, 'GET', sala, undefined, 403);
  await postar(ana, { sequencia: 13 }, 403);
  assert.deepEqual((await buscar()).eventos.map(e => e.autor), ['gabriel']);
  avancar(7 * 24 * 3600000);
  assert.deepEqual((await buscar()).eventos, []);
});

test('Colaboração · só aceita JSON limitado e credenciais individuais do backend', async t => {
  const { dono, sala, chamar, renovar } = await testar(t);
  await chamar(dono, 'POST', sala + '/eventos', evento, 415, { 'Content-Type': 'text/plain' });
  await chamar(dono, 'POST', sala + '/eventos', { corpo: 'x'.repeat(2200) }, 413);
  await chamar(dono, 'GET', '/me', undefined, 403, { Origin: 'https://example.com' });
  await chamar('', 'GET', '/me', undefined, 401);
  const novo = renovar('gabriel');
  await chamar(dono, 'GET', sala, undefined, 401);
  const me = await chamar(novo, 'GET', '/me');
  assert.equal(me.salas[0].papel, 'responsavel');
  assert.deepEqual(me.usuario, { id: 'gabriel', nome: 'Gabriel' });
});

test('Colaboração · mantém acesso e eventos no reinício, sem salvar códigos e credenciais em claro', async t => {
  const pasta = await mkdtemp(join(tmpdir(), 'ayllu-piloto-'));
  const arquivo = join(pasta, 'equipes.sqlite');
  const { dono, ana, sala, chamar, convidar, entrar, reiniciar } = await testar(t, arquivo);
  t.after(() => rm(pasta, { recursive: true, force: true }));
  const { codigo } = await convidar();
  const bytes = await readFile(arquivo);
  for (const segredo of [dono, ana, codigo]) assert.equal(bytes.includes(segredo), false);
  await entrar(ana, codigo);
  await chamar(ana, 'POST', sala + '/eventos', evento);
  await reiniciar();
  await entrar(ana, codigo, 403);
  const dados = await chamar(dono, 'GET', sala);
  assert.equal(dados.eventos[0].autor, 'ana');
  assert.equal(dados.membros.find(m => m.id === 'ana').online, false);
});

test('Colaboração · duas requisições concorrentes só consomem o convite uma vez', async t => {
  const { ana, entrar, convidar, sala, chamar } = await testar(t);
  const { codigo } = await convidar();
  const resultados = await Promise.all([entrar(ana, codigo, 'concorrente'), entrar(ana, codigo, 'concorrente')]);
  assert.deepEqual(resultados.sort(), [200, 403]);
  assert.equal((await chamar(ana, 'GET', sala)).membros.length, 2);
});

test('Colaboração · remoção e reentrada com outro papel invalidam a publicação anterior', async t => {
  const { ana, dono, entrar, convidar, sala, chamar } = await testar(t);
  const { codigo } = await convidar();
  await entrar(ana, codigo);
  await chamar(ana, 'POST', sala + '/eventos', evento);
  await chamar(dono, 'DELETE', sala + '/membros/ana');
  await entrar(ana, codigo, 403);
  await entrar(ana, (await convidar('ana', 'observador')).codigo);
  assert.deepEqual((await chamar(ana, 'GET', sala)).eventos, []);
  await chamar(ana, 'POST', sala + '/eventos', evento, 403);
});

test('Somente o responsável muda permissões e a redução interrompe publicações', async t => {
  const {dono,ana,leo,sala,convidar,entrar,chamar}=await testar(t);
  await entrar(ana,(await convidar('ana','observador')).codigo);
  await entrar(leo,(await convidar('leo','colaborador')).codigo);
  const rota=sala+'/membros/ana';
  const permitir={papel:'colaborador'};
  await chamar(ana,'POST',rota,permitir,403);
  await chamar(leo,'POST',rota,permitir,403);
  await chamar(dono,'POST',rota,{papel:'responsavel'},400);
  await chamar(dono,'POST',sala+'/membros/gabriel',permitir,403);
  await chamar(dono,'POST',rota,permitir);
  await chamar(ana,'POST',sala+'/eventos',evento);
  await chamar(leo,'POST',sala+'/eventos',evento);
  await chamar(dono,'POST',rota,{papel:'observador'});
  await chamar(ana,'POST',sala+'/eventos',{...evento,sequencia:11},403);
  const dados=await chamar(ana,'GET',sala);
  assert.equal(dados.papel,'observador');
  assert.deepEqual(dados.eventos.map(e=>e.autor),['leo']);
});

test('Colaboração · três identidades acompanham a mesma sala com permissões e revogação independentes', async t=>{
  const {dono,ana,leo,chamar,convidar,entrar,sala}=await testar(t);
  const [escrita,leitura]=await Promise.all([convidar('ana'),convidar('leo','observador')]);
  await Promise.all([entrar(ana,escrita.codigo),entrar(leo,leitura.codigo)]);
  await Promise.all([chamar(dono,'POST',sala+'/eventos',evento),
    chamar(ana,'POST',sala+'/eventos',evento),chamar(leo,'POST',sala+'/eventos',evento,403)]);
  for (const token of [dono,ana,leo]) {
    const estado=await chamar(token,'GET',sala);
    assert.deepEqual(estado.eventos.map(e=>e.autor).sort(),['ana','gabriel']);
    assert.equal(estado.membros.length,3);
  }
  await chamar(dono,'DELETE',sala+'/membros/leo');
  await chamar(leo,'GET',sala,undefined,403);
  await chamar(ana,'POST',sala+'/eventos',{...evento,sequencia:11});
});
