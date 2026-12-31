// Teste opt-in de pressão com conexões reais e dados públicos do próprio Git.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import { WebSocket, WebSocketServer } from 'ws';
import { criarConexoesWs } from '../build-ts/src/ws/connections.js';
import { registrarTerminal } from '../electron/terminal.js';

const git = args => execFileSync('git', args, { encoding: 'utf8' });
const arvore = git(['--no-pager', '-c', 'color.ui=never', 'ls-tree', '-r', 'HEAD']);
const alvo = 24 * 1024 ** 2;

test('uma janela sem leitura não bloqueia as demais nem acumula o mapa inteiro', { timeout: 30000 }, async t => {
  const canal = criarConexoesWs();
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  const clientes = [];
  t.after(() => {
    for (const ws of clientes) ws.terminate();
    canal.encerrar();
    server.close();
  });
  await once(server, 'listening');
  async function conectar() {
    const aceito = once(server, 'connection');
    const ws = new WebSocket('ws://127.0.0.1:' + server.address().port);
    clientes.push(ws);
    await once(ws, 'open');
    const [conexao] = await aceito;
    canal.adicionar(conexao);
    const recebidos = [];
    ws.on('message', bytes => {
      const { t, i } = JSON.parse(bytes);
      recebidos.push(t + i);
    });
    return { ws, conexao, recebidos };
  }
  const lento = await conectar(), rapido = await conectar();
  lento.ws.pause();
  const n = Math.ceil(alvo / Buffer.byteLength(arvore));
  let pico = 0;
  for (let i = 1; i <= n; i++) {
    canal.send({ t:'snap', i, arvore });
    if (i % 40 === 0) canal.send({ t:'atividade', i });
    if (i % 4 === 0) await esperar(1);
    pico = Math.max(pico, lento.conexao.bufferedAmount);
  }
  canal.send({ t:'atividade', i:'fim' });
  for (let k = 0; k < 500 && !rapido.recebidos.includes('atividadefim'); k++) await esperar(10);
  assert.ok(rapido.recebidos.includes('snap' + n));
  assert.ok(rapido.recebidos.includes('atividadefim'));
  lento.ws.resume();
  for (let k = 0; k < 500 && !(lento.recebidos.includes('snap' + n) && lento.recebidos.includes('atividadefim')); k++) await esperar(10);
  const essenciais = dados => dados.filter(x => x.startsWith('atividade'));
  assert.deepEqual(essenciais(lento.recebidos), essenciais(rapido.recebidos));
  assert.equal(essenciais(lento.recebidos).length, Math.floor(n / 40) + 1);
  assert.equal(lento.recebidos.filter(x => x.startsWith('snap')).at(-1), 'snap' + n);
  t.diagnostic(JSON.stringify({ mapas:n, picoPendenteBytes:pico, eventos:essenciais(lento.recebidos).length }));
  assert.ok(pico < 2 * 1024 ** 2, 'Fila de saída acima de 2 MiB');
});

test('seis PTYs leem a árvore Git com consumo atrasado e sem perder saída', {
  skip: process.platform === 'win32', timeout: 45000
}, async t => {
  const handlers = new Map(), sessoes = new Map();
  const frame = { send(_canal, msg) {
    const sessao = sessoes.get(msg.sessaoId);
    if ('exitCode' in msg) return sessao.fim.resolve(msg.exitCode);
    sessao.texto += msg.data;
    if (msg.confirmarAte) sessao.pendente = msg.confirmarAte;
  }};
  const evento = { senderFrame:frame, sender:{ mainFrame:frame } };
  const chamar = (nome, ...args) => handlers.get('terminal:' + nome)(evento, ...args);
  const repeticoes = Math.ceil(1.5 * 1024 ** 2 / Buffer.byteLength(arvore));
  const encerrar = registrarTerminal({ handle:(k, fn) => handlers.set(k, fn) }, () => {}, () => ({
    caminho:'/bin/sh', cwd:process.cwd(), env:{ PATH:process.env.PATH, ENV:'', TERM:'dumb', GIT_PAGER:'cat' },
    args:['-c', 'stty raw -echo || exit 2; i=0; while [ "$i" -lt ' + repeticoes + ' ]; do git --no-pager -c color.ui=never ls-tree -r HEAD || exit 1; i=$((i+1)); done']
  }));
  t.after(encerrar);
  for (let i = 0; i < 6; i++) {
    const sessaoId = randomUUID();
    sessoes.set(sessaoId, { texto:'', fim:Promise.withResolvers() });
    chamar('abrir', { sessaoId, projetoId:'ayllu', agenteId:'t'+i, cliId:'shell', cols:120, rows:36 });
  }
  const lista = [...sessoes.values()];
  for (let k=0;k<250 && lista.some(s => s.texto.length < 256*1024);k++) await esperar(20);
  // Aguarde o produtor terminar ou ficar efetivamente suspenso até o consumo.
  for (let k=0;k<30;k++) {
    const tamanhos = lista.map(s => s.texto.length);
    await esperar(200);
    if (lista.every((s,i) => s.texto.length === tamanhos[i])) break;
  }
  const pico = Math.max(...lista.map(s => s.texto.length));
  const consumir = setInterval(() => {
    for (const [id, s] of sessoes) {
      if (s.pendente) chamar('confirmar', id, s.pendente);
      s.pendente = 0;
    }
  }, 20);
  t.after(() => clearInterval(consumir));
  const codigos = await Promise.all(lista.map(s => s.fim.promise));
  assert.ok(codigos.every(c => c === 0));
  const esperado = arvore.repeat(repeticoes);
  for (const s of lista) {
    if (s.texto !== esperado) {
      let onde = 0;
      while (onde < esperado.length && s.texto[onde] === esperado[onde]) onde++;
      t.diagnostic(JSON.stringify({onde, esperado:esperado.length, recebido:s.texto.length,
        prefixo:s.texto.slice(onde,onde+65), codigo:s.texto.charCodeAt(onde)}));
      assert.fail('Saída divergente da leitura direta do Git');
    }
  }
  t.diagnostic(JSON.stringify({ sessoes:lista.length, bytes:Buffer.byteLength(esperado)*lista.length, picoAntesDeConsumir:pico }));
  assert.ok(pico <= 512*1024, 'Terminal excedeu 512 KiB sem consumo');
});
