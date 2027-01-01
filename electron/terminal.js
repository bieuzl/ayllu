import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path, { win32 } from 'node:path';
import { z } from 'zod';

const require = createRequire(import.meta.url);
const dimensoes = z.object({ cols: z.int().min(2).max(1000), rows: z.int().min(1).max(500) });
// O xterm confirma o processamento em blocos. A histerese evita suspender e
// retomar o produtor a cada pacote durante compilações com muita saída.
const CONFIRMAR = 32 * 1024;
const PAUSAR = 256 * 1024;
const RETOMAR = 64 * 1024;
const MAX_IMAGEM_BYTES = 15 * 1024 * 1024;
const MAX_THUMB_DATAURL = 64 * 1024;
const entrada = z.string().max(1024 * 1024);
const idSessaoSchema = z.uuid();
const anexoImagemSchema = z.object({
  bytes: z.union([z.instanceof(Uint8Array), z.instanceof(ArrayBuffer)]),
  nome: z.string().max(256).optional()
}).strict();
const pedido = dimensoes.extend({
  projetoId: z.string().min(1).max(256),
  cliId: z.string().min(1).max(64),
  sessaoId: z.uuid(),
  retomar: z.boolean().optional(),
  continuar: z.boolean().optional(),
  agenteId: z.string().min(1).max(256).optional()
}).strict();

function normalizarBuffer(dados) {
  if (Buffer.isBuffer(dados)) return dados;
  if (dados instanceof ArrayBuffer) return Buffer.from(dados);
  if (ArrayBuffer.isView(dados)) return Buffer.from(dados.buffer, dados.byteOffset, dados.byteLength);
  return null;
}

export function formatarCaminhoTerminal(caminho, plataforma = process.platform) {
  const txt = String(caminho ?? '');
  if (!txt || /[\r\n\0]/.test(txt)) throw new Error('Caminho de arquivo inválido para o terminal.');
  if (plataforma === 'win32') return `"${txt.replace(/"/g, '\\"')}" `;
  return `'${txt.replace(/'/g, "'\\''")}' `;
}

export function validarImagemBuffer(buf) {
  const dados = normalizarBuffer(buf);
  if (!dados || dados.byteLength === 0) throw new Error('Imagem vazia ou inválida.');
  if (dados.byteLength > MAX_IMAGEM_BYTES) throw new Error('Imagem excede o limite de 15 MiB.');
  if (dados.byteLength >= 4 && dados[0] === 0x89 && dados[1] === 0x50 && dados[2] === 0x4e && dados[3] === 0x47) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (dados.byteLength >= 3 && dados[0] === 0xff && dados[1] === 0xd8 && dados[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (dados.byteLength >= 4 && dados[0] === 0x47 && dados[1] === 0x49 && dados[2] === 0x46 && dados[3] === 0x38) {
    return { ext: 'gif', mime: 'image/gif' };
  }
  if (
    dados.byteLength >= 12
    && dados.subarray(0, 4).toString('ascii') === 'RIFF'
    && dados.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  throw new Error('Formato de imagem não suportado. Use PNG, JPEG, WEBP ou GIF.');
}

async function carregarElectron() {
  try {
    const mod = await import('electron');
    if (mod && (mod.clipboard || mod.dialog)) return mod;
  } catch {}
  return null;
}

function gerarMiniaturaDataUrl(nativeImg) {
  if (!nativeImg || typeof nativeImg.isEmpty !== 'function' || nativeImg.isEmpty()) return undefined;
  try {
    const { width, height } = nativeImg.getSize();
    const reduzida = width > 96 || height > 96
      ? nativeImg.resize(width >= height ? { width: 96 } : { height: 96 })
      : nativeImg;
    const dataUrl = reduzida.toDataURL();
    return dataUrl.length <= MAX_THUMB_DATAURL ? dataUrl : undefined;
  } catch {
    return undefined;
  }
}

function sanitizarNomeImagem(nomeOriginal, padrao) {
  if (typeof nomeOriginal !== 'string') return padrao;
  const limpo = path.basename(nomeOriginal.replace(/[\r\n\0]/g, '').trim()).slice(0, 120);
  return limpo || padrao;
}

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
  const dirsImagens = new Set();
  const chaveSlot = (projetoId, agenteId) => agenteId ? `${projetoId}\0${agenteId}` : projetoId;

  function garantirDirImagens(sessao) {
    if (sessao.dirImagens) return sessao.dirImagens;
    const dir = path.join(os.tmpdir(), 'ayllu-term-img-' + sessao.sessaoId);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    sessao.dirImagens = dir;
    dirsImagens.add(dir);
    return dir;
  }

  function limparDirImagens(sessao) {
    if (!sessao.dirImagens) return;
    const dir = sessao.dirImagens;
    sessao.dirImagens = null;
    dirsImagens.delete(dir);
    try { fs.rmSync(dir, { recursive: true, force: true }); }
    catch {}
  }

  function salvarImagemSessao(sessao, dadosBrutos, nomeOriginal) {
    const buf = normalizarBuffer(dadosBrutos);
    const { ext, mime } = validarImagemBuffer(buf);
    const dir = garantirDirImagens(sessao);
    sessao.contadorImagens += 1;
    const nomeArquivo = `img-${sessao.contadorImagens}.${ext}`;
    const caminho = path.join(dir, nomeArquivo);
    fs.writeFileSync(caminho, buf, { mode: 0o600 });
    sessao.pty.write(formatarCaminhoTerminal(caminho));
    return {
      ok: true,
      caminho,
      nome: sanitizarNomeImagem(nomeOriginal, nomeArquivo),
      mime,
      tamanho: buf.byteLength
    };
  }

  function desligar(sessao) {
    if (porSlot.get(sessao.slot) === sessao) porSlot.delete(sessao.slot);
    limparDirImagens(sessao);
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
      return executar(event.senderFrame, ...args);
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
      enviados: 0, confirmados: 0, marco: 0, pausada: false,
      dirImagens: null, contadorImagens: 0
    };
    porSlot.set(slot, sessao);
    porId.set(sessaoId, sessao);
    resolvido.aoIniciar?.();
    pty.onData(data => {
      if (porId.get(sessaoId) !== sessao) return;
      if (frame.isDestroyed?.()) {
        encerrar(sessao);
        return;
      }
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
      if (frame.isDestroyed?.()) {
        desligar(sessao);
        return;
      }
      desligar(sessao);
      frame.send('terminal:evento', { sessaoId, exitCode });
    });
  });

  function registrarNaSessao(acao, executar) {
    registrar(acao, (frame, id, ...args) => {
      const sessao = porId.get(id);
      if (sessao && sessao.frame === frame) return executar(sessao, ...args);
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

  registrar('anexar-imagem', (frame, idBruto, payloadBruto) => {
    const id = idSessaoSchema.parse(idBruto);
    const { bytes, nome } = anexoImagemSchema.parse(payloadBruto);
    const sessao = porId.get(id);
    if (!sessao || sessao.frame !== frame) return { ok: false, erro: 'Sessão de terminal indisponível.' };
    return salvarImagemSessao(sessao, bytes, nome);
  });

  registrar('colar-imagem', async (frame, idBruto) => {
    const id = idSessaoSchema.parse(idBruto);
    const sessao = porId.get(id);
    if (!sessao || sessao.frame !== frame) return { ok: false, vazia: true };
    const electron = await carregarElectron();
    if (!electron?.clipboard || typeof electron.clipboard.readImage !== 'function') {
      return { ok: false, vazia: true };
    }
    const img = electron.clipboard.readImage();
    if (!img || img.isEmpty()) return { ok: false, vazia: true };
    const png = img.toPNG();
    if (!png || png.byteLength === 0) return { ok: false, vazia: true };
    if (porId.get(id) !== sessao || sessao.frame !== frame) return { ok: false, vazia: true };
    const salvo = salvarImagemSessao(sessao, png, 'clipboard.png');
    const dataUrl = gerarMiniaturaDataUrl(img);
    return dataUrl ? { ...salvo, dataUrl } : salvo;
  });

  registrar('escolher-imagem', async (frame, idBruto) => {
    const id = idSessaoSchema.parse(idBruto);
    const sessao = porId.get(id);
    if (!sessao || sessao.frame !== frame) return { ok: false, cancelado: true };
    const electron = await carregarElectron();
    if (!electron?.dialog || typeof electron.dialog.showOpenDialog !== 'function') {
      return { ok: false, cancelado: true };
    }
    const win = electron.BrowserWindow?.getFocusedWindow?.() || undefined;
    const opcoes = {
      title: 'Anexar imagem ao terminal',
      filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }],
      properties: ['openFile', 'multiSelections']
    };
    const escolha = win
      ? await electron.dialog.showOpenDialog(win, opcoes)
      : await electron.dialog.showOpenDialog(opcoes);
    if (escolha.canceled || !escolha.filePaths?.length) return { ok: false, cancelado: true };
    if (porId.get(id) !== sessao || sessao.frame !== frame) return { ok: false, cancelado: true };
    const imagens = [];
    let ultimoErro = null;
    for (const filePath of escolha.filePaths.slice(0, 20)) {
      if (porId.get(id) !== sessao) break;
      try {
        const stat = fs.statSync(filePath);
        if (!stat.isFile()) continue;
        if (stat.size > MAX_IMAGEM_BYTES) throw new Error('Imagem excede o limite de 15 MiB.');
        const buf = fs.readFileSync(filePath);
        const salvo = salvarImagemSessao(sessao, buf, path.basename(filePath));
        const thumb = electron.nativeImage?.createFromBuffer
          ? gerarMiniaturaDataUrl(electron.nativeImage.createFromBuffer(buf))
          : undefined;
        imagens.push(thumb ? { ...salvo, dataUrl: thumb } : salvo);
      } catch (erro) {
        ultimoErro = erro;
      }
    }
    if (!imagens.length && ultimoErro) throw ultimoErro;
    if (!imagens.length) return { ok: false, cancelado: true };
    return { ok: true, imagens };
  });

  return function encerrarTodas() {
    for (const sessao of [...porSlot.values()]) {
      try { encerrar(sessao); }
      catch (erro) { console.warn('Falha ao encerrar terminal.', erro.code); }
    }
    for (const dir of [...dirsImagens]) {
      dirsImagens.delete(dir);
      try { fs.rmSync(dir, { recursive: true, force: true }); }
      catch {}
    }
    porId.clear();
  };
}
