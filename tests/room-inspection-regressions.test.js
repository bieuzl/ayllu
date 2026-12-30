import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID as uuid } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, writeFileSync, realpathSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { abrirPiloto } from '../collaboration/store.js';
import { criarInspecaoLocal } from '../build-ts/src/services/inspection.js';
import { criarInspecao } from '../public/shared-inspection.js';
import { configurarInspecao, receberInspecao } from '../public/inspection.js';

const caminho = 'pedido.ts',
  conteudo = 'const x=1;\nconst y=2;\nexport {x,y};';
const oferta = () => ({ agente: uuid(), funcao: 'frontend', repositorio: 'loja/vitrine', disponivel: true });
const reserva = (...arquivos) => {
  const { disponivel, ...dados } = oferta();
  return { ...dados, arquivos, id: uuid() };
};
const pedir = ({ agente, funcao, repositorio }) => ({
  agente,
  funcao,
  repositorio,
  id: uuid(),
  arquivos: [caminho],
  destino: 'ana',
  resumo: 'Revisar frete'
});

function preparar(t) {
  let tempo = Date.now();
  const db = abrirPiloto(':memory:', () => tempo);
  t.after(() => db.fechar());
  const [dono, ana, leo, bia] = ['dono', 'ana', 'leo', 'bia'].map((a) => db.provisionar(a, a));
  const abrir = (nome) => '/v1/salas/' + db.responder(dono, 'POST', '/v1/salas', { nome }).id;
  let sala = abrir('Loja');
  const req = (autor, metodo, rota = '', dados, antes) => db.responder(autor, metodo, sala + rota, dados, antes);
  const post = (a, r, d) => req(a, 'POST', r, d),
    get = (a, r) => req(a, 'GET', r);
  const convidar = (usuario, papel = 'colaborador') => post(dono, '/convites', { usuario, papel });
  const entrar = (a, { codigo }) => db.responder(a, 'POST', '/v1/entrar', { codigo });
  const publicar = (observadores = false) => {
    const id = uuid();
    post(dono, '/inspecao', { id, observadores, arquivos: [{ caminho, conteudo }] });
    return id;
  };
  const anotar = (a, id, linha = 1, texto = 'Verificar') => {
    const nota = uuid();
    post(a, '/anotar', { id, caminho, linha, texto, nota });
    return nota;
  };
  entrar(ana, convidar('ana'));
  entrar(leo, convidar('leo', 'observador'));
  return {
    db,
    dono,
    ana,
    leo,
    bia,
    abrir,
    sala,
    mudar: (s) => (sala = s),
    req,
    post,
    get,
    convidar,
    entrar,
    publicar,
    anotar,
    avancar: (n) => (tempo += n)
  };
}

function local(t) {
  const dest = realpathSync(mkdtempSync(join(tmpdir(), 'ayllu-salas-')));
  const WD = join(dest, 'loja');
  mkdirSync(WD);
  const rt = { WD, pastaFisica: WD, id: 'loja' };
  writeFileSync(join(WD, caminho), conteudo);
  let db, service;
  function abrir() {
    db?.close();
    db = new DatabaseSync(join(dest, 'local.db'));
    service = criarInspecaoLocal(db);
  }
  t.after(() => {
    db?.close();
    rmSync(dest, { recursive: true, force: true });
  });
  abrir();
  const exec = (acao, dados = {}) => service.executar(rt, { acao, ...dados });
  const versao = () => exec('prever', { caminhos: [caminho] }).arquivos[0].versao;
  const hash = versao();
  const guardar = (notas) => exec('guardar', { notas: notas.map((n) => ({ ...n, versao: hash })) });
  return {
    exec,
    WD,
    abrir,
    versao,
    guardar,
    resolvidas: () => db.prepare('SELECT COUNT(*) AS total FROM inspection_notes WHERE resolvido=1').get().total,
    pendencias: () => exec('pendencias').notas
  };
}

test('Convite reemitido, expirado, retirado e aceito com papel definitivo', (t) => {
  const { req, convidar, entrar, avancar, bia, dono, get } = preparar(t);
  const a = convidar('bia'),
    b = convidar('bia', 'observador');
  assert.throws(() => entrar(bia, a), { status: 403 });
  avancar(86400000);
  assert.throws(() => entrar(bia, b), { status: 403 });
  const c = convidar('bia');
  req(dono, 'DELETE', '/convites/' + c.id);
  assert.throws(() => entrar(bia, c), { status: 403 });
  const d = convidar('bia', 'observador');
  entrar(bia, d);
  assert.equal(get(bia).papel, 'observador');
  assert.throws(() => entrar(bia, d), { status: 403 });
});

test('Duas salas simultâneas com os mesmos usuários e papéis independentes', (t) => {
  const { abrir, sala, mudar, dono, ana, entrar, convidar, publicar, anotar, get, post } = preparar(t);
  const a = publicar();
  anotar(ana, a);
  const segunda = abrir('Catálogo');
  mudar(segunda);
  entrar(ana, convidar('ana', 'observador'));
  const b = publicar();
  assert.throws(() => anotar(ana, b), { status: 403 });
  assert.equal(get(ana, '/inspecao').atual.notas.length, 0);
  post(dono, '/pausar', {});
  mudar(sala);
  assert.equal(get(ana, '/inspecao').atual.notas.length, 1);
});

test('Rebaixamento interrompe oferta, reserva e delegação e impede novas notas', (t) => {
  const { dono, ana, publicar, anotar, get, post } = preparar(t),
    a = oferta();
  const id = publicar();
  anotar(ana, id);
  post(ana, '/oferecer', a);
  post(dono, '/delegacoes', pedir(a));
  post(ana, '/reservas', reserva(caminho));
  post(dono, '/membros/ana', { papel: 'observador' });
  assert.throws(() => anotar(ana, id), { status: 403 });
  assert.equal(get(ana, '/inspecao').atual.notas.length, 1);
  assert.deepEqual(get(dono, '/delegacoes'), { itens: [], agentes: [] });
  assert.deepEqual(get(dono, '/reservas').itens, []);
  post(dono, '/membros/ana', { papel: 'colaborador' });
  anotar(ana, id, 2);
  assert.equal(get(ana, '/inspecao').atual.notas.length, 2);
});

test('Pausa de convidado não apaga inspeção do anfitrião e libera fila em cascata', (t) => {
  const { dono, ana, bia, entrar, convidar, publicar, anotar, get, post } = preparar(t);
  entrar(bia, convidar('bia'));
  const id = publicar();
  anotar(ana, id);
  const r1 = reserva('a.ts', 'b.ts'),
    r2 = reserva('b.ts', 'c.ts'),
    r3 = reserva('c.ts');
  post(ana, '/reservas', r1);
  post(dono, '/reservas', r2);
  post(bia, '/reservas', r3);
  const estados = () => get(dono, '/reservas').itens.map((i) => i.estado);
  assert.deepEqual(estados(), ['ativa', 'fila', 'fila']);
  post(ana, '/pausar', {});
  assert.deepEqual(estados(), ['ativa', 'fila']);
  assert.equal(get(dono, '/inspecao').atual.notas.length, 1);
  post(dono, '/pausar', {});
  assert.deepEqual(estados(), ['ativa']);
  assert.equal(get(bia, '/inspecao').atual, null);
});

test('Falha de confirmação da remoção mantém sessão, delegação, reserva e autorização', (t) => {
  const { dono, ana, req, post, get } = preparar(t),
    a = oferta();
  post(ana, '/oferecer', a);
  post(dono, '/delegacoes', pedir(a));
  post(ana, '/reservas', reserva(caminho));
  assert.throws(
    () =>
      req(dono, 'DELETE', '/membros/ana', undefined, () => {
        throw Error('cofre indisponível');
      }),
    /cofre/
  );
  assert.equal(get(ana, '/reservas').itens.length, 1);
  assert.equal(get(ana, '/delegacoes').itens.length, 1);
  req(dono, 'DELETE', '/membros/ana');
  assert.throws(() => get(ana), { status: 403 });
  assert.equal(get(dono, '/delegacoes').itens.length, 0);
});

test('Delegação aceita e executada termina como falha após perder a oferta por 90s', (t) => {
  const { dono, ana, avancar, post, get } = preparar(t),
    a = oferta(),
    d = pedir(a);
  post(ana, '/oferecer', a);
  post(dono, '/delegacoes', d);
  for (const estado of ['aceita', 'executando']) post(ana, '/decidir', { id: d.id, estado });
  avancar(89999);
  post(ana, '/oferecer', a);
  avancar(89999);
  assert.equal(get(dono, '/delegacoes').itens[0].estado, 'executando');
  avancar(1);
  assert.equal(get(dono, '/delegacoes').itens[0].estado, 'falhou');
  post(ana, '/oferecer', a);
  assert.equal(get(dono, '/delegacoes').agentes[0].disponivel, true);
});

test('Comentários de várias versões sobrevivem à reinicialização e resolução isolada', (t) => {
  const { dono, ana, leo, post, get, anotar, publicar } = preparar(t);
  const l = local(t);
  const id = publicar(true),
    nota = anotar(leo, id);
  anotar(ana, id, 2);
  l.guardar(get(dono, '/inspecao').atual.notas);
  l.exec('resolver', { id, nota });
  l.guardar(get(dono, '/inspecao').atual.notas);
  post(dono, '/retirar-inspecao', { id });
  writeFileSync(join(l.WD, caminho), 'const x=42;');
  l.abrir();
  assert.equal(l.pendencias().length, 1);
  assert.equal(l.pendencias()[0].autor, 'ana');
  assert.notEqual(l.pendencias()[0].versao, l.versao());
});

test('64 notas por cópia, nova publicação começa vazia', (t) => {
  const { dono, ana, post, get, anotar, publicar } = preparar(t);
  const id = publicar();
  for (let k = 0; k < 64; k++) anotar(ana, id);
  assert.throws(() => anotar(ana, id, 3), { status: 429 });
  post(dono, '/retirar-inspecao', { id });
  const nova = publicar();
  anotar(ana, nova);
  assert.equal(get(dono, '/inspecao').atual.notas.length, 1);
});

test('Uma única pendência antiga continua visível após 1023 notas já resolvidas', (t) => {
  const { dono, ana, post, get, anotar, publicar, avancar } = preparar(t);
  const l = local(t);
  for (let j = 0; j < 16; j++) {
    const id = publicar();
    for (let k = 0; k < 64; k++) {
      const nota = anotar(ana, id, 1, 'Nota ' + (64 * j + k));
      if (j || k) post(dono, '/resolver-nota', { id, nota });
    }
    l.guardar(get(dono, '/inspecao').atual.notas);
    post(dono, '/retirar-inspecao', { id });
    avancar(300000);
    if (j === 14) assert.equal(l.pendencias().length, 1);
  }
  l.abrir();
  assert.deepEqual(
    l.pendencias().map((n) => n.texto),
    ['Nota 0']
  );
  assert.equal(l.resolvidas(), 1000);
});

test('Mais de mil notas em aberto são preservadas mesmo sem histórico resolvido', (t) => {
  const l = local(t);
  for (let lote = 0; lote < 16; lote++) {
    const id = uuid();
    l.guardar(
      Array.from({ length: 64 }, (_, i) => ({
        id,
        nota: uuid(),
        linha: 1,
        caminho,
        autor: 'Ana',
        texto: 'Nota ' + (lote * 64 + i),
        em: 1,
        resolvido: false
      }))
    );
  }
  l.abrir();
  const notas = l.pendencias();
  assert.equal(notas.length, 1024);
  assert.equal(notas.at(-1).texto, 'Nota 0');
});

function fakeDOM(t) {
  for (const key of ['document', 'Option']) {
    const anterior = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => {
      if (anterior) Object.defineProperty(globalThis, key, anterior);
      else delete globalThis[key];
    });
  }

  class Elemento {
    constructor() {
      this.value = '';
      this.checked = false;
      this.dataset = {};
      this.children = [];
      this.classList = new Set();
    }
    replaceChildren(...items) {
      this.children = items;
    }
    append(...items) {
      this.children.push(...items);
    }
    get childElementCount() {
      return this.children.length;
    }
    setAttribute() {}
    querySelectorAll() {
      return [];
    }
    querySelector() {
      return null;
    }
    focus() {}
  }
  globalThis.document = { createElement: () => new Elemento(), createDocumentFragment: () => new Elemento() };
  const elementos = {};
  return (id) => (elementos[id] ??= new Elemento());
}

for (const linhas of [
  [1, 2, 3],
  [1, 1, 3],
  [1, 3, 1]
])
  test('Próxima nota alcança a linha 3 com comentários em ' + linhas, async (t) => {
    const { db, sala, ana, anotar, publicar } = preparar(t);
    const id = publicar();
    for (const linha of linhas) anotar(ana, id, linha);
    const $ = fakeDOM(t);
    const painel = criarInspecao({
      $,
      t: (pt) => pt,
      estado: () => ({ sala: { id: sala.split('/').at(-1), papel: 'colaborador' }, membros: [] }),
      consultar: async (rota, metodo, dados) => db.responder(ana, metodo, rota, dados),
      indicador() {},
      avisar() {}
    });
    painel.exibir(true);
    await painel.aguardar();
    assert.equal($('insp-proximo').textContent, 'Próxima nota · 3');
    const visitas = [];
    for (let k = 0; k < 6; k++) {
      await $('insp-proximo').onclick();
      visitas.push($('insp-linha').textContent);
    }
    const unicas = [...new Set(linhas)];
    assert.deepEqual(
      visitas,
      Array.from({ length: 6 }, (_, i) => 'Linha ' + unicas[i % unicas.length])
    );
  });

async function anfitriao(t) {
  const s = preparar(t);
  const { db, sala, dono, ana } = s;
  const l = local(t);
  writeFileSync(join(l.WD, 'carrinho.ts'), 'export const itens=[];');
  const $ = fakeDOM(t);
  globalThis.Option = class {
    constructor(nome, id) {
      this.value = id;
      this.textContent = nome;
    }
  };
  configurarInspecao(({ projetoId, requestId, dados }) => {
    receberInspecao({ projetoId, requestId, ok: true, ...l.exec(dados.acao, dados) });
    return true;
  });
  t.after(() => configurarInspecao(undefined));
  const p = { id: 'loja', pasta: l.WD, nome: 'Loja' };
  const painel = criarInspecao({
    $,
    t: (pt) => pt,
    estado: () => ({
      sala: { id: sala.split('/').at(-1), papel: 'responsavel' },
      membros: [{ id: 'ana', nome: 'Ana' }]
    }),
    projetos: () => [p],
    projetoAtivo: () => p,
    consultar: async (rota, metodo, dados) => db.responder(dono, metodo, rota, dados),
    indicador() {},
    avisar() {}
  });
  const publicar = async () => {
    painel.exibir(true);
    await painel.aguardar();
    await new Promise((r) => setImmediate(r));
    for (const arquivo of $('insp-arvore').children) {
      const check = arquivo.children[0];
      check.checked = true;
      check.onchange();
    }
    await $('insp-publicar').onclick();
    await painel.aguardar();
    assert.equal($('insp-status').textContent, 'Prévia privada', $('insp-aviso').textContent);
    await $('insp-publicar').onclick();
    await painel.aguardar();
    assert.equal($('insp-status').textContent, 'Cópia compartilhada', $('insp-aviso').textContent);
    const copia = s.get(ana, '/inspecao').atual;
    assert.equal(copia.caminhos.length, 2);
    return copia.id;
  };
  const retirar = async () => {
    await $('insp-retirar').onclick();
    await painel.aguardar();
    assert.equal(s.get(ana, '/inspecao').atual, null);
  };
  return { ...s, $, painel, l, publicar, retirar };
}

test('Inspeção real do controlador · abre dois arquivos, navega, resolve, republica e persiste notas', async (t) => {
  const { ana, post, anotar, painel, publicar, retirar, $, l } = await anfitriao(t);
  const id = await publicar();
  anotar(ana, id, 2);
  post(ana, '/anotar', { id, caminho: 'carrinho.ts', linha: 1, nota: uuid(), texto: 'Itens de exemplo?' });
  painel.exibir(true);
  await painel.aguardar();
  assert.equal(l.pendencias().length, 2);
  await $('insp-proximo').onclick();
  assert.equal($('insp-caminho').textContent, caminho);
  await $('insp-proximo').onclick();
  assert.equal($('insp-caminho').textContent, 'carrinho.ts');
  await $('insp-notas')
    .children[0].children.find((el) => el.dataset.resolver)
    .onclick();
  await painel.aguardar();
  assert.equal(l.pendencias().length, 1);
  await retirar();
  const nova = await publicar();
  anotar(ana, nova, 3);
  await retirar();
  l.abrir();
  assert.deepEqual(
    l.pendencias().map((n) => n.linha),
    [3, 2]
  );
});

test('Encerrar inspeção imediatamente após comentário faz leitura final e preserva a nota', async (t) => {
  const { ana, anotar, publicar, retirar, l } = await anfitriao(t);
  const id = await publicar();
  anotar(ana, id);
  await retirar();
  l.abrir();
  assert.equal(l.pendencias().length, 1);
});

test('Cliente antigo recebe apenas confirmação ao pausar sem solicitar notas', async (t) => {
  const { ana, anotar, publicar, dono, painel, l, get, post } = await anfitriao(t);
  const id = await publicar();
  anotar(ana, id);
  assert.equal(get(ana, '/inspecao').atual.notas.length, 1);
  painel.limpar();
  await painel.aguardar();
  post(dono, '/pausar', {});
  assert.equal(get(ana, '/inspecao').atual, null);
  l.abrir();
  assert.equal(l.pendencias().length, 0);
});

test('Pausa após sincronizar mantém a cópia local da nota', async (t) => {
  const { ana, anotar, publicar, dono, painel, l, get, post } = await anfitriao(t);
  const id = await publicar();
  anotar(ana, id);
  painel.exibir(true);
  await painel.aguardar();
  painel.limpar();
  post(dono, '/pausar', {});
  assert.equal(get(ana, '/inspecao').atual, null);
  l.abrir();
  assert.equal(l.pendencias().length, 1);
});

test('Pausa salva a última nota mesmo antes de sincronizar e revoga a cópia no mesmo pedido', async t => {
  const { ana, anotar, publicar, dono, painel, l, get, db, sala } = await anfitriao(t);
  const id = await publicar();
  anotar(ana, id);
  const salvar = painel.prepararPausa();
  painel.limpar();
  const pausar = token => db.responder(token, 'POST', sala + '/pausar', {}, undefined, { comNotas: true });
  assert.deepEqual(pausar(ana), { ok: true });
  const { inspecao } = pausar(dono);
  assert.deepEqual(Object.keys(inspecao).sort(), ['id', 'notas']);
  assert.equal(get(ana, '/inspecao').atual, null);
  assert.deepEqual(pausar(dono), { ok: true });
  await salvar(inspecao);
  l.abrir();
  assert.equal(l.pendencias().length, 1);
  assert.equal(l.pendencias()[0].autor, 'Ana');
});
