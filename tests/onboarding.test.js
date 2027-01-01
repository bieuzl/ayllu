import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
import { criarConfigLimpa } from '../build-ts/src/config/settings.js';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { gerarTokenSessao } from '../build-ts/src/security/auth.js';
import { criarRuntimeServidor } from '../build-ts/src/server/runtime.js';
import { criarConexoesWs } from '../build-ts/src/ws/connections.js';
import { criarHandlersWs } from '../build-ts/src/ws/handlers.js';

function criarFixture(t) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-onboarding-'));
  const dataDir = path.join(raiz, 'dados');
  const abrirBanco = () => abrirBancoAyllu({ dataDir, criarConfigPadrao: criarConfigLimpa });
  const banco = abrirBanco();
  const conexoes = criarConexoesWs();
  const runtime = criarRuntimeServidor({
    appVersion: '2.0.1', versao: 'v2.0.1', db: banco, send: conexoes.send,
    armazenamento: { dataDir, homeDir: raiz, vault: banco.vault, raizesBloqueadasProjeto: [dataDir] },
    logger: { warn() {} }
  });
  t.after(async () => {
    conexoes.encerrar();
    await runtime.encerrarProcessos();
    banco.fechar();
    fs.rmSync(raiz, { recursive: true, force: true });
  });
  const sessionToken = gerarTokenSessao();
  const conectar = criarHandlersWs({ runtime, conexoes, obterSessao: () => ({ porta: 4760, hostBind: '127.0.0.1', sessionToken }) });

  function cliente(url = '/') {
    const eventos = [];
    const ws = Object.assign(new EventEmitter(), {
      readyState: 1,
      send: dados => eventos.push(JSON.parse(dados)),
      terminate() { this.readyState = 3; this.emit('close'); },
      close() { this.terminate(); }
    });
    conectar(ws, {
      url,
      headers: { host: '127.0.0.1:4760', origin: 'http://127.0.0.1:4760', 'x-ayllu-token': sessionToken }
    });
    return {
      fechar: () => ws.close(),
      snapshot: () => eventos.findLast(e => e.t === 'snap'),
      async enviar(dados, resposta) {
        const inicio = eventos.length;
        ws.emit('message', JSON.stringify(dados));
        for (let i = 0; i < 200; i++) {
          const evento = eventos.slice(inicio).find(e => e.t === resposta);
          if (evento) return evento;
          await esperar(10);
        }
        assert.fail(`Sem resposta ${resposta} para ${dados.t}`);
      }
    };
  }
  return { banco, abrirBanco, cliente, raiz, runtime };
}

test('reabrir a mesma pasta pelo seletor ou onboarding preserva o projeto existente', async t => {
  const { cliente, raiz } = criarFixture(t);
  const app = cliente();
  const pasta = path.join(raiz, 'existente');
  fs.mkdirSync(path.join(pasta, '.ayllu'), { recursive: true });
  const config = path.join(pasta, '.ayllu', 'mcps.json');
  fs.writeFileSync(config, '{}');
  const criar = { t: 'criarProjetoLote', nome: 'Original', pasta, lote: 0, abrirExistente: true };
  const original = await app.enviar(criar, 'projetoCriado');
  assert.equal(original.ok, true);
  assert.equal(fs.readFileSync(config, 'utf8'), '{}');
  const link = path.join(raiz, 'atalho');
  fs.symlinkSync(pasta, link, 'junction');
  for (const dados of [
    { pasta: link, lote: 1 },
    { pasta: '~/existente', lote: 0 },
    { pasta, onboarding: true, criarPasta: true }
  ]) {
    const resultado = await app.enviar({ ...criar, nome: 'Outro', ...dados }, 'projetoCriado');
    assert.equal(resultado.ok, true);
    assert.equal(resultado.existente, true);
    assert.equal(resultado.projetoId, original.projetoId);
    assert.equal(resultado.lote, 0);
  }
  assert.equal(fs.readFileSync(config, 'utf8'), '{}');
  assert.deepEqual(cliente().snapshot().projetos.map(p => p.nome), ['Original']);
});

test('onboarding valida a pasta, retoma após recarregar e aceita o primeiro pedido pelo Diretor', async t => {
  const { banco, abrirBanco, cliente, raiz, runtime } = criarFixture(t);
  const app = cliente();
  assert.equal(app.snapshot().onboarding, null);
  assert.deepEqual(app.snapshot().projetos, []);
  const pasta = path.join(raiz, 'novo projeto');
  const criar = { t: 'criarProjetoLote', onboarding: true, nome: 'Meu projeto', pasta };
  assert.equal((await app.enviar(criar, 'projetoCriado')).ok, false);
  assert.equal(fs.existsSync(pasta), false);
  const protegida = path.join(raiz, 'dados', 'diretorio');
  assert.equal((await app.enviar({ ...criar, pasta: protegida, criarPasta: true }, 'projetoCriado')).ok, false);
  assert.equal(fs.existsSync(protegida), false);
  const { projetoId, ok } = await app.enviar({ ...criar, criarPasta: true }, 'projetoCriado');
  assert.equal(ok, true);
  assert.ok(fs.statSync(pasta).isDirectory());

  const recarregado = cliente().snapshot();
  assert.equal(recarregado.onboarding, 'pendente');
  const [projeto] = recarregado.projetos;
  assert.equal(projeto.id, projetoId);
  assert.equal(projeto.pastaValida, true);
  assert.ok(projeto.agentes.some(a => a.papel === 'lider'));

  const pedido = { t: 'comando', onboarding: true, projetoId, texto: 'Explore o projeto', modo: 'revisar' };
  assert.equal((await app.enviar(pedido, 'onboardingPedido')).ok, false);
  assert.equal(banco.obterOnboarding(), 'pendente');
  const conta = { id: 'A', adapter: 'cli', comando: process.execPath, nome: 'Executável de teste' };
  assert.equal((await app.enviar({ t: 'testarConta', onboarding: true, conta }, 'resultadoTesteConta')).ok, true);
  assert.equal((await app.enviar({ t: 'salvarContasIa', onboarding: true, contas: [conta] }, 'contasIaAtualizadas')).ok, true);
  assert.equal(app.snapshot().iaConectada, true);

  // Exercita a fila e a revisão de uma tarefa sem pedir que um motor externo gere código.
  runtime.config.obterConfig().orquestracao.usarPrompter = false;
  assert.equal((await app.enviar({ ...pedido, projetoId: 'inexistente' }, 'onboardingPedido')).ok, false);
  assert.equal((await app.enviar(pedido, 'onboardingPedido')).ok, true);
  assert.equal(banco.listarExecucoesTarefas(projetoId)[0].prompt, pedido.texto);
  assert.equal(cliente().snapshot().onboarding, 'concluido');
  const reaberto = abrirBanco();
  try {
    assert.equal(reaberto.obterOnboarding(), 'concluido');
  } finally {
    reaberto.fechar();
  }
  const revisaoId = app.snapshot().projetos[0].revisaoAtiva.id;
  await app.enviar({ t: 'descartar', id: revisaoId }, 'snap');
  assert.equal(banco.listarExecucoesTarefas(projetoId)[0].status, 'discarded');
});

test('pular onboarding persiste no SQLite sem projetos e sobrevive a uma gravação de configuração', async t => {
  const { banco, abrirBanco, cliente } = criarFixture(t);
  const app = cliente();
  assert.equal((await app.enviar({ t: 'pularOnboarding' }, 'onboardingPulado')).ok, true);
  banco.salvarConfigCompleta(criarConfigLimpa());
  assert.equal(cliente().snapshot().onboarding, 'pulado');
  const reaberto = abrirBanco();
  try {
    assert.equal(reaberto.obterOnboarding(), 'pulado');
    assert.deepEqual(reaberto.carregarConfigCompleta().projetos, []);
  } finally {
    reaberto.fechar();
  }
});

test('revisão de prompt começa desmarcada e persiste ao ser marcada no Chat', async t => {
  const { cliente, abrirBanco } = criarFixture(t);
  const app = cliente();
  assert.equal(app.snapshot().configCompleta.orquestracao.revisaoPadrao, false);
  const alterado = await app.enviar({ t: 'definirRevisaoPadrao', valor: true }, 'snap');
  assert.equal(alterado.configCompleta.orquestracao.revisaoPadrao, true);
  const reaberto = abrirBanco();
  try {
    assert.equal(reaberto.carregarConfigCompleta().orquestracao.revisaoPadrao, true);
  } finally {
    reaberto.fechar();
  }
});

test('cadastros concorrentes preservam a vaga de cada projeto, abrem duplicatas e reutilizam lotes removidos', async t => {
  const { cliente, raiz, runtime } = criarFixture(t);
  const janelas = Array.from({ length: 13 }, () => cliente('/?projeto='));
  const pastas = janelas.map((_, i) => {
    const pasta = path.join(raiz, 'pasta-' + i);
    fs.mkdirSync(pasta);
    return pasta;
  });
  const criar = i => janelas[i].enviar({ t: 'criarProjetoLote', nome: 'Loja', pasta: pastas[i] }, 'projetoCriado');
  const respostas = await Promise.all(janelas.map((_, i) => criar(i)));
  assert.deepEqual(respostas.map(r => r.lote), janelas.map((_, i) => i));
  assert.equal(new Set(respostas.map(r => r.projetoId)).size, 13);
  const duplicados = await Promise.all(janelas.map(janela =>
    janela.enviar({ t: 'criarProjetoLote', nome: 'Cópia', pasta: pastas[6] }, 'projetoCriado')));
  assert.ok(duplicados.every(r => r.existente && r.projetoId === respostas[6].projetoId));
  const rt = runtime.projetos.PROJETOS.get(respostas[0].projetoId);
  assert.equal((await janelas[0].enviar({ t: 'removerProjeto', projetoId: respostas[4].projetoId }, 'resultadoAcao')).ok, true);
  assert.equal((await criar(4)).lote, 4);
  assert.equal(runtime.projetos.PROJETOS.get(rt.id), rt);
  assert.equal(janelas[0].snapshot().projetos.length, 13);
});

test('detalhes locais seguem as janelas em uso e clientes antigos continuam recebendo o snapshot completo', async t => {
  const { cliente, raiz, runtime } = criarFixture(t);
  const primeira = cliente('/?projeto=');
  const ids = [];
  for (const nome of ['Ponte', 'Mar', 'Lago']) {
    const pasta = path.join(raiz, nome);
    fs.mkdirSync(pasta);
    fs.writeFileSync(path.join(pasta, 'leia.md'), nome);
    const { projetoId } = await primeira.enviar({ t: 'criarProjetoLote', pasta, nome, equipeInicial: 'estrutura' }, 'projetoCriado');
    ids.push(projetoId);
  }
  const detalhados = () => primeira.snapshot().projetos.filter(p => p.detalhesCarregados).map(p => p.id);
  assert.deepEqual(detalhados(), [ids[0]]);
  assert.ok(primeira.snapshot().projetos.every(p => p.agentes.length));
  const segunda = cliente('/?projeto=' + ids[1]);
  assert.deepEqual(detalhados(), ids.slice(0, 2));
  await primeira.enviar({ t: 'selecionarProjeto', projetoId: ids[2] }, 'snap');
  assert.deepEqual(detalhados(), ids.slice(1));
  assert.deepEqual(primeira.snapshot().projetos.map(p => p.arquivos), [[], ['leia.md'], ['leia.md']]);
  const legado = cliente();
  assert.deepEqual(detalhados(), ids);
  legado.fechar();
  segunda.fechar();
  runtime.snap();
  assert.deepEqual(detalhados(), [ids[2]]);
});

test('arquivo mantém lote, histórico e equipe, bloqueia acessos e restaura sem sobrescrever arquivos locais', async t => {
  const { banco, abrirBanco, cliente, raiz, runtime } = criarFixture(t);
  const janela = cliente();
  const pasta = path.join(raiz, 'loja');
  fs.mkdirSync(pasta);
  const arquivo = path.join(pasta, 'fonte.txt');
  fs.writeFileSync(arquivo, 'preservar');
  fs.writeFileSync(path.join(pasta, 'package.json'), '{}');
  const criar = { t: 'criarProjetoLote', nome: 'Loja', pasta, equipeInicial: 'estrutura' };
  const { projetoId } = await janela.enviar(criar, 'projetoCriado');
  const antes = janela.snapshot().projetos[0];
  const agenteEmDescanso = runtime.projetos.PROJETOS.get(projetoId).A[antes.agentes[0].id];
  Object.assign(agenteEmDescanso, { usados: 123, estado: 'dormindo', acordaEm: Date.now() + 60_000 });
  banco.registrarMensagemChat({ projectId: projetoId, autor: 'Teste', mensagem: 'Minha mensagem' });
  const alterar = acao => janela.enviar({ t: acao, projetoId }, 'resultadoAcao');
  const resposta = await alterar('arquivarProjeto');
  assert.equal(resposta.ok, true, resposta.detalhe);
  assert.equal(resposta.projetoId, projetoId);
  assert.deepEqual(janela.snapshot().projetos, []);
  assert.deepEqual(janela.snapshot().arquivados, [{ id: projetoId, lote: 0, nome: 'Loja', pasta: antes.pasta }]);
  assert.match((await janela.enviar(criar, 'projetoCriado')).erro, /arquivado/);
  const segunda = path.join(raiz, 'nova');
  fs.mkdirSync(segunda);
  const novo = await janela.enviar({ ...criar, pasta: segunda }, 'projetoCriado');
  assert.equal(novo.lote, 1);
  assert.equal((await janela.enviar({ t: 'atualizarProjeto', projetoId: novo.projetoId, pasta }, 'configSalva')).ok, false);
  assert.equal(runtime.projetos.localizarProjeto(projetoId), undefined);
  const aviso = await janela.enviar({ t: 'comando', projetoId, texto: 'pedido obsoleto' }, 'avisoSistema');
  assert.equal(aviso.tipo, 'sem-projeto');
  assert.throws(() => runtime.resolverTerminal(projetoId, 'shell'));
  const reaberto = abrirBanco();
  try {
    const salvo = reaberto.carregarConfigCompleta().projetos[0];
    assert.equal(salvo.id, projetoId);
    assert.equal(salvo.arquivado, true);
    assert.equal(salvo.lote, 0);
    assert.deepEqual(salvo.stack, ['node']);
    assert.deepEqual(salvo.agentes.map(a => a.id), antes.agentes.map(a => a.id));
  } finally { reaberto.fechar(); }
  const desconectada = path.join(raiz, 'removida');
  fs.renameSync(pasta, desconectada);
  assert.equal((await alterar('restaurarProjeto')).ok, false);
  assert.equal(fs.existsSync(pasta), false);
  fs.renameSync(desconectada, pasta);
  assert.equal((await alterar('restaurarProjeto')).ok, true);
  const depois = janela.snapshot().projetos[0];
  assert.equal(depois.id, projetoId);
  assert.equal(depois.lote, 0);
  assert.equal(depois.agentes[0].usados, 123);
  assert.equal(depois.agentes[0].acordaEm, agenteEmDescanso.acordaEm);
  assert.equal(depois.logs[0].msg, 'Minha mensagem');
  assert.equal(fs.readFileSync(arquivo, 'utf8'), 'preservar');
  assert.deepEqual(janela.snapshot().arquivados, []);
});

test('o servidor recusa o arquivo durante tarefas, terminais, automações ativas, agendamentos e falhas de gravação', async t => {
  const { banco, cliente, raiz, runtime } = criarFixture(t);
  const janela = cliente();
  const pasta = path.join(raiz, 'loja');
  fs.mkdirSync(pasta);
  const { projetoId } = await janela.enviar({ t: 'criarProjetoLote', nome: 'Loja', pasta, equipeInicial: 'estrutura' }, 'projetoCriado');
  const rt = runtime.projetos.PROJETOS.get(projetoId);
  const agenteId = Object.keys(rt.A)[0];
  const arquivar = () => janela.enviar({ t: 'arquivarProjeto', projetoId }, 'resultadoAcao');
  rt.fila.push({});
  assert.match((await arquivar()).detalhe, /tarefas/);
  rt.fila.pop();
  const terminais = [runtime.resolverTerminal(projetoId, 'shell'), runtime.resolverTerminal(projetoId, 'shell')];
  terminais.forEach(s => s.aoIniciar());
  terminais[0].aoEncerrar();
  assert.match((await arquivar()).detalhe, /terminais/);
  terminais[1].aoEncerrar();
  const { id } = runtime.automacoes.criar({ projetoId, titulo: 'Validação', cron: '0 12 * * *', tarefa: 'Teste', agenteId });
  assert.match((await arquivar()).detalhe, /automações/);
  runtime.automacoes.alternar(id, false);
  const base = { head: 'a'.repeat(40), branch: 'main', assinatura: 'a'.repeat(64), arquivos: [] };
  const ficha = {
    id: 'ficha1', projetoId, pedido: 'Pedido', criterios: ['Passa'], comando: 'npm test', cwd: pasta, criadoEm: 1, atualizadoEm: 1,
    estado: 'agendada', motivo: '', base, checkout: base, arquivos: [], tentativas: [], verificacao: null, aceiteEm: null,
    agendamento: { para: Date.now() + 3600000, agenteId, agente: 'QA', conta: 'Conta', motor: 'Teste' }
  };
  assert.ok(banco.registrarExecucaoTarefa({ id: ficha.id, projectId: projetoId, status: 'scheduled', fichaEntrega: ficha }));
  assert.match((await arquivar()).detalhe, /agendadas/);
  runtime.entregas.cancelarAgendamento(rt, ficha.id);
  banco.db.exec('PRAGMA query_only = ON');
  assert.equal((await arquivar()).ok, false);
  banco.db.exec('PRAGMA query_only = OFF');
  assert.equal(runtime.projetos.PROJETOS.get(projetoId), rt);
  assert.equal((await arquivar()).ok, true);
  assert.throws(() => runtime.automacoes.alternar(id, true), /Restaure/);
});
