import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { iniciarColaboracao } from '../collaboration/server.js';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { criarConfigLimpa } from '../build-ts/src/config/settings.js';
import { gerarEquipePorPorte } from '../build-ts/src/config/project-presets.js';

const require = createRequire(import.meta.url);
const { _electron, expect } = require(process.env.AYLLU_PLAYWRIGHT_MODULE || '@playwright/test');
const demo = process.env.AYLLU_CODIGO_DEMO === '1';
const inspecao = process.env.AYLLU_INSPECAO === '1';
const delegacao = process.env.AYLLU_DELEGACAO === '1';
const coordenacao = delegacao || process.env.AYLLU_COORDENACAO === '1';
const resumo = 'Atualize a categoria no catálogo do frontend';
const direta = !demo && process.env.AYLLU_CODIGO_DIRETO === '1';
const comum = 'src/catalogo.ts';
const repositorio = 'aurora-lab/vitrine';
const aguardar = { timeout: 12000 };

// Ambos os clones saem do mesmo commit local. As URLs HTTPS e SSH de exemplo
// só servem para verificar se o Ayllu reconhece a mesma origem nas duas formas.
function ambiente(home) {
  return {
    HOME: home, PATH: process.env.PATH, TMPDIR: os.tmpdir(), LANG: 'pt_BR.UTF-8',
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ALLOW_PROTOCOL: 'file',
    GIT_TERMINAL_PROMPT: '0', GH_CONFIG_DIR: path.join(home, '.gh')
  };
}

function git(cwd, ...args) {
  return execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
    cwd, env: ambiente(cwd), encoding:'utf8', timeout: 8000
  }).trim();
}

function prepararOrigem(raiz) {
  const base = path.join(raiz, 'base');
  fs.mkdirSync(path.join(base, 'src'), { recursive:true });
  git(base, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(base, comum), 'export const categoria = "livros";\n');
  git(base, 'add', comum);
  git(base, '-c', 'user.name=Ayllu', '-c', 'user.email=teste@example.invalid',
    'commit', '-qm', 'Catálogo inicial');
  return base;
}

function copiarProjeto(base, dir, pessoa, id, lote) {
  const pasta = path.join(dir, id);
  const nome = id === 'loja' ? 'Loja Aurora' : 'Estoque';
  const origem = id === 'loja' ? repositorio : 'aurora-lab/estoque';
  const host = pessoa === 'gabriel';
  git(dir, 'clone', '-q', '--no-hardlinks', base, pasta);
  git(pasta, 'remote', 'set-url', 'origin', host
    ? 'https://github.com/' + origem.toUpperCase() + '.git' : 'git@github.com:' + origem + '.git');
  git(pasta, 'switch', '-qc', host ? 'feat/filtros' : 'feat/busca');
  fs.appendFileSync(path.join(pasta, comum), '// conteudo-privado-' + pessoa + '\n');
  const modulo = coordenacao ? "import { categoria } from './catalogo';\nexport const padrao = categoria;\n" : 'export {};\n';
  fs.writeFileSync(path.join(pasta, 'src', host ? 'filtros.ts' : 'busca.ts'), modulo);
  fs.writeFileSync(path.join(pasta, '.env'), 'EXEMPLO=valor-privado-local\n');
  if (inspecao) {
    fs.mkdirSync(path.join(pasta,'src','catalogo'));
    fs.writeFileSync(path.join(pasta,'src','catalogo','filtros.ts'),[
      'export function filtrarProdutos(produtos: Produto[], termo: string) {',
      '  const busca = termo.trim();',
      '',
      '  return produtos.filter(produto => {',
      '    const nome = produto.nome;',
      '    return nome.includes(busca);',
      '  });',
      '}',
      '',
      'export function categorias(produtos: Produto[]) {',
      '  return [...new Set(produtos.map(p => p.categoria))];',
      '}'
    ].join('\n'));
  }
  const conta = coordenacao ? 'A' : '';
  return { id, nome, pasta, lote, porte:'agencia', agentes:gerarEquipePorPorte('agencia',id,conta,conta) };
}

function instalarCliDeTeste(bin) {
  // A CLI de teste recusa gravações fora das worktrees descartáveis.
  const cli = path.join(bin,'codex');
  fs.writeFileSync(cli,`#!/bin/sh
set -eu
case " $* " in
  *" exec "*)
    cat >/dev/null
    perfil=$(cd "$(dirname "$0")/.." && pwd -P)
    case "$(pwd -P)" in "$perfil/Ayllu Worktrees/"*/run_*) ;; *) exit 1 ;; esac
    printf '%s\\n' 'export const categoria = "livros coordenados";' > src/catalogo.ts
    echo '{"type":"item.completed","item":{"type":"agent_message","text":"Catálogo atualizado na tarefa isolada."}}'
    ;;
  *) echo 'codex-cli 0.99.0' ;;
esac
`,{mode:0o700});
  return {id:'A',adapter:'cli',nome:'Codex de teste',cliId:'codex',comando:cli,args:[]};
}

async function selecionarCatalogo(p) {
  await p.l('#equipe-aba-coordenacao').click();
  await p.l('#coord-agente').selectOption('loja_ui2');
  const marcados = p.l('#coord-arquivos input[value]:checked');
  const catalogo = p.l('#coord-arquivos input[value="' + comum + '"]');
  await expect(catalogo).toBeEnabled(aguardar);
  for (const outro of await p.l('#coord-arquivos input[value]:enabled:not([value="' + comum + '"])').all()) {
    await outro.setChecked(false);
  }
  await catalogo.setChecked(true);
  await expect(marcados).toHaveCount(1);
  await expect(marcados).toHaveValue(comum);
  await expect(p.l('#coord-arquivos')).not.toContainText('.env');
}

function pastasDeTrabalho(projeto) {
  return git(projeto,'worktree','list','--porcelain','-z').split('\0')
    .filter(s=>s.startsWith('worktree ')).map(s=>s.slice('worktree '.length));
}

async function validarEntregaIsolada(visita, raiz) {
  const projeto = path.join(raiz,'ana','loja');
  const arquivo = path.join(projeto,comum);
  const original = fs.readFileSync(arquivo,'utf8');
  await visita.l(delegacao ? '#deleg-recebidas [data-iniciar]' : '#coord-minhas [data-iniciar]').click();
  await expect(visita.l('#ficha-agente')).toHaveValue('loja_ui2',aguardar);
  await expect(visita.l('#ficha-momento')).toHaveValue('agora');
  if (delegacao) {
    await expect(visita.l('#ficha-pedido')).toHaveValue(resumo);
    await expect(visita.l('#ficha-reserva')).toContainText(comum);
    await expect(visita.l('#ficha-comando')).toHaveValue('git diff --check HEAD');
    expect(pastasDeTrabalho(projeto)).toHaveLength(1);
  } else {
    await visita.l('#ficha-pedido').fill('Edite src/catalogo.ts e src/filtros.ts.');
    await visita.l('#ficha-iniciar').click();
    await expect(visita.l('#fichas-feedback')).toContainText('src/filtros.ts já está reservado por Gabriel',aguardar);
    await visita.l('#ficha-pedido').fill('Atualize a categoria no arquivo src/catalogo.ts.');
  }
  await visita.l('#ficha-iniciar').click();
  await expect(visita.l('.ficha-estado')).toHaveText('Em revisão',aguardar);
  const worktrees = pastasDeTrabalho(projeto);
  expect(worktrees).toHaveLength(2);
  const isolada = worktrees.find(p=>p!==fs.realpathSync(projeto));
  expect(isolada).toBeTruthy();
  expect(git(isolada,'branch','--show-current')).toMatch(/^ayllu\/run_/);
  expect(git(isolada,'diff','--name-only')).toBe(comum);
  expect(fs.readFileSync(path.join(isolada,comum),'utf8')).toBe('export const categoria = "livros coordenados";\n');
  expect(fs.readFileSync(arquivo,'utf8')).toBe(original);
  if (delegacao) return;
  await visita.l('#fichas-fechar').click();
  await visita.l('#equipe-ativa').click();
  await visita.l('#btn-salas-equipe').click();
  await visita.l('#equipe-aba-coordenacao').click();
}

test((inspecao ? 'Inspeção · leitura, notas por linha e cópia local em ' : delegacao ? 'Delegação · recomendação, aceite local, isolamento e conclusão em ' :
  coordenacao ? 'Coordenação · fila, promoção e tarefa isolada em ' : 'Código em equipe · GitHub, sobreposição, parecer e revogação em ') +
  (direta ? 'sala direta' : 'servidor local'), {
  skip: !process.env.AYLLU_TEST_DESKTOP || process.platform === 'win32',
  timeout: demo ? Infinity : 135000
}, async t => {
  const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'ayllu-codigo-')));
  const apps = new Set(), erros = [];
  let piloto;
  t.after(async () => {
    try {
      await Promise.all([...apps].map(app => app.close()));
    } finally {
      await piloto?.fechar();
      fs.rmSync(raiz,{ recursive:true, force:true });
    }
  });
  if (!direta) piloto = await iniciarColaboracao({arquivo:':memory:'});
  const base = prepararOrigem(raiz);

  async function abrir(pessoa, nome) {
    const dir = path.join(raiz,pessoa), dataDir = path.join(dir,'dados');
    fs.mkdirSync(dir);
    const cfg = criarConfigLimpa();
    cfg.contas = [];
    // Reproduz o formato do GitHub sem consultar uma conta ou repositório externo.
    const prs = [
      {number:42,headRefName:'feat/filtros',reviewDecision:'REVIEW_REQUIRED'},
      {number:48,headRefName:'feat/busca',reviewDecision:'APPROVED'}
    ].map(pr=>({...pr,state:'OPEN',baseRefName:'main',headRefOid:git(base,'rev-parse','HEAD'),
      isCrossRepository:false,isDraft:false}));
    const simulacao = {data:{repository:{nameWithOwner:repositorio,pullRequests:{pageInfo:{hasNextPage:false}, nodes:prs}}}};
    const bin = path.join(dir,'bin');
    fs.mkdirSync(bin);
    if (coordenacao) cfg.contas = [instalarCliDeTeste(bin)];
    cfg.ambiente = {...cfg.ambiente, extraPathCli:bin};
    fs.writeFileSync(path.join(bin,'gh'),`#!/bin/sh
[ "$1" = "api" ] && [ "$2" = "graphql" ] || exit 1
echo ok > "${dir}/consulta"
cat <<'MOCK'
${JSON.stringify(simulacao)}
MOCK
`,{mode:0o700});
    cfg.projetos = [copiarProjeto(base,dir,pessoa,'loja',0)];
    if (pessoa === 'ana') cfg.projetos.push(copiarProjeto(base,dir,pessoa,'estoque',1));
    const banco = abrirBancoAyllu({dataDir});
    try {
      banco.salvarConfigCompleta(cfg);
      banco.salvarOnboarding('pulado');
      banco.salvarPreferenciasAtualizacao({autoCheckUpdates:false});
    } finally { banco.fechar(); }
    const app = await _electron.launch({
      executablePath:require('electron'),
      args:['--user-data-dir=' + path.join(dir,'perfil'),'--use-mock-keychain','.'],
      env:{...ambiente(dir), AYLLU_TEST_DESKTOP:process.env.AYLLU_TEST_DESKTOP, PATH:bin + path.delimiter + process.env.PATH, AYLLU_DATA_DIR:dataDir}, timeout:24000
    });
    apps.add(app);
    app.once('close', () => apps.delete(app));
    const page = await app.firstWindow();
    page.on('pageerror', e => erros.push(e.message));
    page.setDefaultTimeout(12000);
    const l = seletor => page.locator(seletor);
    await expect(l('#abertura')).toBeHidden({timeout:15000});
    await expect(l('#cli-panel')).toBeVisible(aguardar);
    await l('#equipe-ativa').click();
    await l('#btn-salas-equipe').click();
    const token = piloto?.provisionar(pessoa,nome);
    if (piloto) {
      await l('#equipe-avancado summary').click();
      await l('#equipe-url').fill(piloto.url);
      await l('#equipe-token').fill(token);
      await l('#equipe-login button').click();
      await expect(l('#equipe-criar')).toBeVisible();
    }
    return {app, page, l, token};
  }

  const host = await abrir('gabriel','Gabriel');
  const visita = await abrir('ana','Ana');
  if (direta) {
    await host.l('#equipe-sala-nome').fill('Loja Aurora');
    await host.l('#equipe-apelido').fill('Gabriel');
    await host.l('#equipe-permissao').selectOption(inspecao?'observador':'colaborador');
    await host.l('#equipe-gerar').click();
    await visita.l('#equipe-aba-entrar').click();
    await visita.l('#equipe-visitante').fill('Ana');
  } else {
    await host.l('#equipe-nome').fill(demo ? 'Loja Aurora - Demo' : 'Loja Aurora');
    await host.l('#equipe-criar button').click();
    await host.l('#equipe-usuario').fill('ana');
    await host.l('#equipe-papel').selectOption(inspecao?'observador':'colaborador');
    await host.l('#equipe-convidar button').click();
  }
  await expect(host.l('#equipe-segredo')).toBeVisible();
  await visita.l(direta ? '#equipe-link' : '#equipe-codigo').fill(await host.l('#equipe-convite').inputValue());
  await visita.l(direta ? '#equipe-participar button' : '#equipe-entrar button').click();
  await expect(visita.l('#equipe-pessoas')).toContainText('Gabriel', aguardar);
  await expect(host.l('#equipe-segredo')).toBeHidden(aguardar);
  await expect(host.l('#equipe-convite')).toHaveValue('');

  if (inspecao) {
    const alvo='src/catalogo/filtros.ts';
    const arq=path.join(raiz,'gabriel','loja',alvo);
    const anterior=fs.readFileSync(arq,'utf8');
    const comentario='Podemos ignorar maiúsculas e acentos na busca? Assim “café” também encontra “Cafe”.';
    for (const p of [host,visita]) await p.l('#equipe-aba-inspecao').click();
    await expect(visita.l('#insp-publicar')).toBeHidden();
    await host.l('#insp-projeto').selectOption('loja');
    await host.l('#insp-filtro').fill('src/');
    await expect(host.l('#insp-arvore')).not.toContainText('.env');
    await host.l('#insp-arvore input[value="'+alvo+'"]').check();
    await host.l('#insp-arvore input[value="'+comum+'"]').check();
    await host.l('#insp-comentar').check();
    await host.l('#insp-publicar').click();
    await expect(host.l('#insp-publicar')).toContainText('Compartilhar',aguardar);
    await expect(visita.l('#insp-arvore')).not.toContainText('catalogo.ts');
    await host.l('#insp-publicar').click();
    await expect(visita.l('#insp-status')).toHaveText('Cópia compartilhada',aguardar);
    for (const p of [host,visita]) {
      for (const dir of ['src/','src/catalogo/']) {
        const pasta=p.l('#insp-arvore details[data-dir="'+dir+'"]');
        await expect(pasta).toBeVisible(aguardar);
        if (await pasta.getAttribute('open')===null) await pasta.locator(':scope > summary').click();
      }
      await p.l('#insp-arvore [data-arquivo="'+alvo+'"]').click();
      await expect(p.l('#insp-codigo')).toContainText('nome.includes',aguardar);
      await expect(p.l('#insp-arvore')).not.toContainText('busca.ts');
    }
    await visita.l('#insp-codigo [data-linha="6"] button').click();
    await visita.l('#insp-texto').fill(comentario);
    await visita.l('#insp-enviar').click();
    await expect(host.l('#insp-codigo [data-linha="6"]')).toHaveClass(/anotada/,aguardar);
    await host.l('#insp-proximo').click();
    await expect(host.l('#insp-notas')).toContainText(comentario,aguardar);
    expect(fs.readFileSync(arq,'utf8')).toBe(anterior);
    await host.page.bringToFront();
    if (process.env.AYLLU_ATLAS_SHOTS) await host.page.screenshot({path:path.join(process.env.AYLLU_ATLAS_SHOTS,'inspecao.png'),scale:'css'});
    // Dois comentários na linha 6 formam uma única parada na navegação.
    const outraNota='Confirmar o comportamento no celular.';
    const terceiraNota='Acrescentar um teste para o campo vazio.';
    for (const [linha,texto] of [[6,outraNota],[5,terceiraNota]]) {
      await visita.l('#insp-codigo [data-linha="'+linha+'"] button').click();
      await visita.l('#insp-texto').fill(texto);
      await visita.l('#insp-enviar').click();
      await expect(visita.l('#insp-notas')).toContainText(texto,aguardar);
    }
    await expect(host.l('#insp-contagem')).toHaveText('3',aguardar);
    await expect(host.l('#insp-notas')).toContainText(outraNota,aguardar);
    await host.l('#insp-proximo').click();
    await expect(host.l('#insp-linha')).toHaveText('Linha 5');
    await expect(host.l('#insp-notas')).toContainText(terceiraNota);
    await host.l('#insp-proximo').click();
    await expect(host.l('#insp-linha')).toHaveText('Linha 6');
    await expect(host.l('#insp-notas .insp-nota')).toHaveCount(2);
    await expect(host.l('#insp-enviar')).toBeInViewport({ratio:0.99});
    if (process.env.AYLLU_ATLAS_SHOTS) await host.page.screenshot({path:path.join(process.env.AYLLU_ATLAS_SHOTS,'multiplas-notas.png'),scale:'css'});
    if (demo) {
      await host.app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].focus());
      await new Promise(resolve=>{for(const p of [host,visita]) p.app.once('close',resolve);});
      return;
    }
    const ultimaNota='Última revisão antes da pausa.';
    await visita.l('#insp-texto').fill(ultimaNota);
    await visita.l('#insp-enviar').click();
    await expect(visita.l('#insp-notas')).toContainText(ultimaNota,aguardar);
    await host.l('#equipe-pausar').click();
    await expect(host.l('#equipe-pausar')).toHaveText('Retomar',aguardar);
    await expect(visita.l('#insp-codigo')).not.toContainText('nome.includes',aguardar);
    await host.l('#equipe-fechar').click();
    await host.l('#btn-arqs').click();
    await host.l('#arqs-lista input').fill('filtros.ts');
    await host.l('#arqs-lista [data-arquivo="'+alvo+'"]').click();
    await expect(host.l('#arqs-notas')).toContainText(comentario,aguardar);
    await expect(host.l('#arqs-notas')).toContainText(ultimaNota,aguardar);
    if (process.env.AYLLU_ATLAS_SHOTS) await host.page.screenshot({path:path.join(process.env.AYLLU_ATLAS_SHOTS,'notas-locais.png'),scale:'css'});
    await expect(host.l('#arqs-conteudo [data-linha="6"]')).toHaveClass(/anotada/,aguardar);
    await host.l('[data-close="modal-arqs"]').click();
    fs.writeFileSync(arq,'// Alteração posterior\n'+anterior);
    await host.l('#btn-arqs').click();
    await host.l('#arqs-lista input').fill('filtros.ts');
    await host.l('#arqs-lista [data-arquivo="'+alvo+'"]').click();
    await expect(host.l('#arqs-notas')).toContainText('Versão anterior',aguardar);
    await expect(host.l('#arqs-conteudo .anotada')).toHaveCount(0);
    await host.l('[data-close="modal-arqs"]').click();
    await host.l('#cli-isolar').click();
    await expect(host.l('#ficha-notas-linha')).toContainText(comentario,aguardar);
    expect(erros).toEqual([]);
    return;
  }
  const get = async rota => {
    const res = await fetch(piloto.url + rota, {headers:{authorization:'Bearer ' + host.token}});
    expect(res.status).toBe(200);
    return res.json();
  };
  const sala = piloto && (await get('/v1/me')).salas[0].id;
  const itens = async () => (await get('/v1/salas/' + sala + '/codigo')).itens;
  const publicar = async (p, id) => {
    await p.l('#codigo-projeto').selectOption(id);
    await expect(p.l('#codigo-previa')).toContainText(id === 'loja' ? repositorio : 'aurora-lab/estoque', aguardar);
    await expect(p.l('#codigo-compartilhar')).toBeEnabled(aguardar);
    await p.l('#codigo-compartilhar').click();
    await expect(p.l('#codigo-retirar')).toBeVisible(aguardar);
  };
  for (const p of [host,visita]) await p.l('#equipe-aba-codigo').click();
  if (piloto) expect(await itens()).toEqual([]);
  await publicar(host,'loja');
  await publicar(visita,'loja');
  for (const [p, outro] of [[host,'Ana'],[visita,'Gabriel']]) {
    await expect(p.l('#codigo-equipe')).toContainText(outro, aguardar);
    await expect(p.l('#codigo-alertas')).toContainText(comum, aguardar);
    await expect(p.l('#codigo-equipe')).not.toContainText('.env');
  }
  if (piloto) {
    const lista = await itens();
    expect(lista).toHaveLength(2);
    for (const item of lista) {
      expect(item.repositorio).toBe(repositorio);
      expect(item.commit).toBe(git(base,'rev-parse','HEAD'));
      expect(item.parcial).toBe(true);
      expect(item.arquivos).toContain(comum);
      expect(item.arquivos).toContain(item.autor === 'ana' ? 'src/busca.ts' : 'src/filtros.ts');
      expect(JSON.stringify(item)).not.toMatch(/\.env|conteudo-privado|valor-privado-local|ayllu-codigo-/);
    }
  }
  await visita.l('#codigo-equipe [data-decisao=ajustes]').click();
  await expect(host.l('#codigo-meu')).toContainText('Ajustes', aguardar);
  expect(fs.existsSync(path.join(raiz,'gabriel','consulta'))).toBe(false);
  await host.l('#codigo-consultar-gh').click();
  await expect(host.l('#codigo-prs')).toContainText('Revisão pendente', aguardar);
  await expect(host.l('#codigo-prs')).toContainText('Aprovado');
  await expect(host.l('#codigo-prs')).toContainText('Ana');
  await expect(host.l('#codigo-prs a').first()).toHaveAttribute('href',/^https:\/\/github\.com\/aurora-lab\/vitrine\/pull\/(42|48)\/files$/);
  expect(fs.existsSync(path.join(raiz,'gabriel','consulta'))).toBe(true);
  await expect(visita.l('#codigo-prs')).toBeEmpty();
  const reservas = async () => (await get('/v1/salas/' + sala + '/reservas')).itens;
  if (delegacao) {
    for (const p of [host,visita]) await p.l('#equipe-aba-delegacao').click();
    await visita.l('#deleg-agente').selectOption('loja_ui2');
    await visita.l('#deleg-oferecer').click();
    if (piloto && !demo) {
      await host.l('#deleg-resumo').fill('Pedido de teste que deve ser recusado');
      await host.l('#deleg-arquivos').fill(comum);
      await host.l('#deleg-enviar').click();
      await visita.l('#deleg-recebidas [data-recusar]').click();
      await expect(host.l('#deleg-enviadas')).toContainText('Recusada',aguardar);
      expect(await reservas()).toEqual([]);
      expect(pastasDeTrabalho(path.join(raiz,'ana','loja'))).toHaveLength(1);
    }
    await host.l('#deleg-resumo').fill(resumo);
    await host.l('#deleg-arquivos').fill(comum);
    await expect(host.l('#deleg-recomendacao')).toContainText('Ana',aguardar);
    await host.l('#deleg-enviar').click();
    await expect(visita.l('#deleg-recebidas')).toContainText(resumo,aguardar);
    await expect(visita.l('#deleg-recebidas [data-aceitar]')).toBeEnabled(aguardar);
    await expect(visita.l('#deleg-recebidas [data-recusar]')).toBeEnabled(aguardar);
    await expect(visita.l('#deleg-recebidas [data-iniciar]:enabled:visible')).toHaveCount(0);
    expect(pastasDeTrabalho(path.join(raiz,'ana','loja'))).toHaveLength(1);
    if (piloto) {
      expect(await reservas()).toEqual([]);
      const fila = await get('/v1/salas/' + sala + '/delegacoes');
      expect(fila.itens.filter(i=>i.estado==='pendente')).toMatchObject([{autor:'gabriel',destino:'ana',funcao:'frontend',estado:'pendente',repositorio,resumo,arquivos:[comum]}]);
      expect(JSON.stringify(fila)).not.toMatch(/\.env|conteudo-privado|valor-privado-local|ayllu-codigo-|loja_ui2/);
    }
  } else if (coordenacao) {
    await selecionarCatalogo(host);
    await host.l('#coord-reservar').click();
    await expect(host.l('#coord-minhas')).toContainText('Reservado',aguardar);
    await selecionarCatalogo(visita);
    await expect(visita.l('#coord-equipe')).toContainText('Gabriel',aguardar);
    await visita.l('#coord-reservar').click();
    await expect(visita.l('#coord-minhas')).toContainText('Na fila',aguardar);
    await expect(visita.l('#coord-minhas [data-iniciar]:enabled:visible')).toHaveCount(0);
    await expect(host.l('#coord-equipe')).toContainText('Na fila',aguardar);
    await expect(visita.l('#coord-dependencias')).toContainText('src/busca.ts',aguardar);
    await expect(visita.l('#coord-dependencias')).toContainText('Gabriel',aguardar);
    if (piloto) {
      const fila = await reservas();
      expect(fila).toHaveLength(2);
      const ativa = fila.find(item=>item.autor==='gabriel');
      const espera = fila.find(item=>item.autor==='ana');
      expect(ativa).toMatchObject({estado:'ativa',arquivos:[comum],repositorio,funcao:'frontend'});
      expect(espera).toMatchObject({estado:'fila',arquivos:[comum],repositorio,funcao:'frontend',bloqueios:[ativa.id]});
      expect(JSON.stringify(fila)).not.toMatch(/\.env|conteudo-privado|valor-privado-local|ayllu-codigo-|loja_ui2/);
    }
  }
  const destaque = delegacao ? visita : host;
  await destaque.page.bringToFront();
  if (process.env.AYLLU_ATLAS_SHOTS) {
    fs.mkdirSync(process.env.AYLLU_ATLAS_SHOTS, {recursive:true});
    const nome = delegacao ? 'delegacao.png' : coordenacao ? 'coordenacao.png' : 'codigo-equipe.png';
    await destaque.page.screenshot({path:path.join(process.env.AYLLU_ATLAS_SHOTS,nome),scale:'css'});
  }
  expect(erros).toEqual([]);
  if (demo) {
    const encerrada = new Promise(resolve => {
      for (const p of [host,visita]) p.app.once('close',resolve);
    });
    await destaque.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].focus());
    console.log('Demonstração local aberta. Feche uma das janelas para encerrar os dois perfis temporários.');
    await encerrada;
    return;
  }

  if (delegacao) {
    if (direta) {
      await selecionarCatalogo(host);
      await host.l('#coord-reservar').click();
      await expect(host.l('#coord-minhas')).toContainText('Reservado',aguardar);
    }
    await visita.l('#deleg-recebidas [data-aceitar]').click();
    if (direta) {
      await expect(visita.l('#deleg-recebidas [data-fila]')).toBeVisible(aguardar);
      await expect(visita.l('#deleg-recebidas [data-iniciar]')).toHaveCount(0);
      await host.l('#coord-minhas [data-liberar]').click();
      await host.l('#equipe-aba-delegacao').click();
    }
    await expect(visita.l('#deleg-recebidas [data-iniciar]')).toBeEnabled(aguardar);
    if (piloto) expect(await reservas()).toMatchObject([{autor:'ana',estado:'ativa',repositorio,arquivos:[comum]}]);
    await validarEntregaIsolada(visita,raiz);
    await expect(host.l('#deleg-enviadas')).toContainText('Em execução',aguardar);
    expect(pastasDeTrabalho(path.join(raiz,'gabriel','loja'))).toHaveLength(1);
    const verificar = visita.l('[data-ficha-acao="verificar"]');
    const aceitar = visita.l('[data-ficha-acao="aceitar"]');
    await verificar.click();
    const confirmar = verificar.filter({hasText:'Confirmar execução'});
    await expect(confirmar.or(aceitar)).toBeVisible(aguardar);
    if (await confirmar.isVisible()) await confirmar.click();
    await aceitar.click();
    await expect(visita.l('.ficha-estado')).toHaveText('Aceita',aguardar);
    await expect(host.l('#deleg-enviadas')).toContainText(/Concluída/i,aguardar);
    if (piloto) await expect.poll(reservas,aguardar).toEqual([]);
    expect(erros).toEqual([]);
    return;
  }

  if (coordenacao) {
    await visita.l('#equipe-fechar').click();
    await visita.l('#cli-isolar').click();
    await visita.l('#ficha-pedido').fill('Edite src/catalogo.ts.');
    await visita.l('#ficha-iniciar').click();
    await expect(visita.l('#fichas-feedback')).toContainText('reservado por Gabriel',aguardar);
    await visita.l('#fichas-fechar').click();
    await visita.l('#equipe-ativa').click();
    await visita.l('#btn-salas-equipe').click();
    await host.l('#coord-minhas [data-liberar]').click();
    await expect(visita.l('#coord-minhas')).toContainText('Reservado',aguardar);
    await expect(host.l('#coord-equipe')).toContainText('Reservado',aguardar);
    if (piloto) expect(await reservas()).toMatchObject([{autor:'ana',estado:'ativa',bloqueios:[]}]);
    await host.l('#coord-arquivos input[value="src/filtros.ts"]').check();
    await host.l('#coord-reservar').click();
    await expect(host.l('#coord-minhas')).toContainText('src/filtros.ts',aguardar);
    await validarEntregaIsolada(visita,raiz);
    await host.l('#coord-minhas [data-liberar]').click();
    await expect(host.l('#coord-minhas [data-liberar]')).toHaveCount(0,aguardar);
    await host.l('#equipe-aba-atividade').click();
    await host.l('#equipe-pessoas select').selectOption('observador');
    await expect(visita.l('#equipe-pessoas > div').filter({hasText:'Ana'})).toContainText('Observador',aguardar);
    await expect(visita.l('#coord-minhas [data-liberar]')).toHaveCount(0,aguardar);
    await expect(visita.l('#coord-reservar:enabled:visible')).toHaveCount(0,aguardar);
    await host.l('#equipe-aba-coordenacao').click();
    await expect(host.l('#coord-equipe')).not.toContainText('Ana',aguardar);
    if (piloto) expect(await reservas()).toEqual([]);
    expect(erros).toEqual([]);
    return;
  }

  await host.l('#codigo-equipe [data-decisao=aprovado]').click();
  await expect(visita.l('#codigo-meu')).toContainText('Lista aprovada', aguardar);
  await visita.l('#codigo-retirar').click();
  await expect(host.l('#codigo-alertas')).not.toContainText(comum, aguardar);
  await expect(host.l('#codigo-equipe')).not.toContainText('Ana', aguardar);
  if (piloto) {
    // Mesmo caminho e commit, mas remoto diferente. Não há sobreposição.
    await publicar(visita,'estoque');
    await expect.poll(async () => (await itens()).find(i => i.autor === 'ana')?.repositorio, aguardar)
      .toBe('aurora-lab/estoque');
    await expect(host.l('#codigo-alertas')).not.toContainText(comum);
    await visita.l('#codigo-retirar').click();
    await expect.poll(async () => (await itens()).length, aguardar).toBe(1);
  }
  await publicar(visita,'loja');
  await expect(host.l('#codigo-alertas')).toContainText(comum, aguardar);
  await host.l('#equipe-aba-atividade').click();
  await host.l('#equipe-pessoas select').selectOption('observador');
  await expect(visita.l('#codigo-retirar')).toBeHidden(aguardar);
  await host.l('#equipe-aba-codigo').click();
  await expect(host.l('#codigo-alertas')).not.toContainText(comum, aguardar);
  if (piloto) {
    const lista = await itens();
    expect(lista).toHaveLength(1);
    expect(lista[0].pareceres).toEqual([]);
  }
  expect(erros).toEqual([]);
});
