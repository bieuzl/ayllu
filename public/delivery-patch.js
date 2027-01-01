// Caminhos entre aspas no Git usam escapes em octal para os bytes de UTF-8.
function caminho(cabecalho) {
  const nome = cabecalho.slice(4).split('\t')[0];
  if (nome === '/dev/null') return '';
  const valor = nome.startsWith('"') && nome.endsWith('"')
    ? nome.slice(1, -1).replace(/(?:\\[0-7]{3})+|\\(.)/g, (trecho, letra) => {
        if (letra) return ({ t: '\t', n: '\n', r: '\r', b: '\b', f: '\f', v: '\v', a: '\x07' })[letra] ?? letra;
        return new TextDecoder().decode(Uint8Array.from(trecho.slice(1).split('\\'), n => parseInt(n, 8)));
      })
    : nome;
  return valor.replace(/^[ab]\//, '');
}

// O leitor do servidor e a revisão usam a mesma numeração do Git.
export function lerDiff(diff) {
  const arquivos = [];
  for (const bloco of diff.split(/\n(?=diff --git )/)) {
    if (!bloco.trim()) continue;
    const linhas = bloco.split(/\r?\n/);
    const arquivo = { nome: '', inseridas: 0, removidas: 0, trechos: [], bruto: bloco };
    arquivos.push(arquivo);
    let antes, depois, restantesA = 0, restantesD = 0, trecho;
    for (let i = 0; i < linhas.length; i++) {
      const linha = linhas[i];
      if (!trecho && linha.startsWith('--- ') && linhas[i + 1]?.startsWith('+++ ')) {
        arquivo.nome = caminho(linhas[++i]) || caminho(linha);
        continue;
      }
      const inicio = linha.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
      if (inicio && arquivo.nome) {
        antes = Number(inicio[1]);
        depois = Number(inicio[3]);
        restantesA = Number(inicio[2] ?? 1);
        restantesD = Number(inicio[4] ?? 1);
        trecho = { cabecalho: linha, linhas: [] };
        arquivo.trechos.push(trecho);
        continue;
      }
      if (!trecho || !linha || linha.startsWith('\\')) continue;
      const sinal = linha[0];
      if (![' ', '+', '-'].includes(sinal)) break;
      const temA = sinal !== '+', temD = sinal !== '-';
      if ((temA && !restantesA) || (temD && !restantesD)) break;
      const item = { texto: linha.slice(1), antes: temA ? antes++ : null, depois: temD ? depois++ : null };
      if (temA) restantesA--;
      if (temD) restantesD--;
      if (!temD) arquivo.removidas++;
      if (!temA) arquivo.inseridas++;
      trecho.linhas.push(item);
    }
  }
  return arquivos;
}

export function linhaNoDiff(diff, { arquivo, linha, lado }) {
  if (!['antes', 'depois'].includes(lado) || !Number.isSafeInteger(linha) || linha <= 0) return false;
  return lerDiff(diff).some(a => a.nome === arquivo && a.trechos.some(t => t.linhas.some(l => l[lado] === linha)));
}
