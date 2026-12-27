import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { criarFerramentasCli } from '../build-ts/src/services/cli-tools.js';

function simular({ bun = true, instalado = false, instalarGrok = null } = {}) {
  const eventos = [], processos = [], parados = [];
  const publicar = evento => eventos.push(evento);
  const cli = criarFerramentasCli({
    instalarGrok,
    config: { perfis: () => ({}), agCfg: () => ({}) },
    executorCli: {
      procurarBinarioNoSistema: cmd => cmd === 'bun' && bun ? '/bin/bun' : '',
      procurarBinarioComAliases: cmd => ({ caminho: instalado && cmd === 'grok' ? '/bin/grok' : '' }),
      extrairVersaoBinario: async () => '1',
      montarEnvCli: () => ({}),
      spawnSeguro(bin, args, opts) {
        const proc = Object.assign(new EventEmitter(), { bin, args, opts, stdout: new EventEmitter(), stderr: new EventEmitter() });
        processos.push(proc);
        return proc;
      },
      pararProcesso: proc => parados.push(proc)
    }
  });
  return {
    eventos, processos, parados,
    iniciar: () => cli.instalarAgenteCli('grok', publicar, () => {}),
    cancelar: () => cli.cancelarInstalacaoCli('grok', publicar)
  };
}

test('Grok sem Bun informa pré-requisito sem abrir processo', () => {
  const s = simular({ bun: false });
  s.iniciar();
  assert.equal(s.processos.length, 0);
  assert.equal(s.eventos.at(-1).estado, 'erro');
  assert.match(s.eventos.at(-1).detalhe, /Bun/);
});

test('instalação sem resposta expira e eventos antigos não afetam nova tentativa', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const s = simular();
  s.iniciar();
  s.iniciar();
  assert.equal(s.processos.length, 1);
  t.mock.timers.tick(180_000);
  assert.equal(s.eventos.at(-1).estado, 'erro');
  assert.equal(s.parados.length, 1);
  s.iniciar();
  s.processos[0].emit('close', 1);
  assert.equal(s.eventos.at(-1).estado, 'instalando');
  s.cancelar();
  s.processos[1].emit('close', 0);
  assert.equal(s.eventos.at(-1).estado, 'cancelado');
});

test('Grok só confirma sucesso após localizar o executável', async () => {
  for (const instalado of [false, true]) {
    const s = simular({ instalado });
    s.iniciar();
    const [proc] = s.processos;
    assert.equal(proc.bin, '/bin/bun');
    assert.deepEqual(proc.args, ['add', '-g', 'grok-dev']);
    assert.equal(proc.opts.entrada, '');
    proc.emit('close', 0);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(s.eventos.at(-1).estado, instalado ? 'concluido' : 'erro');
  }
});

test('erro de instalação preserva diagnóstico mesmo com rodapé do gerenciador', () => {
  const s = simular();
  s.iniciar();
  s.processos[0].stderr.emit('data', 'error: EACCES\nVeja o log');
  s.processos[0].emit('close', 1);
  assert.match(s.eventos.at(-1).detalhe, /EACCES/);
});

test('Mac sem Bun usa download direto e cancela sem emitir erro atrasado', async () => {
  let sinal;
  const s = simular({ bun: false, instalarGrok: signal => new Promise((_, reject) => {
    sinal = signal;
    signal.addEventListener('abort', () => reject(signal.reason));
  }) });
  s.iniciar();
  assert.equal(s.processos.length, 0);
  assert.match(s.eventos.at(-1).detalhe, /GitHub/);
  s.cancelar();
  assert.ok(sinal.aborted);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(s.eventos.at(-1).estado, 'cancelado');
});

test('download com progresso continua e uma transferência parada libera nova tentativa', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let informar;
  const s = simular({ bun: false, instalarGrok: (_, progresso) => {
    informar = progresso;
    return new Promise(() => {});
  } });
  s.iniciar();
  t.mock.timers.tick(40_000);
  informar(5_000_000);
  assert.match(s.eventos.at(-1).detalhe, /5.0 MB/);
  t.mock.timers.tick(10_000);
  assert.equal(s.eventos.at(-1).estado, 'instalando');
  t.mock.timers.tick(36_000);
  assert.match(s.eventos.at(-1).detalhe, /45 segundos/);
  s.iniciar();
  assert.equal(s.eventos.at(-1).estado, 'instalando');
  s.cancelar();
});
