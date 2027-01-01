import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  formatarCaminhoTerminal,
  registrarTerminal,
  validarImagemBuffer
} from '../electron/terminal.js';

const PNG_BYTES = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const JPEG_BYTES = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const GIF_BYTES = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;');
const WEBP_BYTES = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x1a, 0x00, 0x00, 0x00]), Buffer.from('WEBP'), Buffer.from('VP8 ')]);

function criarHarnessTerminal() {
  const handlers = {};
  const eventos = [];
  const terminais = [];
  let destruida = false;
  const frame = {
    isDestroyed: () => destruida,
    send: (_canal, payload) => eventos.push(payload)
  };
  const evento = { senderFrame: frame, sender: { mainFrame: frame } };
  const encerrarTodas = registrarTerminal(
    { handle: (canal, fn) => { handlers[canal] = fn; } },
    () => {},
    (cwd, caminho) => ({ cwd, caminho }),
    (bin, opcoes, args) => {
      const pty = {
        bin,
        args,
        cwd: opcoes.cwd,
        entradas: [],
        encerramentos: 0,
        onData(fn) { this.saida = fn; },
        onExit(fn) { this.termino = fn; },
        write(data) { this.entradas.push(data); },
        resize() {},
        kill() { this.encerramentos++; }
      };
      terminais.push(pty);
      return pty;
    }
  );
  const chamar = (acao, ...args) => handlers['terminal:' + acao](evento, ...args);
  return {
    chamar,
    evento,
    eventos,
    terminais,
    encerrarTodas,
    destruirFrame: () => { destruida = true; }
  };
}

test('validarImagemBuffer aceita PNG, JPEG, GIF e WEBP (Buffer, Uint8Array e ArrayBuffer)', () => {
  assert.deepEqual(validarImagemBuffer(PNG_BYTES), { ext: 'png', mime: 'image/png' });
  assert.deepEqual(validarImagemBuffer(PNG_BYTES.buffer.slice(0)), { ext: 'png', mime: 'image/png' });
  assert.deepEqual(validarImagemBuffer(JPEG_BYTES), { ext: 'jpg', mime: 'image/jpeg' });
  assert.deepEqual(validarImagemBuffer(GIF_BYTES), { ext: 'gif', mime: 'image/gif' });
  assert.deepEqual(validarImagemBuffer(WEBP_BYTES), { ext: 'webp', mime: 'image/webp' });
});

test('validarImagemBuffer rejeita vazio, formatos inválidos, executáveis e arquivos acima de 15 MiB', () => {
  assert.throws(() => validarImagemBuffer(new Uint8Array(0)), /vazia/i);
  assert.throws(() => validarImagemBuffer(Buffer.from('texto comum')), /não suportado/i);
  // ELF, MZ (PE/EXE), Mach-O e script shell
  assert.throws(() => validarImagemBuffer(Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01])), /não suportado/i);
  assert.throws(() => validarImagemBuffer(Buffer.from('MZ\x90\x00\x03\x00\x00\x00')), /não suportado/i);
  assert.throws(() => validarImagemBuffer(Buffer.from('#!/bin/sh\necho pwn\n')), /não suportado/i);
  // RIFF que não é WEBP (WAVE)
  assert.throws(() => validarImagemBuffer(Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ')), /não suportado/i);
  // Acima de 15 MiB mesmo com header PNG válido
  const gigante = Buffer.alloc(15 * 1024 * 1024 + 1);
  PNG_BYTES.forEach((b, i) => { gigante[i] = b; });
  assert.throws(() => validarImagemBuffer(gigante), /15 MiB/);
});

test('formatarCaminhoTerminal protege espaços e aspas em POSIX e Windows', () => {
  assert.equal(
    formatarCaminhoTerminal('/tmp/ayllu dir/img-1.png', 'darwin'),
    "'/tmp/ayllu dir/img-1.png' "
  );
  assert.equal(
    formatarCaminhoTerminal("/tmp/user's folder/a'b.png", 'linux'),
    "'/tmp/user'\\''s folder/a'\\''b.png' "
  );
  assert.equal(
    formatarCaminhoTerminal('C:\\Users\\Ana Maria\\Temp\\img-1.png', 'win32'),
    '"C:\\Users\\Ana Maria\\Temp\\img-1.png" '
  );
  assert.equal(
    formatarCaminhoTerminal('C:\\Temp\\com"aspas.png', 'win32'),
    '"C:\\Temp\\com\\"aspas.png" '
  );
  for (const ruim of ['', '/tmp/a\nb.png', '/tmp/a\rb.png', '/tmp/a\0b.png']) {
    assert.throws(() => formatarCaminhoTerminal(ruim, 'darwin'), /inválido/i);
  }
});

test('terminal:anexar-imagem grava em diretório isolado, escreve caminho no PTY e limpa no terminal:fechar', t => {
  const { chamar, evento, terminais, encerrarTodas } = criarHarnessTerminal();
  t.after(encerrarTodas);

  const sessaoId = randomUUID();
  chamar('abrir', { sessaoId, cols: 80, rows: 24, projetoId: 'proj-1', cliId: 'codex' });

  const res1 = chamar('anexar-imagem', sessaoId, { bytes: PNG_BYTES, nome: 'print tela.png' });
  assert.equal(res1.ok, true);
  assert.equal(res1.mime, 'image/png');
  assert.equal(res1.nome, 'print tela.png');
  assert.equal(res1.tamanho, PNG_BYTES.byteLength);

  const dirEsperado = path.join(os.tmpdir(), 'ayllu-term-img-' + sessaoId);
  assert.equal(path.dirname(res1.caminho), dirEsperado);
  assert.equal(path.basename(res1.caminho), 'img-1.png');
  assert.equal(fs.existsSync(res1.caminho), true);
  assert.deepEqual(fs.readFileSync(res1.caminho), Buffer.from(PNG_BYTES));

  const res2 = chamar('anexar-imagem', sessaoId, { bytes: JPEG_BYTES.buffer.slice(0) });
  assert.equal(res2.ok, true);
  assert.equal(path.basename(res2.caminho), 'img-2.jpg');
  assert.equal(res2.mime, 'image/jpeg');

  assert.deepEqual(terminais[0].entradas, [
    formatarCaminhoTerminal(res1.caminho),
    formatarCaminhoTerminal(res2.caminho)
  ]);

  // Payload inválido ou formato rejeitado não cria arquivo nem escreve no PTY
  assert.throws(() => chamar('anexar-imagem', 'nao-e-uuid', { bytes: PNG_BYTES }));
  assert.throws(() => chamar('anexar-imagem', sessaoId, { bytes: Buffer.from('not-an-image') }), /não suportado/i);
  assert.equal(terminais[0].entradas.length, 2);

  // Outra janela não consegue anexar à sessão
  const outroFrame = { isDestroyed: () => false, send() {} };
  const frameOriginal = evento.senderFrame;
  evento.senderFrame = evento.sender.mainFrame = outroFrame;
  const negado = chamar('anexar-imagem', sessaoId, { bytes: PNG_BYTES, nome: 'intruso.png' });
  assert.equal(negado.ok, false);
  assert.equal(terminais[0].entradas.length, 2);
  evento.senderFrame = evento.sender.mainFrame = frameOriginal;

  // Ao fechar a sessão, o diretório temporário isolado é removido
  chamar('fechar', sessaoId);
  assert.equal(fs.existsSync(dirEsperado), false);
});

test('encerrarTodas remove diretórios temporários de imagem de todas as sessões abertas', () => {
  const { chamar, encerrarTodas } = criarHarnessTerminal();
  const s1 = randomUUID();
  const s2 = randomUUID();
  chamar('abrir', { sessaoId: s1, cols: 80, rows: 24, projetoId: 'p1', cliId: 'claude' });
  chamar('abrir', { sessaoId: s2, cols: 80, rows: 24, projetoId: 'p2', cliId: 'gemini' });

  const r1 = chamar('anexar-imagem', s1, { bytes: PNG_BYTES });
  const r2 = chamar('anexar-imagem', s2, { bytes: WEBP_BYTES });
  const d1 = path.dirname(r1.caminho);
  const d2 = path.dirname(r2.caminho);
  assert.equal(fs.existsSync(d1), true);
  assert.equal(fs.existsSync(d2), true);

  encerrarTodas();
  assert.equal(fs.existsSync(d1), false);
  assert.equal(fs.existsSync(d2), false);
});

test('pty.onData e pty.onExit não enviam para frame destruído e limpam a sessão', () => {
  const h1 = criarHarnessTerminal();
  const s1 = randomUUID();
  h1.chamar('abrir', { sessaoId: s1, cols: 80, rows: 24, projetoId: 'p1', cliId: 'codex' });
  const r1 = h1.chamar('anexar-imagem', s1, { bytes: PNG_BYTES });
  const d1 = path.dirname(r1.caminho);
  assert.equal(fs.existsSync(d1), true);

  h1.destruirFrame();
  h1.terminais[0].saida('dados tardios');
  assert.deepEqual(h1.eventos, []);
  assert.equal(h1.terminais[0].encerramentos, 1);
  assert.equal(fs.existsSync(d1), false);
  h1.encerrarTodas();

  const h2 = criarHarnessTerminal();
  const s2 = randomUUID();
  h2.chamar('abrir', { sessaoId: s2, cols: 80, rows: 24, projetoId: 'p2', cliId: 'codex' });
  const r2 = h2.chamar('anexar-imagem', s2, { bytes: GIF_BYTES });
  const d2 = path.dirname(r2.caminho);
  assert.equal(fs.existsSync(d2), true);

  h2.destruirFrame();
  h2.terminais[0].termino({ exitCode: 0 });
  assert.deepEqual(h2.eventos, []);
  assert.equal(fs.existsSync(d2), false);
  h2.encerrarTodas();
});
