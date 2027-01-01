import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const preferencias = z.strictObject({ ativo: z.boolean(), manterAcordado: z.boolean() });
const alteracao = preferencias.extend({ iniciarComSistema: z.boolean() }).partial();
const padrao = { ativo:true, manterAcordado:false };

// Marca monocromática para as barras clara e escura do macOS.
function iconeMenu(nativeImage, raiz, plataforma) {
  if (plataforma !== 'darwin') {
    return nativeImage.createFromPath(path.join(raiz,'build','icon.png')).resize({width:18,height:18});
  }
  const marca = [
    '       ##       ',
    '      ####      ',
    '      ####      ',
    '     ######     ',
    '     ##  ##     ',
    '    ###  ###    ',
    '    ##    ##    ',
    '   ###    ###   ',
    '   ##########   ',
    '  ############  ',
    '  ###      ###  ',
    ' ###        ### ',
    ' ###        ### ',
    '##            ##'
  ];
  const pixels = Buffer.alloc(18 * 18 * 4);
  marca.forEach((linha,y)=>[...linha].forEach((p,x)=>{
    if (p==='#') pixels[((y+2)*18+x+1)*4+3]=255;
  }));
  const img = nativeImage.createFromBitmap(pixels,{width:18,height:18});
  img.setTemplateImage(true);
  return img;
}

export function criarSegundoPlano({ app, Tray, Menu, nativeImage, powerMonitor, powerSaveBlocker,
  dataDir, raiz, mostrar, logger, plataforma = process.platform, personalizado = false }) {
  const arquivo = path.join(dataDir,'segundo-plano.json');
  const podeIniciarComSistema = app.isPackaged && !personalizado && ['win32','darwin'].includes(plataforma);
  const loginArgs = plataforma==='win32' ? {path:process.execPath,args:['--ayllu-login']} : {};
  const login = () => podeIniciarComSistema ? app.getLoginItemSettings(loginArgs) : {};
  const inicioOculto = podeIniciarComSistema && (plataforma === 'darwin'
    ? login().wasOpenedAtLogin : process.argv.includes('--ayllu-login'));
  let config = padrao, bandeja, bloqueio;
  try {
    if (fs.existsSync(arquivo)) config = preferencias.parse(JSON.parse(fs.readFileSync(arquivo,'utf8')));
  } catch {
    logger.warn('Preferências de segundo plano inválidas. Modo desativado.');
    config = { ...padrao, ativo:false };
  }

  function energia() {
    const manter = config.ativo && config.manterAcordado && !powerMonitor.isOnBatteryPower();
    if (manter && bloqueio===undefined) bloqueio=powerSaveBlocker.start('prevent-app-suspension');
    if (!manter && bloqueio!==undefined) {
      powerSaveBlocker.stop(bloqueio);
      bloqueio=undefined;
    }
  }
  function prepararBandeja() {
    if (bandeja) return;
    const tray = new Tray(iconeMenu(nativeImage, raiz, plataforma));
    try {
      tray.setToolTip('Ayllu');
      const ingles=app.getLocale().startsWith('en');
      tray.setContextMenu(Menu.buildFromTemplate([
        { label: ingles?'Open Ayllu':'Abrir Ayllu', click:mostrar },
        { type:'separator' },
        { label: ingles?'Quit Ayllu and stop tasks':'Sair do Ayllu e parar tarefas', click:()=>app.quit() }
      ]));
      if (plataforma!=='darwin') tray.on('click',mostrar);
      bandeja=tray;
    } catch (e) { tray.destroy(); throw e; }
  }
  function removerBandeja() {
    bandeja?.destroy();
    bandeja=undefined;
  }
  if (config.ativo) {
    try { prepararBandeja(); }
    catch {
      logger.warn('Bandeja indisponível. A janela permanecerá visível ao iniciar.');
      config={...padrao,ativo:false};
    }
  }
  energia();
  for (const evento of ['on-ac','on-battery','resume']) powerMonitor.on(evento,energia);

  function estado() {
    const item=login();
    return { ...config, podeIniciarComSistema,
      iniciarComSistema: !!item.openAtLogin && item.executableWillLaunchAtLogin!==false };
  }
  function configurar(pedido) {
    if (pedido===undefined) return estado();
    const {iniciarComSistema,...mudancas} = alteracao.parse(pedido);
    if (iniciarComSistema!==undefined) {
      if (!podeIniciarComSistema || Object.keys(mudancas).length) throw new Error('Inicialização indisponível.');
      app.setLoginItemSettings({...loginArgs,openAtLogin:iniciarComSistema});
      return estado();
    }
    const nova = {...config,...mudancas};
    if (!nova.ativo) nova.manterAcordado=false;
    if (nova.ativo) prepararBandeja();
    const tmp = arquivo+'.'+randomUUID()+'.tmp';
    try {
      fs.writeFileSync(tmp,JSON.stringify(nova),{mode:0o600,flag:'wx',flush:true});
      fs.renameSync(tmp,arquivo);
    } catch (e) {
      if (!config.ativo) removerBandeja();
      fs.rmSync(tmp,{force:true});
      throw e;
    }
    config=nova;
    if (!nova.ativo) { mostrar(); removerBandeja(); }
    energia();
    return estado();
  }
  function encerrar() {
    for (const evento of ['on-ac','on-battery','resume']) powerMonitor.off(evento,energia);
    if (bloqueio!==undefined) powerSaveBlocker.stop(bloqueio);
    bloqueio=undefined;
    removerBandeja();
  }
  return { configurar, encerrar, inicioOculto:inicioOculto && config.ativo, ativo:()=>!!bandeja && config.ativo };
}
