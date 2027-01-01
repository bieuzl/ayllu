type DadosWs = Buffer | ArrayBuffer | Buffer[];

// Superfície de ws usada pelos handlers, com binaryType padrão 'nodebuffer'.
export interface ConexaoWs {
  readonly readyState: number;
  readonly bufferedAmount?: number;
  on(evento: 'error', listener: (erro: Error) => void): void;
  on(evento: 'close', listener: () => void): void;
  on(evento: 'message', listener: (dados: DadosWs) => void): void;
  send(dados: string): void;
  close(codigo: number, motivo: string): void;
  terminate(): void;
}

export interface EventoWs {
  t: string;
  [campo: string]: unknown;
}

// Cada mapa é completo. Quando o consumidor atrasa, basta manter o mais recente.
// Os eventos individuais (entregas, decisões e saída) não são substituíveis.
const LIMITE_MAPA = 512 * 1024;
const LIMITE_FILA = 8 * 1024 * 1024;

export function criarConexoesWs() {
  const clients = new Set<ConexaoWs>();
  const pendentes = new Map<ConexaoWs, string>();
  let timer: NodeJS.Timeout | undefined;

  function remover(ws: ConexaoWs) {
    clients.delete(ws);
    pendentes.delete(ws);
    if (!pendentes.size && timer) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  function desligar(ws: ConexaoWs) {
    remover(ws);
    try { ws.terminate(); } catch {}
  }

  function adicionar(ws: ConexaoWs) {
    clients.add(ws);
    ws.on('error', () => desligar(ws));
    ws.on('close', () => remover(ws));
  }

  function enviar(ws: ConexaoWs, dados: string, mapa: boolean) {
    if (!clients.has(ws) || ws.readyState !== 1) return remover(ws);
    const fila = ws.bufferedAmount ?? 0;
    // Um consumidor que parou de ler também pode reter eventos não descartáveis.
    // Feche só essa conexão para a interface se ressincronizar.
    if (fila >= LIMITE_FILA) return desligar(ws);
    if (mapa && fila >= LIMITE_MAPA) {
      pendentes.set(ws, dados);
      timer ??= setTimeout(atualizar, 50).unref();
      return;
    }
    if (mapa) pendentes.delete(ws);
    try { ws.send(dados); } catch { desligar(ws); }
  }

  function atualizar() {
    timer = undefined;
    for (const [ws, dados] of pendentes) enviar(ws, dados, true);
  }

  function responder(ws: ConexaoWs, evento: EventoWs) {
    enviar(ws, JSON.stringify(evento), evento.t === 'snap');
  }

  function send(evento: EventoWs) {
    if (!clients.size) return;
    const dados = JSON.stringify(evento);
    for (const ws of clients) enviar(ws, dados, evento.t === 'snap');
  }

  function encerrar() {
    for (const ws of clients) desligar(ws);
  }

  return { adicionar, send, responder, encerrar };
}
