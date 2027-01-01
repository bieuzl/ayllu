import { Worker } from 'node:worker_threads';
import type { lerContextoProjeto } from './project-files.js';

type Dados = Parameters<typeof lerContextoProjeto>;
export type Busca = {
  projeto: Dados[0]; fluxo: Dados[1]; opcoes: Dados[2]; omitir: string[]; consulta: string;
};

// Não copie o runtime da equipe (contas, tokens, histórico) para a thread de leitura.
let ativos = 0;
const espera: (() => void)[] = [];
export function contextoDaTarefa({ WD, pastaFisica }: Dados[0], { injetarAgentesMd }: Dados[1],
  { incluirArquivosContexto, limiteContextoKb }: Dados[2], consulta: string, sinal: AbortSignal, omitir: string[] = []) {
  if (!WD || (injetarAgentesMd === false && incluirArquivosContexto === false)) return Promise.resolve('');
  const workerData: Busca = { projeto: { WD, pastaFisica }, fluxo: { injetarAgentesMd },
    opcoes: { incluirArquivosContexto, limiteContextoKb }, consulta: consulta.slice(0, 8000), omitir };
  return new Promise<string>((resolve, reject) => {
    sinal.throwIfAborted();
    let worker: Worker | undefined;
    let finalizada = false;
    const cancelar = () => finalizar('', sinal.reason);
    const timer = setTimeout(() => finalizar('', new Error('Busca de contexto excedeu o tempo limite.')), 15000);
    sinal.addEventListener('abort', cancelar, { once: true });
    function finalizar(texto: string, erro?: unknown) {
      if (finalizada) return;
      finalizada = true;
      clearTimeout(timer);
      sinal.removeEventListener('abort', cancelar);
      const indice = espera.indexOf(iniciar);
      if (indice !== -1) espera.splice(indice, 1);
      else {
        void worker?.terminate();
        ativos--;
        espera.shift()?.();
      }
      if (erro) reject(erro);
      else resolve(texto);
    }
    function iniciar() {
      ativos++;
      try {
        worker = new Worker(new URL('./context-worker.js', import.meta.url), { workerData, env: { PATH: process.env.PATH, HOME: process.env.HOME,
          USERPROFILE: process.env.USERPROFILE, SystemRoot: process.env.SystemRoot, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME } });
        worker.once('message', texto => finalizar(texto));
        worker.once('error', erro => finalizar('', erro));
        worker.once('exit', () => finalizar('', new Error('Busca de contexto interrompida.')));
      } catch (erro) { finalizar('', erro); }
    }
    if (ativos < 2) iniciar();
    else espera.push(iniciar);
  });
}
