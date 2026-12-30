import { createInterface } from 'node:readline';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import type { criarExecutorCli } from './cli-runner.js';

export interface CotaProvedor {
  id: string;
  grupo: string;
  janela: string;
  nome: string;
  fracao: number | null;
  restantes: number | null;
  renovaEm: number | null;
}

export interface CotasProvedor {
  estado: 'aguardando' | 'disponivel' | 'indisponivel';
  cotas: CotaProvedor[];
}

export function criarMonitorCota(
  consultar: () => Promise<CotaProvedor[]>, conexao: () => boolean | string | undefined, publicar: () => void, intervaloMinMs: number
) {
  let dados: CotasProvedor = { estado: 'aguardando', cotas: [] };
  let conta: ReturnType<typeof conexao>;
  let consultadoEm = -Infinity;
  let pendente: Promise<void> | null = null;
  let encerrado = false;

  function conectado() {
    const atual = conexao();
    if (atual !== conta) {
      conta = atual;
      dados = { estado: 'aguardando', cotas: [] };
      consultadoEm = -Infinity;
      pendente = null;
    }
    return Boolean(atual);
  }

  function atualizar() {
    if (encerrado || !conectado()) return Promise.resolve();
    if (pendente) return pendente;
    if (Date.now() - consultadoEm < intervaloMinMs) return Promise.resolve();
    const consulta = consultar().catch(() => []).then(cotas => {
      // Uma consulta iniciada antes da reconexão pode terminar depois da nova.
      if (encerrado || !conectado() || pendente !== consulta) return;
      dados = { estado: cotas.length ? 'disponivel' : 'indisponivel', cotas };
      consultadoEm = Date.now();
      publicar();
    }).finally(() => {
      if (pendente === consulta) pendente = null;
    });
    pendente = consulta;
    return consulta;
  }

  return {
    atualizar,
    snapshot: () => conectado() ? dados : null,
    encerrar: () => { encerrado = true; }
  };
}

export type ExecutorConsultaCota = Pick<ReturnType<typeof criarExecutorCli>, 'spawnSeguro' | 'pararProcesso'>;

export async function consultarCotaPorCli(
  executor: ExecutorConsultaCota, bin: string, args: string[], cwd: string,
  lerLinha: (linha: string, processo: ChildProcessWithoutNullStreams) => CotaProvedor[] | Promise<CotaProvedor[]> | undefined,
  iniciar?: (processo: ChildProcessWithoutNullStreams) => void,
  env?: NodeJS.ProcessEnv
) {
  if (!bin) return [];
  const processo = executor.spawnSeguro(bin, args, { cwd, env });
  try {
    return await new Promise<CotaProvedor[]>(resolve => {
      let fonteEncerrada = false;
      let bytes = 0;
      const leitores = [processo.stdout, processo.stderr].map(input => createInterface({ input }));
      const timer = setTimeout(() => finalizar([]), 15000);
      function finalizar(cotas: CotaProvedor[]) {
        if (fonteEncerrada) return;
        fonteEncerrada = true;
        clearTimeout(timer);
        leitores.forEach(leitor => leitor.close());
        resolve(cotas);
      }
      for (const canal of [processo.stdout, processo.stderr]) {
        canal.prependListener('data', (parte: Buffer) => {
          bytes += parte.length;
          if (bytes > 128 * 1024) finalizar([]);
        });
      }
      for (const leitor of leitores) leitor.on('line', linha => {
        if (fonteEncerrada) return;
        try {
          const resultado = lerLinha(linha, processo);
          if (resultado) void Promise.resolve(resultado).then(finalizar, () => finalizar([]));
        } catch { finalizar([]); }
      });
      processo.stdin.on('error', () => finalizar([]));
      processo.once('error', () => finalizar([]));
      processo.once('close', () => finalizar([]));
      try { iniciar?.(processo); } catch { finalizar([]); }
    });
  } finally {
    await executor.pararProcesso(processo);
  }
}
