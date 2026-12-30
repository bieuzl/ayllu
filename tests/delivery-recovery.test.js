import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { criarServicoEntregas } from '../build-ts/src/services/delivery-cards.js';
import { criarLeitorCheckoutEntrega } from '../build-ts/src/services/delivery-worktree.js';
import { criarHandlerEntregas } from '../build-ts/src/ws/delivery-cards.js';

// Worktree, índice e SQLite reais. Nenhum comando alcança os projetos do usuário.
async function fixture(t, estado = 'executando') {
  const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-recuperacao-')));
  const dataDir = path.join(raiz, 'dados');
  const projeto = path.join(raiz, 'repo');
  fs.mkdirSync(dataDir);
  fs.mkdirSync(projeto);
  const db = abrirBancoAyllu({ dataDir });
  const sessoes = [];
  t.after(async () => {
    await Promise.all(sessoes.map(s => s.encerrar()));
    db.fechar();
    fs.rmSync(raiz, { recursive:true, force:true });
  });
  const executar = (cwd, args) => execFileSync('git', ['-c','core.hooksPath='+os.devNull, ...args], {
    cwd, encoding:'utf8', stdio:['ignore','pipe','pipe'],
    env:{ PATH:process.env.PATH, SystemRoot:process.env.SystemRoot, GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:os.devNull }
  });
  const git = criarLeitorCheckoutEntrega(async (cwd, args) => executar(cwd, args));
  const principal = (...args) => executar(projeto, args);
  principal('init','-q','-b','main');
  principal('config','user.name','Teste');
  principal('config','user.email','teste@example.invalid');
  const original = path.join(projeto,'README.md');
  fs.writeFileSync(original,'base\n');
  principal('add','README.md');
  principal('commit','-qm','Base');
  fs.writeFileSync(original,'stage principal\n');
  principal('add','README.md');
  fs.writeFileSync(original,'rascunho principal\n');
  const ref = await git.referencia(projeto);
  const id = 'run_'+randomUUID();
  const cwd = git.pastaWorktree(projeto, id);
  const worktree = { projeto, branch:'ayllu/'+id, origem:ref.branch, commit:ref.head };
  await git.prepararWorktree(worktree, id, cwd);
  const base = await git.capturar(cwd);
  const rt = { id:'projeto', WD:projeto, pastaValida:true, rodando:false, A:{} };
  const agora = Date.now();
  const ficha = {
    id, projetoId:rt.id, pedido:'Atualize a documentação', criterios:['Incluir o passo inicial'], comando:'git diff --check',
    estado, cwd, worktree, base, checkout:base, motivo:'', arquivos:[], criadoEm:agora, atualizadoEm:agora,
    tentativas:[{ agenteId:'dev', agente:'Dev', motor:'Teste', conta:'A', inicio:agora, fim:estado === 'executando' ? null : agora,
      resultado:estado === 'executando' ? 'executando' : 'concluida', resumo:'' }],
    verificacao:null, aceiteEm:null
  };
  const status = { executando:'running', verificando:'verifying', revisao:'awaiting_review' }[estado];
  assert.ok(db.registrarExecucaoTarefa({ id, projectId:rt.id, status, fichaEntrega:ficha }));
  const agente = t.mock.fn(async () => 'Concluído.');
  function iniciar() {
    const entregas = criarServicoEntregas({
      db, dataDir, git, github:{ repositorioOrigem:async () => '' }, alterada:() => {},
      orquestrador:{
        agentesEntrega:() => [{ id:'dev', nome:'Dev', motor:'Teste', conta:'A', disponivel:true }],
        executarAgenteEntrega:agente
      }
    });
    const handler = criarHandlerEntregas({ entregas, projetos:{ PROJETOS:new Map([[rt.id,rt]]) } });
    const enviar = async (acao, dados = {}) => {
      let resposta;
      await handler({ requestId:randomUUID(), projetoId:rt.id, acao, id, ...dados }, r => { resposta = r; });
      return resposta;
    };
    sessoes.push(entregas);
    return enviar;
  }
  const conferirPrincipal = () => {
    assert.equal(fs.readFileSync(original, 'utf8'), 'rascunho principal\n');
    assert.equal(principal('show',':README.md').trim(), 'stage principal');
    assert.equal(principal('rev-parse','HEAD').trim(), ref.head);
  };
  const local = (...args) => executar(cwd, args);
  return { enviar:iniciar(), iniciar, cwd, arquivo:path.join(cwd,'README.md'), base, local, agente, conferirPrincipal };
}

test('queda com pasta indisponível registra a interrupção e só retoma depois de confirmar a comparação atual', async t => {
  const { enviar, iniciar, cwd, arquivo, base, local, agente, conferirPrincipal } = await fixture(t);
  fs.writeFileSync(arquivo, 'alteração do agente\n');
  local('add','README.md');
  fs.writeFileSync(arquivo, 'rascunho posterior\n');
  fs.renameSync(cwd, cwd+'-fora');
  const ausente = await enviar('abrir');
  assert.equal(ausente.ficha.estado,'interrompida');
  assert.equal(ausente.ficha.tentativas[0].resultado,'interrompida');
  assert.equal(ausente.podeRetomar,false);
  assert.ok(ausente.aviso);
  fs.renameSync(cwd+'-fora', cwd);
  const previa = await enviar('abrir');
  assert.equal(previa.ficha.checkout.assinatura, base.assinatura);
  assert.equal(previa.recuperacao.total, 1);
  assert.match(previa.diff, /rascunho posterior/);
  assert.equal((await enviar('retomar', { agenteId:'dev' })).ok,false);
  const confirmar = r => enviar('confirmarRecuperacao', { anterior:base.assinatura, assinatura:r.recuperacao.assinatura });
  fs.writeFileSync(arquivo, 'rascunho revisado\n');
  assert.match((await confirmar(previa)).erro,/mudou desde a comparação/);
  const atual = await enviar('abrir');
  assert.equal((await confirmar(atual)).ok,true);
  assert.equal((await confirmar(atual)).ok,false);
  const novaSessao = iniciar();
  const confirmada = await novaSessao('abrir');
  assert.equal(confirmada.ficha.estado,'interrompida');
  assert.equal(confirmada.podeRetomar,true);
  assert.equal(confirmada.recuperacao,undefined);
  const [registro] = confirmada.ficha.recuperacoes;
  assert.equal(registro.anterior, base.assinatura);
  assert.equal(registro.atual, atual.recuperacao.assinatura);
  assert.equal(confirmada.ficha.checkout.assinatura, registro.atual);
  assert.equal(agente.mock.callCount(),0);
  assert.equal(local('show',':README.md').trim(), 'alteração do agente');
  assert.equal(fs.readFileSync(arquivo,'utf8'), 'rascunho revisado\n');
  assert.equal((await novaSessao('retomar', { agenteId:'dev' })).ok,true);
  assert.equal(agente.mock.callCount(),1);
  conferirPrincipal();
});

test('uma queda durante a verificação não cria aprovação nem reinicia o comando', async t => {
  const { enviar, agente, conferirPrincipal } = await fixture(t, 'verificando');
  const { ficha } = await enviar('abrir');
  assert.equal(ficha.estado,'revisao');
  assert.equal(ficha.verificacao,null);
  assert.equal(ficha.tentativas[0].resultado,'concluida');
  assert.match(ficha.motivo, /durante a verificação/);
  assert.equal((await enviar('aceitar')).ok,false);
  assert.equal(agente.mock.callCount(),0);
  conferirPrincipal();
});

test('uma recuperação não resolve conflitos de merge nem altera o índice', async t => {
  const { enviar, arquivo, local, base, agente, conferirPrincipal } = await fixture(t);
  local('switch','-qc','outra');
  fs.writeFileSync(arquivo,'conteúdo externo\n');
  local('commit','-qam','Outra branch');
  local('switch','-q',base.branch);
  fs.writeFileSync(arquivo,'conteúdo local\n');
  local('commit','-qam','Versão da ficha');
  assert.throws(() => local('merge','outra'));
  const indice = local('ls-files','--unmerged');
  assert.match(indice,/README.md/);
  const previa = await enviar('abrir');
  const resultado = await enviar('confirmarRecuperacao', {
    anterior:base.assinatura, assinatura:previa.recuperacao.assinatura
  });
  assert.match(resultado.erro,/conflitos do Git/);
  assert.equal(agente.mock.callCount(),0);
  assert.equal(local('ls-files','--unmerged'),indice);
  assert.match(fs.readFileSync(arquivo,'utf8'),/<<<<<<< HEAD/);
  conferirPrincipal();
});

test('commit da ficha não substitui o stage parcial nem aceita comparação vencida', async t => {
  const { enviar, arquivo, local, base, conferirPrincipal } = await fixture(t, 'revisao');
  fs.writeFileSync(arquivo,'stage da ficha\n');
  local('add','README.md');
  const previa = await enviar('abrir');
  assert.equal(previa.podeCriarCommit,true);
  fs.writeFileSync(arquivo,'rascunho da ficha\n');
  assert.equal((await enviar('criarCommit')).ok,false);
  assert.match((await enviar('criarCommit',{ assinatura:previa.assinatura })).erro,/mudou desde a comparação/);
  const atual = await enviar('abrir');
  assert.match((await enviar('criarCommit',{ assinatura:atual.assinatura })).erro,/dentro e fora do stage/);
  assert.equal(local('show',':README.md').trim(),'stage da ficha');
  assert.equal(fs.readFileSync(arquivo,'utf8'),'rascunho da ficha\n');
  assert.equal(local('rev-parse','HEAD').trim(),base.head);
  local('add','README.md');
  const selecionada = await enviar('abrir');
  assert.equal((await enviar('criarCommit',{ assinatura:selecionada.assinatura })).ok,true);
  assert.equal(local('show','HEAD:README.md').trim(),'rascunho da ficha');
  conferirPrincipal();
});
