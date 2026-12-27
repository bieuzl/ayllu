import { strict as assert } from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { criarComunicacaoProjeto } from '../build-ts/src/services/project-comms.js';
import { criarDespachoEquipe } from '../build-ts/src/services/team-dispatch.js';

test('comunicação usa a identidade do agente, persiste no projeto e mantém a pergunta quando o colega não pode responder', async t => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-comunicacao-'));
  const banco = abrirBancoAyllu({ dataDir });
  t.after(() => {
    banco.fechar();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  const lider = { id: 'lider', nome: 'Diretor', papel: 'lider' };
  const dev = { id: 'dev', nome: 'Dev Alfa', papel: 'codador' };
  const qa = { id: 'qa', nome: 'QA', papel: 'revisor' };
  const montarProjeto = id => ({ id, A: { lider, dev, qa } });
  const projetos = new Map([['loja', montarProjeto('loja')], ['portal', montarProjeto('portal')]]);
  const comunicacao = criarComunicacaoProjeto(banco.db, () => {});
  const despacho = criarDespachoEquipe({
    PROJETOS: projetos, CONTAS: {}, dataDir, comunicacao,
    delegarParaAgente: async () => assert.fail('Uma consulta não deve delegar trabalho.'),
    consultarColega: async (_rt, de, para) => {
      assert.equal(de.id, 'dev');
      if (para.id === 'lider') throw new Error('Ocupado');
      return 'Valide com o teclado.';
    }
  });
  t.after(() => despacho.encerrar());

  const limite = Date.now() + 2000;
  while (!despacho.obterInfo() && Date.now() < limite) await new Promise(resolve => setTimeout(resolve, 10));
  const { url, credencialComunicacao } = despacho.obterInfo();
  const chamar = async (acao, cliente, dados = {}) => {
    const res = await fetch(url + '/comunicacao', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + credencialComunicacao('loja', cliente) },
      body: JSON.stringify({ projetoId: 'loja', remetenteId: cliente, acao, ...dados })
    });
    return { status: res.status, ...await res.json() };
  };

  assert.equal((await chamar('caixa', 'dev', { projetoId: 'portal' })).status, 401);
  assert.equal((await chamar('caixa', 'dev', { remetenteId: 'qa' })).status, 401);
  const recado = await chamar('mensagem', 'dev', { alvo: 'Diretor', texto: 'Componente pronto. api_key=segredo' });
  assert.equal(recado.mensagem.para, 'lider');
  assert.match(recado.mensagem.texto, /\[REDACTED\]/);
  assert.deepEqual((await chamar('caixa', 'qa')).mensagens, []);
  assert.equal((await chamar('responder', 'qa', { alvo: recado.mensagem.id, texto: 'Outra resposta' })).status, 400);
  const resposta = await chamar('responder', 'lider', { alvo: recado.mensagem.id, texto: 'Vou revisar.' });
  assert.equal(resposta.mensagem.respostaA, recado.mensagem.id);
  assert.equal((await chamar('caixa', 'dev')).mensagens[0].texto, 'Vou revisar.');

  const parecer = await chamar('consultar', 'dev', { alvo: 'QA', texto: 'Como verificar?' });
  assert.equal(parecer.mensagem.texto, 'Valide com o teclado.');
  const semParecer = await chamar('consultar', 'dev', { alvo: 'Diretor', texto: 'Podemos seguir?' });
  assert.equal(semParecer.status, 409);
  const pendente = (await chamar('caixa', 'lider')).mensagens[0];
  assert.equal(pendente.estado, 'indisponivel');
  await chamar('responder', 'lider', { alvo: pendente.id, texto: 'Pode seguir.' });

  const reaberto = abrirBancoAyllu({ dataDir });
  try {
    const repositorio = criarComunicacaoProjeto(reaberto.db, () => {});
    const historico = repositorio.listar('loja');
    assert.equal(historico.length, 6);
    assert.equal(historico.find(m => m.id === parecer.mensagem.respostaA).estado, 'respondida');
    assert.equal(historico.find(m => m.id === pendente.id).estado, 'respondida');
    assert.deepEqual(repositorio.listar('portal'), []);
  } finally {
    reaberto.fechar();
  }
});
