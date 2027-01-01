import { criarInspecao } from './shared-inspection.js';
import { criarDelegacao } from './shared-delegation.js';
import { criarCoordenacao } from './shared-coordination.js';
import { icone } from './icons.js';
import { atividadePublica } from './shared-activity.js';
import { chaveCaminho, sobrepoeChaves } from './shared-paths.js';

// Uma publicação é uma lista fixa. Atualizar o Git local nunca autoriza novos caminhos.
export function listaPublica(codigo, selecao, funcao) {
  const { repositorio, branch, commit, pr } = codigo;
  const arquivos = codigo.arquivos.filter(nome => selecao.has(nome));
  return { repositorio, branch, commit, arquivos, parcial: codigo.parcial || arquivos.length < codigo.arquivos.length,
    ...(pr ? {pr} : {}), ...(funcao ? {funcao} : {}) };
}

export function compararListas(local, outros) {
  if (!local) return [];
  const autores = new Map();
  for (const item of outros) {
    if (item.repositorio !== local.repositorio) continue;
    for (const nome of item.arquivos) {
      if (!local.arquivos.includes(nome)) continue;
      if (!autores.has(nome)) autores.set(nome, new Set());
      autores.get(nome).add(item.autor);
    }
  }
  return [...autores].map(([arquivo, ids]) => ({arquivo, autores:[...ids]}));
}

// O Git diferencia nomes por bytes. Mantenha os arquivos idênticos no
// contador original e explique à parte os riscos entre sistemas e branches.
export function riscosDeCaminho(local, outros) {
  if (!local) return [];
  const nomes=local.arquivos.map(arquivo=>({arquivo,chave:chaveCaminho(arquivo)}));
  const riscos=[];
  for (const item of outros) {
    if (item.repositorio!==local.repositorio) continue;
    for (const remoto of item.arquivos) {
      const alvo=chaveCaminho(remoto);
      const par=nomes.find(n=>n.arquivo!==remoto && sobrepoeChaves(n.chave,alvo));
      if (par) riscos.push({autor:item.autor,arquivo:par.arquivo,remoto,pasta:par.chave!==alvo});
    }
  }
  return riscos;
}

function no(tag, classe, texto) {
  const elemento=document.createElement(tag);
  if (classe) elemento.className=classe;
  if (texto != null) elemento.textContent=texto;
  return elemento;
}
function simbolo(nome) {
  const el=no('span','codigo-icone');
  el.innerHTML=icone(nome,15);
  return el;
}
function caminho(nome) {
  const el=no('span','codigo-caminho');
  const i=nome.lastIndexOf('/')+1;
  if (i) el.append(no('span','',nome.slice(0,i)));
  el.append(no('b','',nome.slice(i)));
  return el;
}
function linkGitHub(item, texto) {
  const link=no('a','codigo-gh',texto);
  link.target='_blank';
  link.rel='noopener noreferrer';
  link.href='https://github.com/'+item.repositorio+(item.pr ? '/pull/'+item.pr+'/files' : '');
  link.append(simbolo('external'));
  return link;
}

export function criarCodigoEquipe({$, t, projetos, agente, projetoAtivo, enviarLocal, tarefa, consultar, funcoes, indicador, estado, avisar}) {
  const el=id=>$('codigo-'+id);
  const aba=$('equipe-aba-codigo'), atividade=$('equipe-aba-atividade'), dialog=$('equipe');
  const projeto=el('projeto'), ficha=el('ficha');
  const selecionado=()=>projetos().find(p=>p.id===projeto.value);
  const visivel=()=>dialog.open && !el('painel').hidden;
  const podePublicar=()=>!!estado() && estado().sala.papel!=='observador';
  const rota=()=>'/v1/salas/'+estado().sala.id;
  const nome=id=>estado()?.membros.find(m=>m.id===id)?.nome || '#'+id;
  const versao=x=>JSON.stringify(x);
  let pendenteGitHub, ultimaConsulta, publicadoEm, anterior, previa, publicado, leitura, consulta, envio, ultimoPainel, listaProjetos;
  let itens=[], selecao=new Set(), geracao=0, proxima=0, renovar=0, pronto=false;
  const erro=mensagem=>{el('erro').textContent=mensagem;};
  const informar=mensagem=>{el('informe').textContent=mensagem;};
  const coordenacao=criarCoordenacao({
    $,t,estado,agente,projetos,projetoAtivo,enviarLocal,tarefa,consultar,funcoes,indicador,avisar,
    contexto:()=>({previa, lendo:!!leitura, erro:el('informe').textContent, publicado:publicadoEm?.projeto}),
    atualizar:()=>{if (!leitura && !pendenteGitHub) lerGit();},
    notificarDelegacao:(id,estado)=>delegacao.notificar(id,estado),
    abrirCodigo:()=>trocar(true)
  });
  const delegacao=criarDelegacao({$,t,estado,agente,projetos,projetoAtivo,consultar,funcoes,indicador,avisar,
    coordenacao, enviarLocal, contexto:()=>previa, abrirCodigo:()=>trocar(true), abrirFila:()=>trocar(false,true)});
  const inspecao=criarInspecao({$,t,estado,projetos,projetoAtivo,consultar,indicador,avisar});
  const publicando=()=>!!publicado || coordenacao.publicando() || delegacao.publicando() || inspecao.publicando();

  function trocar(abrir, coordenar=false, delegar=false, inspecionar=false) {
    inspecao.exibir(inspecionar);
    delegacao.exibir(delegar);
    coordenacao.exibir(coordenar);
    aba.setAttribute('aria-pressed',String(abrir));
    atividade.setAttribute('aria-pressed',String(!abrir && !coordenar && !delegar && !inspecionar));
    el('painel').hidden=!abrir;
    $('equipe-colunas').hidden=abrir || coordenar || delegar || inspecionar;
    if (!abrir && !coordenar && !delegar) return;
    preencherProjetos();
    if (!previa && !leitura) lerGit();
    if (delegar) delegacao.sincronizar();
    else if (coordenar) coordenacao.sincronizar();
    else void buscar();
  }
  $('equipe-aba-inspecao').onclick=()=>trocar(false,false,false,true);
  $('equipe-aba-delegacao').onclick=()=>trocar(false,false,true);
  $('equipe-aba-coordenacao').onclick=()=>trocar(false,true);
  aba.onclick=()=>trocar(true);
  atividade.onclick=()=>trocar(false);

  function marcar(valor, origem) {
    if (valor!==publicado) publicadoEm=valor ? origem || (previa && {projeto:previa.projeto,pasta:previa.pasta}) : null;
    publicado=valor;
    renovar=Date.now()+30000;
    el('ativo').hidden=!publicado;
    indicador();
  }
  function cancelarLeitura() {
    clearTimeout(leitura?.timer);
    leitura=null;
  }
  function limpar() {
    geracao++;
    coordenacao.limpar();
    delegacao.limpar();
    inspecao.limpar();
    cancelarLeitura();
    limparGitHub();
    consulta=previa=ultimoPainel=listaProjetos=null;
    itens=[]; pronto=false; proxima=0;
    marcar(null);
    trocar(false);
    erro(''); informar('');
    for (const id of ['projeto','ficha','previa','pareceres','alertas','equipe']) el(id).replaceChildren();
  }
  function preencherProjetos() {
    const locais=projetos();
    const assinatura=versao(locais.map(p=>[p.id,p.nome,p.pasta]));
    if (assinatura===listaProjetos) return;
    const alvo=listaProjetos ? projeto.value : estado()?.projeto || projetoAtivo()?.id;
    listaProjetos=assinatura;
    projeto.replaceChildren(new Option(t('Selecionar projeto…','Select project…'),''),
      ...locais.map(p=>new Option(p.nome,p.id)));
    projeto.value=locais.some(p=>p.id===alvo) ? alvo : '';
    if (previa && (previa.projeto!==projeto.value || previa.pasta!==selecionado()?.pasta)) {
      previa=null;
      limparGitHub();
      ficha.replaceChildren();
      renderizarLocal();
    }
  }
  function controles() {
    const bloqueado=!!envio || !!leitura || !!pendenteGitHub;
    const editar=podePublicar();
    projeto.disabled=ficha.disabled=!!publicado || bloqueado;
    ficha.disabled ||= ficha.options.length<2;
    el('atualizar').disabled=bloqueado;
    el('retirar').hidden=!publicado;
    el('retirar').disabled=!!envio;
    el('compartilhar').hidden=!editar || !!publicado;
    el('compartilhar').disabled=bloqueado || !previa || !pronto;
    el('tarefa').hidden=!previa || projetoAtivo()?.id!==projeto.value || !projetoAtivo()?.pastaValida;
    el('tarefa').textContent=ficha.value?t('Abrir entrega e PR','Open delivery and PR'):t('Criar tarefa isolada','New isolated task');
    el('privacidade').textContent=!editar
      ? t('Como observador, você pode comparar a equipe com sua cópia local.','As a viewer, compare the team with your local copy.')
      : publicado
        ? t('Lista fixa, visível mesmo com o painel fechado. Retire a lista para publicar outra versão.','This list stays shared when the panel closes. Withdraw it to share a new version.')
        : t('A sala verá o repositório, branch, commit, função, PR e nomes marcados. O conteúdo dos arquivos fica no computador.','The room sees the repository, branch, commit, role, PR and checked paths. File contents stay local.');
  }
  function lerGit() {
    cancelarLeitura();
    limparGitHub();
    const p=selecionado();
    previa=null;
    if (!p) {
      ficha.replaceChildren();
      informar(t('Selecione um projeto com origin no GitHub.','Select a project with a GitHub origin.'));
      renderizarLocal();
      return;
    }
    const requisicao=crypto.randomUUID();
    const fichaId=ficha.value;
    const timer=setTimeout(()=>receber({requisicao,projetoId:p.id,erro:t('O Git demorou a responder. Tente atualizar.','Git timed out. Try refreshing.')}),18000);
    leitura={requisicao,projeto:p.id,pasta:p.pasta,timer,fichaId};
    informar(t('Lendo Git local…','Reading local Git…'));
    renderizarLocal();
    if (!enviarLocal({t:'lerCodigoEquipe',projetoId:p.id,requisicao,...(fichaId?{fichaId}:{})})) {
      receber({requisicao,projetoId:p.id,erro:t('Sem conexão com o Ayllu.','Ayllu disconnected.')});
    }
  }
  function receber({t:tipo,requisicao,projetoId,codigo,github,erro:motivo}) {
    if (coordenacao.receber(requisicao,projetoId,codigo,motivo)) return;
    if (tipo==='githubEquipe') {
      if (!pendenteGitHub || pendenteGitHub.requisicao!==requisicao || projetoId!==previa?.projeto) return;
      clearTimeout(pendenteGitHub.timer);
      pendenteGitHub=null;
      el('consultar-gh').disabled=false;
      controles();
      if (motivo || !github || github.repositorio!==previa.codigo.repositorio) {
        el('gh-estado').textContent=motivo || t('Confira o repositório e sua conta GitHub.','Check the repository and GitHub account.');
        return;
      }
      ultimaConsulta={...github,hora:new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})};
      mostrarGitHub(ultimaConsulta);
      return;
    }
    if (!leitura || leitura.requisicao!==requisicao || leitura.projeto!==projetoId) return;
    const {pasta,fichaId}=leitura;
    cancelarLeitura();
    if (selecionado()?.pasta!==pasta || projeto.value!==projetoId) return;
    if (!codigo || motivo) {
      informar(motivo || t('Não foi possível ler o Git.','Could not read Git.'));
      renderizarLocal();
      return;
    }
    const responsavel=agente(codigo.agenteId);
    const funcao=responsavel?.projetoId===projetoId ? atividadePublica(responsavel).funcao : undefined;
    previa={projeto:projetoId,pasta,codigo,funcao};
    ficha.replaceChildren(new Option(t('Pasta principal','Main working tree'),''),
      ...codigo.fichas.map(f=>new Option((agente(f.agenteId)?.nome || t('Entrega','Delivery'))+' · '+f.branch,f.id)));
    ficha.value=fichaId;
    selecao=new Set(codigo.arquivos);
    const alterada=publicado && (codigo.repositorio!==publicado.repositorio || codigo.branch!==publicado.branch ||
      codigo.commit!==publicado.commit || publicado.arquivos.some(a=>!selecao.has(a)) || (!publicado.parcial && codigo.arquivos.length!==publicado.arquivos.length));
    informar(alterada?t('O Git mudou. A sala ainda vê a lista antiga. Retire-a para publicar uma nova lista.','Git changed. The room still sees your previous list. Withdraw it to publish again.'):'');
    renderizarLocal();
  }
  function limparGitHub() {
    clearTimeout(pendenteGitHub?.timer);
    ultimaConsulta=pendenteGitHub=null;
    el('github').hidden=true;
    el('consultar-gh').disabled=false;
    el('prs').replaceChildren();
    el('gh-estado').textContent=t('Consulta privada dos PRs abertos no origin. Usa a integração GitHub ou o GitHub CLI.','Privately check open PRs on origin using the GitHub integration or GitHub CLI.');
  }
  function mostrarGitHub({repositorio,prs,parcial,hora}) {
    const estadoPR={aprovado:t('Aprovado','Approved'),ajustes:t('Ajustes solicitados','Changes requested'),
      pendente:t('Revisão pendente','Review pending'),semParecer:t('Sem parecer','No review')};
    el('gh-estado').textContent=[repositorio,hora,prs.length+' '+t('em aberto','open'),parcial?t('lista parcial','partial list'):''].filter(Boolean).join(' · ');
    const meus=[previa.codigo,...itens.filter(i=>i.repositorio===repositorio && i.autor!==estado().usuario)];
    const linhas=prs.map(pr=>{
      const linha=no('div','codigo-pr');
      const situacao=pr.rascunho?t('Rascunho','Draft'):estadoPR[pr.revisao];
      linha.append(linkGitHub({repositorio,pr:pr.numero},'#'+pr.numero));
      const iguais=meus.filter(i=>i.branch===pr.branch);
      const vinculos=iguais.map(i=>(i.autor ? nome(i.autor) : t('Você','You'))+
        (i.commit!==pr.commit?t(' (commit diferente)',' (different commit)'):''));
      const centro=no('div');
      centro.append(no('code','',pr.branch+' → '+pr.base));
      if (vinculos.length) centro.append(no('small','',vinculos.join(' · ')));
      linha.append(centro,no('span',pr.rascunho?'':pr.revisao==='aprovado'?'codigo-ok':pr.revisao==='ajustes'?'codigo-rever':'',situacao));
      return linha;
    });
    el('prs').replaceChildren(...linhas);
  }
  el('consultar-gh').onclick=()=>{
    if (!previa || pendenteGitHub || previa.pasta!==selecionado()?.pasta || !estado()) return;
    const requisicao=crypto.randomUUID(), projetoId=previa.projeto;
    ultimaConsulta=null;
    el('consultar-gh').disabled=true;
    controles();
    el('prs').replaceChildren();
    el('gh-estado').textContent=t('Consultando GitHub…','Checking GitHub…');
    const falhou=()=>receber({t:'githubEquipe',projetoId,requisicao,erro:t('A consulta não respondeu. Tente novamente.','Request did not respond. Try again.')});
    pendenteGitHub={requisicao,timer:setTimeout(falhou,25000)};
    if (!enviarLocal({t:'consultarGithubEquipe',projetoId,requisicao,repositorio:previa.codigo.repositorio})) falhou();
  };
  projeto.onchange=()=>{ ficha.replaceChildren(); lerGit(); };
  ficha.onchange=lerGit;
  el('atualizar').onclick=()=>{ lerGit(); void buscar(); };
  el('tarefa').onclick=()=>{
    if (!previa || projetoAtivo()?.id!==previa.projeto) return;
    dialog.close();
    tarefa(ficha.value);
  };

  function referencias(item) {
    const bloco=no('div','codigo-refs');
    const sha=no('code','',item.commit.slice(0,8));
    sha.title=item.commit;
    bloco.append(simbolo('gitBranch'),no('span','',item.branch),sha);
    if (item.funcao) bloco.append(no('b','',funcoes[item.funcao]));
    return bloco;
  }
  function renderizarLocal() {
    coordenacao.desenhar();
    const caixa=el('previa');
    caixa.replaceChildren();
    const item=publicado || previa?.codigo;
    el('github').hidden=!previa;
    if (item) {
      const topo=no('div','codigo-linha');
      topo.append(linkGitHub({...item,pr:undefined},item.repositorio));
      if (item.pr) topo.append(linkGitHub(item,'PR #'+item.pr));
      caixa.append(topo,referencias({...item,funcao:item.funcao || previa?.funcao}));
      const lista=no('div','codigo-arquivos');
      const grupo=no('div','codigo-linha');
      const total=no('small');
      const atualizarTotal=()=>{total.textContent=(publicado?item.arquivos.length:selecao.size)+' / '+item.arquivos.length;};
      atualizarTotal();
      grupo.append(no('strong','',publicado?t('Lista publicada','Shared list'):t('Arquivos alterados','Changed files')),total);
      caixa.append(grupo);
      for (const arq of item.arquivos) {
        const linha=no('label','codigo-arquivo');
        if (!publicado && podePublicar()) {
          const check=no('input');
          check.type='checkbox'; check.checked=selecao.has(arq);
          check.onchange=()=>{ if (check.checked) selecao.add(arq); else selecao.delete(arq); atualizarTotal(); };
          linha.append(check);
        } else linha.append(simbolo('fileCode'));
        linha.append(caminho(arq)); lista.append(linha);
      }
      if (!item.arquivos.length) lista.append(no('p','',t('Nenhum caminho listado.','No paths listed.')));
      caixa.append(lista);
      if (item.parcial) caixa.append(no('small','codigo-parcial',t('Lista parcial. Alguns caminhos foram omitidos.','Partial list. Some paths were omitted.')));
    }
    controles();
    renderizarEquipe();
  }

  function pareceres(item) {
    const bloco=no('div','codigo-votos');
    for (const p of item.pareceres) {
      const ok=p.decisao==='aprovado';
      const linha=no('span',ok?'codigo-ok':'codigo-rever');
      linha.append(simbolo(ok?'checkCircle':'alert'),nome(p.autor)+' · '+(ok?t('Lista aprovada','List approved'):t('Ajustes solicitados','Changes requested')));
      bloco.append(linha);
    }
    return bloco;
  }
  function participante(item,local,riscos) {
    const artigo=no('article','codigo-pessoa');
    const topo=no('div','codigo-linha');
    const pessoa=no('div','codigo-pessoa-nome');
    pessoa.append(simbolo('users'),no('strong','',nome(item.autor)));
    const mesmo=local?.repositorio===item.repositorio;
    const rotulo=!local ? item.repositorio : mesmo ? t('Mesmo repositório','Same repository') : t('Outro repositório','Different repository');
    topo.append(pessoa,no('span',mesmo?'codigo-ok':'codigo-diverge',rotulo));
    artigo.append(topo);
    const dados=no('div','codigo-destino');
    if (local) dados.append(linkGitHub({...item,pr:undefined},item.repositorio));
    if (item.pr) dados.append(linkGitHub(item,'PR #'+item.pr));
    artigo.append(dados,referencias(item));
    const arquivos=no('div','codigo-arquivos');
    for (const arq of item.arquivos) {
      const linha=no('div','codigo-arquivo');
      const coincide=mesmo && (local.arquivos.includes(arq) || riscos.some(r=>r.autor===item.autor && r.remoto===arq));
      if (coincide) linha.classList.add('codigo-rever');
      linha.append(simbolo(coincide?'alert':'fileCode'),caminho(arq)); arquivos.append(linha);
    }
    if (!item.arquivos.length) arquivos.append(no('p','',t('Nenhum caminho listado.','No paths listed.')));
    artigo.append(arquivos);
    if (item.parcial) artigo.append(no('small','codigo-parcial',t('Lista parcial','Partial list')));
    artigo.append(pareceres(item));
    if (podePublicar() && mesmo) {
      const acoes=no('div','codigo-linha codigo-votar');
      for (const decisao of ['aprovado','ajustes']) {
        const botao=no('button','',decisao==='aprovado'?t('Aprovar lista','Approve list'):t('Pedir ajustes','Request changes'));
        botao.type='button';
        botao.dataset.decisao=decisao;
        botao.disabled=!pronto || !!envio || item.pareceres.some(p=>p.autor===estado().usuario && p.decisao===decisao);
        botao.onclick=()=>void gravar('pareceres','POST',{id:item.id,decisao});
        acoes.append(botao);
      }
      artigo.append(acoes);
    }
    return artigo;
  }

  function renderizarEquipe() {
    const atual=estado();
    if (!atual) return;
    const local=previa?.codigo || publicado;
    const outros=itens.filter(i=>i.autor!==atual.usuario);
    const assinatura=versao([local,publicado?.id,itens.map(({em,...i})=>i),atual.sala.papel,atual.membros.map(m=>[m.id,m.nome]),pronto,!!envio]);
    if (assinatura===ultimoPainel) return;
    ultimoPainel=assinatura;
    if (ultimaConsulta && previa) mostrarGitHub(ultimaConsulta);
    const meu=itens.find(i=>i.autor===atual.usuario && i.id===publicado?.id);
    el('pareceres').replaceChildren(...(meu?[pareceres(meu)]:[]));
    el('contagem').textContent=outros.length===1?t('1 publicação','1 shared list'):outros.length+t(' publicações',' shared lists');
    const alertas=el('alertas');
    alertas.replaceChildren();
    const comuns=compararListas(local,outros);
    const riscos=riscosDeCaminho(local,outros);
    if (riscos.length) {
      const titulo=no('strong');
      titulo.append(simbolo('alert'),t('Risco de conflito entre caminhos','Potential path conflicts'));
      alertas.append(titulo);
      for (const r of riscos.slice(0,5)) {
        const linha=no('div','codigo-linha');
        linha.append(caminho(r.arquivo),no('span','','↔'),caminho(r.remoto),no('span','',nome(r.autor)));
        alertas.append(linha);
      }
      if (riscos.length>5) alertas.append(no('small','',t('Veja os demais alertas nas listas da equipe.','See team lists for more warnings.')));
      if (riscos.some(r=>r.pasta)) alertas.append(no('p','',t('Um caminho é arquivo de um lado e pasta do outro. Combinem a estrutura antes de integrar.','A file on one side is a directory on the other. Agree on a structure before merging.')));
      if (riscos.some(r=>!r.pasta)) alertas.append(no('p','',t('Estes nomes podem apontar para o mesmo arquivo em outro computador. Combinem uma grafia única.','These names can refer to the same file on another computer. Agree on a single spelling.')));
    }
    if (comuns.length) {
      const titulo=no('strong');
      titulo.append(simbolo('alert'),comuns.length===1?t('1 arquivo em comum','1 overlapping file'):comuns.length+t(' arquivos em comum',' overlapping files'));
      alertas.append(titulo);
      for (const {arquivo,autores} of comuns) {
        const linha=no('div','codigo-linha');
        linha.append(caminho(arquivo),no('span','',autores.map(nome).join(', ')));
        alertas.append(linha);
      }
      alertas.append(no('p','',t('Confiram os trechos editados antes de integrar as mudanças.','Check the edited lines before merging changes.')));
    } else if (!riscos.length && local && outros.some(i=>i.repositorio===local.repositorio)) {
      alertas.append(no('p','',t('Nenhum arquivo em comum nas listas comparadas.','No overlapping files in the compared lists.')));
    }
    alertas.classList.toggle('codigo-sobreposicao',comuns.length>0 || riscos.length>0);
    const painel=el('equipe');
    painel.replaceChildren(...outros.map(i=>participante(i,local,riscos)));
    if (!outros.length) {
      const vazio=no('div','codigo-vazio');
      vazio.append(simbolo('gitBranch'),no('strong','',t('Aguardando a equipe','Waiting for teammates')),
        no('p','',t('Quando alguém compartilhar uma lista, você verá aqui os arquivos e as branches em comum.','When someone shares a list, you can compare changed files and branches here.')));
      painel.append(vazio);
    }
  }

  function buscar() {
    if (!estado() || envio || consulta || (!visivel() && !publicado)) return;
    const vez=geracao;
    proxima=Date.now()+1800;
    consulta=consultar(rota()+'/codigo').then(res=>{
      if (vez!==geracao || !estado()) return;
      pronto=true;
      erro('');
      itens=res.itens;
      if (publicado && !itens.some(i=>i.autor===estado().usuario && i.id===publicado.id)) {
        marcar(null);
        informar(t('Esta publicação saiu da sala. Atualize antes de enviar outra lista.','This list left the room. Refresh before sharing another list.'));
        renderizarLocal();
      } else {
        controles();
        renderizarEquipe();
      }
      if (publicado && Date.now()>=renovar) void gravar('codigo','POST',publicado,true);
    }).catch(e=>{
      if (vez!==geracao) return;
      proxima=Date.now()+5500;
      pronto=false;
      erro(e.status===404 ? t('Atualize o servidor da sala para usar Código.','Update the room server to use Code.') :
        t('Sem atualização da equipe. Os dados abaixo podem estar desatualizados.','Team connection lost. Data below may be stale.'));
      controles();
      renderizarEquipe();
    }).finally(()=>{ if (geracao===vez) consulta=null; });
    return consulta;
  }

  function gravar(recurso,metodo,dados,renovacao=false) {
    if (envio || !podePublicar()) return;
    const vez=++geracao;
    const origem=recurso==='codigo' && dados && previa ? {projeto:previa.projeto,pasta:previa.pasta} : publicadoEm;
    consulta=null;
    erro('');
    envio=consultar(rota()+'/'+recurso,metodo,dados).then(()=>{
      if (vez!==geracao) return;
      if (recurso==='codigo') {
        marcar(dados ?? null, origem);
        if (!renovacao) informar('');
      }
    }).catch(e=>{
      if (vez!==geracao) return;
      if (renovacao) renovar=Date.now()+10000;
      informar(e.status===409?t('A lista mudou ou expirou. Atualize a comparação.','List changed or expired. Refresh the comparison.'):
        e.status===400 || !e.status?t('Revise a branch e os caminhos. A sala recusou os metadados.','Review branch and paths. The room rejected these details.'):
        e.message);
    }).finally(()=>{
      envio=null;
      if (vez!==geracao) return;
      if (!renovacao) renderizarLocal();
      else controles();
      void buscar();
    });
    controles();
    if (!renovacao) renderizarEquipe();
    return envio;
  }
  el('compartilhar').onclick=()=>{
    if (!previa || publicado || !pronto || previa.pasta!==selecionado()?.pasta || previa.projeto!==projeto.value) return;
    if (estado()?.publicacao && estado().publicacao!==projeto.value) {
      informar(t('Pause a publicação dos agentes antes de compartilhar outro projeto.','Pause agent sharing before sharing another project.'));
      return;
    }
    const item=listaPublica(previa.codigo,selecao,previa.funcao);
    void gravar('codigo','POST',{id:crypto.randomUUID(),...item});
  };
  el('retirar').onclick=()=>void gravar('codigo','DELETE');
  function sincronizar() {
    const atual=estado();
    aba.disabled=$('equipe-aba-coordenacao').disabled=$('equipe-aba-inspecao').disabled=!atual;
    $('equipe-aba-delegacao').hidden=!atual || atual.sala.papel==='observador';
    if (!atual) {
      if (anterior) limpar();
      anterior=null;
      return;
    }
    const chave=[atual.sala.id,atual.usuario,atual.sala.papel].join('/');
    if (anterior!==chave) {
      const aberta=visivel(), coordenar=coordenacao.visivel(),
        delegar=delegacao.visivel() && atual.sala.papel!=='observador',
        inspecionar=inspecao.visivel();
      limpar();
      anterior=chave;
      if (aberta || coordenar || delegar || inspecionar) trocar(aberta,coordenar,delegar,inspecionar);
    }
    if (publicadoEm && !projetos().some(p=>p.id===publicadoEm.projeto && p.pasta===publicadoEm.pasta)) {
      if (!envio) void gravar('codigo','DELETE');
    }
    if (visivel() || coordenacao.visivel() || delegacao.visivel()) preencherProjetos();
    coordenacao.sincronizar();
    delegacao.sincronizar();
    inspecao.sincronizar();
    if (Date.now()>=proxima && (visivel() || (publicado && Date.now()>=renovar))) void buscar();
  }
  return { receber, sincronizar, publicando, coordenacao, delegacao, inspecao, projetoPublicado:()=>publicadoEm?.projeto, aguardarEnvios:()=>Promise.allSettled([envio,coordenacao.aguardar(),delegacao.aguardar(),inspecao.aguardar()]) };
}
