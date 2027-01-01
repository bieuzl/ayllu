import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import WebSocket from 'ws';
import semver from 'semver';
import packageInfo from '../package.json' with { type: 'json' };
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { criarNotificadorAtualizacoes } from '../build-ts/src/services/update-notifier.js';
import { consultarAtualizacoes, selecionarDownload, validarUrlAtualizacao } from '../build-ts/src/updates.js';
import { asset, iniciarGitHubDeTeste, json, release } from './fixtures/update-release.js';

test('seleciona o instalador compatível e usa o fallback correto', () => {
  const { assets, html_url } = release();
  const [dmgArm, zipArm, portable, setup] = assets;
  const dmgIntel = asset('Ayllu-2.1.0-mac-x64.dmg');
  const universal = asset('Ayllu-2.1.0-universal.dmg');
  const winArm = asset('Ayllu-Setup-2.1.0-win-arm64.exe');
  assert.equal(selecionarDownload([dmgIntel, ...assets], html_url, 'darwin', 'arm64'), dmgArm.browser_download_url);
  assert.equal(selecionarDownload([universal, dmgIntel], html_url, 'darwin', 'x64'), dmgIntel.browser_download_url);
  assert.equal(selecionarDownload([universal, dmgIntel], html_url, 'darwin', 'arm64'), universal.browser_download_url);
  assert.equal(selecionarDownload([dmgIntel, zipArm], html_url, 'darwin', 'arm64'), zipArm.browser_download_url);
  assert.equal(selecionarDownload([winArm, ...assets], html_url, 'win32', 'x64'), setup.browser_download_url);
  assert.equal(selecionarDownload([winArm, portable], html_url, 'win32', 'x64'), html_url);
  assert.equal(selecionarDownload(assets, html_url, 'darwin', 'x64'), html_url);
  assert.equal(selecionarDownload(assets, html_url, 'linux', 'x64'), html_url);
  assert.equal(selecionarDownload([asset(dmgArm.name, 'https://evil.example/Ayllu.dmg'), zipArm], html_url, 'darwin', 'arm64'), zipArm.browser_download_url);
});

test('valida protocolo, hostname exato, credenciais e porta dos links externos', () => {
  for (const host of ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']) {
    assert.equal(validarUrlAtualizacao(`https://${host}/arquivo`), `https://${host}/arquivo`);
  }
  for (const url of [
    'http://github.com/file', 'https://api.github.com/file', 'https://github.com.evil.example/file',
    'https://evil.example/file', 'https://github.com@evil.example/file', 'https://evil.example@github.com/file',
    'https://github.com:8080/file', 'file:///tmp/file', 'javascript:alert(1)'
  ]) assert.equal(validarUrlAtualizacao(url), null, url);
  assert.equal(selecionarDownload([], 'https://evil.example/file', 'linux', 'x64'), null);
});

test('processa releases reais via HTTP, compara SemVer e descarta releases inelegíveis', async t => {
  const github = await iniciarGitHubDeTeste(t);
  for (const [instalada, tag, nova] of [
    ['2.0.2', 'v2.1.0', true],
    ['2.4.0', 'v3.0.0', true],
    ['2.10.0', 'v2.2.0', false],
    ['2.9.0', '2.10.0', true],
    ['v2.1.0', '2.1.0', false],
    ['2.1.0+local', 'v2.1.0+github', false],
    ['2.1.0-rc.1', 'v2.1.0', true]
  ]) {
    github.responderCom((_q, r) => json(r, release(tag)));
    const { status, payload, release: update } = await consultarAtualizacoes(instalada, { platform: 'darwin', arch: 'arm64' });
    assert.equal(status, 200);
    assert.equal(payload.updateAvailable, nova);
    assert.equal(Boolean(update), nova);
    if (update) {
      assert.equal(update.notes, 'Melhorias Desempenho na Cidade. Detalhes');
      assert.match(update.downloadUrl, /-mac-arm64\.dmg$/);
    }
  }
  assert.ok(github.pedidos.every(headers => headers['user-agent'] === 'Ayllu' && headers.accept === 'application/vnd.github+json'));

  for (const [tag, campos] of [
    ['v3.0.0', { draft: true }], ['v3.0.0', { prerelease: true }], ['v3.0.0-rc.1', {}]
  ]) {
    github.responderCom((_q, r) => json(r, release(tag, campos)));
    const { status, payload, release: update } = await consultarAtualizacoes('2.0.2');
    assert.equal(status, 200);
    assert.equal(payload.updateAvailable, false);
    assert.equal(update, null);
  }

  github.responderCom((_q, r) => json(r, { message: 'Not Found' }, 404));
  const semEstavel = await consultarAtualizacoes('2.4.0');
  assert.deepEqual(semEstavel, {
    status: 200,
    payload: { currentVersion: '2.4.0', updateAvailable: false },
    release: null
  });

  for (const campos of [
    { tag_name: 'v2' },
    { html_url: 'https://github.com.evil.example/file' },
    { html_url: 'https://github.com/outro/ayllu/releases/tag/v2.1.0' },
    { html_url: 'https://github.com/bieuzl/ayllu/releases/../../outro' }
  ]) {
    github.responderCom((_q, r) => json(r, release('v2.1.0', campos)));
    assert.equal((await consultarAtualizacoes('2.0.2')).payload.code, 'invalidRelease');
  }
});

test('distingue HTTP 403/429, timeout do corpo, offline, JSON inválido e falha upstream', async t => {
  const github = await iniciarGitHubDeTeste(t);
  for (const status of [403, 429]) {
    github.responderCom((_q, r) => json(r, {}, status));
    assert.equal((await consultarAtualizacoes('2.0.2')).payload.code, 'rateLimit');
  }
  github.responderCom((_q, r) => json(r, {}, 502));
  assert.equal((await consultarAtualizacoes('2.0.2')).payload.code, 'githubUnavailable');
  github.responderCom((_q, r) => r.end('{'));
  assert.equal((await consultarAtualizacoes('2.0.2')).payload.code, 'invalidRelease');
  github.responderCom((_q, r) => r.write('{'));
  assert.equal((await consultarAtualizacoes('2.0.2', { timeoutMs: 100 })).payload.code, 'timeout');
  github.responderCom(q => q.socket.destroy());
  assert.equal((await consultarAtualizacoes('2.0.2')).payload.code, 'offline');
});

test('consulta ao iniciar, sincroniza por WebSocket, protege as rotas e persiste preferências no SQLite', async t => {
  const github = await iniciarGitHubDeTeste(t);
  const nova = semver.inc(packageInfo.version, 'major');
  const seguinte = semver.inc(nova, 'minor');
  const candidata = release(`v${nova}`);
  // A descoberta das CLIs no Windows pode demorar mais do que o intervalo
  // da atualização automática. Controle a resposta, sem alterar o agendador.
  const primeiraResposta = Promise.withResolvers();
  github.responderCom(async (_q, r) => {
    await primeiraResposta.promise;
    json(r, candidata);
  });
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-updates-'));
  let app, ws;
  t.after(async () => {
    primeiraResposta.resolve();
    ws?.terminate();
    await app?.encerrarServidorAyllu();
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 3 });
  });
  const reservar = net.createServer().listen(0, '127.0.0.1');
  await once(reservar, 'listening');
  const { port } = reservar.address();
  await new Promise(resolve => reservar.close(resolve));
  process.env.AYLLU_DATA_DIR = dataDir;
  process.env.AYLLU_ELECTRON_IMPORT = '1';
  app = await import('../server.js');
  const sessionToken = 'ayllu-update-tests-session-token-32';
  const info = await app.iniciarServidorAyllu(port, { sessionToken });
  ws = new WebSocket(info.url.replace('http:', 'ws:'), ['ayllu-v1', `ayllu-token.${sessionToken}`], {
    origin: info.url
  });
  const estados = [];
  ws.on('message', raw => {
    const evento = JSON.parse(raw);
    if (evento.t === 'update-status') estados.push(evento.status);
  });
  await once(ws, 'open', { signal: AbortSignal.timeout(10000) });

  const url = rota => info.url + '/api/updates/' + rota;
  const req = (rota, method = 'GET', dados) => fetch(url(rota), {
    method, headers: { 'x-ayllu-token': sessionToken, 'content-type': 'application/json' },
    body: JSON.stringify(dados)
  });
  const get = async rota => (await req(rota)).json();
  assert.equal((await fetch(url('status'))).status, 401);
  assert.equal((await fetch(url('link'), { method: 'POST' })).status, 401);
  assert.deepEqual(await get('status'), {
    currentVersion: packageInfo.version, autoCheckUpdates: true, dismissedUpdateVersion: null,
    lastUpdateCheckAt: null, checkResult: 'idle', update: null, error: null
  });
  primeiraResposta.resolve();
  for (let i = 0; !estados.length && i < 100; i++) await delay(50);
  assert.equal(github.pedidos.length, 1);
  assert.equal(estados[0]?.update.version, nova);
  assert.equal(estados[0]?.error, null);
  const ultimaVerificacaoOk = estados[0]?.lastUpdateCheckAt;
  assert.match(ultimaVerificacaoOk, /^\d{4}-\d{2}-\d{2}T/);

  const { url: link } = await (await req('link', 'POST', { target: 'notes', version: nova })).json();
  assert.equal(link, candidata.html_url);
  assert.equal((await req('link', 'POST', { target: 'download', version: seguinte })).status, 409);
  assert.equal((await req('link', 'POST', { target: 'https://evil.example', version: nova })).status, 400);
  assert.equal((await req('preferences', 'PATCH', { autoCheckUpdates: 'false' })).status, 400);

  await req('preferences', 'PATCH', { autoCheckUpdates: false });
  await req('dismiss', 'POST', { version: nova });
  github.responderCom((_q, r) => json(r, {}, 429));
  const erroManual = await (await req('check', 'POST')).json();
  assert.equal(erroManual.error, 'rateLimit');
  assert.equal(erroManual.update.version, nova);
  assert.equal(erroManual.lastUpdateCheckAt, ultimaVerificacaoOk);
  assert.equal((await get('status')).error, 'rateLimit');
  github.responderCom((_q, r) => setTimeout(() => json(r, release(`v${seguinte}`)), 100));
  const [check, outra] = await Promise.all([req('check', 'POST'), req('check', 'POST')]);
  const estado = await check.json();
  assert.deepEqual(await outra.json(), estado);
  assert.equal(github.pedidos.length, 3);
  assert.equal(estado.update.version, seguinte);
  assert.equal(estado.dismissedUpdateVersion, nova);
  assert.equal(estado.error, null);

  await app.encerrarServidorAyllu();
  const banco = abrirBancoAyllu({ dataDir });
  try {
    const preferencias = {
      autoCheckUpdates: false, dismissedUpdateVersion: nova, lastUpdateCheckAt: estado.lastUpdateCheckAt
    };
    assert.match(preferencias.lastUpdateCheckAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.deepEqual(banco.obterPreferenciasAtualizacao(), preferencias);
    banco.salvarConfigCompleta(banco.carregarConfigCompleta());
    assert.deepEqual(banco.obterPreferenciasAtualizacao(), preferencias);
  } finally {
    banco.fechar();
  }
});

test('notificador preserva lastUpdateCheckAt em falhas, expõe error/noStable e limpa rechecagem periódica', async t => {
  let prefs = {
    autoCheckUpdates: true,
    dismissedUpdateVersion: null,
    lastUpdateCheckAt: null
  };
  let gravacoesTimestamp = 0;
  const db = {
    obterPreferenciasAtualizacao: () => ({ ...prefs }),
    salvarPreferenciasAtualizacao: patch => {
      if ('lastUpdateCheckAt' in patch) gravacoesTimestamp++;
      prefs = { ...prefs, ...patch };
    }
  };
  const publicados = [];
  const respostas = [
    { status: 503, payload: { ok: false, code: 'offline', erro: 'offline' }, release: null },
    { status: 200, payload: { currentVersion: '2.4.0', updateAvailable: false }, release: null },
    {
      status: 200,
      payload: {
        currentVersion: '2.4.0',
        latestVersion: '3.0.0',
        updateAvailable: true,
        releaseUrl: 'https://github.com/bieuzl/ayllu/releases/tag/v3.0.0',
        publishedAt: '2026-04-01T12:00:00Z'
      },
      release: {
        version: '3.0.0',
        releaseUrl: 'https://github.com/bieuzl/ayllu/releases/tag/v3.0.0',
        downloadUrl: 'https://github.com/bieuzl/ayllu/releases/download/v3.0.0/Ayllu-3.0.0-mac-arm64.dmg',
        notes: 'Release 3.0.0'
      }
    },
    { status: 503, payload: { ok: false, code: 'rateLimit', erro: 'rateLimit' }, release: null }
  ];
  let chamadas = 0;
  const notificador = criarNotificadorAtualizacoes({
    currentVersion: '2.4.0',
    db,
    publicar: status => publicados.push(status),
    consultar: async () => respostas[Math.min(chamadas++, respostas.length - 1)],
    atrasoInicialMs: 20,
    intervaloMs: 40
  });
  t.after(() => notificador.encerrar());

  await notificador.verificar();
  assert.equal(gravacoesTimestamp, 0);
  assert.equal(prefs.lastUpdateCheckAt, null);
  assert.equal(notificador.obterStatus().checkResult, 'idle');
  assert.equal(notificador.obterStatus().error, 'offline');
  assert.equal(publicados.at(-1).error, 'offline');

  await notificador.verificar();
  assert.equal(gravacoesTimestamp, 1);
  assert.match(prefs.lastUpdateCheckAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(notificador.obterStatus().checkResult, 'noStable');
  assert.equal(notificador.obterStatus().error, null);
  assert.equal(notificador.obterStatus().update, null);

  notificador.agendar();
  for (let i = 0; chamadas < 4 && i < 50; i++) await delay(20);
  assert.ok(chamadas >= 4);
  const status300 = publicados.find(s => s.update?.version === '3.0.0' && s.error === null);
  assert.ok(status300, 'rechecagem periódica deve detectar nova release 3.0.0');
  const timestampEstavel = status300.lastUpdateCheckAt;
  assert.equal(notificador.obterStatus().error, 'rateLimit');
  assert.equal(notificador.obterStatus().update?.version, '3.0.0');
  assert.equal(notificador.obterStatus().lastUpdateCheckAt, timestampEstavel);

  notificador.configurar(false);
  const chamadasDesativado = chamadas;
  await delay(100);
  assert.equal(chamadas, chamadasDesativado);

  notificador.configurar(true);
  for (let i = 0; chamadas === chamadasDesativado && i < 50; i++) await delay(20);
  assert.ok(chamadas > chamadasDesativado);

  notificador.encerrar();
  const chamadasAoEncerrar = chamadas;
  await delay(120);
  assert.equal(chamadas, chamadasAoEncerrar);
});
