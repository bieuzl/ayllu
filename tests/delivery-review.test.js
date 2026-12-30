import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lerDiff, linhaNoDiff } from '../public/delivery-patch.js';
import { alinharLinhas } from '../public/delivery-review.js';

const patch = [
  'diff --git a/src/loja.js b/src/loja.js',
  'index 1234..5678 100644',
  '--- a/src/loja.js',
  '+++ b/src/loja.js',
  '@@ -2,4 +2,3 @@ const loja',
  ' function render() {',
  '-  const preco = 10;',
  '-  return preco;',
  '+  return 10;',
  ' }',
  '@@ -34 +33,2 @@',
  '-  salvar();',
  '+  validar();',
  '+  salvar();',
  '\\ No newline at end of file',
  'diff --git a/arquivo com espaço.txt b/arquivo com espaço.txt',
  '--- /dev/null',
  '+++ b/arquivo com espaço.txt\t',
  '@@ -0,0 +1 @@',
  '+<img onerror="xss">',
  'diff --git a/velho.txt b/velho.txt',
  '--- a/velho.txt',
  '+++ /dev/null',
  '@@ -1 +0,0 @@',
  '-texto'
].join('\n');

test('alinha mudanças assimétricas e conserva números de ambos os lados e trechos', () => {
  const [arquivo, novo, removido] = lerDiff(patch);
  assert.equal(arquivo.inseridas, 3);
  assert.equal(arquivo.removidas, 3);
  const [primeiro, segundo] = arquivo.trechos;
  const posicoes = trecho => alinharLinhas(trecho.linhas).map(l => [l.antes, l.depois, l.ordem]);
  assert.deepEqual(posicoes(primeiro), [[2, 2, 1], [3, null, 2], [4, null, 3], [null, 3, 2], [5, 4, 4]]);
  assert.deepEqual(posicoes(segundo), [[34, null, 1], [null, 33, 1], [null, 34, 2]]);
  assert.equal(novo.nome, 'arquivo com espaço.txt');
  assert.equal(novo.trechos[0].linhas[0].texto, '<img onerror="xss">');
  assert.equal(removido.nome, 'velho.txt');
  assert.equal(removido.removidas, 1);
});

test('aceita comentários apenas em linhas presentes do lado correto da revisão', () => {
  const tem = (linha, lado, arquivo = 'src/loja.js') => linhaNoDiff(patch, { linha, lado, arquivo });
  assert.ok(tem(2, 'antes') && tem(2, 'depois') && tem(5, 'antes') && tem(34, 'depois'));
  assert.ok(!tem(5, 'depois') && !tem(33, 'antes') && !tem(20, 'depois'));
  assert.ok(tem(1, 'antes', 'velho.txt') && !tem(1, 'depois', 'velho.txt'));
  assert.ok(!tem(1, 'antes', 'arquivo com espaço.txt') && tem(1, 'depois', 'arquivo com espaço.txt'));
  assert.ok(!tem(1, 'antes', 'ausente') && !tem(-1, 'antes') && !tem(null, 'antes') && !tem('2', 'depois'));
  assert.ok(!tem(2, 'fora') && !tem(2, '__proto__'));
});

test('trata escapes do Git, CRLF e linhas parecidas com metadados como conteúdo', () => {
  const dados = [
    '--- "a/ma\\303\\247\\303\\243.txt"', '+++ "b/ma\\303\\247\\303\\243.txt"', '@@ -1 +1 @@',
    '--- a/outro.txt', '+++ b/outro.txt', '+linha excedente'
  ].join('\r\n');
  const [arquivo] = lerDiff(dados);
  assert.equal(arquivo.nome, 'maçã.txt');
  assert.deepEqual(arquivo.trechos[0].linhas.map(l => l.texto), ['-- a/outro.txt', '++ b/outro.txt']);
  assert.ok(!linhaNoDiff(dados, { arquivo: 'outro.txt', lado: 'depois', linha: 1 }));
  assert.ok(!linhaNoDiff(dados, { arquivo: 'maçã.txt', lado: 'depois', linha: 2 }));
});

test('um patch parcial, binário ou sem mudanças não inventa linhas para comentar', () => {
  const diff = 'diff --git a/a.png b/a.png\nBinary files a/a.png and b/a.png differ\n';
  assert.deepEqual(lerDiff(''), []);
  assert.deepEqual(lerDiff(diff)[0].trechos, []);
  assert.ok(!linhaNoDiff(diff, { arquivo: 'a.png', linha: 1, lado: 'antes' }));
  assert.ok(!linhaNoDiff(patch.split(' function')[0], { arquivo: 'src/loja.js', linha: 2, lado: 'depois' }));
});
