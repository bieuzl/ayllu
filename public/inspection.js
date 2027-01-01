import { icone } from './icons.js';

const pedidos=new Map();
let enviar;
export function configurarInspecao(fn) { enviar=fn; }
export function receberInspecao(m) { pedidos.get(m.requestId)?.(m); }
export function consultarLocal(projetoId,acao,dados={}) {
  const requestId=crypto.randomUUID();
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>responder({}),12000);
    function responder(m) {
      clearTimeout(timer);
      pedidos.delete(requestId);
      if (m.ok && m.projetoId===projetoId) resolve(m);
      else reject(new Error(m.erro || 'Não foi possível ler o projeto.'));
    }
    pedidos.set(requestId,responder);
    if (!enviar({t:'inspecaoLocal',projetoId,requestId,dados:{acao,...dados}})) responder({});
  });
}
export function elemento(tag,texto='',classe='') {
  const n=document.createElement(tag);
  if (classe) n.className=classe;
  n.textContent=texto;
  return n;
}
function simbolo(nome) {
  const span=elemento('span');
  span.innerHTML=icone(nome,14);
  return span;
}
export function arvore(raiz,caminhos,{ativo='',abrir,selecao,alterar,notas=[],filtro=''}={}) {
  // A listagem assíncrona pode terminar durante a navegação pelo teclado.
  const foco=document.activeElement&&raiz.contains(document.activeElement)?document.activeElement:null;
  const pasta=()=>({pastas:new Map(),arquivos:[]});
  const topo=pasta();
  const abertas=new Set([...raiz.querySelectorAll('details[open]')].map(d=>d.dataset.dir));
  for (const caminho of caminhos) {
    if (filtro && !caminho.toLowerCase().includes(filtro.toLowerCase())) continue;
    const partes=caminho.split('/');
    const nome=partes.pop();
    let atual=topo;
    for (const dir of partes) {
      if (!atual.pastas.has(dir)) atual.pastas.set(dir,pasta());
      atual=atual.pastas.get(dir);
    }
    atual.arquivos.push({nome,caminho});
  }
  function montar(no,prefixo,pai) {
    for (const [dir,filhos] of [...no.pastas].sort(([a],[b])=>a.localeCompare(b))) {
      const d=elemento('details'), cab=elemento('summary');
      d.dataset.dir=prefixo+dir+'/';
      cab.append(simbolo('folder'),elemento('span',dir));
      d.append(cab); pai.append(d);
      function carregar() {
        if (d.open && d.childElementCount===1) montar(filhos,d.dataset.dir,d);
      }
      d.ontoggle=carregar;
      d.open=!!filtro || ativo.startsWith(d.dataset.dir) || abertas.has(d.dataset.dir);
      carregar();
    }
    for (const {nome,caminho} of no.arquivos.sort((a,b)=>a.nome.localeCompare(b.nome))) {
      const linha=elemento('div','','insp-item');
      if (selecao) {
        const check=elemento('input');
        check.type='checkbox'; check.value=caminho; check.checked=selecao.has(caminho);
        check.setAttribute('aria-label','Compartilhar '+caminho);
        check.onchange=()=>{
          if (check.checked) selecao.add(caminho); else selecao.delete(caminho);
          alterar();
        };
        linha.append(check);
      }
      const b=elemento('button');
      b.type='button'; b.title=caminho; b.dataset.arquivo=caminho;
      b.setAttribute('aria-pressed',String(ativo===caminho));
      b.append(simbolo('fileCode'),elemento('span',nome));
      const total=notas.filter(n=>!n.resolvido && n.caminho===caminho).length;
      if (total) b.append(elemento('b',String(total)));
      b.onclick=()=>{
        for (const m of raiz.querySelectorAll('[data-arquivo]')) m.setAttribute('aria-pressed',String(m===b));
        abrir(caminho);
      };
      linha.append(b); pai.append(linha);
    }
  }
  raiz.replaceChildren();
  montar(topo,'',raiz);
  if(foco){
    const proximo=[...raiz.querySelectorAll('button[data-arquivo],summary,input[type=checkbox]')].find(el=>{
      if(el.tagName!==foco.tagName)return false;
      if(el.tagName==='SUMMARY')return el.parentElement.dataset.dir===foco.parentElement.dataset.dir;
      if(el.tagName==='INPUT')return el.value===foco.value;
      return el.dataset.arquivo===foco.dataset.arquivo;
    });
    (proximo||raiz.parentElement?.querySelector('input[type=search]'))?.focus({preventScroll:true});
  }
  if (!raiz.childElementCount) raiz.append(elemento('small',filtro?'Nenhum resultado.':'Nenhum arquivo disponível.'));
}

// Cores de leitura simples. O conteúdo da sala é sempre texto, inclusive HTML.
function pintar(linha) {
  const saida=elemento('code');
  if (linha.length>1000) { saida.textContent=linha; return saida; }
  const tokens=/\/\/.*|#[ \t].*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[`](?:\\.|[^`\\])*[`]|\b(?:export|import|from|const|let|var|async|await|def|function|class|public|private|interface|if|else|for|of|in|return|new|void|throw|try|catch|switch|case|type|extends|true|false|null|undefined)\b|\b[\w$]+(?=\s*\()|\b\d+(?:\.\d+)?\b/g;
  let pos=0;
  for (const m of linha.matchAll(tokens)) {
    const v=m[0];
    const tipo=/^[#/]/.test(v)?'comentario':/^["'`]/.test(v)?'string':/^\d/.test(v)?'numero':
      /^\s*\(/.test(linha.slice(m.index+v.length))?'funcao':'palavra';
    saida.append(linha.slice(pos,m.index),elemento('span',v,'insp-'+tipo));
    pos=m.index+v.length;
  }
  saida.append(linha.slice(pos));
  return saida;
}
export function codigo(caixa,texto,notas,selecionar) {
  const linhas=document.createDocumentFragment();
  const comNotas=new Set(notas.filter(n=>!n.resolvido).map(n=>n.linha));
  for (const [idx,valor] of texto.split(/\r\n?|\n/).entries()) {
    const num=idx+1;
    const n=elemento('div','','insp-fonte');
    n.dataset.linha=String(num);
    const b=elemento('button',String(num));
    b.type='button'; b.title='Linha '+num+(selecionar?' · Ver comentários':'');
    b.setAttribute('aria-label',b.title);
    b.disabled=!selecionar;
    if (comNotas.has(num)) n.classList.add('anotada');
    n.append(b,pintar(valor || ' '));
    linhas.append(n);
  }
  caixa.replaceChildren(linhas);
  caixa.onclick=selecionar ? e=>{
    const linha=e.target.closest('[data-linha]');
    if (!linha || (!e.target.closest('button') && !window.getSelection().isCollapsed)) return;
    selecionar(Number(linha.dataset.linha));
  }:null;
}
let abertura=0;
export async function abrirArvoreLocal({$,p,arquivos,artefatos,selecionado,ler,cancelar}) {
  const vez=++abertura;
  const lista=$('arqs-lista'), visor=$('arqs-conteudo'), bloco=$('arqs-notas');
  const busca=elemento('input'), arv=elemento('div','','insp-arvore');
  busca.type='search'; busca.placeholder='Filtrar arquivos'; busca.setAttribute('aria-label',busca.placeholder);
  let ativo=selecionado, notas=[], extras=[], versao;
  lista.replaceChildren(busca,arv); bloco.hidden=true;
  function comentarios() {
    const grupo=notas.filter(n=>n.caminho===ativo);
    bloco.hidden=!grupo.length;
    bloco.replaceChildren();
    for (const n of grupo) {
      const item=elemento('div','','insp-nota');
      const anterior=n.versao!==versao;
      const ver=elemento('button',(anterior?'Versão anterior · ':'')+'Linha '+n.linha+' · '+n.autor);
      ver.disabled=anterior;
      ver.onclick=()=>{
        const linha=visor.querySelector('[data-linha="'+n.linha+'"]');
        linha?.scrollIntoView({block:'center'});
      };
      const resolver=elemento('button','Resolver localmente');
      resolver.onclick=async()=>{
        try {
          await consultarLocal(p.id,'resolver',{id:n.id,nota:n.nota});
          if (abertura!==vez) return;
          notas=notas.filter(m=>m!==n); render(); comentarios();
          if (n.caminho===ativo && !notas.some(m=>m.caminho===ativo && m.linha===n.linha)) {
            visor.querySelector('[data-linha="'+n.linha+'"]')?.classList.remove('anotada');
          }
        } catch { resolver.textContent='Tentar novamente'; }
      };
      item.append(ver,resolver,elemento('p',n.texto)); bloco.append(item);
    }
  }
  async function abrir(caminho) {
    cancelar(); ativo=caminho; versao=null; bloco.hidden=true;
    visor.onclick=null;
    if (!notas.some(n=>n.caminho===ativo)) return ler(caminho,'lerArquivo');
    $('arqs-path-head').textContent=caminho;
    visor.textContent='Carregando…';
    try {
      const {arquivos:[a]}=await consultarLocal(p.id,'prever',{caminhos:[caminho]});
      if (vez!==abertura || ativo!==caminho) return;
      versao=a.versao;
      codigo(visor,a.conteudo,notas.filter(n=>n.caminho===caminho && n.versao===versao));
    } catch {
      if (vez!==abertura || ativo!==caminho) return;
      visor.textContent='Arquivo removido ou indisponível para inspeção.';
    }
    comentarios();
  }
  function render() {
    arvore(arv,new Set([...extras,...arquivos,...notas.map(n=>n.caminho)]),{ativo,abrir,notas,filtro:busca.value});
  }
  busca.oninput=render;
  for (const nome of artefatos) {
    const b=elemento('button',nome,'viewer-pill');
    b.onclick=()=>{ ativo=''; bloco.hidden=true; ler(nome,'lerArtefato'); };
    lista.append(b);
  }
  render();
  const [a,b]=await Promise.allSettled([consultarLocal(p.id,'listar'),consultarLocal(p.id,'pendencias')]);
  if (vez!==abertura) return;
  extras=a.value?.caminhos || [];
  notas=b.value?.notas || [];
  render();
  if (ativo) abrir(ativo);
}

