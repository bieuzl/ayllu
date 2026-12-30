import { parentPort, workerData } from 'node:worker_threads';
import type { Busca } from './project-context.js';
import { lerContextoProjeto } from './project-files.js';
import { priorizarArquivos } from './context-ranking.js';

const { projeto, fluxo, opcoes, consulta, omitir } = workerData as Busca;
parentPort!.postMessage(lerContextoProjeto(projeto, fluxo, opcoes, omitir, caminhos => priorizarArquivos(caminhos, consulta)));
