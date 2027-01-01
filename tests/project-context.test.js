import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { contextoDaTarefa } from '../build-ts/src/services/project-context.js';
import { priorizarArquivos } from '../build-ts/src/services/context-ranking.js';

test('Caminho citado primeiro, sinônimos e testes relacionados antes de outros módulos', () => {
  const caminhos = ['README.md','public/cart.ts','src/CheckoutForm.tsx','lib/payment.spec.ts','app/payment.ts','app/home.ts'];
  const ordem = priorizarArquivos(caminhos, 'Corrigir o pagamento em app/payment.ts');
  assert.equal(ordem[0], 'app/payment.ts');
  assert.ok(ordem.includes('src/CheckoutForm.tsx') && ordem.includes('lib/payment.spec.ts'));
  assert.ok(!ordem.includes('app/home.ts'));
});

test('Busca em segundo plano encontra o módulo além das 80 entradas e respeita exclusões e limite', async t => {
  const WD = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-busca-')));
  t.after(() => fs.rmSync(WD, { recursive: true, force: true }));
  const gravar = (nome, texto) => fs.writeFileSync(path.join(WD,nome), texto);
  for (let i=0; i<120; i++) gravar('arquivo'+i+'.ts', 'irrelevante');
  gravar('AGENTS.md','regra-original');
  gravar('.gitignore','payment.ts');
  gravar('payment.ts','ignorado');
  gravar('payment.test.ts','excluir-na-ficha');
  gravar('zPayment.ts','const apiKey = "credencial-privada"');
  gravar('zCheckoutForm.ts','formulario-certo');
  gravar('zCheckoutView.ts','á'.repeat(1100));
  const ctrl = new AbortController();
  const ler = (opcoes={}, fluxo={}) => contextoDaTarefa({ WD, pastaFisica: WD }, fluxo, { limiteContextoKb: 2, ...opcoes }, 'pagamento', ctrl.signal, ['payment.test.ts']);
  const texto = await ler();
  assert.match(texto,/regra-original/);
  assert.match(texto,/formulario-certo/);
  assert.doesNotMatch(texto,/credencial-privada|irrelevante|ignorado|excluir-na-ficha|zCheckoutView/);
  assert.doesNotMatch(await ler({ incluirArquivosContexto: false }),/formulario-certo/);
  assert.doesNotMatch(await ler({}, { injetarAgentesMd: false }),/regra-original/);
  const buscas = Array.from({length: 4}, () => ler());
  ctrl.abort();
  for (const r of await Promise.allSettled(buscas)) assert.equal(r.reason.name, 'AbortError');
});
