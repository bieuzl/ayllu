import { criarConta } from './conta.js';
import { criarSegundoPlano } from './segundo-plano.js';
import { criarMemoriaSala } from './memoria-sala.js';
import { registrarGithubConvite } from './github-convite.js';
import { registrarColaboracao } from './colaboracao.js';
import { registrarTerminal } from './terminal.js';
import crypto from 'node:crypto';
import { z as schemaAtlas } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, Menu, Tray, nativeImage, powerSaveBlocker, powerMonitor, BrowserWindow, dialog, ipcMain, safeStorage, session, shell } from 'electron';
import { criarLogger } from '../build-ts/src/logging/logger.js';
import { registrarFalhasFatais } from '../build-ts/src/logging/fatal-errors.js';
import { linkAtualizacaoSchema } from '../build-ts/src/routes/updates.js';
import { gerarTokenSessao, montarHeaderCsp } from '../build-ts/src/security/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');

// Garante nome oficial "Ayllu" para ~/Library/Application Support/Ayllu (macOS) e %APPDATA%\Ayllu (Windows)
app.setName('Ayllu');
const dataDir = process.env.AYLLU_DATA_DIR ? path.resolve(process.env.AYLLU_DATA_DIR) : app.getPath('userData');
const logger = criarLogger({ dataDir, arquivo: 'electron' });

function extrairUrlHttpSegura(urlBruta) {
  if (typeof urlBruta !== 'string' || !urlBruta.trim()) return null;
  try {
    const parsed = new URL(urlBruta.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed;
    return null;
  } catch {
    return null;
  }
}

let janelaPrincipal = null;
let segundoPlano;
let mostrarAoIniciar = false;
function mostrarJanela() {
  mostrarAoIniciar = true;
  const win = janelaPrincipal;
  if (!win || win.isDestroyed() || encerrando) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
let serverModule = null;
let portaAtiva = 4760;
let origemLocalAtiva = 'http://127.0.0.1:4760';
let encerrando = false;
let encerramento;
let cspRegistrada = false;
const sessionToken = gerarTokenSessao();

function registrarCspSessao(porta) {
  if (cspRegistrada) return;
  cspRegistrada = true;
  const cspHeader = montarHeaderCsp(porta);
  const filtro = {
    urls: [`http://127.0.0.1:${porta}/*`, `http://localhost:${porta}/*`]
  };
  session.defaultSession.webRequest.onHeadersReceived(filtro, (details, callback) => {
    const headers = { ...(details.responseHeaders || {}) };
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === 'content-security-policy') {
        delete headers[key];
      }
    }
    headers['Content-Security-Policy'] = [cspHeader];
    callback({ responseHeaders: headers });
  });
}

function validarEventoIpcLocal(event) {
  if (!janelaPrincipal || event.sender !== janelaPrincipal.webContents) {
    throw new Error('Origem IPC nao autorizada.');
  }
  if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) {
    throw new Error('Janela inválida.');
  }
  const frameUrl = event.senderFrame.url || '';
  const parsed = extrairUrlHttpSegura(frameUrl);
  if (!parsed || parsed.origin !== origemLocalAtiva) {
    throw new Error('Frame IPC fora da origem autorizada.');
  }
}

// O perfil é estável mesmo com outra instância ocupando a porta padrão.
const numeroAtlas = schemaAtlas.int().nonnegative();
const idAtlas = schemaAtlas.string().min(1).max(256);
const preferenciasAtlas = schemaAtlas.strictObject({
  posicoes: schemaAtlas.array(schemaAtlas.tuple([idAtlas, numeroAtlas])).max(10000),
  nomes: schemaAtlas.array(schemaAtlas.tuple([numeroAtlas, schemaAtlas.string().max(36)])).max(10000),
  favoritos: schemaAtlas.array(idAtlas).max(10000)
});

let encerrarColaboracao;
let encerrarTerminal;
function registrarIpcSeguranca() {
  ipcMain.handle('ayllu:segundo-plano', (event, pedido) => {
    validarEventoIpcLocal(event);
    return segundoPlano.configurar(pedido);
  });
  const conta=criarConta({
    dir:dataDir,
    cofre:safeStorage,
    localizar:serverModule.projetoConvite.localizar,
    abrir:url=>shell.openExternal(url),
    focar: () => {
      if (!janelaPrincipal || janelaPrincipal.isDestroyed()) return;
      if (janelaPrincipal.isMinimized()) janelaPrincipal.restore();
      janelaPrincipal.show();
      janelaPrincipal.focus();
    }
  });
  ipcMain.handle('ayllu:conta', (event,pedido)=>{
    validarEventoIpcLocal(event);
    return conta.executar(pedido,valor=>{
      if(!event.sender.isDestroyed()) event.sender.send('ayllu:conta-codigo',valor);
    });
  });
  app.once('will-quit',conta.cancelar);
  encerrarColaboracao = registrarColaboracao(ipcMain, validarEventoIpcLocal, fetch, 8000, criarMemoriaSala(dataDir, safeStorage));
  registrarGithubConvite({
    ipcMain, validar: validarEventoIpcLocal, oferta: encerrarColaboracao.ofertaGithub,
    servico: serverModule.projetoConvite,
    escolher: repositorio => dialog.showOpenDialog(janelaPrincipal, {
      title: 'Clonar github.com/' + repositorio,
      message: 'Escolha a pasta onde será criado o projeto ' + repositorio,
      buttonLabel: 'Clonar aqui',
      properties: ['openDirectory', 'createDirectory']
    })
  });
  encerrarTerminal = registrarTerminal(ipcMain, validarEventoIpcLocal, serverModule.resolverTerminal);
  ipcMain.removeHandler('ayllu:get-session-token');
  ipcMain.handle('ayllu:get-session-token', (event) => {
    validarEventoIpcLocal(event);
    return sessionToken;
  });

  ipcMain.removeHandler('ayllu:abrir-atualizacao');
  ipcMain.handle('ayllu:abrir-atualizacao', async (event, pedido) => {
    validarEventoIpcLocal(event);
    const dados = linkAtualizacaoSchema.parse(pedido);
    const url = serverModule.obterLinkAtualizacao(dados.target, dados.version);
    if (!url) return false;
    await shell.openExternal(url);
    return true;
  });

  ipcMain.removeHandler('ayllu:atlas');
  ipcMain.handle('ayllu:atlas', (event, dados) => {
    validarEventoIpcLocal(event);
    const arquivo = path.join(dataDir, 'atlas.json');
    if (dados === undefined) {
      if (!fs.existsSync(arquivo)) return null;
      return preferenciasAtlas.parse(JSON.parse(fs.readFileSync(arquivo, 'utf8')));
    }
    const texto = JSON.stringify(preferenciasAtlas.parse(dados));
    const temporario = arquivo + '.' + crypto.randomUUID();
    fs.writeFileSync(temporario, texto, {mode:0o600, flag:'wx'});
    fs.renameSync(temporario, arquivo);
    return true;
  });

  ipcMain.removeHandler('ayllu:selecionar-pasta');
  ipcMain.handle('ayllu:selecionar-pasta', async (event) => {
    validarEventoIpcLocal(event);
    const res = await dialog.showOpenDialog(janelaPrincipal, {
      title: 'Selecionar pasta do projeto',
      properties: ['openDirectory']
    });
    if (res.canceled || !Array.isArray(res.filePaths) || !res.filePaths[0]) {
      return { canceled: true, path: null };
    }
    // Use o mesmo caminho físico que o serviço de projetos guarda ao abrir a pasta.
    return { canceled: false, path: await fs.promises.realpath(res.filePaths[0]) };
  });
}

function cofreSeguroDisponivel() {
  try {
    return safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' ||
      ['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'].includes(safeStorage.getSelectedStorageBackend()));
  } catch {
    return false;
  }
}

function obterOuCriarChaveMestraVault(userDataDir) {
  fs.mkdirSync(userDataDir, { recursive: true });
  const vaultFile = path.join(userDataDir, 'vault.key.enc');
  const existe = fs.lstatSync(vaultFile, { throwIfNoEntry: false });
  if (existe) {
    if (!existe.isFile() || !cofreSeguroDisponivel()) throw new Error('Cofre protegido indisponível.');
    const dec = safeStorage.decryptString(fs.readFileSync(vaultFile)).trim();
    if (!/^[0-9a-fA-F]{64}$/.test(dec)) throw new Error('Chave protegida inválida.');
    return dec;
  }
  // Perfis locais antigos precisam continuar usando a mesma chave.
  if (fs.existsSync(path.join(userDataDir, 'vault.key'))) return '';
  if (!cofreSeguroDisponivel()) throw new Error('Desbloqueie o cofre do sistema para iniciar o Ayllu.');
  const novaHex = crypto.randomBytes(32).toString('hex');
  const encBuf = safeStorage.encryptString(novaHex);
  fs.writeFileSync(vaultFile, encBuf, { mode: 0o600, flag: 'wx' });
  try { fs.chmodSync(vaultFile, 0o600); } catch {}
  return novaHex;
}

async function iniciarBackendEmbutido() {
  let vaultKeyHex;
  try {
    vaultKeyHex = obterOuCriarChaveMestraVault(dataDir);
  } catch (erro) {
    if (process.env.AYLLU_SMOKE_TEST !== '1') dialog.showErrorBox('Não foi possível abrir o cofre',
      'Desbloqueie o cofre do sistema ou restaure a chave original deste perfil. O Ayllu preservou os arquivos existentes.');
    throw erro;
  }

  if (app.isPackaged) process.env.AYLLU_PRUNE_BUNDLE = path.join(process.resourcesPath, 'prune');
  process.env.AYLLU_PACKAGED = '1';
  process.env.AYLLU_DATA_DIR = dataDir;
  process.env.AYLLU_HOST = '127.0.0.1';
  process.env.AYLLU_PORT = String(portaAtiva);
  process.env.AYLLU_ELECTRON_IMPORT = '1';
  delete process.env.AYLLU_SESSION_TOKEN;
  if (vaultKeyHex) process.env.AYLLU_VAULT_KEY = vaultKeyHex;
  else delete process.env.AYLLU_VAULT_KEY;

  serverModule = await import('../server.js');
  delete process.env.AYLLU_VAULT_KEY;
  const info = await serverModule.iniciarServidorAyllu(portaAtiva, { sessionToken, selecionarPorta: true });
  portaAtiva = info.porta;
  origemLocalAtiva = info.url;
  process.env.AYLLU_PORT = String(portaAtiva);
  console.log(`[Ayllu Desktop] Backend pronto em ${info.url} (dados: ${info.dataDir})`);
  logger.info('Backend embarcado iniciado', { porta: info.porta });
  return info;
}

function criarJanelaPrincipal(urlLocal) {
  const ehMac = process.platform === 'darwin';
  const origemAutorizada = new URL(urlLocal).origin;
  const preloadPath = path.join(APP_ROOT, 'build-ts', 'electron', 'preload.js');

  // A porta local pode mudar a cada execução. O marcador pertence ao perfil.
  const marcaAbertura = path.join(dataDir, 'abertura-vista');
  const estreia = !fs.existsSync(marcaAbertura);
  const win = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#09090b',
    title: 'Ayllu',
    icon: path.join(APP_ROOT, 'build', ehMac ? 'icon-mac.png' : 'icon.png'),
    titleBarStyle: ehMac ? 'hiddenInset' : 'default',
    trafficLightPosition: ehMac ? { x: 14, y: 14 } : undefined,
    show: false,
    webPreferences: {
      preload: preloadPath,
      additionalArguments: estreia ? ['--ayllu-estreia'] : [],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false
    }
  });

  win.webContents.on('did-start-navigation', (detalhes) => {
    if (detalhes.isMainFrame && !detalhes.isSameDocument) {
      encerrarTerminal();
      encerrarColaboracao();
    }
  });
  win.webContents.on('render-process-gone', encerrarColaboracao);
  win.webContents.once('destroyed', encerrarColaboracao);
  win.webContents.on('render-process-gone', encerrarTerminal);
  win.webContents.once('destroyed', encerrarTerminal);
  win.on('close', evento => {
    if (encerrando || !segundoPlano.ativo()) return;
    evento.preventDefault();
    win.hide();
  });
  win.once('ready-to-show', () => {
    if (!segundoPlano.inicioOculto || mostrarAoIniciar) win.show();
    if (estreia && process.env.AYLLU_SMOKE_TEST !== '1') {
      fs.writeFile(marcaAbertura, '', { flag: 'wx' }, erro => {
        if (erro && erro.code !== 'EEXIST') logger.warn('Falha ao registrar primeira abertura', { erro });
      });
    }
  });

  let recuperandoRenderer = false;
  async function recuperarJanela() {
    if (encerrando || recuperandoRenderer || win.isDestroyed()) return;
    recuperandoRenderer = true;
    try {
      win.show();
      const { response } = await dialog.showMessageBox(win, {
        type: 'error',
        title: 'Ayllu',
        message: 'A interface do Ayllu foi interrompida.',
        detail: 'Recarregue a janela para continuar ou feche o aplicativo.',
        buttons: ['Recarregar', 'Fechar'],
        defaultId: 0,
        cancelId: 1
      });
      if (encerrando || win.isDestroyed()) return;
      if (response === 0) await win.loadURL(urlLocal);
      else app.quit();
    } catch (erro) {
      logger.error('Falha ao recuperar a janela do Ayllu', { erro });
    } finally {
      recuperandoRenderer = false;
    }
  }

  win.webContents.on('render-process-gone', (_event, { reason, exitCode }) => {
    if (reason === 'clean-exit') return;
    logger.error('Renderer encerrado inesperadamente', { evento: 'render-process-gone', reason, exitCode });
    void recuperarJanela();
  });

  // Abre apenas URLs http/https validas no navegador padrao do sistema; sempre nega novas janelas Electron
  win.webContents.setWindowOpenHandler(({ url }) => {
    const parsed = extrairUrlHttpSegura(url);
    if (parsed) {
      shell.openExternal(parsed.href);
    }
    return { action: 'deny' };
  });

  // Comparacao estrita de origem contra bypass de prefixo (ex.: http://127.0.0.1:4760.evil.com)
  win.webContents.on('will-navigate', (event, url) => {
    const parsed = extrairUrlHttpSegura(url);
    if (!parsed) {
      event.preventDefault();
      return;
    }
    if (parsed.origin !== origemAutorizada) {
      event.preventDefault();
      shell.openExternal(parsed.href);
    }
  });

  win.loadURL(urlLocal).catch(erro => {
    if (encerrando || win.isDestroyed()) return;
    logger.error('Falha ao carregar a janela do Ayllu', { erro });
    return recuperarJanela();
  });
  win.on('closed', () => { janelaPrincipal = null; });
  return win;
}

async function encerrarTudo() {
  encerrando = true;
  segundoPlano?.encerrar();
  encerrarColaboracao?.();
  encerrarTerminal?.();
  return encerramento ??= Promise.resolve().then(() => serverModule?.encerrarServidorAyllu())
    .catch(erro => logger.error('Falha ao encerrar backend embarcado', { erro }));
}

const lockOk = app.requestSingleInstanceLock();
if (!lockOk) {
  app.quit();
} else {
  const falhaFatal = registrarFalhasFatais({ logger, encerrar: encerrarTudo, sair: codigo => app.exit(codigo) });
  app.on('second-instance', mostrarJanela);

  app.whenReady().then(async () => {
    try {
      if (process.platform === 'darwin') app.dock?.setIcon(path.join(APP_ROOT, 'build', 'icon-mac.png'));
      segundoPlano = criarSegundoPlano({ app, Menu, Tray, nativeImage, powerSaveBlocker, powerMonitor,
        dataDir, raiz:APP_ROOT, mostrar:mostrarJanela, logger,
        personalizado:!!process.env.AYLLU_DATA_DIR || process.env.AYLLU_SMOKE_TEST==='1' });
      const info = await iniciarBackendEmbutido();
      registrarCspSessao(info.porta);
      registrarIpcSeguranca();
      janelaPrincipal = criarJanelaPrincipal(info.url);

      // Modo opcional de autoteste headless para validacao automatizada de empacotamento
      if (process.env.AYLLU_SMOKE_TEST === '1') {
        setTimeout(async () => {
          await encerrarTudo();
          app.exit(process.exitCode ?? 0);
        }, 2500);
      }
    } catch (err) {
      falhaFatal('startup', err);
    }
  });

  app.on('activate', () => {
    if (janelaPrincipal) mostrarJanela();
    else if (!encerrando && BrowserWindow.getAllWindows().length === 0 && serverModule && segundoPlano) {
      janelaPrincipal = criarJanelaPrincipal(`http://127.0.0.1:${portaAtiva}`);
    }
  });

  app.on('before-quit', async (e) => {
    if (!encerrando) {
      e.preventDefault();
      await encerrarTudo();
      app.exit(process.exitCode ?? 0);
    }
  });

  app.on('window-all-closed', async () => {
    await encerrarTudo();
    app.quit();
  });
}
