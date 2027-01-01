// Lê cada execução real em separado. Uma janela interrompida não pode ser
// completada com dados posteriores de outra execução.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const horas = 8 * 3600_000;
const data = ms => new Date(ms).toLocaleString('pt-BR');
const numero = n => n.toLocaleString('pt-BR');

export function analisar(pasta) {
  const estado = readFileSync(join(pasta, 'estado-8h.txt'), 'utf8');
  const codigo = estado.match(/^Término .*código (\d+)$/m)?.[1];
  const texto = readFileSync(join(pasta, 'git-sqlite-8h.jsonl'), 'utf8');
  // Desconsidere apenas a última linha enquanto o processo ainda a escreve.
  const completo = codigo === undefined ? texto.slice(0, texto.lastIndexOf('\n') + 1) : texto;
  if (!completo.trim()) throw new Error('Nenhuma rodada completa encontrada.');
  const linhas = completo.trim().split('\n').map(l => JSON.parse(l));
  const interrupcao = linhas.at(-1).interrompido === true ? linhas.pop() : null;
  const fim = linhas.at(-1)?.concluido === true ? linhas.pop() : null;
  if (!linhas.length || linhas.length > 480) throw new Error('Quantidade de rodadas inválida.');
  const inicio = Date.parse(linhas[0].inicio);
  let anterior = inicio, maior = 0;
  const pausas = [];
  for (const [i, r] of linhas.entries()) {
    const t = Date.parse(r.inicio);
    if (!Number.isFinite(t) || (i && t <= anterior) || r.rodada !== i + 1 || r.total !== (i + 1) * 100 ||
        !Number.isFinite(r.ms) || r.ms < 0 || !Number.isFinite(r.rss) || r.rss <= 0) {
      throw new Error('Registro inválido na rodada ' + (i + 1));
    }
    const intervalo = t - anterior;
    if (intervalo >= 90000) pausas.push({ rodada: r.rodada, intervalo });
    maior = Math.max(maior, intervalo);
    anterior = t;
  }
  if (interrupcao) {
    const {rodada, intervalo} = interrupcao;
    if (rodada !== linhas.length + 1 || !Number.isSafeInteger(intervalo) || intervalo < 90000) {
      throw new Error('Interrupção inválida.');
    }
    pausas.push({rodada, intervalo});
    maior = Math.max(maior, intervalo);
  }
  const ultimo = linhas.at(-1);
  const aprovado = codigo === '0' && fim?.ensaio === 'Git local e SQLite' &&
    fim.rodadas === 480 && fim.leituras === 48000 && ultimo.total === fim.leituras &&
    Number.isSafeInteger(fim.ms) && fim.ms >= horas && fim.ms < horas + 90000 &&
    fim.maiorIntervalo === maior && !pausas.length &&
    inicio + fim.ms - anterior >= ultimo.ms && inicio + fim.ms - anterior < 90000;
  const status = aprovado ? 'Aprovado' : codigo !== undefined ? 'Encerrado sem aprovação' :
    pausas.length ? 'Intervalo excedido, aguardando encerramento' :
    Date.now() - anterior >= 90000 ? 'Sem nova rodada no prazo' : 'Em andamento';
  return { inicio, anterior, codigo, interrupcao, status, maior, pausas, ultimo, aprovado };
}

export function relatorio(resultados) {
  const texto = ['# Estabilidade local do Ayllu', '',
    'Horários locais. Cada linha representa uma execução independente de oito horas.', '',
    '| Início | Término previsto | Última rodada | Leituras Git | Maior intervalo | Resultado |',
    '|---|---|---:|---:|---:|---|'];
  for (const r of resultados) {
    texto.push('| ' + [data(r.inicio), data(r.inicio + horas), r.ultimo.rodada + '/480',
      numero(r.ultimo.total), numero(r.maior / 1000) + ' s', r.status].join(' | ') + ' |');
  }
  texto.push('');
  for (const r of resultados) {
    for (const p of r.pausas) {
      const ponto = r.interrupcao?.rodada === p.rodada
        ? 'Interrompido antes da rodada ' + p.rodada + ' após '
        : 'Entre as rodadas ' + (p.rodada - 1) + ' e ' + p.rodada + ' decorreram ';
      texto.push('- Início em ' + data(r.inicio) + '. ' + ponto + numero(p.intervalo / 1000) + ' s.');
    }
  }
  texto.push('', 'A aprovação exige 480 rodadas, 48.000 leituras, reabertura do SQLite, duração de oito horas, intervalos menores que 90 segundos e código de saída zero. O teste utiliza Git e SQLite. Não executa modelos de IA.', '');
  return texto.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pastas = process.argv.slice(2);
  if (!pastas.length) throw new Error('Informe uma ou mais pastas de medição.');
  const resultados = pastas.map(analisar).sort((a, b) => a.inicio - b.inicio);
  console.log(relatorio(resultados));
  const atual = resultados.at(-1);
  process.exitCode = atual.aprovado ? 0 : atual.codigo === undefined && !atual.pausas.length ? 2 : 1;
}
