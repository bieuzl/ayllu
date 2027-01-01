import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { criarConfigLimpa } from '../build-ts/src/config/settings.js';
import { gerarEquipePorPorte } from '../build-ts/src/config/project-presets.js';

const require = createRequire(import.meta.url);
const { _electron, expect } = require(process.env.AYLLU_PLAYWRIGHT_MODULE || '@playwright/test');

test('Uso mostra o menor saldo, leva a equipe ao dormitório e reage à troca e à renovação', {
  skip: process.platform === 'win32' || !process.env.AYLLU_TEST_DESKTOP, timeout: 70000
}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-dormitorio-'));
  t.after(() => fs.rmSync(dir, { recursive:true, force:true }));
  const dataDir = path.join(dir,'dados'), pasta = path.join(dir,'loja');
  fs.mkdirSync(pasta);
  const renovar = fracao => fs.writeFileSync(path.join(dir,'saldo.json'), JSON.stringify({
    status:'SUCCESS', command:{name:'usage', data:{groups:[{name:'Gemini Models', buckets:[
      {id:'gemini-5h', name:'Sessão', window:'5h', remaining_fraction:fracao, reset_time:new Date(Date.now()+18000000).toISOString()}
    ]}]}}
  }));
  renovar(0);
  fs.writeFileSync(path.join(dir,'agy'), `#!/bin/sh
[ "$1" = usage ] && cat "$(dirname "$0")/saldo.json"
`, {mode:0o755});
  fs.writeFileSync(path.join(dir,'codex'), `#!/bin/sh
if [ "$1" = app-server ]; then
  read -r init
  echo '{"id":1,"result":{}}'
  read -r ready
  read -r usage
  echo '{"id":2,"result":{"rateLimits":{"primary":{"usedPercent":26,"windowDurationMins":300}}}}'
elif [ -t 0 ]; then
  echo "Sessão de teste"
  cat
fi
`, {mode:0o755});
  const cfg = criarConfigLimpa();
  cfg.ambiente.extraPathCli = dir;
  cfg.contas = [
    {id:'A',adapter:'cli',nome:'Antigravity',cliId:'agy',comando:'agy',args:[]},
    {id:'B',adapter:'cli',nome:'OpenAI Codex',cliId:'codex',comando:'codex',args:[]}
  ];
  const agentes = gerarEquipePorPorte('agencia','loja','A','A');
  cfg.projetos = [{id:'loja',nome:'Loja Aurora',lote:0,pasta,porte:'agencia',agentes}];
  const db = abrirBancoAyllu({dataDir});
  db.salvarConfigCompleta(cfg);
  db.salvarOnboarding('pulado');
  db.fechar();
  const app = await _electron.launch({
    executablePath:require('electron'),
    args:['--user-data-dir='+path.join(dir,'perfil'), ...(process.platform==='darwin' ? ['--use-mock-keychain'] : []),'.'],
    env:{...process.env,AYLLU_DATA_DIR:dataDir,PATH:dir+path.delimiter+process.env.PATH}
  });
  t.after(() => app.close());
  const page = await app.firstWindow();
  const erros = [];
  page.on('pageerror',e=>erros.push(e.message));
  page.setDefaultTimeout(8000);
  const l = s=>page.locator(s);
  const botao = l('#btn-topbar-uso'), dormindo=l('[data-card-agente][data-estado=dormindo]');
  const foto = async nome => {
    if (process.env.AYLLU_ATLAS_SHOTS) await page.screenshot({path:path.join(process.env.AYLLU_ATLAS_SHOTS,nome+'.png'),scale:'css',animations:'disabled'});
  };
  await expect(l('#abertura')).toBeHidden({timeout:15000});
  await expect(botao).toHaveAttribute('data-cota','esgotada',{timeout:10000});
  await expect(dormindo).toHaveCount(agentes.length);
  await l('#btn-toggle-chat').click();
  const sala=l('.mini-planta button').filter({hasText:'Pausa'});
  await sala.click();
  await expect(sala.locator('span')).toHaveText(String(agentes.length),{timeout:22000});
  // A contagem muda ao cruzar a porta, antes de todos chegarem aos leitos.
  await expect(l('#lista-salas [data-estado=dormindo]')).toHaveCount(agentes.length);
  if (process.env.AYLLU_ATLAS_SHOTS) await page.waitForTimeout(3300);
  await foto('beliches');
  await botao.click();
  await expect(l('.uso-reserva')).toContainText('Antigravity');
  await expect(l('.uso-janela[data-cota=normal]')).toContainText('74%');
  await foto('uso');
  await l('#pop-uso-fechar').click();
  const lider=l('[data-card-agente=loja_lider]');
  await lider.click();
  await l('[data-cli-opcao=codex] .cli-new').click();
  await expect(lider).not.toHaveAttribute('data-estado','dormindo');
  await expect(dormindo).toHaveCount(agentes.length-1);
  // Respeita o intervalo de consulta da CLI. Abrir Uso solicita uma leitura.
  for (const [saldo,nivel] of [[.12,'baixa'],[.35,'media'],[.95,'normal']]) {
    renovar(saldo);
    await expect(async()=>{
      if (await l('#pop-uso').isVisible()) await l('#pop-uso-fechar').click();
      await botao.click();
      await expect(botao).toHaveAttribute('data-cota',nivel,{timeout:1100});
    }).toPass({timeout:12500,intervals:[700,1200,2000]});
    await expect(dormindo).toHaveCount(0);
    if (nivel === 'baixa') {
      await expect(l('#acao-status')).toContainText('Antigravity');
      await expect(l('#acao-status')).toContainText('12%');
    }
    await foto('uso-'+nivel);
  }
  await expect(l('#uso-saldo')).toHaveText('74%');
  expect(erros).toEqual([]);
});
