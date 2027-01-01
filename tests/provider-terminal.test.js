import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { comandoTerminal, registrarTerminal } from '../electron/terminal.js';
import { resolverTerminal } from '../build-ts/src/services/provider-terminal.js';

const pedido = { sessaoId: randomUUID(), cols: 80, rows: 24, projetoId: 'p', cliId: 'codex' };

test('terminal de provedor exige pasta válida e conta CLI do catálogo, sem flags ou segredos internos', () => {
  const ctx = {
    PROJETOS: new Map([['p', { WD: process.cwd(), pastaValida: true }]]),
    CONTAS: { a: { adapter: 'cli', cliId: 'codex', comando: 'bash', args: ['-i'] } },
    dataDir: process.execPath,
    executorCli: {
      montarEnvCli: () => ({ AYLLU_VAULT_KEY: 'secret', AYLLU_SESSION_TOKEN: 'secret', PATH: '/bin' }),
      procurarBinarioComAliases: bin => {
        assert.equal(bin, 'codex');
        return { caminho: process.execPath };
      }
    }
  };
  const plano = resolverTerminal(ctx, 'p', 'codex');
  assert.equal(plano.caminho, process.execPath);
  assert.equal(plano.env.AYLLU_SESSION_TOKEN, undefined);
  assert.equal(plano.env.AYLLU_VAULT_KEY, undefined);
  assert.equal(plano.env.PATH, '/bin');
  assert.throws(() => resolverTerminal(ctx, 'inexistente', 'codex'));
  for (const id of ['bash', 'node', 'toString', 'claude']) assert.throws(() => resolverTerminal(ctx, 'p', id));
  ctx.CONTAS.a.adapter = 'openai';
  assert.throws(() => resolverTerminal(ctx, 'p', 'codex'));
});

function montar(send, resolver, iniciar) {
  const handlers = {};
  const frame = { send };
  const evento = { senderFrame: frame, sender: { mainFrame: frame } };
  const parar = registrarTerminal({ handle: (k, fn) => { handlers[k] = fn; } }, () => {}, resolver, iniciar);
  const chamar = (acao, ...args) => handlers['terminal:' + acao](evento, ...args);
  return { chamar, evento, parar };
}

test('IPC bloqueia subframes e argumentos extras e descarta eventos de sessões anteriores', () => {
  const eventos = [];
  let encerradas = 0;
  let saida;
  const { chamar, evento, parar } = montar((_, d) => eventos.push(d), () => ({}), () => ({
    onData: fn => { saida = fn; }, onExit() {}, kill() { encerradas++; }
  }));
  assert.throws(() => chamar('abrir', { ...pedido, args: ['-i'] }));
  chamar('abrir', pedido);
  const antiga = saida;
  chamar('abrir', { ...pedido, sessaoId: randomUUID() });
  antiga('ignorar');
  chamar('fechar', pedido.sessaoId);
  assert.equal(encerradas, 1);
  assert.deepEqual(eventos, []);
  evento.senderFrame = {};
  assert.throws(() => chamar('abrir', pedido), /Frame/);
  parar();
  assert.equal(encerradas, 2);
});

function simularTerminais() {
  const terminais = [];
  const eventos = [];
  const ipc = montar((_, d) => eventos.push(d), (cwd, caminho) => ({ cwd, caminho }), (bin, opcoes, args) => {
    const pty = {
      bin, args, cwd: opcoes.cwd, entradas: [], tamanhos: [], encerramentos: 0,
      onData(fn) { this.saida = fn; },
      onExit(fn) { this.termino = fn; },
      write(data) { this.entradas.push(data); },
      resize(cols, rows) { this.tamanhos.push([cols, rows]); },
      kill() { this.encerramentos++; this.termino({ exitCode: 1 }); }
    };
    terminais.push(pty);
    return pty;
  });
  return { ...ipc, terminais, eventos };
}

test('IPC mantém um terminal independente por projeto e não reutiliza IDs ativos ou encerrados', () => {
  const { chamar, parar, terminais, eventos } = simularTerminais();
  const outro = { ...pedido, projetoId: 'outro', sessaoId: randomUUID() };
  const novo = { ...pedido, sessaoId: randomUUID() };
  chamar('abrir', pedido);
  chamar('abrir', outro);
  assert.throws(() => chamar('abrir', { ...outro, sessaoId: pedido.sessaoId }), /já utilizado/);
  chamar('escrever', pedido.sessaoId, 'original');
  chamar('redimensionar', outro.sessaoId, 100, 35);
  chamar('abrir', novo);
  const [a, b, c] = terminais;
  assert.deepEqual(terminais.map(pty => pty.cwd), ['p', 'outro', 'p']);
  assert.deepEqual(terminais.map(pty => pty.encerramentos), [1, 0, 0]);
  assert.throws(() => chamar('abrir', { ...outro, sessaoId: pedido.sessaoId }), /já utilizado/);
  a.saida('ignorar');
  a.termino({ exitCode: 1 });
  chamar('fechar', pedido.sessaoId);
  chamar('escrever', pedido.sessaoId, 'ignorar');
  chamar('redimensionar', pedido.sessaoId, 80, 30);
  chamar('escrever', outro.sessaoId, 'segundo');
  b.saida('segundo');
  b.termino({ exitCode: 0 });
  chamar('escrever', outro.sessaoId, 'ignorar');
  chamar('escrever', novo.sessaoId, 'novo');
  c.saida('novo');
  assert.deepEqual(terminais.map(pty => pty.entradas), [['original'], ['segundo'], ['novo']]);
  assert.deepEqual(terminais.map(pty => pty.tamanhos), [[], [[100, 35]], []]);
  assert.deepEqual(eventos, [
    { sessaoId: outro.sessaoId, data: 'segundo' },
    { sessaoId: outro.sessaoId, exitCode: 0 },
    { sessaoId: novo.sessaoId, data: 'novo' }
  ]);
  parar();
  assert.deepEqual(terminais.map(pty => pty.encerramentos), [1, 0, 1]);
});

test('somente a janela de origem controla o terminal e descarregar encerra todos os projetos', () => {
  const { chamar, parar, evento, terminais, eventos } = simularTerminais();
  chamar('abrir', pedido);
  chamar('abrir', { ...pedido, projetoId: 'outro', sessaoId: randomUUID() });
  evento.senderFrame = evento.sender.mainFrame = { send() {} };
  chamar('escrever', pedido.sessaoId, 'outra janela');
  chamar('redimensionar', pedido.sessaoId, 80, 30);
  chamar('fechar', pedido.sessaoId);
  assert.throws(() => chamar('abrir', { ...pedido, sessaoId: randomUUID() }), /outra janela/);
  assert.deepEqual(terminais[0].entradas, []);
  assert.deepEqual(terminais[0].tamanhos, []);
  assert.equal(terminais[0].encerramentos, 0);
  parar();
  parar();
  for (const pty of terminais) {
    assert.equal(pty.encerramentos, 1);
    pty.saida('ignorar');
    pty.termino({ exitCode: 0 });
  }
  assert.deepEqual(eventos, []);
});

test('fechar uma sessão preserva a outra e ignora dados atrasados após reabrir', () => {
  const { chamar, parar, terminais, eventos } = simularTerminais();
  const outro = { ...pedido, projetoId: 'outro', sessaoId: randomUUID() };
  chamar('abrir', pedido);
  chamar('abrir', outro);
  chamar('fechar', pedido.sessaoId);
  chamar('fechar', pedido.sessaoId);
  chamar('abrir', { ...pedido, sessaoId: randomUUID() });
  chamar('escrever', outro.sessaoId, 'segue');
  terminais[0].saida('antiga');
  assert.deepEqual(eventos, []);
  assert.deepEqual(terminais.map(pty => pty.encerramentos), [1, 0, 0]);
  assert.deepEqual(terminais[1].entradas, ['segue']);
  parar();
  assert.deepEqual(terminais.map(pty => pty.encerramentos), [1, 1, 1]);
});

test('abrir aceita apenas os seletores de retomada do Codex e Claude e não interrompe por pedido inválido', () => {
  const { chamar, parar, terminais } = simularTerminais();
  const abrir = (cliId, retomar) => chamar('abrir', { ...pedido, sessaoId: randomUUID(), cliId, retomar });
  abrir('codex', true);
  assert.throws(() => abrir('gemini', true), /retomada/);
  assert.throws(() => abrir('codex', '--last'));
  assert.throws(() => abrir('claude', ['--resume', 'id']));
  assert.equal(terminais[0].encerramentos, 0);
  abrir('claude', true);
  abrir('gemini', false);
  chamar('abrir', pedido);
  assert.deepEqual(terminais.map(({ bin, args }) => [bin, args]), [
    ['codex', ['resume']], ['claude', ['--resume']], ['gemini', []], ['codex', []]
  ]);
  parar();
});

test('shims do Windows citam o caminho fixo e bloqueiam interpolação de comandos', () => {
  const comando = (caminho, cli, retomar) => comandoTerminal(caminho, cli, retomar, 'win32');
  const codex = 'C:\\Program Files\\npm\\codex.cmd';
  const claude = 'C:\\Tools\\claude.BAT';
  assert.equal(comando(codex, 'codex', false).args, '/d /s /c ""' + codex + '""');
  assert.equal(comando(codex, 'codex', true).args, '/d /s /c ""' + codex + '" resume"');
  assert.equal(comando(claude, 'claude', true).args, '/d /s /c ""' + claude + '" --resume"');
  assert.deepEqual(comando('codex.exe', 'codex', true), { bin: 'codex.exe', args: ['resume'] });
  for (const trecho of ['" & whoami & "', '%PATH%', '!PATH!', '\r', '\n', '\0']) {
    assert.throws(() => comando('C:\\' + trecho + '\\codex.cmd', 'codex', true), /inválido/);
  }
});

test('PTY real aceita teclado e redimensionamento e emite saída e código de término', {
  timeout: 15000
}, async t => {
  let texto = '';
  const win = process.platform === 'win32';
  const pronto = Promise.withResolvers();
  const { promise, resolve } = Promise.withResolvers();
  if (win) t.after(() => { if (!t.passed) t.diagnostic('ConPTY: ' + JSON.stringify(texto.slice(-600))); });
  const { chamar, parar } = montar((_, msg) => {
    if ('exitCode' in msg) resolve(msg.exitCode);
    else {
      texto += msg.data;
      // Responder à consulta de posição do cursor emitida pelo ConPTY.
      if (win && msg.data.includes('\x1b[6n')) chamar('escrever',pedido.sessaoId,'\x1b[1;1R');
      if (texto.includes('PTY-OK')) pronto.resolve();
    }
  }, () => win ? {
    caminho: process.env.ComSpec,
    cwd: process.cwd(), env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, TEMP:process.env.TEMP, TMP:process.env.TMP, USERPROFILE:process.env.USERPROFILE, ComSpec:process.env.ComSpec },
    args: ['/d','/q','/k','echo PTY-OK']
  } : { caminho: '/bin/sh', cwd: process.cwd(), env: { PATH: '/bin:/usr/bin', ENV: '' } });
  t.after(parar);
  chamar('abrir', pedido);
  if (win) await pronto.promise;
  chamar('redimensionar', pedido.sessaoId, 93, 36);
  chamar('escrever', pedido.sessaoId, win ? 'mode con & exit 7\r' : 'stty size; exit 7\r');
  assert.equal(await promise, 7);
  if (win) {
    // As legendas de mode con são localizadas pelo Windows.
    assert.match(texto, /:\s+36\b/);
    assert.match(texto, /:\s+93\b/);
  } else assert.match(texto, /36 93/);
});

test('mantém terminais paralelos por agente no mesmo projeto e injeta identidade interna do Ayllu', async t => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-agent-term-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const pasta = path.join(dir, 'proj');
  const dataDir = path.join(dir, 'dados');
  fs.mkdirSync(pasta);
  fs.mkdirSync(dataDir);

  const ctx = {
    PROJETOS: new Map([['p', {
      id: 'p', nome: 'Kimi App', WD: pasta, pastaValida: true,
      SALAS: { presidencia: { nome: 'Sala do Diretor Geral' }, ui: { nome: 'Produto, Prompt & UI' } },
      A: {
        p_lider: { id: 'p_lider', nome: 'Diretor Executivo', papel: 'lider', especializacao: 'Líder de orquestração', sala: 'presidencia', promptSistema: 'Coordene a arquitetura.', modelo: 'gemini-2.5-pro' },
        p_ui: { id: 'p_ui', nome: 'Eng. Frontend', papel: 'codador', sala: 'ui', promptSistema: 'Cuide da interface.' }
      }
    }]]),
    CONTAS: {
      a: { adapter: 'cli', cliId: 'agy', comando: 'agy', args: [] },
      b: { adapter: 'cli', cliId: 'claude', comando: 'claude', args: [] },
      c: { adapter: 'cli', cliId: 'codex', comando: 'codex', args: [] }
    },
    dataDir,
    executorCli: {
      montarEnvCli: () => ({ PATH: '/bin' }),
      procurarBinarioComAliases: () => ({ caminho: process.execPath })
    }
  };

  const planoAgy = resolverTerminal(ctx, 'p', 'agy', 'p_lider');
  assert.equal(planoAgy.env.AYLLU_AGENT_NAME, 'Diretor Executivo');
  assert.equal(planoAgy.env.AYLLU_AGENT_ROOM, 'Sala do Diretor Geral');
  assert.equal(planoAgy.args[0], '--add-dir');
  assert.ok(planoAgy.args.includes('--model') && planoAgy.args.includes('gemini-2.5-pro'));
  const geminiMd = fs.readFileSync(path.join(planoAgy.args[1], 'GEMINI.md'), 'utf8');
  assert.match(geminiMd, /Diretor Executivo/);
  assert.match(geminiMd, /Eng\. Frontend/);
  assert.match(geminiMd, /Coordene a arquitetura/);

  const planoClaude = resolverTerminal(ctx, 'p', 'claude', 'p_ui');
  assert.equal(planoClaude.env.AYLLU_AGENT_NAME, 'Eng. Frontend');
  assert.equal(planoClaude.args[0], '--append-system-prompt-file');

  const planoShell = resolverTerminal(ctx, 'p', 'shell', 'p_ui');
  assert.equal(planoShell.env.AYLLU_AGENT_NAME, 'Eng. Frontend');
  assert.ok(path.isAbsolute(planoShell.caminho));
  assert.throws(() => comandoTerminal(planoShell.caminho, 'shell', true), /retomada/);

  // Despacho seletivo da equipe resolve apenas o especialista pedido (nunca o líder nem outros agentes)
  const { resolverAgenteAlvo, criarDespachoEquipe } = await import('../build-ts/src/services/team-dispatch.js');
  const prj = ctx.PROJETOS.get('p');
  assert.equal(resolverAgenteAlvo(prj, 'frontend', 'p_lider')?.id, 'p_ui');
  assert.equal(resolverAgenteAlvo(prj, 'p_lider', 'p_lider'), null);
  assert.equal(resolverAgenteAlvo(prj, 'designer-inexistente', 'p_lider'), null);

  const delegados = [];
  const despacho = criarDespachoEquipe({
    PROJETOS: ctx.PROJETOS,
    CONTAS: ctx.CONTAS,
    dataDir,
    delegarParaAgente: async (_rt, agAlvo, tarefa, remetente) => {
      delegados.push({ id: agAlvo.id, tarefa, remetente });
      return { texto: 'Header atualizado', motor: 'Claude Code' };
    }
  });
  t.after(() => despacho.encerrar());
  await new Promise(r => setTimeout(r, 30));
  const info = despacho.obterInfo();
  assert.ok(info?.url && info.binDir);
  const planoComDespacho = resolverTerminal({ ...ctx, despacho: info }, 'p', 'agy', 'p_lider');
  assert.equal(planoComDespacho.env.EQUIPE_AYLLU_URL, info.url);
  assert.ok(planoComDespacho.env.PATH.startsWith(info.binDir));
  const liderMd = fs.readFileSync(planoComDespacho.env.AYLLU_AGENT_CONTEXT_FILE, 'utf8');
  assert.match(liderMd, /ayllu-equipe delegar/);

  // Dois agentes no mesmo projeto mantêm PTYs simultâneos independentes
  const { chamar, parar, terminais } = simularTerminais();
  const sLider = { ...pedido, sessaoId: randomUUID(), agenteId: 'p_lider' };
  const sUi = { ...pedido, sessaoId: randomUUID(), agenteId: 'p_ui' };
  chamar('abrir', sLider);
  chamar('abrir', sUi);
  assert.equal(terminais.length, 2);
  assert.deepEqual(terminais.map(x => x.encerramentos), [0, 0]);
  chamar('escrever', sLider.sessaoId, 'msg-lider');
  chamar('escrever', sUi.sessaoId, 'msg-ui');
  assert.deepEqual(terminais[0].entradas, ['msg-lider']);
  assert.deepEqual(terminais[1].entradas, ['msg-ui']);
  parar();
});
