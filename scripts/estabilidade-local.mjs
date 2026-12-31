// Leituras reais do repositório local via serviço Git, com histórico SQLite isolado.
// Este ensaio não chama modelos e não substitui o teste de provedores externos.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as esperar } from 'node:timers/promises';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { verificarBanco } from '../build-ts/src/db/recovery.js';
import { criarLeituraGitLocal } from '../build-ts/src/services/git-read.js';

const longo = process.argv[2] === '--8h';
assert.ok((longo && process.argv.length === 3) || process.argv.length === 2);
const raiz = process.cwd();
const git = criarLeituraGitLocal(raiz);
const rev = (await git(raiz,['rev-parse','--verify','HEAD'])).trim();
const blobs = (await git(raiz,['ls-tree','-r',rev])).split('\n')
  .map(l => l.match(/^100\d+ blob ([0-9a-f]+)\t/)?.[1]).filter(Boolean);
assert.ok(blobs.length >= 100);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-estabilidade-'));
let repo;
try {
  repo = abrirBancoAyllu({dataDir:dir});
  const inicio = performance.now(), hora = Date.now(), n = longo ? 480 : 1;
  let maiorIntervalo = 0, ultimo = hora;
  for (let i=0; i<n; i++) {
    const tempo = Date.now();
    // A janela contínua já foi perdida. Não dispare centenas de processos Git
    // para compensar rodadas vencidas depois de acordar de uma suspensão.
    if (longo && i && tempo - ultimo >= 90000) {
      console.log(JSON.stringify({interrompido:true, rodada:i+1, intervalo:tempo-ultimo}));
      throw new Error('Intervalo excessivo antes da rodada ' + (i+1) + '. Teste encerrado sem compensação.');
    }
    maiorIntervalo = Math.max(maiorIntervalo,tempo-ultimo);
    ultimo = tempo;
    const ids = Array.from({length:100},(_,k) => blobs[(100*i+k)%blobs.length]);
    const resultados = await Promise.allSettled(ids.map(async (id,k) => {
      const tipo = await git(raiz,['cat-file','-t',id]);
      assert.equal(tipo.trim(),'blob');
      repo.registrarExecucaoTarefa({id:rev+'-'+i+'-'+k, status:'completed', createdAt:tempo, finishedAt:Date.now()});
    }));
    const falhas = resultados.filter(x => x.status === 'rejected');
    assert.equal(falhas.length,0, falhas[0]?.reason?.message);
    const total = repo.db.prepare('SELECT count(*) n FROM tasks_runs').get().n;
    assert.equal(total,(i+1)*100);
    console.log(JSON.stringify({inicio:new Date(tempo),rodada:i+1,total,ms:Date.now()-tempo,rss:process.memoryUsage().rss}));
    if (longo) await esperar(Math.max(0,inicio+(i+1)*60000-performance.now()));
  }
  repo.fechar();
  repo = abrirBancoAyllu({dataDir:dir});
  verificarBanco(repo.db);
  assert.equal(repo.db.prepare('SELECT count(*) n FROM tasks_runs').get().n,n*100);
  if (longo) {
    await esperar(Math.max(0,Math.ceil(inicio+28800000-performance.now())));
    assert.ok(performance.now()-inicio>=28800000 && Date.now()-hora>=28800000);
    assert.ok(Math.max(maiorIntervalo,Date.now()-ultimo)<90000 && Date.now()-hora<28890000,
      'Intervalo excessivo, verifique suspensão ou atraso.');
  }
  console.log(JSON.stringify({ensaio:'Git local e SQLite',rev,rodadas:n,leituras:n*100,maiorIntervalo,ms:Date.now()-hora,concluido:true}));
} finally { repo?.fechar(); fs.rmSync(dir,{recursive:true,force:true}); }
