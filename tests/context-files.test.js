import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { lerContextoProjeto, listarArquivosDir, salvarArquivosProjeto } from '../build-ts/src/services/project-files.js';
import { nomeSensivel } from '../build-ts/src/security/context-files.js';

function projeto(t) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-contexto-'));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  const WD = fs.realpathSync(pasta);
  const gravar = (nome, dados) => {
    const arq = path.join(WD, nome);
    fs.mkdirSync(path.dirname(arq), { recursive: true });
    fs.writeFileSync(arq, dados);
    return arq;
  };
  const ctx = (fluxo = {}, opcoes = {}, omitir = [], ordenar) => lerContextoProjeto({ WD }, fluxo, opcoes, omitir, ordenar);
  return { WD, gravar, ctx };
}

test('Anexo automático exclui arquivos sensíveis e binários, inclusive quando priorizados', t => {
  const { gravar, ctx, WD } = projeto(t);
  const sigilosos = ['.env', '.ENV.local', 'mobile/.env.production', '.npmrc', 'client.pem', 'server.key',
    'service-account.json', 'app.credentials.json', 'client.p12', 'keys/id_ed25519', 'secrets/qualquer.txt',
    '.git-credentials', '.ssh/config', 'config/credentials.yml.enc', '.ayllu/estado.md'];
  for (const nome of sigilosos) {
    assert.ok(nomeSensivel(nome), nome);
    gravar(nome, 'MARCADOR_PRIVADO');
  }
  gravar('autorizacao.yml', 'api_key: MARCADOR_PRIVADO');
  gravar('ambiente.txt', 'ACME_ACCESS_TOKEN=MARCADOR_PRIVADO');
  gravar('outro.md', '-----BEGIN RSA PRIVATE KEY-----\nMARCADOR_PRIVADO');
  gravar('conn.go', 'postgres://user:MARCADOR_PRIVADO@database');
  gravar('binario.ts', Buffer.concat([Buffer.from('MARCADOR_PRIVADO'), Buffer.from([0xff])]));
  gravar('video.mp4', 'MARCADOR_PRIVADO');
  gravar('zero.txt', 'MARCADOR_PRIVADO\0');
  gravar('local.ts', 'MARCADOR_PRIVADO');
  gravar('src/main.ts', 'function seguro() {}');
  const listados = listarArquivosDir(WD);
  assert.ok(!sigilosos.some(f => listados.includes(f)));
  const texto = ctx({}, {}, ['./local.ts'], nomes => [...sigilosos, '../escape', 'local.ts', ...nomes, ...nomes]);
  assert.doesNotMatch(texto, /MARCADOR_PRIVADO/);
  assert.equal(texto.match(/function seguro/g)?.length, 1);
});

test('Sem Git, regras aninhadas, diretórios e exceções de .gitignore são respeitados a cada leitura', t => {
  const { gravar, ctx, WD } = projeto(t);
  gravar('.gitignore', '*.tmp\n/gerado/\n!permitido.tmp\nfolder/*\n!folder/publico.txt\n');
  gravar('src/.gitignore', '!reabrir.tmp\nprivado.txt\n');
  gravar('src/reabrir.tmp', 'EXCECAO');
  gravar('permitido.tmp', 'OK');
  gravar('folder/publico.txt', 'VISIVEL');
  for (const nome of ['src/privado.txt', 'nao.tmp', 'gerado/pasta/codigo.ts', 'folder/outro.ts']) gravar(nome, 'OCULTO');
  assert.deepEqual(listarArquivosDir(WD).sort(), ['folder/publico.txt', 'permitido.tmp', 'src/reabrir.tmp']);
  const texto = ctx();
  assert.match(texto, /EXCECAO/);
  assert.match(texto, /VISIVEL/);
  assert.doesNotMatch(texto, /OCULTO/);
  gravar('.gitignore', '*');
  assert.equal(ctx(), '');
});

test('Git nativo respeita arquivos rastreados agora ignorados, regras pessoais e pastas em subprojetos', t => {
  const { gravar, ctx, WD } = projeto(t);
  const git = (...args) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], { cwd: WD, stdio: 'pipe' });
  git('init', '-q');
  gravar('src/antes.ts', 'OCULTO');
  git('add', '-f', 'src/antes.ts');
  gravar('.gitignore', '/src/antes.ts\n');
  const pessoal = gravar('.ignore-pessoal', 'pessoal.log\n');
  git('config', '--local', 'core.excludesFile', pessoal);
  gravar('.git/info/exclude', 'interna.txt\n');
  gravar('src/pessoal.log', 'OCULTO');
  gravar('src/interna.txt', 'OCULTO');
  gravar('src/publico.ts', 'PUBLICO');
  for (const texto of [ctx(), lerContextoProjeto({ WD: path.join(WD, 'src') }, {}, {})]) {
    assert.match(texto, /PUBLICO/);
    assert.doesNotMatch(texto, /OCULTO/);
  }
});

test('Regras do projeto não se repetem nem contornam exclusões e preferências', t => {
  const { gravar, ctx } = projeto(t);
  gravar('AGENTS.md', 'REGRAS');
  gravar('CLAUDE.md', 'ORIENTACAO');
  gravar('normal.txt', 'NORMAL');
  assert.equal(ctx().match(/REGRAS/g)?.length, 1);
  assert.doesNotMatch(ctx({ injetarAgentesMd: false }), /REGRAS|ORIENTACAO/);
  assert.doesNotMatch(ctx({}, { incluirArquivosContexto: false }), /NORMAL/);
  gravar('.gitignore', 'CLAUDE.md\n');
  assert.doesNotMatch(ctx(), /ORIENTACAO/);
  assert.doesNotMatch(ctx({}, {}, ['AGENTS.md']), /REGRAS/);
  gravar('AGENTS.md', 'secret = NAO_ENVIAR');
  assert.doesNotMatch(ctx(), /NAO_ENVIAR/);
});

test('Contexto limita bytes UTF-8 e aproveita o espaço com o próximo arquivo elegível', t => {
  const { gravar, ctx } = projeto(t);
  gravar('a.txt', 'ç'.repeat(1500));
  gravar('b.txt', 'pequeno');
  gravar('c.txt', 'g'.repeat(35000));
  const texto = ctx({}, { limiteContextoKb: 2 });
  assert.match(texto, /pequeno/);
  assert.doesNotMatch(texto, /ç|ggggg/);
  assert.ok(Buffer.byteLength(texto) <= 2048);
});

test('Escrita por API recusa metadados, credenciais, hardlinks e caminhos absolutos', t => {
  const { WD, gravar, ctx } = projeto(t);
  const original = gravar('original.txt', 'ORIGINAL');
  fs.linkSync(original, path.join(WD, 'segundo.txt'));
  const invalida = ['.git/config', '.GIT/hooks/pre-commit', '.ayllu/estado.md', '.env', 'segundo.txt', '../fuga', '/absoluto.ts'];
  const bloco = rel => '\x60\x60\x60arquivo:' + rel + '\nnovo\n\x60\x60\x60';
  assert.equal(ctx(), '');
  const registros = [];
  const auditar = (...dados) => registros.push(dados);
  assert.deepEqual(salvarArquivosProjeto({ WD }, invalida.map(bloco).join('\n'), true, [], auditar), []);
  const salvo = path.join('src', 'seguro.ts');
  assert.deepEqual(salvarArquivosProjeto({ WD }, bloco(salvo), false, []), []);
  assert.deepEqual(salvarArquivosProjeto({ WD }, bloco(salvo), true, [], auditar), [salvo]);
  assert.deepEqual(salvarArquivosProjeto({ WD }, bloco(salvo), true, [], auditar), [salvo]);
  assert.deepEqual(registros, [['src/seguro.ts', 'novo'], ['src/seguro.ts', 'alterado']]);
  assert.equal(fs.readFileSync(original, 'utf8'), 'ORIGINAL');
  assert.equal(fs.readFileSync(path.join(WD, salvo), 'utf8'), 'novo\n');
});

test('Não segue symlinks nem mesmo para instruções e arquivos dentro do projeto', { skip: process.platform === 'win32' }, t => {
  const { WD, gravar, ctx } = projeto(t);
  const externo = projeto(t).gravar('externo.txt', 'OCULTO');
  const interno = gravar('real/.env', 'OCULTO');
  fs.symlinkSync(externo, path.join(WD, 'AGENTS.md'));
  fs.symlinkSync(interno, path.join(WD, 'CLAUDE.md'));
  fs.symlinkSync(path.dirname(interno), path.join(WD, 'link'));
  assert.equal(ctx(), '');
  for (const rel of ['AGENTS.md', 'CLAUDE.md', 'link/criado.ts']) {
    assert.deepEqual(salvarArquivosProjeto({ WD }, '\x60\x60\x60arquivo:' + rel + '\nnovo\n\x60\x60\x60', true, []), []);
  }
  assert.equal(fs.readFileSync(externo, 'utf8'), 'OCULTO');
  assert.equal(fs.readFileSync(interno, 'utf8'), 'OCULTO');
});

test('Projeto redirecionado não cede conteúdo nem permite escrita', t => {
  const { WD, gravar } = projeto(t);
  const rt = { WD, pastaFisica: projeto(t).WD };
  const arq = gravar('exemplo.ts', 'ORIGINAL');
  assert.equal(lerContextoProjeto(rt, {}, {}), '');
  assert.deepEqual(salvarArquivosProjeto(rt, '\x60\x60\x60arquivo:exemplo.ts\nnovo\n\x60\x60\x60', true, []), []);
  assert.equal(fs.readFileSync(arq, 'utf8'), 'ORIGINAL');
});

test('Listagem curta preserva instruções e a classificação não permite reintroduzir arquivos omitidos', t => {
  const { gravar, ctx, WD } = projeto(t);
  for (let i = 0; i < 90; i++) gravar('00-pacote/' + i + '.txt', 'exemplo');
  gravar('AGENTS.md', 'GUIA');
  gravar('z.txt', 'ULTIMO');
  gravar('.gitignore', 'nao.txt');
  gravar('nao.txt', 'OCULTO');
  assert.equal(listarArquivosDir(WD).length, 80);
  assert.match(ctx(), /GUIA/);
  const texto = ctx({}, {}, [], () => ['nao.txt', 'z.txt']);
  assert.match(texto, /ULTIMO/);
  assert.doesNotMatch(texto, /OCULTO/);
});
