// Execute após npm run build:ts. Só lê e grava em uma raiz temporária própria.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { contextoDaTarefa } from '../build-ts/src/services/project-context.js';

const WD = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-escala-')));
try {
  let n = 1;
  fs.writeFileSync(path.join(WD, 'zCheckoutForm.tsx'), 'export const checkout = true');
  for (const quantidade of [10000, 50000, 100000]) {
    while (n < quantidade) {
      const pasta = path.join(WD, 'modulo' + Math.floor(n / 500));
      if (n === 1 || n % 500 === 0) fs.mkdirSync(pasta);
      fs.writeFileSync(path.join(pasta, 'exemplo' + n++ + '.js'), 'export default 1');
    }
    let pulsos = 0;
    const pulso = setInterval(() => pulsos++, 10);
    const inicio = performance.now();
    try {
      const texto = await contextoDaTarefa({ WD, pastaFisica: WD }, {}, {}, 'Corrigir pagamento', AbortSignal.timeout(16000));
      const ms = Math.round(performance.now() - inicio);
      assert.match(texto, /export const checkout = true/);
      assert.doesNotMatch(texto, /exemplo/);
      console.log({ quantidade, ms, pulsos, bytes: Buffer.byteLength(texto) });
    } finally { clearInterval(pulso); }
  }
} finally { fs.rmSync(WD, { recursive: true, force: true }); }
