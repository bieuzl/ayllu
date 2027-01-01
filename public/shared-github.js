// A escolha do projeto é local. Só o identificador do GitHub entra no convite.
export function criarGithubConvite({ el, t, projetos, projetoAtivo, painel, abrirProjeto, visualizar }) {
  const enviar = window.aylluBridge.githubConvite;
  const consulta = async dados => {
    try { return await enviar(dados); }
    catch { return { ok:false, erro:t('Falha ao acessar o GitHub.', 'Unable to access GitHub.') }; }
  };

  function campo(formulario, papel, antes) {
    const rotulo=document.createElement('label'), titulo=document.createElement('span');
    const select=document.createElement('select'), ajuda=document.createElement('small');
    titulo.textContent=t('Projeto do GitHub · opcional','GitHub project · optional');
    select.id='equipe-origem-'+papel;
    ajuda.id=select.id+'-info';
    select.setAttribute('aria-describedby',ajuda.id);
    rotulo.append(titulo,select,ajuda);
    el(formulario).querySelector(antes).before(rotulo);
    let versao=0, repositorio, assinatura;
    const orientar=()=>{
      ajuda.textContent=t('O colaborador poderá clonar com a própria conta.', 'The contributor can clone using their own account.');
    };
    function atualizar() {
      const lista=projetos().slice();
      rotulo.hidden=!enviar || el(papel).value!=='colaborador' || !lista.length;
      if (rotulo.hidden) {
        versao++;
        assinatura=repositorio=null;
        select.replaceChildren();
        return;
      }
      const nova=JSON.stringify(lista.map(p=>[p.id,p.nome,p.pasta]));
      if (nova===assinatura) return;
      versao++;
      assinatura=nova;
      repositorio=null;
      const ativo=projetoAtivo()?.id;
      lista.sort((a,b)=>Number(b.id===ativo)-Number(a.id===ativo));
      select.replaceChildren(new Option(t('Sem repositório','No repository'),''),
        ...lista.map(p=>new Option(p.nome,p.id)));
      orientar();
    }
    select.onchange=async()=>{
      const atual=++versao;
      repositorio=null;
      if (!select.value) return orientar();
      ajuda.textContent=t('Verificando origem…','Checking origin…');
      const r=await consulta({acao:'origem',projetoId:select.value});
      if (versao!==atual) return;
      if (r.ok) repositorio=r.repositorio;
      ajuda.textContent=repositorio ? 'github.com/'+repositorio :
        t('Sem origem no GitHub. Escolha outro projeto ou “Sem repositório”.','No GitHub origin. Choose another project or “No repository”.');
    };
    el(papel).addEventListener('change',atualizar);
    el(formulario).addEventListener('reset',()=>queueMicrotask(()=>{
      atualizar();
      el(papel).onchange?.();
    }));
    atualizar();
    return { atualizar, incluir() {
      if (el(papel).value!=='colaborador' || !select.value) return {};
      if (!repositorio) throw new Error(t('Confira o repositório do GitHub antes de convidar.','Check the GitHub repository before inviting.'));
      return { repositorio };
    }};
  }
  const campos={permissao:campo('hospedar','permissao','.equipe-rodape'),papel:campo('convidar','papel','button')};
  const metodo=el('metodo'), status=el('git-status'), conectar=el('conectar-github');
  const token=el('token-unico').querySelector('input'), dispositivo=el('dispositivo');
  const codigo=dispositivo.querySelector('code');
  let acesso, operacao, copia;
  function atualizar() {
    campos.permissao.atualizar();
    campos.papel.atualizar();
    selecionar();
  }
  function selecionar() {
    if (!copia || !Array.from(el('projeto').options).some(o=>o.value===copia)) return;
    const id=copia;
    copia=null;
    if (!el('projeto').value) {
      el('projeto').value=id;
      visualizar();
    }
    el('clonado').hidden=false;
    el('clonado').querySelector('span').textContent=t('Cópia local pronta','Local copy ready')+' · '+projetos().find(p=>p.id===id)?.nome;
    el('clonado').querySelector('button').onclick=()=>{ painel.close(); abrirProjeto(id); };
  }
  function ocupado(acao) {
    operacao=acao;
    metodo.disabled=conectar.disabled=el('adicionar').disabled=el('escolher').disabled=!!acao;
    el('clonar').hidden=!!acao;
    el('cancelar-git').hidden=!acao || acao==='estado';
    token.disabled=!!acao;
    codigo.textContent=token.value='';
    dispositivo.hidden=true;
  }
  metodo.onchange=()=>{
    token.value=status.textContent='';
    el('token-unico').hidden=metodo.value!=='token';
    if (!el('token-unico').hidden) token.focus();
  };
  function fechar() {
    if (operacao && acesso && operacao!=='estado') void consulta({...acesso,acao:'cancelar'});
    acesso=null;
    ocupado(null);
    status.textContent='';
    el('repo').removeAttribute('href');
    el('repo').textContent='';
    el('github').hidden=true;
  }
  function limpar() {
    fechar();
    copia=null;
    el('clonado').hidden=true;
    el('clonado').querySelector('button').onclick=null;
  }
  async function apresentar(sala) {
    if (!sala?.repositorio || !enviar) {
      if (acesso) fechar();
      el('sem-repo').hidden=false;
      return;
    }
    if (sala.id===acesso?.salaId && sala.repositorio===acesso.repositorio) return;
    fechar();
    const atual=acesso={ salaId:sala.id, repositorio:sala.repositorio };
    el('sem-repo').hidden=true;
    el('github').hidden=false;
    el('repo').textContent='github.com/'+sala.repositorio;
    el('repo').href='https://github.com/'+sala.repositorio;
    conectar.hidden=el('token-unico').hidden=true;
    metodo.replaceChildren(new Option(t('Público · sem login','Public · signed out'),'publico'));
    ocupado('estado');
    const r=await consulta({...atual,acao:'estado'});
    if (atual!==acesso) return;
    ocupado(null);
    if (!r.ok) {
      status.textContent=r.erro;
      acesso=null;
      el('clonar').hidden=true;
      return;
    }
    if (r.salvo) metodo.add(new Option(t('Token salvo','Saved token'),'salvo'));
    if (r.cli && r.autenticado) metodo.add(new Option(t('GitHub conectado','GitHub connected'),'cli'));
    metodo.add(new Option(t('Usar token uma vez','Use token once'),'token'));
    conectar.hidden=!r.cli || r.autenticado;
    if (!r.cli) status.textContent=t('Para entrar pelo navegador, instale o GitHub CLI. Você também pode usar um token.', 'Install GitHub CLI to sign in with a browser, or use a token.');
  }
  window.aylluBridge.codigoGithub?.(valor=>{
    if (operacao!=='conectar' || !acesso || !painel.open) return;
    codigo.textContent=valor;
    dispositivo.hidden=false;
  });
  async function executar(acao) {
    if (!acesso || operacao) return;
    const atual=acesso, pedido={...atual,acao};
    if (acao==='clonar') {
      pedido.metodo=metodo.value;
      if (pedido.metodo==='token') {
        pedido.token=token.value.trim();
        if (!pedido.token) { token.focus(); return; }
      }
    }
    ocupado(acao);
    status.textContent=acao==='conectar' ? t('Autorize a entrada no navegador…','Authorize in your browser…') :
      t('Aguardando a pasta e clonando o projeto…','Waiting for folder and cloning project…');
    const resposta=consulta(pedido);
    delete pedido.token;
    const r=await resposta;
    if (atual!==acesso) return;
    ocupado(null);
    if (!r.ok) {
      status.textContent=r.cancelado ? t('Operação cancelada.','Operation canceled.') : r.erro;
      return;
    }
    if (acao==='conectar') {
      conectar.hidden=el('token-unico').hidden=true;
      metodo.add(new Option(t('GitHub conectado','GitHub connected'),'cli'));
      metodo.value='cli';
      status.textContent=t('Conta conectada. Escolha onde salvar o projeto.', 'Connected. Choose where to save your project.');
    } else {
      copia=r.projetoId;
      status.textContent=t('Cópia local pronta.', 'Local copy ready.');
      selecionar();
    }
  }
  el('clonar').onclick=()=>executar('clonar');
  conectar.onclick=()=>executar('conectar');
  el('cancelar-git').onclick=()=>consulta({...acesso,acao:'cancelar'});
  return { atualizar, selecionar, incluir:papel=>campos[papel].incluir(), apresentar, limpar, fechar };
}
