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
type EventoTerminal = { sessaoId: string } & ({ data: string; confirmarAte?: number } | { exitCode: number });

export interface ImagemAnexadaTerminal {
  readonly ok: true;
  readonly caminho: string;
  readonly nome: string;
  readonly mime: string;
  readonly tamanho: number;
  readonly dataUrl?: string;
}

export type ResultadoAnexarImagem =
  | ImagemAnexadaTerminal
  | { readonly ok: false; readonly erro: string };

export type ResultadoColarImagem =
  | ImagemAnexadaTerminal
  | { readonly ok: false; readonly vazia?: true; readonly erro?: string };

export type ResultadoEscolherImagem =
  | { readonly ok: true; readonly imagens: readonly ImagemAnexadaTerminal[] }
  | { readonly ok: false; readonly cancelado?: true; readonly erro?: string };

const terminal = Object.freeze({
  abrir: (pedido: PedidoTerminal): Promise<void> => ipcRenderer.invoke('terminal:abrir', pedido),
  escrever: (id: string, data: string): Promise<void> => ipcRenderer.invoke('terminal:escrever', id, data),
  redimensionar: (id: string, cols: number, rows: number): Promise<void> =>
    ipcRenderer.invoke('terminal:redimensionar', id, cols, rows),
  confirmar: (id: string, ate: number): Promise<void> => ipcRenderer.invoke('terminal:confirmar', id, ate),
  fechar: (id: string): Promise<void> => ipcRenderer.invoke('terminal:fechar', id),
  anexarImagem: (id: string, payload: { bytes: Uint8Array; nome?: string }): Promise<ResultadoAnexarImagem> =>
    ipcRenderer.invoke('terminal:anexar-imagem', id, payload),
  colarImagem: (id: string): Promise<ResultadoColarImagem> =>
    ipcRenderer.invoke('terminal:colar-imagem', id),
  escolherImagem: (id: string): Promise<ResultadoEscolherImagem> =>
    ipcRenderer.invoke('terminal:escolher-imagem', id),
  ouvir(callback: (evento: EventoTerminal) => void) {
    const receber = (_: Electron.IpcRendererEvent, evento: EventoTerminal) => callback(evento);
    ipcRenderer.on('terminal:evento', receber);
    return () => { ipcRenderer.removeListener('terminal:evento', receber); };
  }
});

type PedidoColaboracao =
  | { acao: 'memoria' | 'retomar' | 'esquecer' | 'cancelar' }
  | { acao: 'hospedar'; lembrar?: boolean; nome: string; apelido: string; papel: 'observador' | 'colaborador'; rede: 'local' | 'internet'; permitirLan?: boolean; repositorio?: string }
  | { acao: 'participar'; lembrar?: boolean; codigo: string; apelido: string }
  | { acao: 'convidar'; papel: 'observador' | 'colaborador'; repositorio?: string }
  | { acao: 'conectar'; url: string; token: string }
  | { acao: 'sair' }
  | { acao: 'consultar'; metodo: 'GET' | 'POST' | 'DELETE'; rota: string; corpo?: unknown };
type ResultadoColaboracao =
  | { ok: true; dados?: unknown }
  | { ok: false; status: number; erro: string };

type PreferenciasExecucao = { ativo: boolean; iniciarComSistema: boolean; manterAcordado: boolean };
export interface AylluBridgeApi {
  conta(pedido: unknown): Promise<unknown>;
  codigoConta(ouvir: (codigo:string)=>void): ()=>void;
  segundoPlano(pedido?: Partial<PreferenciasExecucao>): Promise<PreferenciasExecucao & { podeIniciarComSistema: boolean }>;
  colaboracao(pedido: PedidoColaboracao): Promise<ResultadoColaboracao>;
  readonly terminal: typeof terminal;
  readonly isDesktop: true;
  readonly primeiraAbertura: boolean;
  readonly platform: NodeJS.Platform;
  atlas(dados?: unknown): Promise<unknown>;
  getSessionToken(): Promise<string>;
  abrirAtualizacao(target: 'download' | 'notes', version: string): Promise<boolean>;
  githubConvite(pedido: unknown): Promise<unknown>;
  codigoGithub(ouvir: (codigo: string) => void): () => void;
  selecionarPastaProjeto(): Promise<ResultadoSelecionarPasta>;
}

const aylluBridge: AylluBridgeApi = Object.freeze({
  terminal,
  conta: (pedido: unknown) => ipcRenderer.invoke('ayllu:conta',pedido),
  codigoConta(ouvir: (codigo:string)=>void) {
    const receber = (_: Electron.IpcRendererEvent, codigo:string) => ouvir(codigo);
    ipcRenderer.on('ayllu:conta-codigo', receber);
    return () => { ipcRenderer.removeListener('ayllu:conta-codigo', receber); };
  },
  segundoPlano: (pedido?: Partial<PreferenciasExecucao>) => ipcRenderer.invoke('ayllu:segundo-plano', pedido),
  colaboracao: async (pedido: PedidoColaboracao): Promise<ResultadoColaboracao> => {
    try { return await ipcRenderer.invoke('ayllu:colaboracao', pedido); }
    catch { return { ok: false, status: 0, erro: 'Falha ao acessar a colaboração.' }; }
  },
  isDesktop: true,
  primeiraAbertura: process.argv.includes('--ayllu-estreia'),
  platform: process.platform,
  atlas: (dados?: unknown) => ipcRenderer.invoke('ayllu:atlas', dados),
  getSessionToken: (): Promise<string> => ipcRenderer.invoke('ayllu:get-session-token'),
  abrirAtualizacao: (target: 'download' | 'notes', version: string) => ipcRenderer.invoke('ayllu:abrir-atualizacao', { target, version }),
  githubConvite: (pedido: unknown) => ipcRenderer.invoke('ayllu:github-convite', pedido),
  codigoGithub(ouvir: (codigo: string) => void) {
    const receber = (_: Electron.IpcRendererEvent, codigo: string) => ouvir(codigo);
    ipcRenderer.on('ayllu:github-codigo', receber);
    return () => ipcRenderer.removeListener('ayllu:github-codigo', receber);
  },
  selecionarPastaProjeto: (): Promise<ResultadoSelecionarPasta> => ipcRenderer.invoke('ayllu:selecionar-pasta')
});

contextBridge.exposeInMainWorld('aylluBridge', aylluBridge);
