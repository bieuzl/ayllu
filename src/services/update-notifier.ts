import type { BancoAyllu } from '../db/database.js';
import { consultarAtualizacoes, validarUrlAtualizacao } from '../updates.js';

type Resultado = Awaited<ReturnType<typeof consultarAtualizacoes>>;
type ErroConsulta = Extract<Resultado['payload'], { code: string }>['code'];
type AlvoLink = 'download' | 'notes';
type EstadoAtualizacao = ReturnType<BancoAyllu['obterPreferenciasAtualizacao']> & {
  currentVersion: string;
  checkResult: 'idle' | 'stable' | 'noStable';
  update: { version: string; notes: string } | null;
  error: ErroConsulta | null;
};

const ATRASO_INICIAL_MS = 3500;
const INTERVALO_VERIFICACAO_MS = 6 * 3600 * 1000;

export function criarNotificadorAtualizacoes({
  currentVersion,
  db,
  publicar,
  consultar = consultarAtualizacoes,
  atrasoInicialMs = ATRASO_INICIAL_MS,
  intervaloMs = INTERVALO_VERIFICACAO_MS
}: {
  currentVersion: string;
  db: Pick<BancoAyllu, 'obterPreferenciasAtualizacao' | 'salvarPreferenciasAtualizacao'>;
  publicar: (status: EstadoAtualizacao) => void;
  consultar?: typeof consultarAtualizacoes;
  atrasoInicialMs?: number;
  intervaloMs?: number;
}) {
  let release: Resultado['release'] = null;
  let checkResult: EstadoAtualizacao['checkResult'] = 'idle';
  let error: ErroConsulta | null = null;
  let consulta: Promise<Resultado> | null = null;
  let timer: NodeJS.Timeout | undefined;
  let intervalo: NodeJS.Timeout | undefined;
  const encerramento = new AbortController();

  function obterStatus(): EstadoAtualizacao {
    return {
      currentVersion, ...db.obterPreferenciasAtualizacao(), checkResult,
      update: release && { version: release.version, notes: release.notes },
      error
    };
  }

  function verificar(): Promise<Resultado> {
    return consulta ??= (async () => {
      const resultado = await consultar(currentVersion, { signal: encerramento.signal });
      if (!encerramento.signal.aborted) {
        if (resultado.status === 200) {
          db.salvarPreferenciasAtualizacao({ lastUpdateCheckAt: new Date().toISOString() });
          checkResult = 'latestVersion' in resultado.payload ? 'stable' : 'noStable';
          release = resultado.release;
          error = null;
        } else {
          error = 'code' in resultado.payload ? resultado.payload.code : null;
        }
        publicar(obterStatus());
      }
      return resultado;
    })().finally(() => { consulta = null; });
  }

  function verificarEmSegundoPlano() {
    if (encerramento.signal.aborted) return;
    try {
      if (db.obterPreferenciasAtualizacao().autoCheckUpdates) void verificar().catch(() => {});
    } catch {
      // A checagem em segundo plano não interrompe a sessão.
    }
  }

  function agendar() {
    if (encerramento.signal.aborted) return;
    clearTimeout(timer);
    clearInterval(intervalo);
    timer = setTimeout(verificarEmSegundoPlano, atrasoInicialMs);
    timer.unref();
    intervalo = setInterval(verificarEmSegundoPlano, intervaloMs);
    intervalo.unref();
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
    clearInterval(intervalo);
    timer = undefined;
    intervalo = undefined;
    encerramento.abort();
  }

  return { obterStatus, verificar, agendar, configurar, ignorar, obterLink, encerrar };
}

export type NotificadorAtualizacoes = ReturnType<typeof criarNotificadorAtualizacoes>;
