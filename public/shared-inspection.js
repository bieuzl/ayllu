import { arvore, codigo, consultarLocal, elemento } from './inspection.js';

export function criarInspecao({$,t,estado,projetos,projetoAtivo,consultar,indicador,avisar}) {
  const el=id=>$('insp-'+id);
  const aba=$('equipe-aba-inspecao');
  const dono=()=>estado()?.sala.papel==='responsavel';
  const aberta=()=>$('equipe').open && !el('painel').hidden;
  const nome=id=>estado()?.membros.find(m=>m.id===id)?.nome || '@'+id;
  const selecionados=new Set();
  let geracao=0, leitura=0, proxima=0, operacao, atual, minha, previa, projeto, linha, arquivo;
  let caminhos=[], parcial=false, salvou='', tarefa=false;
  const podeComentar=()=>atual && (estado()?.sala.papel!=='observador' || atual.observadores);
  const publicado=()=>!!minha;
  const notas=()=>atual?.notas || [];
  const locais=()=>notas().filter(n=>n.caminho===arquivo?.caminho);
  const aviso=texto=>{el('aviso').textContent=texto;};
  const exibir=(id,sim)=>{el(id).hidden=!sim;};
  const escolhe=()=>dono() && !atual && !previa;
  const projetoValido=p=>p && projetos().some(a=>a.id===p.id && a.pasta===p.pasta);
  function fecharLinha() {
    linha=0;
    el('texto').value='';
    el('notas').replaceChildren();
    el('codigo').querySelector('.marcada')?.classList.remove('marcada');
    exibir('parecer',false);
  }
  function zerarArquivo() {
    leitura++;
    arquivo=null; fecharLinha();
    el('caminho').textContent=t('Somente leitura','Read only');
    el('codigo').replaceChildren(); el('codigo').onclick=null;
    el('filtro').value='';
  }
  function limpar() {
    geracao++;
    tarefa=false; proxima=0; atual=minha=projeto=previa=null; salvou='';
    caminhos=[]; parcial=false; selecionados.clear(); zerarArquivo();
    for (const id of ['arvore','projeto','status','contagem']) el(id).replaceChildren();
    el('comentar').checked=false;
    exibir('contagem',false); aviso('');
  }
  function instrucoes() {
    if (atual) return podeComentar()?t('Clique no número de uma linha para comentar.','Click a line number to comment.'):
      t('Apenas leitura. Você pode consultar os comentários da equipe.','Read only. You can view team comments.');
    if (!dono()) return t('O responsável ainda não compartilhou arquivos para inspeção.','The owner has not shared files for inspection yet.');
    if (previa) return t('Confira cada arquivo. A sala e o servidor receberão o conteúdo desta cópia. Mudanças futuras ficam privadas.','Review every file. The room and its server will receive this copy only.');
    return t('Marque até 32 arquivos. Apenas você vê esta seleção.','Select up to 32 files. Only you can see this selection.')+
      (parcial?t(' Lista limitada aos primeiros 4.096 arquivos.',' Limited to the first 4,096 files.'):'');
  }
  function controles() {
    const escolher=escolhe();
    el('status').textContent=atual?t('Cópia compartilhada','Shared snapshot'):previa?t('Prévia privada','Private preview'):t('Inspeção','Inspection');
    exibir('projeto',escolher);
    exibir('permissao',dono() && !atual);
    exibir('publicar',dono() && !atual && !minha);
    exibir('voltar',!!previa && !atual);
    exibir('retirar',dono() && !!(atual || minha));
    el('publicar').disabled=tarefa || !selecionados.size || selecionados.size>32;
    el('publicar').textContent=(previa?t('Compartilhar','Share'):t('Conferir seleção','Review selection'))+' ('+selecionados.size+')';
    for (const id of ['voltar','retirar','projeto','comentar','enviar']) el(id).disabled=tarefa;
    const total=notas().filter(n=>!n.resolvido).length;
    exibir('contagem',total>0);
    el('contagem').textContent=String(total);
    exibir('proximo',total>0);
    el('proximo').textContent=t('Próxima nota','Next note')+' · '+total;
    el('filtro').disabled=!atual && !dono();
    for (const check of el('arvore').querySelectorAll('input')) check.disabled=tarefa;
  }
  function renderArvore() {
    const lista=atual?.caminhos || previa?.map(a=>a.caminho) || (dono()?caminhos:[]);
    arvore(el('arvore'),lista,{abrir:abrirArquivo,ativo:arquivo?.caminho,notas:notas(),
      filtro:el('filtro').value,selecao:escolhe()?selecionados:null,alterar:controles});
  }
  function renderLinha() {
    if (!linha || !arquivo || !atual) return;
    el('linha').textContent=t('Linha ','Line ')+linha;
    exibir('parecer',true);
    exibir('form',podeComentar());
    const caixa=el('notas');
    caixa.replaceChildren();
    for (const n of locais().filter(n=>n.linha===linha)) {
      const item=elemento('div','','insp-nota');
      item.append(elemento('strong',nome(n.autor)),elemento('small',new Date(n.em).toLocaleString()));
      if (n.resolvido) item.append(elemento('small',t('Resolvido','Resolved')));
      else if (dono()) {
        const b=elemento('button',t('Resolver','Resolve'));
        b.dataset.resolver=n.nota;
        b.onclick=()=>acao(api=>api('resolver-nota',{id:n.id,nota:n.nota}));
        item.append(b);
      }
      item.append(elemento('p',n.texto));
      caixa.append(item);
    }
    if (!caixa.childElementCount && !podeComentar()) caixa.textContent=t('Sem comentários nesta linha.','No comments here.');
  }
  function marcar(n,rolar=false) {
    if (!atual || !arquivo) return;
    if (linha!==n) fecharLinha();
    linha=n;
    const alvo=el('codigo').querySelector('[data-linha="'+n+'"]');
    alvo?.classList.add('marcada');
    renderLinha();
    if (rolar) alvo?.scrollIntoView({block:'center'});
    if (podeComentar()) el('texto').focus({preventScroll:true});
  }
  async function abrirArquivo(caminho,irPara=0) {
    const vez=++leitura;
    arquivo=null; fecharLinha();
    el('caminho').textContent=caminho;
    const caixa=el('codigo');
    caixa.textContent=t('Carregando…','Loading…');
    try {
      let item=previa?.find(a=>a.caminho===caminho);
      if (atual) item=await consultar('/v1/salas/'+estado().sala.id+'/ver-arquivo','POST',{id:atual.id,caminho});
      else if (!item && dono()) item=(await consultarLocal(projeto.id,'prever',{caminhos:[caminho]})).arquivos[0];
      if (leitura!==vez || !item || item.caminho!==caminho) return;
      arquivo=item;
      codigo(caixa,item.conteudo,locais(),atual?marcar:null);
      caixa.scrollTop=caixa.scrollLeft=0;
      if (irPara) marcar(irPara,true);
    } catch (e) { if (vez===leitura) caixa.textContent=e.message; }
  }
  function render() {
    controles(); renderArvore(); renderLinha();
    if (arquivo) {
      const marcadas=new Set(locais().filter(n=>!n.resolvido).map(n=>n.linha));
      for (const n of el('codigo').querySelectorAll('.anotada')) n.classList.remove('anotada');
      for (const n of marcadas) el('codigo').querySelector('[data-linha="'+n+'"]')?.classList.add('anotada');
    }
    if (!arquivo && !el('codigo').childElementCount) el('codigo').replaceChildren(elemento('p',
      atual || dono()?t('Abra um arquivo na árvore à esquerda.','Open a file in the tree.'):t('Aguardando uma cópia do projeto.','Waiting for a snapshot.')));
  }
  async function listar() {
    if (!escolhe()) return;
    const p=projetos().find(p=>p.id===el('projeto').value);
    projeto=p && {id:p.id,pasta:p.pasta};
    const alvo=projeto;
    selecionados.clear(); caminhos=[]; zerarArquivo(); render();
    if (!p) return;
    try {
      const dados=await consultarLocal(p.id,'listar');
      if (alvo!==projeto || !escolhe()) return;
      caminhos=dados.caminhos; parcial=dados.parcial;
      render(); aviso(instrucoes());
    } catch (e) { if (alvo===projeto) aviso(e.message); }
  }
  async function guardar(dados, referencia=minha, autor=nome) {
    if (!referencia || dados?.id!==referencia.id || !dados.notas.length || !projetoValido(referencia.projeto)) return;
    const lote=dados.notas.filter(n=>n.id===referencia.id && referencia.versoes.has(n.caminho))
      .map(n=>({...n,autor:autor(n.autor),versao:referencia.versoes.get(n.caminho)}));
    const chave=JSON.stringify(lote);
    if (!lote.length || chave===salvou) return;
    await consultarLocal(referencia.projeto.id,'guardar',{notas:lote});
    if (minha===referencia) salvou=chave;
  }
  function prepararPausa() {
    if (!minha || !dono()) return;
    const referencia=minha;
    const autores=new Map(estado().membros.map(m=>[m.id,m.nome]));
    return dados=>guardar(dados,referencia,id=>autores.get(id) || '@'+id);
  }
  function ciclo(fn) {
    if (!estado() || (fn && tarefa) || (!fn && operacao)) return;
    const vez=geracao, base='/v1/salas/'+estado().sala.id+'/';
    const vigente=()=>geracao===vez && !!estado();
    const api=async(rota,corpo)=>{
      if (!vigente()) throw new Error();
      const dados=await consultar(base+rota,corpo?'POST':'GET',corpo);
      if (!vigente()) throw new Error();
      return dados;
    };
    if (fn) { tarefa=true; controles(); }
    const rodar=async()=>{
      if (!vigente()) return;
      if (fn) await fn(api,vigente);
      if (!vigente()) return;
      if (minha && !projetoValido(minha.projeto)) {
        try { await api('retirar-inspecao',{id:minha.id}); }
        catch (e) { if (e.status!==409) throw e; minha=null; indicador(); }
      } else if (minha && Date.now()>=minha.renovar) {
        try { await api('renovar-inspecao',{id:minha.id}); minha.renovar=Date.now()+30000; }
        catch (e) { if (e.status!==409) throw e; }
      }
      const {atual:nova}=await api('inspecao');
      if (minha && minha.id!==nova?.id) { minha=null; indicador(); }
      const mudou=atual?.id!==nova?.id;
      const atualizar=mudou || JSON.stringify(atual?.notas)!==JSON.stringify(nova?.notas);
      if (mudou) {
        previa=null; zerarArquivo(); selecionados.clear(); el('comentar').checked=false;
      }
      const qtd=notas().length;
      atual=nova;
      if (atual?.notas.length>qtd && !aberta()) avisar(t('Novo comentário em Salas da equipe → Inspeção.','New comment in Team rooms → Inspect.'));
      if (atualizar || fn) {
        aviso(instrucoes()); render();
        if (mudou && escolhe()) void listar();
      }
      await guardar(atual);
    };
    const atualOp=Promise.resolve(operacao).then(rodar).catch(e=>{
      if (!vigente()) return;
      if (!fn && atual) { atual=null; zerarArquivo(); render(); }
      aviso(e.status===404?t('Atualize o servidor para usar a inspeção.','Update the server to inspect files.'):
        e.status===400 || e.status===0?t('Confira os dados. Conteúdo sensível e links privados são bloqueados.','Check the input. Sensitive content is blocked.'):e.message);
    }).finally(()=>{
      if (operacao!==atualOp) return;
      operacao=null;
      if (vigente()) { tarefa=false; proxima=Date.now()+1400; controles(); }
    });
    operacao=atualOp;
  }
  const acao=fn=>ciclo(fn);
  el('projeto').onchange=listar;
  el('filtro').oninput=renderArvore;
  el('voltar').onclick=()=>{previa=null; zerarArquivo(); render(); aviso(instrucoes());};
  el('publicar').onclick=()=>acao(async(api,vigente)=>{
    if (!dono() || atual || !projetoValido(projeto)) return;
    if (!previa) {
      const alvo=projeto;
      const dados=await consultarLocal(alvo.id,'prever',{caminhos:[...selecionados]});
      if (!vigente() || alvo!==projeto) return;
      previa=dados.arquivos;
      zerarArquivo();
      await abrirArquivo(previa[0].caminho);
      return;
    }
    const id=crypto.randomUUID();
    const arquivos=previa.map(({caminho,conteudo})=>({caminho,conteudo}));
    await api('inspecao',{id,observadores:el('comentar').checked,arquivos});
    minha={id,projeto,versoes:new Map(previa.map(a=>[a.caminho,a.versao])),renovar:Date.now()+30000};
    indicador();
  });
  el('retirar').onclick=()=>acao(async api=>{
    const {atual:final}=await api('inspecao');
    await guardar(final);
    await api('retirar-inspecao',{id:atual?.id || minha.id});
  });
  el('fechar').onclick=fecharLinha;
  el('proximo').onclick=async()=>{
    // O painel mostra a conversa inteira de cada linha. Visite cada posição
    // uma vez por volta, mesmo com respostas intercaladas em outros arquivos.
    const posicoes=new Map();
    for (const n of notas()) {
      if (!n.resolvido) posicoes.set(n.caminho+':'+n.linha,n);
    }
    const lista=[...posicoes.values()];
    if (!lista.length) return;
    const pos=lista.findIndex(n=>n.linha===linha && n.caminho===arquivo?.caminho);
    const alvo=lista[(pos+1)%lista.length];
    if (arquivo?.caminho===alvo.caminho) marcar(alvo.linha,true);
    else { el('filtro').value=''; await abrirArquivo(alvo.caminho,alvo.linha); renderArvore(); }
  };
  el('form').onsubmit=e=>{
    e.preventDefault();
    const texto=el('texto').value.trim();
    if (!atual || !arquivo || !linha || !podeComentar() || !texto) return;
    const dados={id:atual.id,caminho:arquivo.caminho,linha,nota:crypto.randomUUID(),texto};
    acao(async api=>{
      await api('anotar',dados);
      if (arquivo?.caminho===dados.caminho && linha===dados.linha && el('texto').value.trim()===texto) el('texto').value='';
    });
  };
  function mostrar(sim) {
    aba.setAttribute('aria-pressed',String(sim));
    el('painel').hidden=!sim;
    if (!sim || !estado()) return;
    if (dono()) {
      el('projeto').replaceChildren(...projetos().map(p=>new Option(p.nome,p.id)));
      el('projeto').value=projeto?.id || estado().projeto || projetoAtivo()?.id || el('projeto').value;
      if (!projetoValido(projeto) && !atual) { previa=null; void listar(); }
    }
    proxima=0; render(); aviso(instrucoes()); ciclo();
  }
  return {exibir:mostrar,limpar,visivel:aberta,prepararPausa,publicando:publicado,projetoPublicado:()=>minha?.projeto.id,aguardar:()=>operacao,
    sincronizar(){ if (Date.now()>=proxima && (aberta() || minha || atual)) ciclo(); }};
}

