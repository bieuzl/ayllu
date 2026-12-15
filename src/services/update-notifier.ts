import type { BancoAyllu } from '../db/database.js';
import { consultarAtualizacoes, validarUrlAtualizacao } from '../updates.js';

type Resultado = Awaited<ReturnType<typeof consultarAtualizacoes>>;
type AlvoLink = 'download' | 'notes';
type EstadoAtualizacao = ReturnType<BancoAyllu['obterPreferenciasAtualizacao']> & {
  currentVersion: string;
  checkResult: 'idle' | 'stable' | 'noStable';
  update: { version: string; notes: string } | null;
};

export function criarNotificadorAtualizacoes({
  currentVersion, db, publicar, consultar = consultarAtualizacoes
}: {
  currentVersion: string;
  db: Pick<BancoAyllu, 'obterPreferenciasAtualizacao' | 'salvarPreferenciasAtualizacao'>;
  publicar: (status: EstadoAtualizacao) => void;
  consultar?: typeof consultarAtualizacoes;
}) {
  let release: Resultado['release'] = null;
  let checkResult: EstadoAtualizacao['checkResult'] = 'idle';
  let consulta: Promise<Resultado> | null = null;
  let timer: NodeJS.Timeout | undefined;
  const encerramento = new AbortController();

  function obterStatus(): EstadoAtualizacao {
    return {
      currentVersion, ...db.obterPreferenciasAtualizacao(), checkResult,
      update: release && { version: release.version, notes: release.notes }
    };
  }

  function verificar(): Promise<Resultado> {
    return consulta ??= (async () => {
      const resultado = await consultar(currentVersion, { signal: encerramento.signal });
      if (!encerramento.signal.aborted) {
        db.salvarPreferenciasAtualizacao({ lastUpdateCheckAt: new Date().toISOString() });
        if (resultado.status === 200) {
          checkResult = 'latestVersion' in resultado.payload ? 'stable' : 'noStable';
          release = resultado.release;
        }
        publicar(obterStatus());
      }
      return resultado;
    })().finally(() => { consulta = null; });
  }

  function agendar() {
    timer = setTimeout(() => {
      try {
        if (db.obterPreferenciasAtualizacao().autoCheckUpdates) void verificar().catch(() => {});
      } catch {
        // A checagem em segundo plano não interrompe a sessão.
      }
    }, 3500);
    timer.unref();
  }

  function configurar(autoCheckUpdates: boolean) {
    db.salvarPreferenciasAtualizacao({ autoCheckUpdates });
    const status = obterStatus();
    publicar(status);
    return status;
  }

  function ignorar(version: string) {
    if (version !== release?.version) return null;
    db.salvarPreferenciasAtualizacao({ dismissedUpdateVersion: version });
    const status = obterStatus();
    publicar(status);
    return status;
  }

  function obterLink(alvo: AlvoLink, version: string) {
    if (!release || version !== release.version) return null;
    return validarUrlAtualizacao(alvo === 'download' ? release.downloadUrl : release.releaseUrl);
  }

  function encerrar() {
    clearTimeout(timer);
    encerramento.abort();
  }

  return { obterStatus, verificar, agendar, configurar, ignorar, obterLink, encerrar };
}

export type NotificadorAtualizacoes = ReturnType<typeof criarNotificadorAtualizacoes>;
