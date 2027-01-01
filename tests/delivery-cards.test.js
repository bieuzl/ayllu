import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { analisarComandoDestrutivo, GerenciadorAprovacaoComandos } from '../build-ts/src/security/commandGuard.js';
import { Limite } from '../build-ts/src/services/ai-adapters.js';
import { criarExecutorCli } from '../build-ts/src/services/cli-runner.js';
import { criarServicoEntregas } from '../build-ts/src/services/delivery-cards.js';
import { criarPublicacaoEntrega } from '../build-ts/src/services/delivery-github.js';
import { criarLeitorCheckoutEntrega } from '../build-ts/src/services/delivery-worktree.js';

test('a ficha preserva o trabalho entre agentes e vincula o aceite à verificação do checkout', async () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-entregas-'));
  const cwd = path.join(fs.realpathSync(raiz), 'repo');
  fs.mkdirSync(cwd);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-entregas-data-'));
  const db = abrirBancoAyllu({ dataDir });
  const cli = criarExecutorCli({ homeDir: os.homedir(), obterExtraPath: () => path.dirname(process.execPath) });
  const git = criarLeitorCheckoutEntrega((pasta, args) => cli.executarCliTextoEstrito(pasta, 'git', args));
  const agentes = [
    { id: 'alpha', nome: 'Dev Alpha', motor: 'Codex', conta: 'A', disponivel: true },
    { id: 'beta', nome: 'Dev Beta', motor: 'Antigravity', conta: 'B', disponivel: true }
  ];
  const rt = { id: 'frete', pastaValida: true, WD: cwd, A: {}, rodando: false };
  const criterio = 'Compra acima de R$ 100 tem frete grátis';
  const iniciouAlpha = Promise.withResolvers();
  const liberarAlpha = Promise.withResolvers();
  const orquestrador = {
    agentesEntrega: () => agentes,
    async executarProjetoExclusivo(runtime, executar) {
      assert.equal(runtime.rodando, false);
      runtime.rodando = true;
      runtime.abortAtual = new AbortController();
      try { return await executar(runtime.abortAtual.signal); }
      finally { runtime.rodando = false; runtime.abortAtual = null; }
    },
    async executarAgenteEntrega(_runtime, agente, prompt, _id, de, _signal, { cwd: worktree }) {
      if (prompt.includes('Indique o prazo de entrega')) {
        assert.equal(agente, 'beta');
        assert.match(prompt, /"arquivo":"README.md","lado":"depois","linha":1/);
        fs.appendFileSync(path.join(worktree, 'README.md'), 'Entrega em dois dias.\n');
        return 'Prazo informado.';
      }
      if (prompt.startsWith('Atualize a documentação independente')) {
        assert.equal(agente, 'beta');
        assert.equal(fs.existsSync(path.join(worktree, 'frete.cjs')), false);
        fs.writeFileSync(path.join(worktree, 'README.md'), '# Documentação independente\n');
        return 'Documentação concluída em paralelo.';
      }
      assert.ok(prompt.includes(criterio));
      if (agente === 'alpha') {
        assert.equal(fs.readFileSync(path.join(worktree, '.env.local'), 'utf8'), 'FIXTURE=1\n');
        fs.writeFileSync(path.join(worktree, 'frete.cjs'), 'module.exports = 50;\n');
        fs.writeFileSync(path.join(worktree, 'README.md'), '# Frete em andamento\n');
        iniciouAlpha.resolve();
        await liberarAlpha.promise;
        throw new Limite();
      }
      assert.equal(de, 'alpha');
      assert.ok(prompt.includes('frete.cjs'));
      assert.equal(fs.readFileSync(path.join(worktree, 'frete.cjs'), 'utf8'), 'module.exports = 50;\n');
      fs.writeFileSync(path.join(worktree, 'README.md'), '# Frete grátis\n');
      return 'Documentação revisada.';
    }
  };
  const aprovacoes = new GerenciadorAprovacaoComandos();
  const publicacoes = [];
  let respostaPr;
  let leiturasPr = 0;
  const github = criarPublicacaoEntrega(async (pasta, bin, args) => {
    if (bin === 'git' && args[0] === 'push') { publicacoes.push(args); return ''; }
    if (bin === 'git') return cli.executarCliTextoEstrito(pasta, bin, args);
    if (args[0] === 'auth') return '';
    if (args[0] === 'api' && args[1] === 'graphql') {
      leiturasPr++;
      assert.ok(!args.some(arg => arg.includes('frete.cjs') || arg.includes('README.md')));
      fs.writeFileSync(path.join(pasta, 'externa.txt'), 'Edição durante a consulta');
      return JSON.stringify({ data: { repository: { nameWithOwner: 'loja/frete',
        pullRequests: { pageInfo: { hasNextPage: false }, nodes: [] } } } });
    }
    if (args[1] === 'list') return JSON.stringify(respostaPr ? [respostaPr] : []);
    if (args[1] === 'create') { publicacoes.push(args); return 'https://github.com/loja/frete/pull/12'; }
    return JSON.stringify(respostaPr);
  });
  const criarServico = () => criarServicoEntregas({ db, orquestrador, git, github, executor: cli, aprovacoes, dataDir,
    prune: { prepararComando: () => null }, exigirAprovacao: () => true,
    analisarComando: analisarComandoDestrutivo, alterada: () => {} });
  const gitSync = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
  const aguardar = async (id, estado) => {
    const inicio = Date.now();
    while (db.lerFichaEntrega(rt.id, id)?.estado !== estado && Date.now() - inicio < 6000) await delay(15);
    const ficha = db.lerFichaEntrega(rt.id, id);
    assert.equal(ficha.estado, estado);
    return ficha;
  };
  try {
    gitSync('init', '-q', '-b', 'main');
    fs.writeFileSync(path.join(cwd, 'README.md'), '# Frete\n');
    fs.writeFileSync(path.join(cwd, 'verificar.cjs'), "require('node:assert/strict').equal(require('./frete.cjs'), 0); console.log('Frete validado');\n");
    fs.writeFileSync(path.join(cwd, '.gitignore'), '.env.local\nsetup.ready\n');
    fs.writeFileSync(path.join(cwd, 'preparar.cjs'), "if (!require('node:fs').existsSync('setup.ready')) throw new Error('Instalação precisa de setup.ready');\n");
    gitSync('add', '.');
    gitSync('config', 'user.name', 'Ayllu');
    gitSync('config', 'user.email', 'ayllu@example.test');
    gitSync('commit', '-qm', 'Base');
    gitSync('remote', 'add', 'origin', 'https://github.com/loja/frete.git');
    const base = gitSync('rev-parse', 'HEAD');
    fs.writeFileSync(path.join(cwd, 'README.md'), '# Rascunho local\n');
    fs.writeFileSync(path.join(cwd, '.env.local'), 'FIXTURE=1\n');
    const estadoOriginal = gitSync('status', '--porcelain');
    const entrega = criarServico();
    const { id, cwd: worktree } = await entrega.iniciar(rt, { pedido: 'Corrija o frete', criterios: [criterio], comando: 'node verificar.cjs', agenteId: 'alpha',
      preparo: { comando: '', arquivosLocais: ['.env.local'] } });
    await Promise.race([iniciouAlpha.promise, delay(8000, undefined, { ref: false })
      .then(() => assert.fail(db.lerFichaEntrega(rt.id, id)?.motivo || 'O Dev Alpha não iniciou.'))]);
    const paralela = await entrega.iniciar(rt, { pedido: 'Atualize a documentação independente', criterios: ['Outro arquivo'], comando: 'node -v', agenteId: 'beta',
      preparo: { comando: 'node preparar.cjs', arquivosLocais: [] } });
    const falha = await aguardar(paralela.id, 'preparoFalhou');
    assert.match(falha.preparo.saida, /Instalação precisa de setup.ready/);
    assert.deepEqual(falha.tentativas, []);
    fs.writeFileSync(path.join(falha.cwd, 'setup.ready'), 'ok\n');
    await entrega.repetirPreparo(rt, paralela.id, 'beta');
    const outraWorktree = await aguardar(paralela.id, 'revisao');
    assert.notEqual(outraWorktree.cwd, worktree);
    assert.equal(outraWorktree.cwd, falha.cwd);
    assert.equal(db.lerFichaEntrega(rt.id, id).estado, 'executando');
    const concorrente = await entrega.abrir(rt, paralela.id);
    assert.match(concorrente.diff, /\+# Documentação independente/);
    assert.ok(concorrente.conflitos.some(c => c.fichaId === id && c.arquivo === 'README.md'));
    assert.equal(fs.readFileSync(path.join(worktree, 'README.md'), 'utf8'), '# Frete em andamento\n');
    liberarAlpha.resolve();
    const interrompida = await aguardar(id, 'interrompida');
    assert.match(interrompida.motivo, /limite de uso/);
    assert.deepEqual(interrompida.arquivos, ['README.md', 'frete.cjs']);
    const retomada = criarServico();
    await retomada.retomar(rt, id, 'beta');
    const revisao = await aguardar(id, 'revisao');
    assert.deepEqual(revisao.tentativas.map(item => item.agenteId), ['alpha', 'beta']);
    assert.deepEqual(revisao.arquivos, ['README.md', 'frete.cjs']);
    const comparacao = await retomada.abrir(rt, id);
    assert.match(comparacao.diff, /\+# Frete grátis/);
    assert.match(comparacao.diff, /\+module.exports = 50/);
    assert.equal(comparacao.assinatura, revisao.checkout.assinatura);
    assert.deepEqual(comparacao.conflitos, [
      { arquivo: 'README.md', origem: 'Pasta principal' },
      { arquivo: 'README.md', origem: 'Dev Beta · ' + paralela.id.slice(4, 12), fichaId: paralela.id }
    ]);
    assert.equal(comparacao.repositorio, 'loja/frete');
    assert.equal(leiturasPr, 0);
    await assert.rejects(retomada.compararPrs(rt, id, '0'.repeat(64), comparacao.repositorio), /código mudou/);
    await assert.rejects(retomada.compararPrs(rt, id, comparacao.assinatura, 'outro/projeto'));
    assert.equal(leiturasPr, 0);
    await assert.rejects(retomada.compararPrs(rt, id, comparacao.assinatura, comparacao.repositorio), /código mudou/);
    assert.equal(leiturasPr, 1);
    assert.equal(fs.readFileSync(path.join(worktree, 'externa.txt'), 'utf8'), 'Edição durante a consulta');
    fs.unlinkSync(path.join(worktree, 'externa.txt'));
    const comentario = { arquivo: 'README.md', linha: 1, lado: 'depois', texto: 'Indique o prazo de entrega' };
    for (const invalido of [{ linha: 999 }, { arquivo: '../README.md' }, { arquivo: '.env.local' }, { arquivo: 'frete.cjs', lado: 'antes' }]) {
      await assert.rejects(retomada.comentar(rt, id, comparacao.assinatura, { ...comentario, ...invalido }), /linha escolhida/);
    }
    const anotada = await retomada.comentar(rt, id, comparacao.assinatura, comentario);
    const nota = anotada.comentarios[0];
    assert.equal(nota.commit, base.trim());
    assert.equal(nota.assinatura, comparacao.assinatura);
    const reaberta = criarServico();
    assert.deepEqual((await reaberta.abrir(rt, id)).ficha.comentarios, [nota]);
    assert.throws(() => reaberta.ajustar(rt, paralela.id, nota.assinatura, nota.id), /não pertence/);
    await reaberta.ajustar(rt, id, nota.assinatura, nota.id);
    const corrigida = await aguardar(id, 'revisao');
    assert.equal(corrigida.tentativas.at(-1).resumo, 'Prazo informado.');
    assert.notEqual(corrigida.checkout.assinatura, nota.assinatura);
    await assert.rejects(reaberta.ajustar(rt, id, nota.assinatura, nota.id), /código mudou/);
    await assert.rejects(reaberta.comentar(rt, id, nota.assinatura, comentario), /código mudou/);
    assert.equal(fs.readFileSync(path.join(outraWorktree.cwd, 'README.md'), 'utf8'), '# Documentação independente\n');

    const outro = aprovacoes.solicitar({ comando: 'node verificar.cjs', cwd: worktree, projetoId: rt.id,
      sessaoId: 'outra-ficha', origem: 'pos-entrega', motivo: 'Teste' });
    assert.throws(() => retomada.verificar(rt, id, outro.approvalId), /expirou/);
    assert.equal(aprovacoes.consumir(outro.approvalId, 'node verificar.cjs', worktree, rt.id), false);
    const verificar = async () => {
      const { approvalId } = retomada.verificar(rt, id);
      await retomada.verificar(rt, id, approvalId);
      return (await aguardar(id, 'revisao')).verificacao;
    };
    const provaFalha = await verificar();
    assert.equal(provaFalha.situacao, 'falhou');
    assert.equal(provaFalha.codigo, 1);
    await assert.rejects(retomada.aceitar(rt, id), /bem-sucedida/);

    fs.writeFileSync(path.join(worktree, 'frete.cjs'), 'module.exports = 0;\n');
    const provaOk = await verificar();
    assert.equal(provaOk.situacao, 'aprovada');
    assert.equal(provaOk.codigo, 0);
    assert.match(provaOk.saida, /Frete validado/);
    await assert.rejects(retomada.prepararPr(rt, id), /worktree limpa/);
    fs.appendFileSync(path.join(worktree, 'frete.cjs'), '// editado depois da verificação\n');
    await assert.rejects(retomada.aceitar(rt, id), /mudou desde a verificação/);
    assert.equal((await retomada.abrir(rt, id)).ficha.verificacao.situacao, 'desatualizada');
    execFileSync('git', ['add', '-f', '.env.local'], { cwd: worktree });
    await assert.rejects(retomada.criarCommit(rt, id), /arquivos locais de preparação/);
    execFileSync('git', ['restore', '--staged', '.env.local'], { cwd: worktree });
    const preCommit = await retomada.abrir(rt, id);
    const antesDoCommit = await retomada.comentar(rt, id, preCommit.assinatura, comentario);
    const idAnterior = antesDoCommit.comentarios.at(-1).id;
    await retomada.criarCommit(rt, id);
    await assert.rejects(retomada.ajustar(rt, id, preCommit.assinatura, idAnterior), /código mudou/);
    const pronta = await verificar();
    assert.equal((await retomada.aceitar(rt, id)).estado, 'aceita');
    const previaVencida = await retomada.prepararPr(rt, id);
    fs.appendFileSync(path.join(worktree, 'frete.cjs'), '// revisão mudou antes da publicação\n');
    await assert.rejects(retomada.publicarPr(rt, id, previaVencida.id), /revisão mudou/);
    assert.deepEqual(publicacoes, []);
    await retomada.criarCommit(rt, id);
    const final = await verificar();
    const previa = await retomada.prepararPr(rt, id);
    assert.notEqual(final.revisao, pronta.revisao);
    assert.ok(previa.corpo.includes(final.revisao));
    assert.equal(previa.repositorio, 'loja/frete');
    assert.deepEqual(publicacoes, []);
    const publicada = await retomada.publicarPr(rt, id, previa.id);
    assert.equal(publicada.pr.revisao, final.revisao);
    assert.ok(publicacoes[0].includes(`${final.revisao}:refs/heads/${interrompida.worktree.branch}`));
    assert.ok(publicacoes[1].includes('--draft'));
    respostaPr = { number: 12, url: publicada.pr.url, headRefOid: final.revisao, baseRefName: 'main', isCrossRepository: false,
      body: publicacoes[1][publicacoes[1].indexOf('--body') + 1],
      statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'FAILURE' }] };
    assert.equal((await retomada.consultarPr(rt, id)).pr.ci, 'falhou');
    await retomada.publicarPr(rt, id, (await retomada.prepararPr(rt, id)).id);
    assert.equal(publicacoes.length, 2);
    assert.equal(db.listarFichasEntrega(rt.id).length, 2);
    assert.deepEqual(db.listarFichasEntrega('outro-projeto'), []);
    assert.equal(gitSync('rev-parse', 'HEAD'), base);
    assert.equal(gitSync('status', '--porcelain'), estadoOriginal);
    assert.equal(fs.readFileSync(path.join(cwd, 'README.md'), 'utf8'), '# Rascunho local\n');
  } finally {
    liberarAlpha.resolve();
    db.fechar();
    fs.rmSync(raiz, { force: true, recursive: true });
    fs.rmSync(dataDir, { force: true, recursive: true });
  }
});

test('o agendamento roda uma vez mesmo após reabrir o banco com o horário vencido', async t => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-agenda-'));
  t.after(() => fs.rmSync(raiz, { force: true, recursive: true }));
  const dataDir = path.join(raiz, 'data');
  const cwd = path.join(fs.realpathSync(raiz), 'projeto');
  fs.mkdirSync(cwd);
  let db = abrirBancoAyllu({ dataDir });
  const projeto = { id: 'loja', pastaValida: true, WD: cwd, A: {}, rodando: false };
  const projetos = new Map([[projeto.id, projeto]]);
  const agente = { id: 'alpha', nome: 'Dev Alfa', motor: 'Codex', conta: 'A', disponivel: true };
  const execucoes = [];
  const orquestrador = {
    agentesEntrega: () => [agente],
    async executarProjetoExclusivo(rt, executar) {
      assert.equal(rt.rodando, false);
      rt.rodando = true;
      try { return await executar(new AbortController().signal); }
      finally { rt.rodando = false; }
    },
    async executarAgenteEntrega(_rt, id, _prompt, fichaId) {
      execucoes.push([fichaId, id]);
      return 'Entrega concluída';
    }
  };
  const checkout = { head: 'a'.repeat(40), branch: 'main', assinatura: 'b'.repeat(64), arquivos: [] };
  const criarServico = () => criarServicoEntregas({ db, orquestrador, dataDir,
    git: { referencia: async () => checkout, pastaWorktree: (base, id) => path.join(base, id),
      conferirWorktree: async () => {}, prepararWorktree: async () => {},
      capturar: async pasta => ({ ...checkout, branch: `ayllu/${path.basename(pasta)}` }), arquivosAlterados: async () => [] },
    analisarComando: analisarComandoDestrutivo, alterada: () => {} });
  try {
    const pedido = { pedido: 'Revise o frete', criterios: ['Saída esperada'], comando: 'npm test', agenteId: agente.id };
    const agora = Date.now();
    const horario = agora + 60_000;
    let entregas = criarServico();
    await assert.rejects(entregas.agendar(projeto, pedido, agora), /futuras/);
    const ficha = await entregas.agendar(projeto, pedido, horario);
    const cancelada = await entregas.agendar(projeto, pedido, horario);
    entregas.cancelarAgendamento(projeto, cancelada.id);
    assert.equal(entregas.listar(projeto)[0].id, ficha.id);

    await entregas.verificarAgendamentos(projetos, horario - 1);
    assert.deepEqual(execucoes, []);
    db.fechar();
    db = abrirBancoAyllu({ dataDir });
    entregas = criarServico();
    assert.equal(db.lerFichaEntrega(projeto.id, ficha.id).agendamento.para, horario);

    const atrasado = horario + 120_000;
    agente.disponivel = false;
    await entregas.verificarAgendamentos(projetos, atrasado);
    assert.match(db.lerFichaEntrega(projeto.id, ficha.id).motivo, /agente escolhido/);
    assert.deepEqual(execucoes, []);
    agente.disponivel = true;
    await Promise.all([entregas.verificarAgendamentos(projetos, atrasado), entregas.verificarAgendamentos(projetos, atrasado)]);
    await entregas.verificarAgendamentos(projetos, atrasado);
    assert.deepEqual(execucoes, [[ficha.id, agente.id]]);
    const concluida = db.lerFichaEntrega(projeto.id, ficha.id);
    assert.equal(concluida.estado, 'revisao');
    assert.equal(concluida.verificacao, null);
    assert.equal(concluida.tentativas.length, 1);
    assert.equal(db.lerFichaEntrega(projeto.id, cancelada.id).estado, 'cancelada');
  } finally {
    db.fechar();
  }
});

test('a consulta devolve o parecer ao agente responsável e registra a troca na ficha', async t => {
  const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-parecer-test-')));
  const dataDir = path.join(raiz, 'data');
  const cwd = path.join(raiz, 'projeto');
  fs.mkdirSync(cwd);
  const db = abrirBancoAyllu({ dataDir });
  t.after(() => {
    db.fechar();
    fs.rmSync(raiz, { recursive: true, force: true });
  });
  const projeto = { id: 'loja', pastaValida: true, WD: cwd, A: {}, rodando: false };
  const equipe = [
    { id: 'dev', nome: 'Dev Alfa', papel: 'codador', motor: 'Codex', conta: 'A', disponivel: true },
    { id: 'qa', nome: 'Qualidade', papel: 'revisor', motor: 'Antigravity', conta: 'B', disponivel: true }
  ];
  const chamadas = [];
  const orientacao = 'Cubra o caso de uma compra exatamente no valor-limite em um teste dedicado.';
  const orquestrador = {
    agentesEntrega: (_rt, consulta) => consulta ? equipe : equipe.slice(0, 1),
    async executarAgenteEntrega(_rt, agente, prompt, fichaId, _de, _sig, opcoes) {
      assert.equal(agente, 'dev');
      chamadas.push({ tipo: 'dev', fichaId, cwd: opcoes.cwd });
      if (!opcoes.continuacao && chamadas.length === 1) {
        assert.match(prompt, /qa: Qualidade/);
        return '{"consulta":{"agenteId":"qa","pergunta":"Qual cenário de teste é essencial?"}}';
      }
      assert.ok(prompt.includes(orientacao));
      return 'Teste atualizado.';
    },
    async consultarAgenteEntrega(_rt, agente, pergunta, fichaId, pasta, _sig, remetente) {
      chamadas.push({ tipo: 'qa', fichaId, pasta });
      assert.equal(agente, 'qa');
      assert.ok(['Você', 'Dev Alfa'].includes(remetente.nome));
      assert.match(pergunta, /Verificar frete grátis/);
      assert.match(pergunta, /frete\.test/);
      assert.notEqual(pasta, cwd);
      assert.deepEqual(fs.readdirSync(pasta), []);
      return orientacao;
    }
  };
  const checkout = { head: 'a'.repeat(40), branch: 'main', assinatura: 'b'.repeat(64), arquivos: [] };
  const entregas = criarServicoEntregas({ db, orquestrador, dataDir,
    git: { referencia: async () => checkout, pastaWorktree: (base, id) => path.join(base, id),
      conferirWorktree: async () => {}, prepararWorktree: async () => {}, diff: async () => '+ teste de frete.test',
      capturar: async pasta => ({ ...checkout, branch: `ayllu/${path.basename(pasta)}` }), arquivosAlterados: async () => ['frete.test.js'] },
    analisarComando: analisarComandoDestrutivo, alterada: () => {} });
  const inicial = await entregas.iniciar(projeto, { pedido: 'Verificar frete grátis', criterios: ['Cobrir o valor-limite'],
    comando: 'npm test', agenteId: 'dev', colaboracao: true });
  const lerFicha = () => db.lerFichaEntrega(projeto.id, inicial.id);
  const aguardar = async condicao => {
    for (let i = 0; i < 200; i += 1) {
      const ficha = lerFicha();
      if (condicao(ficha)) return ficha;
      await delay(15);
    }
    assert.fail(lerFicha().motivo || 'A execução não terminou no prazo.');
  };
  const revisao = await aguardar(ficha => ficha.estado === 'revisao');
  assert.deepEqual(chamadas.map(item => item.tipo), ['dev', 'qa', 'dev']);
  assert.equal(chamadas[0].cwd, chamadas[2].cwd);
  assert.equal(fs.existsSync(chamadas[1].pasta), false);
  assert.equal(revisao.consultas[0].resposta, orientacao);
  assert.equal(revisao.tentativas.length, 1);
  assert.throws(() => entregas.pedirParecer(projeto, inicial.id, 'dev', 'Confira isso'), /diferente do agente responsável/);
  await entregas.pedirParecer(projeto, inicial.id, 'qa', 'Confira o valor-limite');
  const comParecer = await aguardar(ficha => ficha.consultas?.at(-1).estado === 'respondida' && ficha.consultas.length === 2);
  assert.equal(comParecer.consultas[1].remetente, 'Você');
  await entregas.aplicarParecer(projeto, inicial.id, comParecer.consultas[1].id);
  await aguardar(ficha => ficha.estado === 'revisao' && ficha.tentativas.length === 2);
  assert.deepEqual(chamadas.map(item => item.tipo), ['dev', 'qa', 'dev', 'qa', 'dev']);
  assert.ok(chamadas.every(item => item.fichaId === inicial.id));
});

test('ciclos simultâneos limitam agendamentos vencidos e não retomam tarefas comuns automaticamente', async t => {
  const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-vencidas-')));
  const dataDir = path.join(raiz, 'data');
  const db = abrirBancoAyllu({ dataDir });
  t.after(() => { db.fechar(); fs.rmSync(raiz, { recursive: true, force: true }); });
  const agentes = Array.from({ length: 8 }, (_, i) => ({ id: 'dev' + i, nome: 'Dev ' + i, motor: 'Codex', conta: 'A', disponivel: true }));
  const projeto = { id: 'demo', WD: path.join(raiz,'loja'), pastaValida: true, A: {} };
  fs.mkdirSync(projeto.WD);
  const projetos = new Map([[projeto.id, projeto]]);
  const checkout = { head: 'a'.repeat(40), branch: 'main', assinatura: 'b'.repeat(64), arquivos: [] };
  let emCurso = 0, pico = 0;
  const rodaram = [];
  const entregas = criarServicoEntregas({ db, dataDir, analisarComando: analisarComandoDestrutivo, alterada() {},
    orquestrador: { agentesEntrega: () => agentes, async executarAgenteEntrega(rt, id) {
      rodaram.push(id);
      pico = Math.max(pico, ++emCurso);
      await new Promise(resolve => setTimeout(resolve, 20));
      emCurso--;
      return 'Concluída';
    } },
    git: { referencia: async () => checkout, pastaWorktree: (base, id) => path.join(base, id),
      conferirWorktree: async () => {}, prepararWorktree: async () => {},
      capturar: async pasta => ({ ...checkout, branch: 'ayllu/' + path.basename(pasta) }), arquivosAlterados: async () => [] }
  });
  const hora = Date.now() + 60000;
  for (const agente of agentes) await entregas.agendar(projeto, {
    pedido: 'Revisar o checkout', agenteId: agente.id, criterios: ['Sem erros'], comando: 'npm test'
  }, hora);
  const verificar = () => entregas.verificarAgendamentos(projetos, hora);
  await Promise.all([verificar(), verificar(), verificar()]);
  assert.equal(pico, 3);
  assert.deepEqual(rodaram.sort(), agentes.map(a => a.id));
  assert.equal(db.listarFichasAgendadas(hora).length, 0);
  assert.ok(db.registrarExecucaoTarefa({id: 'comum', projectId: 'demo', status: 'running', prompt: 'Minha tarefa'}));
  db.db.exec("UPDATE tasks_runs SET status='running' WHERE entrega_json IS NOT NULL");
  assert.equal(db.recuperarTarefasInterrompidas(), 1);
  assert.equal(db.recuperarTarefasInterrompidas(), 0);
  const historico = db.listarExecucoesTarefas('demo');
  assert.equal(historico.find(e => e.id === 'comum').status, 'interrupted');
  assert.equal(historico.filter(e => e.status === 'running').length, agentes.length);
});
