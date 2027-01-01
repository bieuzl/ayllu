import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  correspondeCron,
  criarServicoAutomacoes,
  validarExpressaoCron
} from '../build-ts/src/services/automations.js';
import { criarDespachoEquipe } from '../build-ts/src/services/team-dispatch.js';
import { criarCofreSegredos } from '../build-ts/src/security/secretVault.js';

test('validação e correspondência de expressões cron de 5 campos', () => {
  assert.equal(validarExpressaoCron('0 9 * * 1-5'), true);
  assert.equal(validarExpressaoCron('*/15 * * * *'), true);
  assert.equal(validarExpressaoCron('30 8 1,15 * 0'), true);
  assert.equal(validarExpressaoCron('invalido'), false);
  assert.equal(validarExpressaoCron('61 9 * * *'), false);
  assert.equal(validarExpressaoCron('1-5-10 9 * * *'), false);
  assert.equal(validarExpressaoCron('*/5/2 9 * * *'), false);

  const segunda9h = new Date(2026, 11, 14, 9, 0, 0); // segunda-feira 09:00
  const domingo9h = new Date(2026, 11, 13, 9, 0, 0); // domingo 09:00
  assert.equal(correspondeCron('0 9 * * 1-5', segunda9h), true);
  assert.equal(correspondeCron('0 9 * * 1-5', domingo9h), false);
  assert.equal(correspondeCron('0 9 * * 7', domingo9h), true);
  assert.equal(correspondeCron('*/30 9 * * *', new Date(2026, 11, 14, 9, 30, 0)), true);
  assert.equal(correspondeCron('*/30 9 * * *', new Date(2026, 11, 14, 9, 15, 0)), false);
});

test('serviço de automações persiste em disco, dispara no minuto exato sem duplicar e executa sob demanda', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-auto-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const executadas = [];
  const PROJETOS = new Map([['p1', {
    id: 'p1', nome: 'Projeto Alpha', WD: dir, pastaValida: true,
    SALAS: { qa: { nome: 'Qualidade' } },
    A: { p1_qa: { id: 'p1_qa', nome: 'Analista QA', papel: 'revisor', sala: 'qa', estado: 'ocioso' } }
  }]]);

  const srv = criarServicoAutomacoes({
    dataDir: dir,
    agora: () => new Date(2026, 11, 14, 8, 55),
    PROJETOS,
    executarAgente: async (_rt, agente, tarefa, origem) => {
      executadas.push({ agente: agente.id, tarefa, origem });
      return { texto: 'Todos os 12 testes passaram.', motor: 'Claude Code' };
    }
  });
  t.after(() => srv.encerrar());

  const criada = srv.criar({
    titulo: 'Checagem matinal',
    projetoId: 'p1',
    agenteId: 'p1_qa',
    cron: '0 9 * * 1-5',
    tarefa: 'Rodar npm test'
  });
  assert.equal(srv.listar().length, 1);

  const segunda9h = new Date(2026, 11, 14, 9, 0, 0);
  assert.deepEqual(srv.verificarAgendamentos(segunda9h), [criada.id]);
  // Segundo tick no mesmo minuto não duplica disparo
  assert.deepEqual(srv.verificarAgendamentos(segunda9h), []);
  await new Promise(r => setTimeout(r, 30));
  assert.equal(executadas.length, 1);
  assert.equal(srv.listar()[0].ultimoStatus, 'ok');
  assert.match(srv.listar()[0].ultimoResumo, /12 testes passaram/);

  // Recarrega do disco preservando automações
  const srv2 = criarServicoAutomacoes({
    dataDir: dir,
    PROJETOS,
    executarAgente: async () => ({ texto: 'ok', motor: 'Codex' })
  });
  t.after(() => srv2.encerrar());
  assert.equal(srv2.listar().length, 1);
  assert.equal(srv2.listar()[0].titulo, 'Checagem matinal');
  srv2.alternar(criada.id, false);
  assert.equal(srv2.listar()[0].ativa, false);
  assert.equal(srv2.remover(criada.id), true);
  assert.equal(srv2.listar().length, 0);
});

test('ayllu-equipe HTTP suporta auto-aprendizado (aprender, skill, memoria) e agendar', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-learn-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const memorias = [];
  const skills = [];
  const automacoes = [];

  const PROJETOS = new Map([['p1', {
    id: 'p1', nome: 'Kimi', WD: dir, pastaValida: true,
    SALAS: { presidencia: { nome: 'Diretoria' }, qa: { nome: 'QA' } },
    A: {
      p1_lider: { id: 'p1_lider', nome: 'Diretor Executivo', papel: 'lider', sala: 'presidencia', estado: 'ocioso' },
      p1_qa: { id: 'p1_qa', nome: 'Analista QA', papel: 'revisor', sala: 'qa', estado: 'ocioso' }
    }
  }]]);

  const despacho = criarDespachoEquipe({
    PROJETOS,
    CONTAS: {},
    dataDir: dir,
    delegarParaAgente: async () => ({ texto: 'ok', motor: 'Codex' }),
    listarMemorias: () => memorias,
    salvarMemoria: (_pid, e) => { const m = { id: 'm1', ...e }; memorias.push(m); return m; },
    salvarSkillAprendida: ({ titulo, conteudo }) => {
      const idx = skills.findIndex(s => s.titulo === titulo);
      if (idx >= 0) { skills[idx].conteudo = conteudo; return { id: skills[idx].id, titulo, atualizada: true }; }
      const s = { id: 'sk_1', titulo, conteudo }; skills.push(s); return { id: s.id, titulo, atualizada: false };
    },
    listarAutomacoes: () => automacoes,
    criarAutomacao: d => { const a = { id: 'auto_1', ...d, ativa: true, criadaEm: Date.now(), ultimaExecucaoEm: null, ultimoStatus: null, ultimoResumo: '' }; automacoes.push(a); return a; }
  });
  t.after(() => despacho.encerrar());
  await new Promise(r => setTimeout(r, 30));
  const { url, token } = despacho.obterInfo();
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  const resMem = await fetch(url + '/aprender', {
    method: 'POST', headers,
    body: JSON.stringify({ projetoId: 'p1', titulo: 'Usar pnpm', conteudo: 'Sempre usar pnpm neste projeto.', categoria: 'rules' })
  }).then(r => r.json());
  assert.equal(resMem.ok, true);
  assert.equal(memorias.length, 1);

  const resSk1 = await fetch(url + '/skill', {
    method: 'POST', headers,
    body: JSON.stringify({ projetoId: 'p1', titulo: 'Deploy Seguro', conteudo: 'Passo 1: rodar testes.' })
  }).then(r => r.json());
  assert.equal(resSk1.skill.atualizada, false);

  const resSk2 = await fetch(url + '/skill', {
    method: 'POST', headers,
    body: JSON.stringify({ projetoId: 'p1', titulo: 'Deploy Seguro', conteudo: 'Passo 1: rodar testes. Passo 2: tag.' })
  }).then(r => r.json());
  assert.equal(resSk2.skill.atualizada, true);

  const resAg = await fetch(url + '/agendar', {
    method: 'POST', headers,
    body: JSON.stringify({ projetoId: 'p1', remetenteId: 'p1_lider', cron: '0 9 * * 1-5', alvo: 'Analista QA', tarefa: 'Rodar testes' })
  }).then(r => r.json());
  assert.equal(resAg.ok, true);
  assert.equal(resAg.agente, 'Analista QA');
  assert.equal(automacoes.length, 1);
});

function cenario(t, executarAgente = async () => ({ texto:'ok', motor:'simulado' })) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-auto-retomada-'));
  const PROJETOS = new Map(['a','b','c','d'].map(id => [id, {
    id, pastaValida:true, A:{ qa:{ id:'qa', estado:'ocioso' } }
  }]));
  const arquivo = path.join(dataDir,'automacoes.json');
  let agora = new Date(2026, 11, 14, 8, 59, 20);
  const servicos = [];
  t.after(() => {
    for (const srv of servicos) srv.encerrar();
    fs.rmSync(dataDir,{recursive:true,force:true});
  });
  return {
    arquivo, PROJETOS,
    abrir(opcoes={}) {
      const srv = criarServicoAutomacoes({dataDir, PROJETOS, executarAgente, agora:()=>agora, ...opcoes});
      servicos.push(srv);
      return srv;
    },
    avancar(minutos, segundos=0) { agora = new Date(2026,11,14,9,minutos,segundos); },
    dados: {projetoId:'a', agenteId:'qa', titulo:'Rotina', tarefa:'Verificar testes', cron:'0 9 * * *'}
  };
}
const concluir = () => new Promise(resolve=>setImmediate(resolve));

test('repouso e reinício consolidam ocorrências atrasadas e não repetem a execução',async t=>{
  let chamadas=0;
  const ctx=cenario(t,async()=>{
    chamadas++;
    const [item] = JSON.parse(fs.readFileSync(ctx.arquivo,'utf8'));
    assert.equal(item.ultimoStatus,'executando');
    return {texto:'token=segredo',motor:'simulado'};
  });
  const srv=ctx.abrir();
  const rotina=srv.criar({...ctx.dados,cron:'*/2 * * * *'});
  ctx.avancar(7,15);
  assert.deepEqual(srv.verificarAgendamentos(),[rotina.id]);
  await concluir();
  assert.equal(srv.listar()[0].ultimoStatus,'ok');
  assert.doesNotMatch(fs.readFileSync(ctx.arquivo,'utf8'),/segredo/);
  srv.encerrar();
  const novo=ctx.abrir();
  assert.deepEqual(novo.verificarAgendamentos(),[]);
  assert.equal(chamadas,1);
  ctx.avancar(8);
  assert.deepEqual(novo.verificarAgendamentos(),[rotina.id]);
  await concluir();
  assert.equal(chamadas,2);
});

test('reinício respeita janela de dez minutos, criação, reativação e disparo manual',async t=>{
  const ctx=cenario(t);
  const srv=ctx.abrir();
  const elegivel=srv.criar(ctx.dados);
  srv.criar({...ctx.dados,projetoId:'b',cron:'59 8 * * *'});
  const desativada=srv.criar({...ctx.dados,projetoId:'c',ativa:false});
  ctx.avancar(0,1);
  srv.alternar(desativada.id,true);
  srv.criar({...ctx.dados,projetoId:'d'});
  srv.encerrar();
  ctx.avancar(10);
  const novo=ctx.abrir();
  assert.deepEqual(novo.verificarAgendamentos(),[elegivel.id]);
  await concluir();
  await novo.executarAgora(elegivel.id);
  assert.deepEqual(novo.verificarAgendamentos(),[]);
  ctx.avancar(24*60);
  await novo.executarAgora(elegivel.id);
  // No dia seguinte, a rotina das 08:59 também está dentro da tolerância.
  assert.deepEqual(novo.verificarAgendamentos().sort(),novo.listar().filter(a=>a.id!==elegivel.id).map(a=>a.id).sort());
  await concluir();
});

test('horários antigos expiram mesmo quando o Ayllu abre após a suspensão',t=>{
  const ctx=cenario(t);
  const srv=ctx.abrir();
  srv.criar(ctx.dados);
  srv.encerrar();
  ctx.avancar(10,1);
  assert.deepEqual(ctx.abrir().verificarAgendamentos(),[]);
});

test('recuperação respeita três vagas, uma por projeto, e aguarda o agente acordar',async t=>{
  const ctx=cenario(t);
  const srv=ctx.abrir();
  for (const projetoId of ['a','b','c','d','a']) srv.criar({...ctx.dados,projetoId});
  ctx.PROJETOS.get('d').A.qa.estado='dormindo';
  ctx.avancar(3);
  const primeira=srv.verificarAgendamentos();
  assert.equal(primeira.length,3);
  assert.deepEqual(srv.verificarAgendamentos(),[]);
  assert.equal(new Set(srv.listar().filter(a=>primeira.includes(a.id)).map(a=>a.projetoId)).size,3);
  await concluir();
  ctx.PROJETOS.get('d').A.qa.estado='ocioso';
  assert.equal(srv.verificarAgendamentos().length,2);
  await concluir();
  assert.deepEqual(srv.verificarAgendamentos(),[]);
});

test('execução interrompida pausa para revisão e não grava sobre o novo serviço',async t=>{
  let concluirAgente;
  const ctx=cenario(t,()=>new Promise(r=>{concluirAgente=r;}));
  const srv=ctx.abrir();
  const rotina=srv.criar({...ctx.dados,cron:'* * * * *'});
  ctx.avancar(0);
  assert.deepEqual(srv.verificarAgendamentos(),[rotina.id]);
  srv.encerrar();
  ctx.avancar(3);
  const novo=ctx.abrir();
  const [item]=novo.listar();
  assert.equal(item.ativa,false);
  assert.equal(item.ultimoStatus,'erro');
  assert.match(item.ultimoResumo,/interrompida/i);
  assert.deepEqual(novo.verificarAgendamentos(),[]);
  novo.remover(item.id);
  concluirAgente({texto:'terminou',motor:'simulado'});
  await concluir();
  assert.deepEqual(srv.verificarAgendamentos(),[]);
  assert.deepEqual(JSON.parse(fs.readFileSync(ctx.arquivo,'utf8')),[]);
});

test('falha ao gravar impede chamada da IA e preserva o agendamento em memória', t=>{
  let chamadas=0;
  const ctx=cenario(t,async()=>{chamadas++;return {texto:'ok',motor:'simulado'};});
  const srv=ctx.abrir();
  const rotina=srv.criar(ctx.dados);
  fs.rmSync(ctx.arquivo);
  fs.mkdirSync(ctx.arquivo);
  assert.throws(()=>srv.alternar(rotina.id,false),/salvar/);
  assert.throws(()=>srv.remover(rotina.id),/salvar/);
  assert.equal(srv.listar()[0].ativa,true);
  ctx.avancar(0);
  assert.deepEqual(srv.verificarAgendamentos(),[]);
  assert.equal(chamadas,0);
  assert.equal(srv.listar()[0].ativa,false);
  assert.match(srv.listar()[0].ultimoResumo,/Falha ao gravar/);
});

test('fila, ficha e agente ocupados adiam a automação até a pasta estar livre',async t=>{
  const ctx=cenario(t);
  const srv=ctx.abrir();
  const rotina=srv.criar(ctx.dados);
  const rt=ctx.PROJETOS.get('a');
  ctx.avancar(0);
  rt.fila=[{id:'pendente'}];
  assert.deepEqual(srv.verificarAgendamentos(),[]);
  assert.throws(()=>srv.executarAgora(rotina.id),/fila/);
  rt.fila=[];
  rt.bloqueioFila='Interrupção anterior';
  assert.deepEqual(srv.verificarAgendamentos(),[]);
  delete rt.bloqueioFila;
  rt.A.outro={id:'outro',ctrl:new AbortController()};
  assert.deepEqual(srv.verificarAgendamentos(),[]);
  rt.A.outro.ctrl=null;
  rt.A.outro.fichaEntregaId='ficha';
  assert.deepEqual(srv.verificarAgendamentos(),[]);
  delete rt.A.outro.fichaEntregaId;
  assert.deepEqual(srv.verificarAgendamentos(),[rotina.id]);
  await concluir();
});

test('alterar pasta, conta ou agente pausa a rotina até a reativação explícita',async t=>{
  const ctx=cenario(t);
  const srv=ctx.abrir();
  srv.criar(ctx.dados);
  srv.criar({...ctx.dados,projetoId:'b'});
  srv.criar({...ctx.dados,projetoId:'c'});
  srv.encerrar();
  ctx.PROJETOS.get('a').WD='outra-pasta';
  ctx.PROJETOS.get('b').A.qa.conta='outra-conta';
  ctx.PROJETOS.get('c').A.qa.papel='outra-funcao';
  const novo=ctx.abrir();
  ctx.avancar(0,1);
  assert.deepEqual(novo.verificarAgendamentos(),[]);
  for (const item of novo.listar()) {
    assert.equal(item.ativa,false);
    assert.match(item.ultimoResumo,/Destino/);
    novo.alternar(item.id,true);
  }
  assert.deepEqual(novo.verificarAgendamentos(),[]);
  ctx.avancar(24*60);
  assert.equal(novo.verificarAgendamentos().length,3);
  await concluir();
});

test('arquivo de rotinas inválido não é sobrescrito por uma nova rotina',t=>{
  const ctx=cenario(t);
  fs.writeFileSync(ctx.arquivo,'[{"incompleto"');
  const srv=ctx.abrir();
  assert.deepEqual(srv.listar(),[]);
  assert.throws(()=>srv.criar(ctx.dados),/automacoes.json/);
  assert.equal(fs.readFileSync(ctx.arquivo,'utf8'),'[{"incompleto"');
});

test('migração para o cofre mantém horários e bloqueia sobrescrita com chave incorreta',t=>{
  const ctx=cenario(t);
  const legado=ctx.abrir();
  const rotina=legado.criar({...ctx.dados,tarefa:'Mensagem privada'});
  legado.encerrar();
  const cofre = caractere=>criarCofreSegredos({dataDir:path.dirname(ctx.arquivo),masterKeyHex:caractere.repeat(64)});
  const protegido=ctx.abrir({vault:cofre('a')});
  assert.equal(protegido.listar()[0].id,rotina.id);
  protegido.encerrar();
  const texto=fs.readFileSync(ctx.arquivo,'utf8');
  assert.match(texto,/enc:v1:/);
  assert.doesNotMatch(texto,/Mensagem privada/);
  if(process.platform!=='win32') assert.equal(fs.statSync(ctx.arquivo).mode & 0o777,0o600);
  const semChave=ctx.abrir({vault:cofre('b')});
  assert.deepEqual(semChave.listar(),[]);
  assert.throws(()=>semChave.criar(ctx.dados),/automacoes.json/);
  assert.equal(fs.readFileSync(ctx.arquivo,'utf8'),texto);
  semChave.encerrar();
  const reaberto=ctx.abrir({vault:cofre('a')});
  assert.deepEqual(reaberto.listar(),[rotina]);
});

test('resetar o perfil remove rotinas sem ressuscitá-las ao terminar uma execução',async t=>{
  let resolver;
  const ctx=cenario(t,()=>new Promise(r=>{resolver=r;}));
  const srv=ctx.abrir();
  const rotina=srv.criar(ctx.dados);
  const trabalho=srv.executarAgora(rotina.id);
  srv.limpar();
  assert.deepEqual(srv.listar(),[]);
  resolver({texto:'ok',motor:'simulado'});
  await trabalho;
  assert.equal(fs.existsSync(ctx.arquivo),false);
  assert.deepEqual(ctx.abrir().listar(),[]);
});

test('quando a única conta conectada muda, é preciso revisar a automação',t=>{
  const ctx=cenario(t);
  let id='codex';
  const srv=ctx.abrir({contaAtual:()=>({id})});
  srv.criar(ctx.dados);
  id='antigravity';
  ctx.avancar(0);
  assert.deepEqual(srv.verificarAgendamentos(),[]);
  assert.equal(srv.listar()[0].ativa,false);
});

test('um link simbólico no lugar das rotinas é ignorado e o reset preserva o alvo',
  {skip:process.platform==='win32'},t=>{
    const ctx=cenario(t);
    const original=ctx.abrir();
    original.criar(ctx.dados);
    original.encerrar();
    const externo=ctx.arquivo+'.externo';
    fs.renameSync(ctx.arquivo,externo);
    fs.symlinkSync(externo,ctx.arquivo);
    const srv=ctx.abrir();
    assert.deepEqual(srv.listar(),[]);
    srv.limpar();
    assert.equal(fs.existsSync(externo),true);
  });
