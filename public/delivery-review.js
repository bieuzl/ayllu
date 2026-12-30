import { lerDiff } from './delivery-patch.js';

// Em modo dividido cada sequência de remoções e inserções começa na mesma altura.
export function alinharLinhas(linhas) {
  let esquerda = 0, direita = 0;
  return linhas.map(item => {
    if (item.antes != null && item.depois != null) esquerda = direita = Math.max(esquerda, direita);
    if (item.antes != null) esquerda++;
    if (item.depois != null) direita++;
    return { ...item, ordem: item.antes != null ? esquerda : direita };
  });
}

function criar(tag, classe, texto) {
  const el = document.createElement(tag);
  if (classe) el.className = classe;
  if (texto != null) el.textContent = texto;
  return el;
}

function botao(texto, acao, classe = 'cfg-btn') {
  const el = criar('button', classe, texto);
  el.type = 'button';
  el.addEventListener('click', acao);
  return el;
}

function exibirComentario(comentario, ajustar) {
  const { arquivo, linha, lado, em, autor, texto, id, commit } = comentario;
  const nota = criar('article', 'rev-nota');
  const topo = criar('div', 'rev-barra');
  topo.append(criar('strong', '', autor), criar('small', '', new Date(em).toLocaleString('pt-BR', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
  })));
  const local = arquivo + ' · ' + lado + ' · L' + linha + (commit ? ' · ' + commit.slice(0, 8) : '');
  nota.append(topo, criar('code', 'rev-ref', local), criar('p', '', texto));
  if (ajustar) nota.append(botao('Pedir ajuste ao agente', () => ajustar(id)));
  return nota;
}

function editorComentario(alvo, voltar, gravar) {
  const editor = criar('div', 'rev-editor');
  const rotulo = 'Comentar ' + alvo.arquivo + ' · ' + alvo.lado + ' · L' + alvo.linha;
  const texto = criar('textarea');
  texto.maxLength = 1500;
  texto.rows = 3;
  texto.placeholder = 'O que precisa mudar nesta linha?';
  texto.setAttribute('aria-label', rotulo);
  const acoes = criar('div', 'rev-barra');
  const salvar = botao('Salvar comentário', () => gravar({ ...alvo, texto: texto.value.trim() }), 'cfg-btn-primary');
  salvar.disabled = true;
  texto.addEventListener('input', () => { salvar.disabled = !texto.value.trim(); });
  editor.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      voltar();
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) salvar.click();
  });
  acoes.append(botao('Cancelar', voltar), salvar);
  editor.append(criar('strong', '', rotulo), texto, acoes);
  return editor;
}

const estados = new WeakMap();

export function ocuparRevisao(raiz, ocupado) {
  if (!raiz || raiz.dataset.ocupado === String(ocupado)) return;
  raiz.dataset.ocupado = String(ocupado);
  raiz.querySelectorAll('button.rev-numero, .rev-nota button, .rev-editor button, .rev-editor textarea')
    .forEach(el => { el.disabled = ocupado; });
  const salvar = raiz.querySelector('.rev-editor .cfg-btn-primary');
  if (salvar) salvar.disabled ||= !raiz.querySelector('.rev-editor textarea').value.trim();
}

export function desenharRevisao(raiz, {
  diff = '', aviso = '', conflitos = [], comentarios = [], assinatura = '', gravar, ajustar, abrirFicha, fichas = [], ocupado = false, revisor = false
}) {
  const chave = JSON.stringify([diff, aviso, conflitos, comentarios, assinatura, revisor, !!gravar, !!ajustar]);
  const anterior = estados.get(raiz);
  estados.set(raiz, { chave, gravar, ajustar });
  if (anterior?.chave === chave) return ocuparRevisao(raiz, ocupado);
  raiz.classList.add('revisao-diff');
  raiz.replaceChildren();
  delete raiz.dataset.ocupado;
  const solicitar = id => estados.get(raiz).ajustar(id);
  const restantes = new Set(comentarios);
  const atuais = new Map();
  const chaveLinha = c => JSON.stringify([c.arquivo, c.lado, c.linha]);
  for (const c of comentarios) {
    if (!assinatura || assinatura !== c.assinatura) continue;
    const ref = chaveLinha(c);
    if (!atuais.has(ref)) atuais.set(ref, []);
    atuais.get(ref).push(c);
  }
  if (aviso) raiz.append(criar('p', 'rev-aviso', aviso));
  if (conflitos.length) {
    const alerta = criar('aside', 'rev-aviso');
    alerta.append(criar('strong', '', 'Alterações em paralelo'));
    const demais = criar('details');
    const limite = 4;
    demais.append(criar('summary', '', 'Ver mais (' + (conflitos.length - limite) + ')'));
    for (const [indice, c] of conflitos.entries()) {
      const linha = criar('div');
      const outra = fichas.find(item => item.id === c.fichaId);
      const nome = outra ? outra.agente + ' · ' + outra.pedido.split('\n')[0].slice(0, 64) : c.origem;
      const origem = c.fichaId && abrirFicha ? botao(nome, () => abrirFicha(c.fichaId), 'rev-outra') : criar('strong', '', nome);
      linha.append(criar('code', '', c.arquivo), ' também mudou em ', origem);
      (indice < limite ? alerta : demais).append(linha);
    }
    if (conflitos.length > limite) alerta.append(demais);
    raiz.append(alerta);
  }

  let ativo;
  function numero(bloco, alvo) {
    if (!assinatura || !gravar) return criar('span', 'rev-numero', alvo.linha);
    const bot = botao(alvo.linha, () => {
      if (ativo?.value.trim()) {
        ativo.closest('details').open = true;
        ativo.focus();
        return;
      }
      ativo?.closest('.rev-editor').remove();
      const editor = editorComentario(alvo, () => {
        editor.remove();
        ativo = null;
        bot.focus();
      }, dados => estados.get(raiz).gravar(dados));
      bloco.append(editor);
      ativo = editor.querySelector('textarea');
      ativo.focus();
    }, 'rev-numero');
    bot.title = 'Comentar linha ' + alvo.linha + ' · ' + alvo.lado + ' · ' + alvo.arquivo;
    bot.setAttribute('aria-label', bot.title);
    return bot;
  }

  function linhaCodigo(arquivo, item) {
    const comum = item.antes != null && item.depois != null;
    const tipo = comum ? 'igual' : item.antes == null ? 'mais' : 'menos';
    const bloco = criar('div', 'rev-trecho rev-' + tipo);
    bloco.style.setProperty('--ordem', item.ordem);
    const notas = [];
    for (const lado of ['antes', 'depois']) {
      if (item[lado] == null) continue;
      const alvo = { arquivo, linha: item[lado], lado };
      const codigo = criar('div', 'rev-codigo rev-' + lado);
      codigo.append(numero(bloco, alvo), criar('span', 'rev-sinal', comum ? '' : lado === 'antes' ? '−' : '+'),
        criar('code', '', item.texto));
      bloco.append(codigo);
      for (const c of atuais.get(chaveLinha(alvo)) ?? []) {
        notas.push(exibirComentario(c, revisor && ajustar ? solicitar : null));
        restantes.delete(c);
      }
    }
    bloco.append(...notas);
    return bloco;
  }
  const arquivos = lerDiff(diff);
  if (arquivos.length) {
    const barra = criar('div', 'rev-barra rev-opcoes');
    const modos = criar('div', 'rev-modos');
    function alternar(unificado) {
      raiz.classList.toggle('rev-unificado', unificado);
      dividido.setAttribute('aria-pressed', String(!unificado));
      junto.setAttribute('aria-pressed', String(unificado));
    }
    const dividido = botao('Lado a lado', () => alternar(false), 'rev-modo');
    const junto = botao('Unificado', () => alternar(true), 'rev-modo');
    modos.append(dividido, junto);
    alternar(raiz.classList.contains('rev-unificado'));
    barra.append(criar('small', '', assinatura && gravar ? 'Clique no número da linha para comentar.' : 'Somente leitura'), modos);
    raiz.append(barra);
  }
  for (const arquivo of arquivos) {
    const detalhe = criar('details', 'rev-arquivo');
    detalhe.open = true;
    const titulo = criar('summary');
    titulo.append(criar('code', '', arquivo.nome || 'Metadados do Git'));
    detalhe.append(titulo);
    if (!arquivo.trechos.length) detalhe.append(criar('pre', '', arquivo.bruto));
    else {
      titulo.append(criar('span', 'rev-adicoes', '+' + arquivo.inseridas), criar('span', 'rev-remocoes', '−' + arquivo.removidas));
      const colunas = criar('div', 'rev-colunas');
      colunas.append(criar('span', '', 'Antes'), criar('span', '', 'Depois'));
      detalhe.append(colunas);
      for (const trecho of arquivo.trechos) {
        const grade = criar('div', 'rev-grade');
        for (const item of alinharLinhas(trecho.linhas)) grade.append(linhaCodigo(arquivo.nome, item));
        detalhe.append(criar('code', 'rev-contexto', trecho.cabecalho), grade);
      }
    }
    raiz.append(detalhe);
  }
  if (restantes.size) {
    const historico = criar('details', 'rev-historico');
    historico.append(criar('summary', '', 'Comentários fora desta comparação (' + restantes.size + ')'));
    for (const c of restantes) historico.append(exibirComentario(c));
    raiz.append(historico);
  }
  ocuparRevisao(raiz, ocupado);
}
