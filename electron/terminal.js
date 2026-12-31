import { createRequire } from 'node:module';
import { win32 } from 'node:path';
import { z } from 'zod';

const require = createRequire(import.meta.url);
const dimensoes = z.object({ cols: z.int().min(2).max(1000), rows: z.int().min(1).max(500) });
// O xterm confirma o processamento em blocos. A histerese evita suspender e
// retomar o produtor a cada pacote durante compilações com muita saída.
const CONFIRMAR = 32 * 1024;
const PAUSAR = 256 * 1024;
const RETOMAR = 64 * 1024;
const entrada = z.string().max(1024 * 1024);
const pedido = dimensoes.extend({
  projetoId: z.string().min(1).max(256),
  cliId: z.string().min(1).max(64),
  sessaoId: z.uuid(),
  retomar: z.boolean().optional(),
  continuar: z.boolean().optional(),
  agenteId: z.string().min(1).max(256).optional()
}).strict();

function citarArgWinCmd(arg) {
  const txt = String(arg ?? '');
  if (/[\r\n\0"%!]/.test(txt)) throw new Error('Argumento de CLI inválido no Windows.');
  if (!txt) return '""';
  return /\s/.test(txt) ? `"${txt}"` : txt;
}

export function comandoTerminal(caminho, cliId, retomar, plataforma = process.platform, extraArgs = [], continuar = false) {
  const args = Array.isArray(extraArgs) ? [...extraArgs] : [];
  if (retomar) {
    if (cliId === 'codex') args.push('resume');
    else if (cliId === 'claude') args.push('--resume');
    else throw new Error('Este provedor não oferece retomada de sessão.');
  } else if (continuar) {
    if (cliId === 'agy' || cliId === 'claude' || cliId === 'kimi') args.push('-c');
    else if (cliId === 'codex') args.push('resume', '--last');
  }
  // Shims npm exigem cmd /c. Só entram o caminho do catálogo e os argumentos controlados pelo servidor.
  if (plataforma === 'win32' && /\.(cmd|bat)$/i.test(caminho)) {
    if (/["%!\0\r\n]/.test(caminho)) throw new Error('Caminho de CLI inválido.');
    const bin = process.env.ComSpec || win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
    if (!win32.isAbsolute(bin)) throw new Error('Caminho do interpretador do Windows inválido.');
    const sufixo = args.length ? ' ' + args.map(citarArgWinCmd).join(' ') : '';
    return { bin, args: `/d /s /c ""${caminho}"${sufixo}"` };
  }
  return { bin: caminho, args };
}

function iniciarPty(bin, opcoes, args) {
  const pty = require('node-pty').spawn(bin, args, opcoes);
  if (process.platform === 'win32') {
    // node-pty 1.1 deixa o worker ConOUT vivo na saída espontânea do cmd.
    // Libere só os recursos desta instância, sem tentar matar um PID já liberado.
    pty.onExit(() => {
      pty._agent?.inSocket?.destroy?.();
      pty._agent?._conoutSocketWorker?.dispose?.();
    });
  }
  return pty;
}

export function registrarTerminal(ipcMain, validarEvento, resolver, iniciar = iniciarPty) {
  const porSlot = new Map();
  const porId = new Map();
  const chaveSlot = (projetoId, agenteId) => agenteId ? `${projetoId}\0${agenteId}` : projetoId;

  function desligar(sessao) {
    if (porSlot.get(sessao.slot) === sessao) porSlot.delete(sessao.slot);
    sessao.aoEncerrar?.();
    // Reservar o UUID até o descarregamento da janela evita redirecionar IPC atrasado.
    porId.set(sessao.sessaoId, null);
  }

  function encerrar(sessao) {
    desligar(sessao);
    try { sessao.pty.kill(); }
    catch (erro) { if (erro.code !== 'ESRCH') throw erro; }
  }

  function registrar(acao, executar) {
    ipcMain.handle('terminal:' + acao, (event, ...args) => {
      validarEvento(event);
      if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) throw new Error('Frame IPC inválido.');
      executar(event.senderFrame, ...args);
    });
  }

  registrar('abrir', (frame, dados) => {
    const { projetoId, cliId, sessaoId, cols, rows, retomar, continuar, agenteId } = pedido.parse(dados);
    if (porId.has(sessaoId)) throw new Error('Identificador de sessão já utilizado.');
    const slot = chaveSlot(projetoId, agenteId);
    const anterior = porSlot.get(slot);
    if (anterior && anterior.frame !== frame) throw new Error('Sessão de outra janela.');
    const resolvido = resolver(projetoId, cliId, agenteId, sessaoId, Boolean(retomar || continuar));
    const { caminho, cwd, env, args: extraArgs = [] } = resolvido;
    const { bin, args } = comandoTerminal(caminho, cliId, retomar, process.platform, extraArgs, Boolean(continuar));
    if (anterior) encerrar(anterior);
    const pty = iniciar(bin, { name: 'xterm-256color', cwd, env, cols, rows }, args);
    const sessao = {
      frame, sessaoId, projetoId, agenteId, slot, pty, aoEncerrar: resolvido.aoEncerrar,
      enviados: 0, confirmados: 0, marco: 0, pausada: false
    };
    porSlot.set(slot, sessao);
    porId.set(sessaoId, sessao);
    resolvido.aoIniciar?.();
    pty.onData(data => {
      if (porId.get(sessaoId) !== sessao) return;
      sessao.enviados += Buffer.byteLength(data);
      const pendente = sessao.enviados - sessao.confirmados;
      const evento = { sessaoId, data };
      if (sessao.enviados - sessao.marco >= CONFIRMAR || pendente >= PAUSAR) {
        sessao.marco = sessao.enviados;
        evento.confirmarAte = sessao.marco;
      }
      if (!sessao.pausada && pendente >= PAUSAR) {
        sessao.pausada = true;
        pty.pause();
      }
      frame.send('terminal:evento', evento);
    });
    pty.onExit(({ exitCode }) => {
      if (porId.get(sessaoId) !== sessao) return;
      // No Linux o último close do PTY sinaliza EIO mesmo se o ReadStream
      // pausado ainda tiver bytes decodificados. Após destroy(), read() pode
      // retornar esse fim sem emitir data. Não duplique se data foi síncrono.
      if (process.platform === 'linux' && pty._socket?.readableLength) {
        const antes = sessao.enviados;
        const fim = pty._socket.read();
        if (fim && antes === sessao.enviados) {
          frame.send('terminal:evento', { sessaoId, data: fim.toString() });
        }
      }
      desligar(sessao);
      frame.send('terminal:evento', { sessaoId, exitCode });
    });
  });

  function registrarNaSessao(acao, executar) {
    registrar(acao, (frame, id, ...args) => {
      const sessao = porId.get(id);
      if (sessao && sessao.frame === frame) executar(sessao, ...args);
    });
  }
  registrarNaSessao('confirmar', (s, ate) => {
    if (!Number.isSafeInteger(ate) || ate <= s.confirmados || ate > s.marco) return;
    s.confirmados = ate;
    if (s.pausada && s.enviados - ate <= RETOMAR) {
      s.pausada = false;
      s.pty.resume();
    }
  });
  registrarNaSessao('escrever', ({ pty }, data) => {
    pty.write(entrada.parse(data));
  });
  registrarNaSessao('redimensionar', ({ pty }, cols, rows) => {
    dimensoes.parse({ cols, rows });
    pty.resize(cols, rows);
  });
  registrarNaSessao('fechar', encerrar);
  return function encerrarTodas() {
    for (const sessao of [...porSlot.values()]) {
      try { encerrar(sessao); }
      catch (erro) { console.warn('Falha ao encerrar terminal.', erro.code); }
    }
    porId.clear();
  };
}
