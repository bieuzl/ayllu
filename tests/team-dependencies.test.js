import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { lerCodigoEquipe } from '../build-ts/src/services/team-code.js';
import { dependenciasLocais } from '../build-ts/src/services/team-dependencies.js';

function projeto(t) {
  const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'ayllu-dependencias-')));
  t.after(() => fs.rmSync(raiz, {recursive:true,force:true}));
  const cwd = path.join(raiz,'repo');
  fs.mkdirSync(cwd);
  const git = (...args) => execFileSync('git', ['-c','core.hooksPath='+os.devNull,...args], { cwd, encoding:'utf8',
    env:{...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:os.devNull,GIT_ALLOW_PROTOCOL:''} });
  const gravar = (nome,conteudo='export {};') => {
    fs.mkdirSync(path.dirname(path.join(cwd,nome)),{recursive:true});
    fs.writeFileSync(path.join(cwd,nome),conteudo);
  };
  git('init','-q','-b','main');
  git('remote','add','origin','https://github.com/empresa/vitrine.git');
  const salvar = () => {
    git('add','.');
    git('-c','user.name=Ayllu','-c','user.email=teste@example.invalid','commit','-qm','Base');
  };
  return {cwd,gravar,salvar};
}

test('Dependências locais reconhecem imports, reexportações e require sem seguir dependências transitivas', async t=>{
  const {cwd,gravar,salvar}=projeto(t);
  gravar('src/catalogo.ts',"import './indireto';");
  for (const nome of ['src/indireto.ts','src/tela.tsx','src/util/index.ts','src/nome.mts','src/tema.jsx']) gravar(nome);
  salvar();
  gravar('src/resultado.cts');
  const arquivo='src/novo/filtros.ts';
  gravar(arquivo,`
    import {
      catalogo
    } from '../catalogo.js';
    export * from '../catalogo';
    import '../tela';
    export { item } from '../util';
    const nome = require('../nome.mjs');
    const resultado = require('../resultado.cjs');
    const carregado = import('../tema.jsx');
    console.log('mensagem-privada');
  `);
  const dados=await lerCodigoEquipe(cwd);
  assert.deepEqual(dados.dependencias,['src/catalogo.ts','src/tela.tsx','src/util/index.ts','src/nome.mts','src/resultado.cts','src/tema.jsx']
    .map(dependeDe=>({arquivo,dependeDe})));
  assert.doesNotMatch(JSON.stringify(dados),/mensagem-privada|indireto|ayllu-dependencias-/);
});

test('Dependências respeitam arquivos ignorados já rastreados, links, segredos, limites e fronteiras do checkout', async t=>{
  const {cwd,gravar,salvar}=projeto(t);
  gravar('src/antigo.ts');
  gravar('src/secrets.ts');
  gravar('src/util.ts');
  gravar('src/ignorado.ts');
  salvar();
  gravar('.gitignore','src/antigo.ts\nsrc/ignorado.ts\nlocal.ts\n');
  gravar('src/ignorado.ts',"import './util'");
  gravar('src/local.ts');
  gravar('../externo.ts');
  fs.linkSync(path.join(cwd,'../externo.ts'),path.join(cwd,'src/copia.ts'));
  if (process.platform!=='win32') fs.symlinkSync('../../externo.ts',path.join(cwd,'src/atalho.ts'));
  gravar('src/tela.ts',`
    import './antigo';
    import './secrets';
    import './local';
    import './atalho';
    import './copia';
    import '../../externo.ts';
    import '/externo.ts';
    import './tela.ts';
    // import './util';
    /* require('./util') */
    const texto = "import './util'";
    require('./util'+ext);
    objeto.require('./util');
    export * from 'pacote';
  `);
  gravar('src/grande.js',"import './util';" + 'x'.repeat(32768));
  gravar('src/privado.ts',"const senha = 'exemplo-somente-local'; import './util';");
  const dados=await lerCodigoEquipe(cwd);
  assert.equal(dados.dependencias,undefined);
  assert.doesNotMatch(JSON.stringify(dados),/externo|secrets|copia|atalho|ignorado|exemplo-somente-local/);
  assert.equal(dados.parcial,true);
});

test('Dependências limitam o volume de sugestões e ignoram arquivos removidos', async t=>{
  const {cwd,gravar,salvar}=projeto(t);
  const nomes=Array.from({length:50},(_,i)=>'src/f'+i+'.ts');
  for (const nome of nomes) gravar(nome);
  salvar();
  fs.unlinkSync(path.join(cwd,nomes[0]));
  gravar('src/inicio.ts',nomes.map((_,i)=>"import './f"+i+".ts';").join('\n'));
  const dados=await lerCodigoEquipe(cwd);
  assert.equal(dados.dependencias.length,32);
  assert.equal(dados.dependencias[0].dependeDe,'src/f1.ts');
});

test('Dependências não executam módulos nem passam referências privadas ao Git', async t=>{
  const {cwd,gravar}=projeto(t);
  gravar('a.ts',"import './aux'; import './secrets'; import 'módulo-externo';");
  gravar('aux.ts',"throw new Error('nunca-executar')");
  const consultar=async(...args)=>{
    assert.ok(args.includes('aux.ts'));
    assert.doesNotMatch(args.join(' '),/secrets|módulo-externo/);
    return args.includes('--ignored') ? '' : 'aux.ts\0';
  };
  const resultado=await dependenciasLocais(cwd,['a.ts'],'',consultar,nome=>!nome.includes('secrets'));
  assert.deepEqual(resultado,[{arquivo:'a.ts',dependeDe:'aux.ts'}]);
});

test('Dependências rejeitam pasta inteira substituída por link externo', {skip: process.platform==='win32'}, async t=>{
  const {cwd,gravar,salvar}=projeto(t);
  gravar('src/util/valor.ts');
  salvar();
  fs.renameSync(path.join(cwd,'src/util'),path.join(cwd,'../alvo'));
  gravar('../alvo/valor.ts', 'export const valor = 2;');
  fs.symlinkSync('../../alvo',path.join(cwd,'src/util'),'dir');
  gravar('src/tela.js',"import './util/valor'");
  const dados=await lerCodigoEquipe(cwd);
  assert.equal(dados.dependencias,undefined);
  assert.ok(!dados.arquivos.includes('src/util/valor.ts'));
});
