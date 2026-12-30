import assert from 'node:assert/strict';
import test from 'node:test';
import { saldoJanela, nivelCota, resumirCotas } from '../public/usage-status.js';

test('Uso distingue reserva boa, média, baixa, zero e leitura ausente', () => {
  assert.deepEqual([1, .501, .50, .21, .20, .001, 0, null].map(nivelCota),
    ['normal', 'normal', 'media', 'media', 'baixa', 'baixa', 'esgotada', 'desconhecida']);
  assert.equal(saldoJanela({ restantes: 340 }), null);
  assert.equal(saldoJanela({ restantes: 0 }), 0);
  assert.equal(saldoJanela({ fracao: 0, renovaEm: 123 }, 123), null);
});

test('Uso compara todas as janelas, ignora conta desconectada e expira o alerta', () => {
  const contas = [{ id:'A', pronta:true }, { id:'B', pronta:true }, { id:'C', pronta:false }];
  const dados = {
    A:{cotas:[{fracao:.70}, {fracao:.1, renovaEm:15}]},
    B:{cotas:[{fracao:.2}]},
    C:{cotas:[{fracao:0}]}
  };
  const {menor, proxima, alertas} = resumirCotas(contas,dados,10);
  assert.equal(menor.conta.id,'A');
  assert.equal(proxima,15);
  assert.equal(alertas.size,2);
  assert.equal(resumirCotas(contas,dados,16).menor.conta.id,'B');
  assert.equal(resumirCotas(contas,{}).menor,null);
});

test('Orçamento local também sinaliza esgotamento sem inventar cota da IA', () => {
  const conta={id:'A', pronta:true, tokensUsados:80, orcamentoTokens:100};
  const {menor}=resumirCotas([conta],{A:{cotas:[{fracao:.72}]}});
  assert.equal(menor.janela,null);
  assert.equal(menor.nivel,'baixa');
  conta.tokensUsados=120;
  assert.equal(resumirCotas([conta],{}).menor.nivel,'esgotada');
});
