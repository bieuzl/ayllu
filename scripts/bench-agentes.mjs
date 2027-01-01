// npm run build:ts && node scripts/bench-agentes.mjs
// Mede comunicação local (HTTP e SQLite). Não inicia modelos, terminais nem o Electron.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { criarComunicacaoProjeto } from '../build-ts/src/services/project-comms.js';
import { criarDespachoEquipe } from '../build-ts/src/services/team-dispatch.js';

const rodadas = 4;
const semIA = async () => assert.fail('O benchmark não deve invocar uma IA.');

async function medir(total, dataDir) {
  // IDs repetidos de propósito. Cada agente envia ao próximo no mesmo projeto.
  const projetos = new Map();
  const agentes = [];
  const esperadas = new Map();
  for (const [projetoId, n] of [['loja', Math.floor(total / 2)], ['portal', Math.ceil(total / 2)]]) {
    const A = {};
    projetos.set(projetoId, { id: projetoId, A });
    esperadas.set(projetoId, []);
    for (let i = 0; i < n; i++) {
      const id = 'dev' + i;
      A[id] = { id, nome: 'Dev ' + i, papel: 'codador' };
      agentes.push({ projetoId, id, alvo: 'dev' + ((i + 1) % n) });
    }
  }

  const banco = abrirBancoAyllu({ dataDir });
  let despacho;
  try {
    despacho = criarDespachoEquipe({
      PROJETOS: projetos, CONTAS: {}, dataDir,
      comunicacao: criarComunicacaoProjeto(banco.db, () => {}),
      delegarParaAgente: semIA, consultarColega: semIA
    });
    const fim = performance.now() + 3000;
    while (!despacho.obterInfo() && performance.now() < fim) await esperar(10);
    const info = despacho.obterInfo();
    assert.ok(info, 'O servidor de despacho não iniciou.');
    const latencias = [];
    async function chamar({ projetoId, id }, acao, dados = {}, status = 200) {
      const inicio = performance.now();
      const resposta = await fetch(info.url + '/comunicacao', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + info.credencialComunicacao(projetoId, id) },
        body: JSON.stringify({ projetoId, remetenteId: id, acao, ...dados }),
        signal: AbortSignal.timeout(5000)
      });
      const corpo = await resposta.json();
      assert.equal(resposta.status, status, corpo.erro);
      if (status === 200) latencias.push(performance.now() - inicio);
      return corpo;
    }

    const inicio = performance.now();
    for (let r = 0; r < rodadas; r++) {
      await Promise.all(agentes.map(async agente => {
        const { projetoId, id, alvo } = agente;
        const texto = [projetoId, id, r].join('/');
        const { mensagem } = await chamar(agente, 'mensagem', { alvo, texto });
        assert.equal(mensagem.de, id);
        assert.equal(mensagem.para, alvo);
        assert.equal(mensagem.texto, texto);
        const retorno = await chamar({ projetoId, id: alvo }, 'responder', {
          alvo: mensagem.id, texto: 'Recebido ' + texto
        });
        assert.equal(retorno.mensagem.respostaA, mensagem.id);
        assert.equal(retorno.mensagem.para, id);
        assert.equal(retorno.mensagem.de, alvo);
        esperadas.get(projetoId).push(mensagem, retorno.mensagem);
      }));
    }
    const ids = mensagens => mensagens.map(m => m.id).sort();
    await Promise.all(agentes.map(async agente => {
      const { mensagens } = await chamar(agente, 'caixa');
      assert.equal(mensagens.length, rodadas * 2);
      assert.deepEqual(ids(mensagens), ids(esperadas.get(agente.projetoId).filter(m => m.para === agente.id)));
    }));
    const duracao = performance.now() - inicio;
    await Promise.all(agentes.map(agente => chamar(agente, 'caixa', {
      projetoId: agente.projetoId === 'loja' ? 'portal' : 'loja'
    }, 401)));

    const reaberto = abrirBancoAyllu({ dataDir });
    try {
      const historico = criarComunicacaoProjeto(reaberto.db, () => {});
      for (const [id, mensagens] of esperadas) {
        assert.deepEqual(ids(historico.listar(id)), ids(mensagens));
      }
      assert.equal(new Set(ids([...esperadas.values()].flat())).size, total * rodadas * 2);
    } finally {
      reaberto.fechar();
    }
    latencias.sort((a, b) => a - b);
    return {
      agentes: total, projetos: projetos.size, mensagensComRespostas: total * rodadas * 2,
      leiturasCruzadasBloqueadas: total, requisicoesValidas: latencias.length,
      duracaoMs: Math.round(duracao), p95Ms: +latencias[Math.ceil(latencias.length * 0.95) - 1].toFixed(1)
    };
  } finally {
    await despacho?.encerrar();
    banco.fechar();
  }
}

for (const total of [5, 10, 20]) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-bench-agentes-'));
  try {
    console.log(JSON.stringify(await medir(total, dataDir)));
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}
