import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { criarConfigLimpa } from '../build-ts/src/config/settings.js';
import { gerarEquipePorPorte } from '../build-ts/src/config/project-presets.js';

const require = createRequire(import.meta.url);
const { _electron, expect } = require(process.env.AYLLU_PLAYWRIGHT_MODULE || '@playwright/test');

test('Sala direta no Mac mantém acesso e permissões após reiniciar, sem republicar atividade', {
  skip: !process.env.AYLLU_TEST_DESKTOP || process.platform !== 'darwin', timeout: 110000
}, async t => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(),'ayllu-retomar-'));
  const abertos = new Set(), erros = [];
  t.after(async () => {
    for (const app of abertos) await app.close();
    fs.rmSync(raiz, {recursive:true, force:true});
  });
  const perfil = id => path.join(raiz,id);
  const arquivo = id => path.join(perfil(id),'dados','sala-direta.bin');
  const iniciar = async id => {
    const dir = perfil(id), dataDir = path.join(dir,'dados');
    if (!fs.existsSync(dir)) {
      const cfg=criarConfigLimpa();
      cfg.contas=[];
      cfg.projetos=['loja','outro'].map((nome,lote)=>{
        const pasta=path.join(dir,nome);
        fs.mkdirSync(pasta,{recursive:true});
        return {id:nome,lote,nome,pasta,porte:'agencia',agentes:gerarEquipePorPorte('agencia',nome,'','')};
      });
      const banco=abrirBancoAyllu({dataDir});
      banco.salvarConfigCompleta(cfg);
      banco.salvarOnboarding('pulado');
      banco.fechar();
    }
    const app=await _electron.launch({executablePath:require('electron'),
      args:['--user-data-dir='+path.join(dir,'perfil'),'--lang=pt-BR',...(process.env.AYLLU_COFRE_REAL==='1'?[]:['--use-mock-keychain']),'.'],
      env:{...process.env, AYLLU_DATA_DIR:dataDir},timeout:24000});
    abertos.add(app);
    const page=await app.firstWindow();
    page.on('pageerror',e=>erros.push(e.message));
    page.setDefaultTimeout(8500);
    const l=sel=>page.locator(sel);
    const shot=async nome=>{
      if (process.env.AYLLU_ATLAS_SHOTS) await page.screenshot({path:path.join(process.env.AYLLU_ATLAS_SHOTS,nome+'.png'),scale:'css'});
    };
    await expect(l('#abertura')).toBeHidden({timeout:15000});
    await expect(l('#cli-panel')).toBeVisible();
    await l('#equipe-ativa').click();
    await l('#btn-salas-equipe').click();
    return {app,page,l,shot,fechar:async()=>{await app.close();abertos.delete(app);}};
  };
  const publicar=async c=>{
    await c.l('#equipe-projeto').selectOption('loja');
    await c.l('#equipe-agentes input[value=loja_ui2]').check();
    await c.l('#equipe-agentes input[type=text]:visible').fill('Menu do catálogo');
    await c.l('#equipe-publicar').click();
    await expect(c.l('#equipe-publicando')).toBeVisible();
  };
  let host=await iniciar('host'), visita=await iniciar('visita');
  await host.l('#equipe-sala-nome').fill('Loja Aurora');
  await host.l('#equipe-apelido').fill('Gabriel');
  await host.l('#equipe-lembrar-host').check();
  await host.l('#equipe-gerar').click();
  const convite=await host.l('#equipe-convite').inputValue();
  await visita.l('#equipe-aba-entrar').click();
  await visita.l('#equipe-link').fill(convite);
  await visita.l('#equipe-visitante').fill('Ana');
  await visita.l('#equipe-lembrar-visita').check();
  if (process.env.AYLLU_COFRE_REAL !== '1') {
    // Simula falha pontual do cofre apenas para o registro deste convidado.
    await visita.app.evaluate(({safeStorage})=>{
      const gravar=safeStorage.encryptString;
      safeStorage.encryptString=function(texto) {
        if (texto.includes('"modo":"participar"')) {
          safeStorage.encryptString=gravar;
          throw new Error('Falha de teste');
        }
        return gravar.call(this,texto);
      };
    });
    await visita.l('#equipe-participar button').click();
    await expect(visita.l('#equipe-erro')).toContainText('Peça outro convite');
    expect(fs.existsSync(arquivo('visita'))).toBe(false);
    await expect(host.l('#equipe-segredo')).toBeHidden();
    await host.l('#equipe-convidar button').click();
    await expect(host.l('#equipe-segredo')).toBeVisible();
    await visita.l('#equipe-link').fill(await host.l('#equipe-convite').inputValue());
  }
  await visita.l('#equipe-participar button').click();
  await expect(visita.l('#equipe-pessoas')).toContainText('Gabriel');
  await expect(visita.l('#equipe-publicacao')).toBeHidden();
  await expect(visita.l('#equipe-copia')).toBeHidden();
  await host.l('#equipe-pessoas select').selectOption('colaborador');
  await expect(visita.l('#equipe-publicacao')).toBeVisible();
  await expect(visita.l('#equipe-copia')).toBeVisible();
  await publicar(visita);
  await expect(host.l('#equipe-feed')).toContainText('Menu do catálogo');
  await host.shot('equipe-permissoes');
  await host.l('#equipe-fechar').click();
  await expect(host.l('#mapa-equipe-abrir')).toBeVisible();
  await expect(host.l('#mapa-equipe-abrir')).toContainText('Ana');
  await host.shot('equipe-mapa');
  await host.l('#sel-projeto-hud').click();
  await host.l('[data-abrir-projeto=outro]').click();
  await expect(host.l('#mapa-equipe-abrir')).toBeHidden();
  await host.l('#sel-projeto-hud').click();
  await host.l('[data-abrir-projeto=loja]').click();
  await host.l('#mapa-equipe-abrir').click();
  await host.l('#equipe-pessoas select').selectOption('observador');
  await expect(visita.l('#equipe-publicacao')).toBeHidden();
  await expect(visita.l('#equipe-copia')).toBeHidden();
  await expect(host.l('#mapa-equipe-abrir')).toBeHidden();
  for(const id of ['host','visita']) {
    const dados=fs.readFileSync(arquivo(id));
    expect(dados.toString()).not.toMatch(/Gabriel|Ana|Loja Aurora|Menu do catálogo|semente/);
    expect(fs.statSync(arquivo(id)).mode & 0o777).toBe(0o600);
  }
  await host.fechar();
  await expect(visita.l('#equipe-repetir')).toBeVisible({timeout:16000});
  host=await iniciar('host');
  await expect(host.l('#equipe-salva')).toContainText('Loja Aurora');
  await expect(host.l('#equipe-lembrar-host')).toBeHidden();
  await host.shot('equipe-retomada');
  await host.l('#equipe-retomar').click();
  await expect(host.l('#equipe-pessoas')).toContainText('Ana');
  await expect(visita.l('#equipe-repetir')).toBeHidden({timeout:16000});
  await expect(visita.l('#equipe-painel')).toBeVisible();
  await visita.fechar();
  visita=await iniciar('visita');
  await visita.l('#equipe-retomar').click();
  await expect(visita.l('#equipe-pessoas')).toContainText('Gabriel');
  await expect(visita.l('#equipe-publicacao')).toBeHidden();
  await expect(visita.l('#equipe-feed details')).toHaveCount(0);
  await host.l('#equipe-pessoas button').click();
  await expect(visita.l('#equipe-inicio')).toBeVisible({timeout:10000});
  expect(fs.existsSync(arquivo('visita'))).toBe(false);
  await host.l('#equipe-convidar button').click();
  await expect(host.l('#equipe-segredo')).toBeVisible();
  await visita.l('#equipe-aba-entrar').click();
  await visita.l('#equipe-link').fill(await host.l('#equipe-convite').inputValue());
  await visita.l('#equipe-visitante').fill('Ana');
  await visita.l('#equipe-participar button').click();
  await expect(host.l('#equipe-pessoas')).toContainText('Ana');
  await visita.l('#equipe-sair').click();
  await expect(visita.l('#equipe-confirmar')).toContainText('outro convite');
  await visita.l('#equipe-encerrar').click();
  await expect(host.l('#equipe-pessoas')).not.toContainText('Ana');
  await host.l('#equipe-sair').click();
  await host.l('#equipe-encerrar').click();
  await expect(host.l('#equipe-inicio')).toBeVisible();
  expect(fs.existsSync(arquivo('host'))).toBe(false);
  expect(erros).toEqual([]);
});
