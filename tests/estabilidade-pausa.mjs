// Teste opt-in. Interrompe apenas o processo descartável do próprio ensaio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { analisar, relatorio } from '../scripts/relatorio-estabilidade.mjs';

test('uma pausa de 92 segundos interrompe o ensaio antes de disparar a próxima rodada', {
  skip: process.platform === 'win32', timeout: 150000
}, async t => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-pausa-'));
  const proc = spawn(process.execPath, ['scripts/estabilidade-local.mjs','--8h']);
  let texto = '', erros = '', retomada;
  t.after(() => {
    clearTimeout(retomada);
    if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL');
    fs.rmSync(pasta, { recursive: true, force: true });
  });
  proc.stdout.on('data', dados => {
    texto += dados;
    if (!retomada && texto.includes('\n')) {
      proc.kill('SIGSTOP');
      retomada = setTimeout(() => proc.kill('SIGCONT'), 92000);
    }
  });
  proc.stderr.on('data', dados => { erros += dados; });
  const [codigo] = await once(proc, 'close', {signal:t.signal});
  assert.equal(codigo,1);
  assert.match(erros,/Intervalo excessivo antes da rodada 2/);
  fs.writeFileSync(path.join(pasta,'estado-8h.txt'),'Término do ensaio · código '+codigo+'\n');
  fs.writeFileSync(path.join(pasta,'git-sqlite-8h.jsonl'),texto);
  const r = analisar(pasta);
  assert.equal(r.aprovado,false);
  assert.equal(r.ultimo.total,100);
  assert.equal(r.interrupcao.rodada,2);
  assert.ok(r.maior>=90000);
  assert.match(relatorio([r]),/Interrompido antes da rodada 2/);
  t.diagnostic('Intervalo detectado em ms: '+r.maior);
});
