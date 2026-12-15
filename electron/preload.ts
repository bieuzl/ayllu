import { contextBridge, ipcRenderer } from 'electron';

export interface ResultadoSelecionarPasta {
  readonly canceled: boolean;
  readonly path: string | null;
}

export interface AylluBridgeApi {
  readonly isDesktop: true;
  readonly platform: NodeJS.Platform;
  getSessionToken(): Promise<string>;
  abrirAtualizacao(target: 'download' | 'notes', version: string): Promise<boolean>;
  selecionarPastaProjeto(): Promise<ResultadoSelecionarPasta>;
}

const aylluBridge: AylluBridgeApi = Object.freeze({
  isDesktop: true,
  platform: process.platform,
  getSessionToken: (): Promise<string> => ipcRenderer.invoke('ayllu:get-session-token'),
  abrirAtualizacao: (target: 'download' | 'notes', version: string) => ipcRenderer.invoke('ayllu:abrir-atualizacao', { target, version }),
  selecionarPastaProjeto: (): Promise<ResultadoSelecionarPasta> => ipcRenderer.invoke('ayllu:selecionar-pasta')
});

contextBridge.exposeInMainWorld('aylluBridge', aylluBridge);
