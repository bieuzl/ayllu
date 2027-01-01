// Usa o armazenamento de filas do Ayllu e o serviço Git em cópias reais do
// repositório. Não aciona nenhuma IA nem executa o conteúdo dos arquivos.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { verificarBanco } from '../build-ts/src/db/recovery.js';
import { criarPersistenciaFilas } from '../build-ts/src/services/project-queue-store.js';
import { adicionarPedido, criarFilaProjeto } from '../build-ts/src/services/project-queue.js';
import { criarLeituraGitLocal } from '../build-ts/src/services/git-read.js';

test('mil pedidos Git em vinte filas independentes sobrevivem à reabertura do banco', { timeout:120000 }, async t => {
  const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-filas-reais-')));
  const dataDir = path.join(raiz, 'perfil');
  const loop = monitorEventLoopDelay({ resolution:10 });
  let banco = abrirBancoAyllu({dataDir});
  t.after(() => {
    loop.disable();
    banco.fechar();
    fs.rmSync(raiz, {recursive:true, force:true, maxRetries:5});
  });
  const git = args => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {encoding:'utf8'});
  const ids = git(['ls-tree','-r','HEAD']).split('\n')
    .map(l => l.match(/^100\d+ blob ([0-9a-f]+)\t/)?.[1]).filter(Boolean);
  assert.ok(ids.length >= 50);
  const projetos = Array.from({ length:20 }, (_,i) => {
    const id = 'git'+i, WD = path.join(raiz, id);
    git(['clone','--shared','--no-checkout','--quiet','--template=','--',process.cwd(),WD]);
    git(['-C',WD,'remote','remove','origin']);
    return { id, WD, pastaFisica:fs.realpathSync(WD), ler:criarLeituraGitLocal(WD) };
  });
  function recuperar() {
    const vincular = criarPersistenciaFilas(banco.db,banco.vault);
    return projetos.map(p => {
      const rt = {...p, fila:[], filaVersao:0, rodando:false, pedidoAtual:null, abortAtual:null};
      vincular(rt);
      assert.ok(!rt.bloqueioFila);
      return rt;
    });
  }
  const inicio = performance.now(), esperado = new Map();
  for (const [i,p] of recuperar().entries()) {
    const lote = Array.from({length:50}, (_,j)=>ids[(50*i+j)%ids.length]);
    esperado.set(p.id,lote);
    for (const texto of lote) adicionarPedido(p,{ texto, modo:'tarefa', revisarPrompt:false, salaAlvo:'', agenteAlvo:'' });
  }
  banco.fechar();
  banco = abrirBancoAyllu({dataDir});
  const filas = recuperar();
  for (const rt of filas) assert.deepEqual(rt.fila.map(x=>x.texto),esperado.get(rt.id));
  let concluidos=0, ativas=0, pico=0;
  const falhas=[];
  const executar = criarFilaProjeto({
    async executar(rt, item) {
      pico=Math.max(pico,++ativas);
      try {
        assert.equal(item.texto,esperado.get(rt.id).shift());
        assert.equal((await rt.ler(rt.WD,['cat-file','-t',item.texto])).trim(),'blob');
        banco.registrarExecucaoTarefa({ id:rt.pedidoAtual.id, status:'completed', createdAt:rt.pedidoAtual.criadoEm, finishedAt:Date.now() });
        concluidos++;
      } finally { ativas--; }
    },
    aoAtualizar(){},
    aoFalhar(rt,erro){ falhas.push([rt.id,erro.message]); }
  });
  loop.enable();
  await Promise.all(filas.flatMap(rt=>[executar(rt),executar(rt)]));
  loop.disable();
  assert.deepEqual(falhas,[]);
  assert.equal(pico,20);
  assert.equal(concluidos,1000);
  banco.fechar();
  banco = abrirBancoAyllu({dataDir});
  verificarBanco(banco.db);
  assert.ok(recuperar().every(rt=>!rt.fila.length));
  assert.equal(banco.db.prepare('SELECT count(*) AS n FROM tasks_runs').get().n,1000);
  assert.equal(banco.db.prepare('SELECT count(*) AS n FROM project_pending_queue').get().n,0);
  t.diagnostic(JSON.stringify({pico,concluidos,ms:Math.round(performance.now()-inicio),loopP95ms:Math.round(loop.percentile(95)/1e6)}));
});
