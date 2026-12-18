import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarContextoConversa } from '../build-ts/src/services/chat-context.js';

const destino = { contaId: 'A', modelo: 'local', adapter: 'ollama', url: 'http://localhost:11434' };

test('A conversa inclui apenas as duas últimas respostas concluídas e limita o texto', () => {
  const projeto = { WD: '/loja' };
  const chat = criarContextoConversa();
  chat.preparar(projeto, destino, 'Primeira').concluir('Antiga');
  chat.preparar(projeto, destino, 'Segunda').concluir('Resposta curta');
  chat.preparar(projeto, destino, 'Terceira senha=privada').concluir('Continuação ' + 'x'.repeat(5000));
  chat.preparar(projeto, destino, 'Falhou');
  const { prompt } = chat.preparar(projeto, destino, 'Com base em quê?');
  assert.doesNotMatch(prompt, /Primeira|Antiga|privada|Falhou/);
  assert.match(prompt, /Segunda.*Resposta curta.*Terceira.*Continuação/);
  assert.ok(prompt.endsWith('Com base em quê?'));
  assert.ok(prompt.length < 1900);
  chat.limpar(projeto);
  assert.equal(chat.preparar(projeto, destino, 'Nova').prompt, 'Nova');
});

test('Não envia mensagens de outro projeto, pasta, provedor ou credencial', () => {
  const chat = criarContextoConversa();
  const projeto = { WD: '/loja' };
  const iniciar = () => chat.preparar(projeto, destino, 'Privado').concluir('Resposta');
  iniciar();
  assert.equal(chat.preparar({ ...projeto }, destino, 'Oi').prompt, 'Oi');
  projeto.WD = '/api';
  assert.equal(chat.preparar(projeto, destino, 'Oi').prompt, 'Oi');
  for (const campo of ['contaId', 'adapter', 'cliId', 'url', 'apiKey', 'chaveEnv', 'modelo', 'comando']) {
    iniciar();
    assert.equal(chat.preparar(projeto, { ...destino, [campo]: 'outra' }, 'Oi').prompt, 'Oi');
  }
});
