import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {iniciarColaboracao} from '../collaboration/server.js';
import {abrirBancoAyllu} from '../build-ts/src/db/database.js';
import {criarConfigLimpa} from '../build-ts/src/config/settings.js';
import {gerarEquipePorPorte} from '../build-ts/src/config/project-presets.js';
const require=createRequire(import.meta.url);
const {_electron,expect}=require(process.env.AYLLU_PLAYWRIGHT_MODULE || '@playwright/test');

test('Duas janelas independentes compartilham atividade e respeitam pausa e revogação', {
  skip: !process.env.AYLLU_TEST_DESKTOP || process.platform==='win32',timeout:90000
},async t=>{
  const piloto=await iniciarColaboracao({arquivo:':memory:'});
  const raiz=fs.mkdtempSync(path.join(os.tmpdir(),'ayllu-equipe-'));
  const clientes=[],erros=[];
  async function cliente(id,nome) {
    const token=piloto.provisionar(id,nome);
    const dir=path.join(raiz,id), pasta=path.join(dir,'privado-local'),dataDir=path.join(dir,'dados');
    fs.mkdirSync(pasta,{recursive:true});
    const cfg=criarConfigLimpa();
    cfg.ambiente={...cfg.ambiente,extraPathCli:dir};
    fs.writeFileSync(path.join(dir,'codex'),`#!/bin/sh
for arg in "$@"; do
  if [ "$arg" = "exec" ]; then
    cat >/dev/null
    sleep 5
    echo '{"type":"item.completed","item":{"type":"agent_message","text":"resposta-privada"}}'
    exit 0
  fi
done
[ -t 0 ] || exit 1
echo "Pronto"
while IFS= read -r valor; do
  ayllu-equipe delegar "Eng. Frontend" "pedido-privado" > resultado
done
`,{mode:0o755});
    cfg.contas=[{id:'A',adapter:'cli',nome:'Codex',cliId:'codex',comando:'codex',args:[]}];
    cfg.projetos=[{id:'loja',lote:0,nome:'privado-local',pasta,porte:'agencia',agentes:gerarEquipePorPorte('agencia','loja','A','A')}];
    const db=abrirBancoAyllu({dataDir});
    db.salvarConfigCompleta(cfg); db.salvarOnboarding('pulado'); db.fechar();
    const app=await _electron.launch({executablePath:require('electron'),
      args:['--user-data-dir='+path.join(dir,'perfil'),'--use-mock-keychain','.'],
      env:{...process.env,AYLLU_DATA_DIR:dataDir},timeout:20000});
    const page=await app.firstWindow();
    clientes.push({app,page});
    page.on('pageerror',e=>{erros.push(e.message);console.log('UI',e.message);});
    const l=s=>page.locator(s);
    page.setDefaultTimeout(6500);
    await expect(l('#abertura')).toBeHidden({timeout:14000});
    await expect(l('#cli-panel')).toBeVisible();
    await expect(l('#chat-conversa')).toBeHidden();
    await expect(l('#chat-modo-chat')).toHaveCount(0);
    if (id === 'gabriel') {
      await l('#atlas-abrir').click();
      await l('[data-acao=partilhar]').click();
    } else {
      await l('#conta-abrir').click();
      await expect(l('#btn-fila')).toBeHidden();
      await page.keyboard.press('Escape');
      await expect(l('#equipe-ativa')).toBeInViewport();
      await l('#equipe-ativa').click();
      await l('#btn-salas-equipe').click();
    }
    await l('#equipe-avancado summary').click();
    await l('#equipe-url').fill(piloto.url);
    await l('#equipe-token').fill(token);
    await l('#equipe-login button').click();
    await expect(l('#equipe-criar')).toBeVisible();
    return {l,page,token,id};
  }
  const publicar=async c=>{
    await c.l('#equipe-agentes input[value=loja_ui2]').check();
    await c.l('#equipe-agentes input[type=text]:visible').fill(c.id==='gabriel'?'Ajustar o menu do catálogo':'Revisar contraste dos botões');
    await c.l('#equipe-publicar').click();
    await expect(c.l('#equipe-publicando')).toBeVisible();
  };
  try {
    const g=await cliente('gabriel','Gabriel');
    const a=await cliente('ana','Ana');
    await g.l('#equipe-nome').fill('Loja online');
    await g.l('#equipe-criar button').click();
    await g.l('#equipe-usuario').fill('ana');
    await g.l('#equipe-papel').selectOption('colaborador');
    await g.l('#equipe-convidar button').click();
    await expect(g.l('#equipe-segredo')).toBeVisible();
    const codigo=await g.l('#equipe-convite').inputValue();
    await a.l('#equipe-codigo').fill(codigo);
    await a.l('#equipe-entrar button').click();
    await expect(a.l('#equipe-convidar')).toBeHidden();
    await expect(a.l('#equipe-pessoas')).toContainText('Gabriel');
    await expect(a.l('#equipe-feed details')).toHaveCount(0);
    await expect(g.l('#equipe-copia')).toBeHidden();
    await expect(a.l('#equipe-copia')).toBeVisible();
    await expect(a.l('#equipe-projeto')).toHaveValue('');
    await a.l('#equipe-projeto').selectOption('loja');
    await expect(a.l('#equipe-copia')).toBeHidden();
    await publicar(a);
    await publicar(g);
    await expect(a.l('#equipe-feed details')).toHaveCount(2);
    await expect(g.l('#equipe-segredo')).toBeHidden();
    await g.l('#equipe-fechar').click();
    await g.l('[data-card-agente="loja_lider"]').click();
    await g.l('[data-cli-opcao="codex"] button.cli-new').click();
    await expect(g.l('#chat-conversa')).toBeHidden();
    await g.l('#cli-screen .xterm:visible').click();
    await g.page.keyboard.type('delegar');
    await g.page.keyboard.press('Enter');
    const remoto=a.l('#equipe-feed details').filter({hasText:'Gabriel'});
    await expect(remoto.locator('[data-estado=executando]')).toBeVisible({timeout:9000});
    await expect(remoto).toContainText('Ajustar o menu do catálogo');
    await remoto.locator('summary').click();
    if(process.env.AYLLU_ATLAS_SHOTS) await a.page.screenshot({path:path.join(process.env.AYLLU_ATLAS_SHOTS,'equipe.png'),scale:'css'});
    await expect(remoto.locator('[data-estado=concluido]')).toBeVisible({timeout:12000});
    await expect(remoto.locator('p')).toHaveCount(3);
    const me=await (await fetch(piloto.url+'/v1/me',{headers:{authorization:'Bearer '+a.token}})).json();
    const dados=await (await fetch(piloto.url+'/v1/salas/'+me.salas[0].id,{headers:{authorization:'Bearer '+a.token}})).text();
    expect(dados).not.toMatch(/privado-local|pedido-privado|resposta-privada|loja_ui2/);
    await g.l('#equipe-ativa').click();
    await g.l('#btn-salas-equipe').click();
    await g.l('#equipe-pausar').click();
    await expect(remoto.locator('[data-estado=pausado]')).toBeVisible();
    await g.l('#equipe-pausar').click();
    await g.l('#equipe-pessoas button').click();
    await expect(a.l('#equipe-painel')).toBeHidden({timeout:10000});
    await expect(a.l('#equipe-erro')).not.toBeEmpty();
    await g.l('#equipe-sair').click();
    await a.l('#equipe-sair').click();
    await g.l('#equipe-sala-nome').fill('Loja online');
    await g.l('#equipe-apelido').fill('Gabriel');
    await g.l('#equipe-rede').selectOption('internet');
    await expect(g.l('#equipe-rede-info')).toContainText('Para redes diferentes');
    await g.l('#equipe-rede').selectOption('local');
    await expect(g.l('#equipe-rede-info')).toContainText('mesmo Wi-Fi');
    if(process.env.AYLLU_ATLAS_SHOTS) await g.page.screenshot({path:path.join(process.env.AYLLU_ATLAS_SHOTS,'convite.png'),scale:'css'});
    await g.l('#equipe-gerar').click();
    await expect(g.l('#equipe-segredo')).toBeVisible();
    await expect(g.l('#equipe-usuario')).toBeHidden();
    // Exercita o botão sem substituir o conteúdo da área de transferência do computador.
    await g.page.evaluate(()=>Object.defineProperty(navigator.clipboard,'writeText',{value:async valor=>{window.linkTeste=valor;}}));
    await g.l('#equipe-copiar').click();
    await expect(g.l('#equipe-copiar')).toHaveText('Copiado');
    await a.l('#equipe-aba-entrar').click();
    await a.l('#equipe-link').fill(await g.page.evaluate(()=>window.linkTeste));
    await a.l('#equipe-visitante').fill('Ana');
    await a.l('#equipe-participar button').click();
    await expect(a.l('#equipe-pessoas')).toContainText('Gabriel');
    await expect(a.l('#equipe-publicacao')).toBeHidden();
    await expect(a.l('#equipe-copia')).toBeHidden();
    await expect(a.l('#equipe-convidar')).toBeHidden();
    await expect(g.l('#equipe-segredo')).toBeHidden();
    await g.l('#equipe-projeto').selectOption('loja');
    await publicar(g);
    await expect(a.l('#equipe-feed details')).toHaveCount(1);
    await expect(a.l('#equipe-feed')).toContainText('Ajustar o menu do catálogo');
    await g.l('#equipe-pessoas button').click();
    await expect(a.l('#equipe-inicio')).toBeVisible({timeout:10000});
    await g.l('#equipe-papel').selectOption('colaborador');
    await g.l('#equipe-convidar button').click();
    await expect(g.l('#equipe-segredo')).toBeVisible();
    await a.l('#equipe-link').fill(await g.l('#equipe-convite').inputValue());
    await a.l('#equipe-visitante').fill('Ana');
    await a.l('#equipe-participar button').click();
    const aviso=a.l('#equipe-copia');
    await expect(aviso).toContainText('O convite não baixa os arquivos');
    await expect(aviso).toBeInViewport();
    await expect(a.l('#equipe-mapa-projeto')).toHaveValue('');
    await expect(a.l('#equipe-projeto')).toHaveValue('');
    if(process.env.AYLLU_ATLAS_SHOTS) await a.page.screenshot({path:path.join(process.env.AYLLU_ATLAS_SHOTS,'colaborador.png'),scale:'css'});
    await aviso.getByRole('button',{name:'Adicionar pasta…'}).click();
    await expect(a.l('#modal-lote')).toBeVisible();
    await a.page.keyboard.press('Escape');
    await expect(a.l('#modal-lote')).toBeHidden();
    const copia=path.join(raiz,'ana','copia-da-loja');
    fs.mkdirSync(copia);
    await aviso.getByRole('button',{name:'Adicionar pasta…'}).click();
    await a.l('#lote-pasta').fill(copia);
    await a.l('#btn-confirmar-lote').click();
    await expect(a.l('#modal-lote')).toBeHidden();
    await expect(a.l('#equipe-projeto')).toContainText('copia-da-loja');
    await expect(a.l('#equipe-mapa-projeto')).toContainText('copia-da-loja');
    await expect(a.l('#equipe-publicar')).toBeDisabled();
    await aviso.getByRole('button',{name:'Escolher projeto local'}).click();
    await expect(a.l('#equipe-projeto')).toBeFocused();
    const idCopia=await a.l('#equipe-projeto option').filter({hasText:'copia-da-loja'}).getAttribute('value');
    await a.l('#equipe-projeto').selectOption(idCopia);
    await expect(aviso).toBeHidden();
    await a.l('#equipe-projeto').selectOption('');
    await expect(aviso).toBeVisible();
    await a.l('#equipe-projeto').selectOption('loja');
    await expect(aviso).toBeHidden();
    await publicar(a);
    await expect(g.l('#equipe-feed details')).toHaveCount(2);
    if(process.env.AYLLU_ATLAS_SHOTS) await g.page.screenshot({path:path.join(process.env.AYLLU_ATLAS_SHOTS,'sala.png'),scale:'css'});
    await g.l('#equipe-sair').click();
    await g.l('#equipe-encerrar').click();
    await expect(g.l('#equipe-inicio')).toBeVisible();
    await expect(a.l('#equipe-inicio')).toBeVisible({timeout:9000});
    await expect(a.l('#equipe-erro')).toContainText('encerrou');
    expect(erros).toEqual([]);
  } catch(e) {
    for(const {page} of clientes){
      console.log(await page.locator('#equipe-erro').textContent().catch(()=>''));
      console.log(await page.locator('#equipe-feed').textContent().catch(()=>''));
    }
    throw e;
  } finally {
    for(const {app} of clientes) await app.close();
    await piloto.fechar();
    fs.rmSync(raiz,{recursive:true,force:true});
  }
});
