// Só um percentual informado (ou um orçamento local explícito) permite comparar saldos.
export function saldoJanela(cota, agora = Date.now()) {
  if (cota.renovaEm && cota.renovaEm <= agora) return null;
  if (cota.restantes === 0) return 0;
  return Number.isFinite(cota.fracao) && cota.fracao >= 0 && cota.fracao <= 1 ? cota.fracao : null;
}

export function saldoLocal(conta) {
  const limite = conta.orcamentoTokens;
  return limite > 0 && Number.isFinite(limite)
    ? Math.max(0, (limite - (conta.tokensUsados || 0)) / limite) : null;
}

export function nivelCota(saldo) {
  if (saldo == null) return 'desconhecida';
  if (saldo === 0) return 'esgotada';
  return saldo <= .20 ? 'baixa' : saldo <= .50 ? 'media' : 'normal';
}

export function resumirCotas(contas, dados, agora = Date.now()) {
  let menor = null, proxima = Infinity;
  const alertas = new Map();
  function incluir(conta, janela, saldo) {
    if (saldo == null) return;
    const item = { conta, janela, saldo, nivel: nivelCota(saldo) };
    if (!menor || saldo < menor.saldo) menor = item;
    if (saldo <= .20 && saldo < (alertas.get(conta.id)?.saldo ?? Infinity)) alertas.set(conta.id, item);
  }
  for (const conta of contas) {
    if (!conta.pronta) continue;
    for (const janela of dados[conta.id]?.cotas || []) {
      if (janela.renovaEm > agora) proxima = Math.min(proxima, janela.renovaEm);
      incluir(conta, janela, saldoJanela(janela, agora));
    }
    incluir(conta, null, saldoLocal(conta));
  }
  return { menor, proxima, alertas };
}

