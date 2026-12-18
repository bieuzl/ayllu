import { contextBridge, ipcRenderer } from 'electron';

export interface ResultadoSelecionarPasta {
  readonly canceled: boolean;
  readonly path: string | null;
}

type PedidoTerminal = {
  projetoId: string;
  cliId: string;
  sessaoId: string;
  cols: number;
  rows: number;
  retomar?: boolean;
  continuar?: boolean;
  agenteId?: string;
};
type EventoTerminal = { sessaoId: string } & ({ data: string } | { exitCode: number });

const terminal = Object.freeze({
  abrir: (pedido: PedidoTerminal): Promise<void> => ipcRenderer.invoke('terminal:abrir', pedido),
  escrever: (id: string, data: string): Promise<void> => ipcRenderer.invoke('terminal:escrever', id, data),
  redimensionar: (id: string, cols: number, rows: number): Promise<void> =>
    ipcRenderer.invoke('terminal:redimensionar', id, cols, rows),
  fechar: (id: string): Promise<void> => ipcRenderer.invoke('terminal:fechar', id),
  ouvir(callback: (evento: EventoTerminal) => void) {
    const receber = (_: Electron.IpcRendererEvent, evento: EventoTerminal) => callback(evento);
    ipcRenderer.on('terminal:evento', receber);
    return () => { ipcRenderer.removeListener('terminal:evento', receber); };
  }
});

export interface AylluBridgeApi {
  readonly terminal: typeof terminal;
  readonly isDesktop: true;
  readonly platform: NodeJS.Platform;
  getSessionToken(): Promise<string>;
  abrirAtualizacao(target: 'download' | 'notes', version: string): Promise<boolean>;
  selecionarPastaProjeto(): Promise<ResultadoSelecionarPasta>;
}

const aylluBridge: AylluBridgeApi = Object.freeze({
  terminal,
  isDesktop: true,
  platform: process.platform,
  getSessionToken: (): Promise<string> => ipcRenderer.invoke('ayllu:get-session-token'),
  abrirAtualizacao: (target: 'download' | 'notes', version: string) => ipcRenderer.invoke('ayllu:abrir-atualizacao', { target, version }),
  selecionarPastaProjeto: (): Promise<ResultadoSelecionarPasta> => ipcRenderer.invoke('ayllu:selecionar-pasta')
});

contextBridge.exposeInMainWorld('aylluBridge', aylluBridge);
