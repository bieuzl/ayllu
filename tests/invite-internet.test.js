import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import criarRede from 'hyperdht/testnet.js';
import { hospedar, participar } from '../electron/sala-direta.js';

// Dois processos e dois perfis, mas uma única máquina. O bootstrap local
// exercita o transporte Internet sem publicar o convite nem testar NAT.
const repositorio = 'equipe-teste/loja-aurora';

if (process.argv[2] === 'convidado' && process.send) {
  const controle = new AbortController();
  process.once('disconnect', () => controle.abort());
  try {
    const [{ codigo, dht }] = await once(process, 'message');
    const visita = await participar({ codigo, apelido: 'Ana' }, controle.signal, { dht });
    const { sala, perfil } = visita.dados;
    const rota = '/v1/salas/' + sala.id;
    assert.equal(sala.papel, 'colaborador');
    assert.equal(sala.repositorio, repositorio);
    const agente = randomUUID();
    await visita.consultar('POST', rota + '/eventos', {
      agente, funcao: 'frontend', estado: 'executando', sequencia: 1
    });
    process.send({ membro: perfil.usuario.id, agente });
    await once(process, 'message');
    await assert.rejects(visita.consultar('GET', rota), { status: 403 });
  } finally {
    controle.abort();
    if (process.connected) process.disconnect();
  }
} else {
  test('Internet em HyperDHT isolado entre processos entrega o repositório uma vez e respeita revogação', {
    timeout: 30000
  }, async t => {
    const rede = await criarRede(4);
    const dht = { host: '127.0.0.1', bootstrap: rede.bootstrap, firewalled: false, port: 0 };
    const controle = new AbortController();
    t.after(async () => {
      controle.abort();
      await rede.destroy();
    });
    const host = await hospedar({
      nome: 'Loja', apelido: 'Gabriel', rede: 'internet', papel: 'colaborador', repositorio
    }, controle.signal, { dht });
    const { codigo } = host.dados.convite;
    assert.ok(codigo.startsWith('ayllu://sala/1/internet/'));
    assert.ok(!codigo.includes('loja-aurora'));
    // O convite não vai para a linha de comando nem para o ambiente do filho.
    const filho = fork(new URL(import.meta.url), ['convidado'], { execArgv: [], env: {} });
    const fim = once(filho, 'exit');
    t.after(() => {
      if (filho.exitCode === null && filho.signalCode === null) filho.kill();
    });
    const recebido = once(filho, 'message');
    filho.send({ codigo, dht });
    const [dados] = await Promise.race([recebido, fim]);
    assert.ok(dados?.membro, 'O processo convidado encerrou antes de publicar atividade.');
    const rota = '/v1/salas/' + host.dados.sala.id;
    const sala = host.consultar('GET', rota);
    assert.equal(sala.membros.length, 2);
    assert.equal(sala.eventos[0].agente, dados.agente);
    await assert.rejects(participar({ codigo, apelido: 'Bia' }, controle.signal, { dht }), { status: 403 });
    host.consultar('DELETE', rota + '/membros/' + dados.membro);
    filho.send('revogado');
    assert.deepEqual(await fim, [0, null]);
    assert.equal(host.consultar('GET', rota).eventos.length, 0);
  });
}
