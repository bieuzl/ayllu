import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { criarAdaptadoresIa, Limite } from '../build-ts/src/services/ai-adapters.js';
import { criarUsoDiario } from '../build-ts/src/services/daily-usage.js';

const pergunta = 'abcd';
const sistema = 'abcd'.repeat(100);
const resposta = 'abcd'.repeat(1000);
const estimativa = Math.ceil((sistema.length + pergunta.length + resposta.length) / 4);
const provedores = {
  openai: {
    corpo: { choices: [{ message: { content: resposta } }] },
    uso: { usage: { total_tokens: 456 } },
    invalido: { usage: { total_tokens: '456' } }
  },
  gemini: {
    corpo: { candidates: [{ content: { parts: [{ text: resposta }] } }] },
    uso: { usageMetadata: { totalTokenCount: 456 } },
    invalido: { usageMetadata: { totalTokenCount: -20 } }
  },
  anthropic: {
    corpo: { content: [{ type: 'tool_use', id: 'a' }, { type: 'text', text: resposta }] },
    uso: { usage: { input_tokens: 123, output_tokens: 333 } },
    invalido: { usage: { input_tokens: -1, output_tokens: 1.5 } }
  },
  ollama: {
    corpo: { response: resposta },
    uso: { prompt_eval_count: 123, eval_count: 333 },
    invalido: { prompt_eval_count: '123', eval_count: -20 }
  }
};

function requisitar(t, nome, corpo, status = 200) {
  t.mock.method(globalThis, 'fetch', async () => Response.json(corpo, { status, headers: { 'retry-after': '120' } }));
  return criarAdaptadoresIa({})[nome](pergunta, undefined, {
    apiKey: 'teste', url: 'https://ia.example.test', promptSistema: sistema
  });
}

for (const [nome, { corpo, uso, invalido }] of Object.entries(provedores)) {
  test(nome + ' preserva a contagem declarada', async t => {
    assert.deepEqual(await requisitar(t, nome, { ...corpo, ...uso }), { texto: resposta, tokens: 456 });
  });

  test(nome + ' estima sistema, pergunta e resposta ao aplicar o limite diário', async t => {
    const resultado = await requisitar(t, nome, corpo);
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    const diario = criarUsoDiario(db, () => ({ tokensDia: 1000 }));
    diario.reservar()(resultado.tokens);
    assert.deepEqual(resultado, { texto: resposta, tokens: estimativa, estimado: true });
    assert.equal(diario.resumo().bloqueado, true);
    assert.throws(() => diario.reservar(), /Limite diário/);
  });

  test(nome + ' trata HTTP 429 e respeita o intervalo de dois minutos', async t => {
    await assert.rejects(requisitar(t, nome, {}, 429),
      erro => erro instanceof Limite && erro.retryAfterMin === 2 && erro.codigo === 429);
  });

  test(nome + ' rejeita erro no corpo de uma resposta HTTP 200', async t => {
    await assert.rejects(requisitar(t, nome, { error: { message: 'modelo indisponível' } }), /modelo indisponível/);
  });

  test(nome + ' ignora metadados inválidos e mantém a contagem numérica estimada', async t => {
    const resultado = await requisitar(t, nome, { ...corpo, ...invalido });
    assert.deepEqual(resultado, { texto: resposta, tokens: estimativa, estimado: true });
  });

  test(nome + ' rejeita ausência de conteúdo sem declarar sucesso', async t => {
    await assert.rejects(requisitar(t, nome, uso), /resposta de texto/);
  });
}

test('erro explícito prevalece sobre texto parcial e oculta credenciais', async t => {
  const parcial = { ...provedores.ollama.corpo, error: 'falha apiKey=segredo' };
  await assert.rejects(requisitar(t, 'ollama', parcial), erro =>
    erro.message.includes('falha') && !erro.message.includes('segredo'));
});

test('resposta HTTP 200 malformada não equivale a uma entrega', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('<html>erro</html>'));
  await assert.rejects(criarAdaptadoresIa({}).openai(pergunta, undefined, {}), /resposta inválida/);
});

test('metadados parciais preservam só a parte válida', async t => {
  const parcial = { ...provedores.openai.corpo, usage: { total_tokens: null, prompt_tokens: 500, completion_tokens: -2 } };
  const resultado = await requisitar(t, 'openai', parcial);
  assert.deepEqual(resultado, { texto: resposta, tokens: 1500, estimado: true });
});
