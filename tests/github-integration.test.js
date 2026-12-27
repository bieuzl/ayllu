import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarServicoIntegracoes } from '../build-ts/src/services/integrations.js';

function fixture(logado = true) {
  const cfg = { github: { token: 'token-teste', metodo: 'token' }, gitlab: {}, bitbucket: {}, azure: {}, linear: {} };
  return criarServicoIntegracoes(() => cfg, async (cmd, args) => {
    if (cmd === 'gh') assert.deepEqual(args, ['auth', 'status', '--hostname', 'github.com']);
    return { instalado: true, logado, conta: 'conta-cli' };
  });
}

test('GitHub selecionado por CLI ignora o PAT salvo e exige sessão em github.com', async t => {
  const api = t.mock.method(globalThis, 'fetch', async () => { throw new Error('API inesperada'); });
  const dados = await fixture().validarGitHub({ metodo: 'cli', token: 'inutilizado' });
  assert.equal(dados.metodo, 'cli');
  assert.equal(dados.token, '');
  await assert.rejects(fixture(false).validarGitHub({ metodo: 'cli' }), /gh auth login/);
  assert.equal(api.mock.callCount(), 0);
});

test('GitHub rejeita credenciais inválidas e respostas sem conta antes de salvar', async t => {
  const api = t.mock.method(globalThis, 'fetch', async () => Response.json({}, { status: 401 }));
  const svc = fixture();
  await assert.rejects(svc.validarGitHub({ metodo: 'token', token: 'invalido' }), /inválido ou expirado/);
  assert.equal((await svc.escanearIntegracoesSistema(true)).github.status, 'falha');
  api.mock.mockImplementation(async () => Response.json({}));
  await assert.rejects(svc.validarGitHub({ metodo: 'token' }), /sem identificação/);
});

test('GitHub verifica token sob demanda, identifica a conta e oculta o segredo no status', async t => {
  const api = t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url, 'https://api.github.com/user');
    assert.equal(opts.headers.authorization, 'Bearer token-teste');
    return Response.json({ login: 'usuario-teste' });
  });
  const svc = fixture(false);
  assert.equal((await svc.escanearIntegracoesSistema()).github.status, 'salvo');
  assert.equal(api.mock.callCount(), 0);
  assert.equal((await svc.validarGitHub({ metodo: 'token' })).usuario, 'usuario-teste');
  const { github } = await svc.escanearIntegracoesSistema(true);
  assert.equal(github.status, 'conectado');
  assert.equal(github.cliAutenticada, false);
  assert.match(github.detalhe, /usuario-teste/);
  assert.doesNotMatch(JSON.stringify(github), /token-teste/);
});
