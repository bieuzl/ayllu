import assert from 'node:assert/strict';
import test from 'node:test';
import { criarPublicacaoEntrega } from '../build-ts/src/services/delivery-github.js';

const cwd = '/simulado/projeto';
const repositorio = 'loja/frete';
const branch = 'ayllu/run_a0000000-1234-4321-9876-123456789abc';
const arquivo = 'src/cálculo de frete.ts';
const remoto = 'git@github.com:loja/frete.git';
const pagina = (nodes, hasNextPage = false) => ({ nodes, pageInfo: { hasNextPage } });
function pr(number, campos = {}) {
  return {
    number, url: 'https://github.com/Loja/Frete/pull/' + number,
    baseRefName: 'main', headRefName: 'feat/parte-' + number, isCrossRepository: false, state: 'OPEN',
    changedFiles: 1, files: pagina([{ path: arquivo }]), ...campos
  };
}
function resposta(prs, mais = false) {
  return { data: { repository: { nameWithOwner: 'Loja/Frete', pullRequests: pagina(prs, mais) } } };
}
function simular(dados, origem = remoto) {
  const chamadas = [];
  const github = criarPublicacaoEntrega(async (dir, bin, args, sig) => {
    chamadas.push({ dir, bin, args });
    if (bin === 'git') return origem + '\n';
    if (typeof dados === 'function') return dados(sig);
    return JSON.stringify(dados);
  });
  const comparar = ({
    base = 'main', atual = branch, nomes = [arquivo], sig = new AbortController().signal, esperado = repositorio
  } = {}) => github.compararPrs(cwd, base, atual, nomes, sig, esperado);
  return { github, comparar, chamadas };
}

test('a prévia lê somente o origin local e valida o repositório confirmado antes da consulta', async () => {
  for (const url of [remoto, 'https://github.com/loja/frete', 'ssh://git@github.com/loja/frete.git/']) {
    const { github, chamadas, comparar } = simular(resposta([]), url);
    assert.equal(await github.repositorioOrigem(cwd), repositorio);
    assert.deepEqual(chamadas, [{ dir: cwd, bin: 'git', args: ['remote', 'get-url', 'origin'] }]);
    await assert.rejects(comparar({ esperado: 'outro/projeto' }), /origin mudou/);
    assert.deepEqual(chamadas.map(c => c.bin), ['git', 'git']);
  }
  for (const url of [
    'https://github.com.exemplo.org/loja/frete', 'https://login@github.com/loja/frete',
    'git@github.com:../frete.git', 'https://github.com/loja/../', 'https://github.com/loja/frete?q=x',
    'ssh://git@alternativo.org/loja/frete', 'https://github.com/loja/frete\nhttps://github.com/loja/outra'
  ]) {
    const { comparar, chamadas } = simular(resposta([]), url);
    await assert.rejects(comparar(), /origin/);
    assert.deepEqual(chamadas.map(c => c.bin), ['git']);
  }
});

test('uma única consulta de leitura sem enviar caminhos locais ignora o próprio PR e preserva forks', async () => {
  const { chamadas, comparar } = simular(resposta([
    pr(1, { headRefName: branch }),
    pr(2, { files: pagina([{ path: 'distinto.js' }]) }),
    pr(3, { title: 'oculto', author: { login: 'oculto' }, body: 'oculto' }),
    pr(4, { headRefName: branch, isCrossRepository: true })
  ]));
  assert.deepEqual(await comparar({ nomes: [arquivo, arquivo, 'apenas-local.txt'] }), {
    repositorio, parcial: false, consultados: 3,
    coincidencias: [3, 4].map(numero => ({ numero, url: 'https://github.com/loja/frete/pull/' + numero, arquivos: [arquivo] }))
  });
  assert.deepEqual(chamadas.map(c => c.bin), ['git', 'gh']);
  const args = chamadas[1].args;
  assert.deepEqual(args.slice(0, 4), ['api', 'graphql', '--hostname', 'github.com']);
  assert.deepEqual(args.slice(6), ['-f', 'owner=loja', '-f', 'repo=frete', '-f', 'base=main']);
  assert.match(args[5], /^query=query .*\$base: String!/);
  assert.match(args[5], /pullRequests\(first: 10, baseRefName: \$base, states: \[OPEN\]/);
  assert.match(args[5], /files\(first: 100\)/);
  assert.doesNotMatch(args.join(' '), /mutation|author|body|title|patch|token|paginate|apenas-local|frete\.ts|ayllu\/run_/i);
});

test('a cobertura informa limites de páginas, campos ausentes e exclusões por privacidade', async () => {
  const dez = Array.from({ length: 10 }, (_, i) => pr(i + 1));
  const limite = await simular(resposta(dez, true)).comparar();
  assert.equal(limite.consultados, 10);
  assert.equal(limite.parcial, true);
  assert.equal((await simular(resposta(dez)).comparar()).parcial, false);
  for (const item of [pr(1, { files: pagina([{ path: arquivo }], true) }), pr(1, { changedFiles: 110 }), pr(1, { files: null })]) {
    assert.equal((await simular(resposta([item])).comparar()).parcial, true);
  }
  const { comparar, chamadas } = simular(resposta([]));
  assert.deepEqual(await comparar({ nomes: ['.env', '../fora', '/absoluto', '.ssh/chave', 'id_rsa'] }),
    { repositorio, parcial: true, consultados: 0, coincidencias: [] });
  assert.equal((await comparar({ nomes: [] })).parcial, false);
  assert.equal(chamadas.some(c => c.bin === 'gh'), false);
  assert.ok((await comparar({ nomes: Array(1001).fill(arquivo) })).parcial);
});

test('não aceita branches inválidas, PRs de outra base, respostas adulteradas nem erros de API como sucesso', async () => {
  const { comparar, chamadas } = simular(resposta([]));
  for (const base of [branch, '--help', 'foo:bar', 'a..b', 'a/../b', 'ref.lock', 'a\nb', '']) {
    await assert.rejects(comparar({ base }), /Branches/);
  }
  await assert.rejects(comparar({ atual: 'qualquer' }), /Branches/);
  assert.equal(chamadas.length, 0);
  for (const dados of [
    resposta([pr(0)]), resposta([pr(1.5)]), resposta([pr(2), pr(2)]), resposta([pr(3, { baseRefName: 'dev' })]),
    resposta([pr(1, { url: 'https://github.com/loja/frete/pull/2' })]),
    resposta([pr(1, { url: 'https://externo.com/loja/frete/pull/1' })]),
    resposta([pr(1, { url: 'https://github.com/loja/frete/pull/1?outro' })]),
    resposta([pr(1, { state: 'CLOSED' })]), resposta([pr(1, { headRefName: '../x' })]),
    { data: { repository: { nameWithOwner: 'outra/loja', pullRequests: pagina([]) } } },
    { ...resposta([]), errors: [{ message: 'mensagem interna' }] }, () => 'inválido'
  ]) {
    await assert.rejects(simular(dados).comparar(), /dados inesperados/);
  }
});

test('o cancelamento interrompe a consulta e uma falha do gh não vaza stderr nem causa nova tentativa', async () => {
  const ctrl = new AbortController();
  const abortado = simular(sig => { ctrl.abort(); sig.throwIfAborted(); });
  await assert.rejects(abortado.comparar({ sig: ctrl.signal }), { name: 'AbortError' });
  await assert.rejects(abortado.comparar({ sig: ctrl.signal }), { name: 'AbortError' });
  assert.equal(abortado.chamadas.length, 2);
  const falhou = simular(() => { throw new Error('mensagem interna'); });
  await assert.rejects(falhou.comparar(), erro => /instalação do gh/.test(erro.message) && !/interna/.test(erro.message));
  assert.equal(falhou.chamadas.length, 2);
});
