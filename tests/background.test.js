import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { criarSegundoPlano } from '../electron/segundo-plano.js';

function simular(t, personalizado=false) {
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'ayllu-energia-'));
  t.after(()=>fs.rmSync(dataDir,{recursive:true,force:true}));
  const energia = new EventEmitter();
  const sistema = { bateria:false, login:false, bloqueios:0, exibicoes:0, bandejas:0 };
  energia.isOnBatteryPower=()=>sistema.bateria;
  const app={
    isPackaged:true, getLocale:()=>'pt-BR',
    getLoginItemSettings:()=>({openAtLogin:sistema.login,wasOpenedAtLogin:sistema.login}),
    setLoginItemSettings:({openAtLogin})=>{ sistema.login=openAtLogin; }
  };
  class Tray {
    constructor(){sistema.bandejas++;}
    setToolTip(){}
    setContextMenu(){}
    destroy(){sistema.bandejas--;}
  }
  const iniciar=()=>criarSegundoPlano({
    app,Tray,personalizado,plataforma:'darwin',dataDir,raiz:dataDir,
    Menu:{buildFromTemplate:menu=>menu}, nativeImage:{createFromBitmap:()=>({setTemplateImage(){}})},
    mostrar:()=>sistema.exibicoes++,logger:{warn(){}},powerMonitor:energia,
    powerSaveBlocker:{
      start(tipo){assert.equal(tipo,'prevent-app-suspension'); sistema.bloqueios++; return 0;},
      stop(id){assert.equal(id,0); sistema.bloqueios--;}
    }
  });
  return {iniciar,energia,sistema};
}

test('Segundo plano · login só por escolha e repouso liberado na bateria e ao sair',t=>{
  const {iniciar,energia,sistema}=simular(t);
  const bg=iniciar();
  assert.equal(bg.ativo(),true);
  assert.equal(bg.inicioOculto,false);
  assert.equal(bg.configurar().iniciarComSistema,false);
  assert.equal(sistema.bloqueios,0);
  assert.throws(()=>bg.configurar({ativo:'sim'}));
  assert.throws(()=>bg.configurar({desconhecido:true}));
  bg.configurar({iniciarComSistema:true});
  bg.configurar({manterAcordado:true});
  assert.equal(sistema.bloqueios,1);
  sistema.bateria=true; energia.emit('on-battery');
  assert.equal(sistema.bloqueios,0);
  sistema.bateria=false; energia.emit('on-ac'); energia.emit('resume');
  assert.equal(sistema.bloqueios,1);
  bg.encerrar();
  assert.equal(sistema.bloqueios,0);
  assert.equal(energia.listenerCount('resume'),0);
  const novo=iniciar();
  assert.equal(novo.inicioOculto,true);
  assert.equal(sistema.bloqueios,1);
  assert.equal(novo.configurar({ativo:false}).manterAcordado,false);
  assert.equal(sistema.bloqueios,0);
  assert.equal(sistema.bandejas,0);
  assert.equal(sistema.exibicoes,1);
  novo.encerrar();
});

test('Segundo plano · um perfil de teste não pode ativar o login real',t=>{
  const {iniciar,sistema}=simular(t,true);
  const bg=iniciar();
  assert.equal(bg.configurar().podeIniciarComSistema,false);
  assert.throws(()=>bg.configurar({iniciarComSistema:true}));
  assert.equal(sistema.login,false);
  bg.encerrar();
});
