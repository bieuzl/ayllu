import { atividadePublica, agruparAtividade } from './shared-activity.js';
import { criarGithubConvite } from './shared-github.js';
import { criarCodigoEquipe } from './shared-code.js';
import { criarMapaEquipe } from './shared-map.js';
import { caminhoCurto } from './cli.js';

export function criarCompartilhamento({ $, t, projetos, projetoAtivo, agente, avisar, enviarLocal, tarefa, novo, abrirProjeto }) {
  const enviar = window.aylluBridge?.colaboracao;
  if (!enviar) return null;

  const el = nome => $('equipe-' + nome);
  const painel = $('equipe');
  const mapa=criarMapaEquipe({abrir:()=>abrir(), t});
  let vinculo, ultimaLeitura, falhas=0, ultimaConexao, rede, lembrada=false;
  let versaoMemoria=0, memoria;
  const papeis = {responsavel:t('Responsável','Owner'), colaborador:t('Colaborador','Contributor'), observador:t('Observador','Viewer')};
  const funcoes = {diretor:t('Diretor','Director'), frontend:'Frontend', backend:'Backend', qa:'QA', design:'Design', prompt:'Prompt',
    integracao:t('Integração','Integration'), release:'Release', agente:t('Agente','Agent')};
  const estados = {disponivel:t('Disponível','Available'), executando:t('Em execução','Running'), aguardando:t('Aguardando','Waiting'),
    concluido:t('Concluiu','Completed'), erro:t('Erro','Error'), pausado:t('Em pausa','Paused')};
  const hora = ms => new Date(ms).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'});
  let perfil, sala, preferido, publicacao, timer, trabalho, pausa = false, geracao = 0;
  let ultimaVista = '', ultimoProjeto = '', ultimoConvite = '', emAcao = false;
  let consultaConvites = 0, direta = false, conectando = false;
  const avisoInternet = t('Para redes diferentes. A descoberta pública usa seu IP e a chave pública da sala. Algumas redes bloqueiam a conexão.',
    'For different networks. Public discovery uses your IP and the public room key. Some networks block the connection.');
  const avisoMista = t('Para uma equipe em redes diferentes e no mesmo Wi-Fi. A descoberta é pública e os participantes podem ver seu endereço de rede local.',
    'For a team on different networks and the same Wi-Fi. Discovery is public and peers may see your local network address.');
  const avisoLocal = t('Use o mesmo Wi-Fi ou rede cabeada. Em redes diferentes, use um convite de Internet.',
    'Use the same Wi-Fi or wired network. For different networks, use an Internet invite.');
  const explicarPapel=papel=>papel==='observador'
    ? t('Pode observar e ler os arquivos compartilhados. Só comenta se você permitir.','Can view shared files and comment when allowed.')
    : t('Pode comentar, publicar agentes e participar das tarefas. Os arquivos continuam em leitura.','Can comment, share agents and work on tasks. Shared files stay read-only.');
  el('papel').onchange=()=>{el('papel-detalhe').textContent=explicarPapel(el('papel').value);};
  el('papel').onchange();
  function orientar() {
    el('lan').hidden=el('rede').value!=='internet';
    if (el('lan').hidden) el('permitir-lan').checked=false;
    el('rede-info').textContent=el('rede').value==='internet'
      ? (el('permitir-lan').checked ? avisoMista : avisoInternet + ' ' + t('No mesmo Wi-Fi, escolha Rede local ou permita a conexão local abaixo.', 'On the same Wi-Fi, select Local network or allow the local connection below.'))
      : avisoLocal;
    el('papel-info').textContent=explicarPapel(el('permissao').value);
    const link=el('link').value.trim();
    el('destino').textContent=link.startsWith('ayllu://sala/1/internet/') ? avisoInternet :
      link.startsWith('ayllu://sala/1/local/') ? avisoLocal :
      t('Peça ao anfitrião que mantenha a sala aberta.', 'Ask the host to keep the room open.');
  }
  el('permitir-lan').onchange=el('rede').onchange=el('permissao').onchange=el('link').oninput=orientar;
  orientar();
  function aba(criar) {
    erro('');
    mostrar('hospedar',criar);
    mostrar('participar',!criar);
    el('aba-criar').setAttribute('aria-pressed',String(criar));
    el('aba-entrar').setAttribute('aria-pressed',String(!criar));
    el('avancado').open=false;
    if (criar) el('link').value='';
    orientar();
    el(criar?'sala-nome':'link').focus();
  }
  el('aba-criar').onclick=()=>aba(true);
  el('aba-entrar').onclick=()=>aba(false);
  const pendentes = new Map(), identidades = new Map();
  const erro = texto => { el('erro').textContent=texto; };
  const mostrar = (id, visivel) => { el(id).hidden=!visivel; };

  const github = criarGithubConvite({ el, t, projetos, projetoAtivo, painel, abrirProjeto, visualizar });
  el('adicionar').onclick=()=>novo();
  el('escolher').onclick=()=>el('projeto').focus();
  function orientarCopia() {
    const visivel=sala?.papel==='colaborador' && !pausa && !publicacao && !el('projeto').value &&
      (!sala.repositorio || (!falhas && !!ultimaLeitura));
    mostrar('copia',visivel);
    mostrar('escolher',el('projeto').options.length>=2);
    github.apresentar(visivel ? sala : null);
  }

  async function requisitar(pedido) {
    const resposta=await enviar(pedido);
    if (!resposta.ok) throw Object.assign(new Error(resposta.erro), {status:resposta.status});
    return resposta.dados;
  }
  const nomeRede = tipo => tipo==='internet' ? t('Internet · experimental','Internet · experimental') :
    tipo==='local' ? t('Rede local','Local network') : t('Servidor próprio','Custom server');
  async function lerMemoria() {
    const versao=++versaoMemoria;
    const dados=await requisitar({acao:'memoria'});
    if (versao!==versaoMemoria || perfil) return;
    memoria=dados;
    const {disponivel,existe,salva}=dados;
    mostrar('salva',existe);
    mostrar('sem-cofre',!disponivel && !existe);
    mostrar('retomar',!!salva);
    mostrar('esquecer-aviso',false);
    for (const tipo of ['host','visita']) {
      const check=el('lembrar-'+tipo);
      check.parentElement.hidden=existe || !disponivel;
      if (check.parentElement.hidden) check.checked=false;
    }
    if (salva && painel.open && document.activeElement===el('sala-nome')) el('retomar').focus();
    el('salva-nome').textContent=salva?.nome || t('Acesso salvo indisponível','Saved access unavailable');
    el('salva-info').textContent=salva ? [salva.apelido,nomeRede(salva.rede),
      salva.modo==='hospedar'?t('Anfitrião','Host'):t('Convidado','Guest')].join(' · ') :
      t('Confira o cofre do sistema ou esqueça o acesso.','Check your system key store or forget access.');
  }
  el('retomar').onclick=()=>executar(()=>conectarDireto({acao:'retomar'}));
  el('esquecer').onclick=()=>{ mostrar('esquecer-aviso',true); el('manter').focus(); };
  el('manter').onclick=()=>mostrar('esquecer-aviso',false);
  el('apagar').onclick=()=>executar(async()=>{
    await requisitar({acao:'esquecer'});
    await lerMemoria();
  });
  el('repetir').onclick=()=>{ if (!trabalho) void atualizar(); };

  function atualizarMapa() {
    const projeto=projetoAtivo();
    const local=publicacao || vinculo;
    if (!sala || pausa || !ultimaLeitura || !local || projeto?.id!==local.id || projeto.pasta!==local.pasta) {
      mapa.limpar();
      return;
    }
    mapa.atualizar({salaId:sala.id, nome:sala.nome, projetoId:local.id, usuarioId:perfil.usuario.id,
      membros:ultimaLeitura.membros, eventos:ultimaLeitura.eventos, semSinal:falhas>0});
  }
  function vincular(p) {
    vinculo=p && {id:p.id,pasta:p.pasta};
    atualizarMapa();
  }
  el('mapa-projeto').onchange=()=>vincular(projetos().find(p=>p.id===el('mapa-projeto').value));
  function prepararMapa() {
    const lista=el('mapa-projeto');
    const opcoes=projetos();
    mostrar('mapa',!pausa && !publicacao && !!opcoes.length);
    if (pausa || publicacao) return;
    lista.replaceChildren(new Option(t('Somente na sala','Room only'),''),
      ...opcoes.map(p=>new Option(p.nome+' · '+caminhoCurto(p.pasta),p.id)));
    lista.value=opcoes.find(p=>p.id===vinculo?.id && p.pasta===vinculo.pasta)?.id || '';
  }
  const consultar = (rota, metodo='GET', corpo) => requisitar({acao:'consultar', metodo, rota, corpo});
  const caminho = id => '/v1/salas/' + id;
  const postar = (recurso, corpo) => consultar(caminho(sala.id) + recurso,'POST',corpo);
  const post = (rota,corpo) => consultar(rota,'POST',corpo);
  const codigo=criarCodigoEquipe({
    $, t, projetos, agente, projetoAtivo, enviarLocal, tarefa, consultar, funcoes, indicador, avisar,
    estado: () => sala && perfil && !pausa ? {
      sala, publicacao:publicacao?.id, usuario:perfil.usuario.id, membros:ultimaLeitura?.membros || [], projeto:(publicacao || vinculo)?.id
    } : null
  });
  function linha(texto, acao, titulo) {
    const bloco=document.createElement('div');
    const nome=document.createElement('span');
    nome.textContent=texto;
    bloco.append(nome);
    if (acao) {
      const botao=document.createElement('button');
      botao.textContent=titulo;
      botao.onclick=()=>executar(acao);
      bloco.append(botao);
    }
    return bloco;
  }
  function apagarCodigo() {
    el('convite').value=ultimoConvite='';
    mostrar('segredo',false);
  }
  function indicador() {
    const botao = el('ativa');
    const publicando = !pausa && (!!publicacao || codigo.publicando());
    const estado = !sala ? '' : pausa ? t('Pausada','Paused') : publicando ? t('Publicando','Sharing') : t('Conectado','Connected');
    const nome = t('Equipes','Teams');
    mostrar('ativa',true);
    botao.classList.toggle('publicando', publicando);
    botao.classList.toggle('conectada', !!sala && !pausa);
    el('texto').textContent = publicando ? estado : nome;
    botao.title = [nome, sala?.nome, estado, publicacao?.nome].filter(Boolean).join(' · ');
    botao.setAttribute('aria-label',botao.title);
  }
  function exibir() {
    orientarCopia();
    mostrar('acesso',!sala);
    mostrar('inicio',!perfil);
    mostrar('voltar',!direta);
    el('usuario').parentElement.hidden=direta;
    el('usuario').required=!direta;
    el('convidar').querySelector('button').textContent=direta?t('Gerar outro link','Create another link'):t('Convidar','Invite');
    el('sair').textContent=!direta?t('Desconectar','Disconnect'):sala?.papel==='responsavel'?t('Encerrar sala','End room'):t('Sair da sala','Leave room');
    mostrar('entrada',!!perfil);
    mostrar('sair',!!perfil);
    mostrar('painel',!!sala);
    codigo.sincronizar();
    el('conta').textContent=perfil ? perfil.usuario.nome+(direta?' · '+papeis[sala.papel]:' · @'+perfil.usuario.id) : '';
    indicador();
    if (!sala && perfil) {
      el('salas').replaceChildren(...perfil.salas.map(s=>linha(s.nome+' · '+papeis[s.papel],()=>entrar(s),t('Abrir','Open'))));
    }
    if (!sala) return;
    el('sala').textContent=sala.nome;
    el('pausar').textContent=pausa?t('Retomar','Resume'):t('Pausar','Pause');
    prepararMapa();
    el('rede-atual').textContent=nomeRede(rede);
    mostrar('lembrada',lembrada);
    mostrar('publicacao',!pausa && sala.papel!=='observador');
    mostrar('convidar',!pausa && sala.papel==='responsavel');
    mostrar('prever',!publicacao);
    mostrar('publicando',!!publicacao);
    if (publicacao) el('publicando').textContent=publicacao.nome+' · '+publicacao.itens.map(i=>funcoes[i.funcao]).join(', ')+
      t('. Pause para alterar.','. Pause to change.');
  }
  function encerrarSala() {
    ++geracao; clearTimeout(timer); trabalho=null;
    sala=publicacao=null; pausa=false; direta=false;
    github.limpar();
    vinculo=ultimaLeitura=ultimaConexao=rede=null;
    falhas=0; lembrada=false;
    mapa.limpar();
    mostrar('diagnostico',false);
    mostrar('repetir',false);
    el('presenca').textContent='';
    el('mapa-projeto').replaceChildren();
    el('ativa').classList.remove('sem-sinal');
    mostrar('confirmar',false);
    if (!perfil) {
      el('avancado').open=false;
      el('hospedar').reset();
      el('participar').reset();
      if (painel.open) void lerMemoria().catch(e=>erro(e.message));
      orientar();
    }
    pendentes.clear();
    apagarCodigo();
    for (const id of ['nome','usuario','codigo']) el(id).value='';
    for (const id of ['pessoas','pendentes','feed','agentes','projeto']) el(id).replaceChildren();
    el('convidar').reset();
    ultimaVista=ultimoProjeto='';
    exibir();
  }
  function tratar(e, perderSala=false) {
    if (e.status===401 || e.status===410 || (perderSala && e.status===403)) {
      if (direta) void enviar({acao:'sair'});
      if (direta || e.status===401) {perfil=null;identidades.clear();}
      else perfil.salas=perfil.salas.filter(s=>s.id!==sala?.id);
      encerrarSala();
      if (!painel.open) avisar(e.message,'erro');
    }
    erro(e.message);
  }
  async function executar(acao) {
    if (emAcao) return;
    emAcao=true;
    erro('');
    try { await acao(); }
    catch(e) {tratar(e);}
    finally { emAcao=false; }
  }
  function formulario(id,acao) {
    el(id).onsubmit=e=>{e.preventDefault();void executar(acao);};
  }
  function abrir(p) {
    erro('');
    if (p && !sala) preferido=p.id;
    if (p && sala?.papel==='responsavel' && !publicacao) { preferido=p.id; ultimoProjeto=''; el('projeto').value=''; }
    if (p && publicacao && p.id!==publicacao.id) erro(t('Já há outro projeto em publicação. Pause antes de mudar.', 'Another project is live. Pause before switching.'));
    exibir();
    if (!painel.open) painel.showModal();
    github.atualizar();
    if (!perfil) {
      void lerMemoria().catch(e=>erro(e.message));
      if (p || !el('sala-nome').value) {
        const nome=(p || projetos().find(item=>item.id===preferido))?.nome;
        el('sala-nome').value=nome && /^[\p{L}\p{M}\p{N} _.'-]{1,60}$/u.test(nome)?nome:'';
      }
      aba(!!p || !el('hospedar').hidden);
    }
    else if (sala && !pausa) { prepararProjetos(); void atualizar(); }
  }

  function prepararProjetos() {
    if (!sala || pausa || publicacao || sala.papel==='observador') return;
    const opcoes=projetos();
    const lista=el('projeto');
    const assinatura=JSON.stringify(opcoes.map(p=>[p.id,p.nome,p.pasta,p.agentes.map(a=>[a.id,a.nome])]));
    if (assinatura!==ultimoProjeto) {
      const selecionado=lista.value || preferido;
      lista.replaceChildren(new Option(t('Escolher projeto…','Choose a project…'),''),
        ...opcoes.map(p=>new Option(p.nome+' · '+caminhoCurto(p.pasta),p.id)));
      lista.value=opcoes.some(p=>p.id===selecionado)?selecionado:'';
      ultimoProjeto=assinatura;
      prepararMapa();
      visualizar();
    }
  }
  function visualizar() {
    orientarCopia();
    const p=projetos().find(p=>p.id===el('projeto').value);
    el('agentes').replaceChildren();
    el('publicar').disabled=true;
    for (const a of p?.agentes || []) {
      const label=document.createElement('label'), check=document.createElement('input');
      check.type='checkbox'; check.value=a.id;
      const direita=document.createElement('small');
      label.append(check,a.nome,direita);
      const rotulo=document.createElement('input');
      rotulo.type='text'; rotulo.hidden=true; rotulo.maxLength=60;
      rotulo.placeholder=t('Rótulo público opcional, sem dados privados','Optional public label, no private data');
      rotulo.setAttribute('aria-label',t('Rótulo público','Public label')+' · '+a.nome);
      rotulo.pattern=String.raw`[\p{L}\p{M}\p{N} _.'\-]+`;
      rotulo.title=t('Use letras, números, espaços, ponto, hífen ou sublinhado.', 'Use letters, numbers, spaces, periods, dashes or underscores.');
      rotulo.disabled=true;
      check.onchange=()=>{rotulo.hidden=rotulo.disabled=!check.checked;};
      el('agentes').append(label,rotulo);
    }
    if (p && !p.agentes?.length) el('agentes').textContent=t('Sem agentes neste projeto.','No agents in this project.');
    previa(p);
  }
  function previa(p) {
    for (const check of el('agentes').querySelectorAll('input[type=checkbox]')) {
      const a=agente(check.value);
      if (!a || a.projetoId!==p?.id) {check.checked=false;check.disabled=true;continue;}
      const {funcao,estado}=atividadePublica(a,p.revisaoAtiva);
      check.nextElementSibling.textContent=funcoes[funcao]+' · '+estados[estado];
    }
    el('publicar').disabled=!el('agentes').querySelector('input:checked');
  }
  el('projeto').onchange=visualizar;
  el('agentes').onchange=()=>previa(projetos().find(p=>p.id===el('projeto').value));
  formulario('prever',async()=>{
    if (pausa || publicacao || sala.papel==='observador') return;
    const p=projetos().find(p=>p.id===el('projeto').value);
    if (!p) return;
    if (codigo.projetoPublicado() && codigo.projetoPublicado()!==p.id) {
      erro(t('Retire a lista de arquivos em Código antes de publicar agentes de outro projeto.','Withdraw the list in Code before sharing agents from another project.'));
      return;
    }
    const itens=[];
    for (const check of el('agentes').querySelectorAll('input:checked')) {
      const a=agente(check.value);
      if (a?.projetoId!==p.id) continue;
      const chave=JSON.stringify([sala.id,p.id,p.pasta,a.id]);
      if (!identidades.has(chave)) identidades.set(chave,crypto.randomUUID());
      const rotulo=check.parentElement.nextElementSibling.value.trim();
      itens.push({id:a.id,nome:a.nome,agente:identidades.get(chave),funcao:atividadePublica(a).funcao,rotulo,seq:0});
    }
    if (!itens.length) return;
    vincular(p);
    publicacao={id:p.id,pasta:p.pasta,nome:p.nome,itens};
    exibir();
    sincronizar();
    await atualizar();
  });

  function sincronizar() {
    if (!sala || pausa) return;
    codigo.sincronizar();
    atualizarMapa();
    if (!publicacao) {
      if (painel.open && sala.papel!=='observador') {
        prepararProjetos();
        github.selecionar();
        previa(projetos().find(p=>p.id===el('projeto').value));
      }
      return;
    }
    const p=projetos().find(p=>p.id===publicacao.id && p.pasta===publicacao.pasta);
    for (const item of publicacao.itens) {
      const a=agente(item.id);
      if (!p || a?.projetoId!==p.id || item.nome!==a.nome || atividadePublica(a).funcao!==item.funcao) {
        void pausar().catch(e=>tratar(e));
        avisar(t('Publicação pausada. Confira o projeto e os agentes.','Sharing paused. Check your project and agents.'));
        return;
      }
      const {estado}=atividadePublica(a,p.revisaoAtiva);
      if (item.estado===estado) continue;
      item.estado=estado;
      item.seq=Math.max(Date.now(),item.seq+1);
      const evento={agente:item.agente,funcao:item.funcao,estado,sequencia:item.seq};
      if (item.rotulo) evento.rotulo=item.rotulo;
      pendentes.set(item.agente,evento);
    }
    if (pendentes.size && !trabalho) void atualizar();
  }
  function desenhar(dados, consulta) {
    const {membros,eventos,convites}=dados;
    // A leitura atual também revalida a autorização após pausa ou reconexão.
    const removido=sala.repositorio && !dados.repositorio;
    sala.repositorio=dados.repositorio;
    ultimaLeitura=dados;
    if (removido) github.limpar();
    if (painel.open && dados.papel===sala.papel && (removido || sala.repositorio)) orientarCopia();
    if (dados.papel!==sala.papel) {
      sala.papel=dados.papel;
      const cadastro=perfil.salas.find(s=>s.id===sala.id);
      if (cadastro) cadastro.papel=dados.papel;
      if (dados.papel==='observador') {
        publicacao=null;
        pendentes.clear();
        el('agentes').replaceChildren();
        el('projeto').replaceChildren();
        ultimoProjeto='';
      }
      exibir();
      prepararProjetos();
    }
    codigo.sincronizar();
    atualizarMapa();
    el('presenca').textContent=membros.filter(m=>m.online).length+' / '+membros.length+' online';
    el('presenca').classList.remove('desatualizado');
    const assinatura=JSON.stringify([membros.map(m=>[m.id,m.online,m.papel,m.nome]),eventos,convites]);
    if (assinatura===ultimaVista) return;
    ultimaVista=assinatura;
    if (consulta===consultaConvites && ultimoConvite && !convites.some(c=>c.id===ultimoConvite)) apagarCodigo();
    const grupo=agruparAtividade(eventos);
    const abertos=new Set([...el('feed').querySelectorAll('details[open]')].map(d=>d.dataset.id));
    const feed=[];
    for (const [id,historico] of [...grupo].sort((a,b)=>b[1].at(-1).em-a[1].at(-1).em)) {
      const ultimo=historico.at(-1);
      const pessoa=membros.find(m=>m.id===ultimo.autor);
      if (!pessoa) continue;
      const detalhes=document.createElement('details'), topo=document.createElement('summary');
      detalhes.dataset.id=id; detalhes.open=abertos.has(id);
      const principal=document.createElement('strong'), dono=document.createElement('small'), estado=document.createElement('span');
      principal.textContent=ultimo.rotulo || funcoes[ultimo.funcao];
      dono.textContent=(ultimo.rotulo ? funcoes[ultimo.funcao]+' · ' : '')+pessoa.nome+(direta?'':' · @'+pessoa.id);
      if ([...grupo.values()].some(h=>h!==historico && h.at(-1).autor===ultimo.autor && h.at(-1).funcao===ultimo.funcao)) {
        dono.textContent+=' · '+ultimo.agente.slice(0,4);
      }
      principal.append(dono);
      estado.dataset.estado=ultimo.estado;
      estado.textContent=estados[ultimo.estado];
      const tempo=document.createElement('time');
      tempo.textContent=hora(ultimo.em);
      tempo.title=new Date(ultimo.em).toLocaleString();
      topo.append(principal,estado,tempo);
      detalhes.append(topo);
      if (!pessoa.online) {
        topo.classList.add('ausente');
        dono.textContent+=t(' · Ausente',' · Away');
      }
      for (const e of historico.slice().reverse()) {
        const reg=document.createElement('p');
        reg.textContent=new Date(e.em).toLocaleString()+' · '+estados[e.estado]+(e.rotulo && e.rotulo!==ultimo.rotulo?' · '+e.rotulo:'');
        detalhes.append(reg);
      }
      feed.push(detalhes);
    }
    el('feed').replaceChildren(...feed);
    if (!feed.length) el('feed').textContent=t('Nenhum agente publicado nesta sala.','No agents shared in this room.');
    const gerenciar=sala.papel==='responsavel' && !pausa;
    const remover=async rota=>{
      await consultar(caminho(sala.id)+rota,'DELETE');
      await atualizar();
    };
    el('pessoas').replaceChildren(...membros.map(m=>{
      const conta=direta ? (m.id.startsWith('convite_') ? ' · #'+m.id.slice(8) : '') : ' · @'+m.id;
      const bloco=linha(m.nome+conta,gerenciar && m.id!==perfil.usuario.id ? ()=>remover('/membros/'+m.id):null,t('Remover','Remove'));
      const sub=document.createElement('small');
      sub.textContent=papeis[m.papel]+' · '+(m.online?t('Online','Online'):t('Ausente','Away'));
      if (gerenciar && m.id!==perfil.usuario.id) {
        const seletor=document.createElement('select');
        seletor.setAttribute('aria-label',t('Permissão de ','Access for ')+m.nome);
        for (const papel of ['observador','colaborador']) seletor.add(new Option(papeis[papel],papel));
        seletor.value=m.papel;
        seletor.onchange=()=>{
          const papel=seletor.value, idSala=sala.id;
          seletor.value=m.papel;
          if (papel===m.papel) return;
          void executar(async()=>{
            await post(caminho(idSala)+'/membros/'+m.id,{papel});
            await trabalho;
            if (sala?.id===idSala && !pausa) await atualizar();
          });
        };
        bloco.lastChild.setAttribute('aria-label',t('Remover ','Remove ')+m.nome);
        bloco.insertBefore(seletor,bloco.lastChild);
      }
      bloco.firstChild.append(sub);
      return bloco;
    }));
    el('pendentes').replaceChildren(...convites.map(c=>linha((direta?t('Convite ','Invite ')+c.usuario.replace('convite_',''):'@'+c.usuario)+' · '+papeis[c.papel],()=>remover('/convites/'+c.id),t('Revogar','Revoke'))));
  }
  function atualizar() {
    if (trabalho) return trabalho;
    if (!sala || pausa) return;
    const vez=geracao, rota=caminho(sala.id);
    clearTimeout(timer);
    let atraso=1400;
    trabalho=(async()=>{
      try {
        for (const [id,evento] of [...pendentes]) {
          if (vez!==geracao) return;
          try { await post(rota+'/eventos',evento); }
          catch (e) {
            // A permissão pode ter mudado durante a publicação. Consulte o papel
            // atual antes de interpretar a recusa de escrita como remoção.
            if (e.status!==403) throw e;
            break;
          }
          if (pendentes.get(id)===evento) pendentes.delete(id);
        }
        if (vez!==geracao) return;
        const consulta=consultaConvites;
        const dados=await consultar(rota);
        if (vez!==geracao) return;
        falhas=0;
        ultimaConexao=hora(Date.now());
        mostrar('repetir',false);
        mostrar('diagnostico',false);
        el('sinal').textContent=t('Atualizado às ','Updated at ')+ultimaConexao;
        el('ativa').classList.remove('sem-sinal');
        desenhar(dados,consulta);
      } catch(e) {
        if (vez!==geracao) return;
        if (e.status===401 || e.status===403 || e.status===410) tratar(e,true);
        else if (e.status===400 || e.status===409) {
          tratar(e); void pausar().catch(falha=>tratar(falha));
        }
        else {
          falhas++;
          if (sala.repositorio) { github.fechar(); mostrar('copia',false); }
          atraso=Math.min(30000,1500*2**Math.min(falhas,5));
          el('diagnostico').textContent=(ultimaConexao?t('Último sinal às ','Last update at ')+ultimaConexao+'. ':'')+
            (rede==='local'?t('Confira a rede local e se o anfitrião reabriu a sala.', 'Check the local network and whether the host reopened the room.'):
              t('Confira a conexão e a disponibilidade da sala.','Check your connection and room availability.'))+
            t(' Nova tentativa em ',' Retrying in ')+atraso/1000+' s.';
          el('presenca').textContent=t('Presença desatualizada','Presence out of date');
          el('presenca').classList.add('desatualizado');
          mostrar('diagnostico',true);
          mostrar('repetir',true);
          atualizarMapa();
          el('sinal').textContent=t('Sem atualização · tentando reconectar','Stale · reconnecting');
          el('ativa').classList.add('sem-sinal');
        }
      } finally {
        if (vez===geracao) {
          trabalho=null;
          timer=setTimeout(atualizar,pendentes.size && atraso===1400?40:atraso);
        }
      }
    })();
    return trabalho;
  }
  async function pausar() {
    if (!sala || pausa) return;
    const rota=caminho(sala.id);
    const salvarNotas=codigo.inspecao.prepararPausa();
    mapa.limpar(); ultimaLeitura=null;
    mostrar('diagnostico',false); mostrar('repetir',false);
    el('presenca').textContent=t('Sem atualização','Not updating');
    pausa=true; geracao++; clearTimeout(timer);
    publicacao=null; pendentes.clear(); apagarCodigo();
    el('sinal').textContent=t('Em pausa','Paused');
    el('pendentes').replaceChildren(); el('pessoas').replaceChildren();
    ultimaVista=ultimoProjeto='';
    exibir();
    const vez=geracao;
    await trabalho;
    if (vez===geracao) {
      await codigo.aguardarEnvios();
      if (vez!==geracao) return;
      trabalho=null;
      const resposta=await post(rota+'/pausar',{});
      await salvarNotas?.(resposta.inspecao);
    }
  }
  async function entrar(s) {
    if (!perfil.salas.some(c=>c.id===s.id)) perfil.salas.push(s);
    sala=s; pausa=false;
    // Não associe por engano o projeto ativo ao convite de outra pessoa.
    if (s.papel!=='responsavel') preferido=null;
    vincular(projetos().find(p=>p.id===preferido)); el('sinal').textContent=t('Conectando…','Connecting…');
    exibir(); prepararProjetos(); github.atualizar(); await atualizar();
  }
  function revelar(convite) {
    if (!painel.open || pausa || !sala) return;
    consultaConvites++;
    el('convite').value=convite.codigo;
    ultimoConvite=convite.id;
    el('segredo').querySelector('label').textContent=direta
      ? t('Envie em privado e confirme quem entrou. O link vale uma vez, por até 24 h ou até a sala fechar.',
          'Send privately and verify who joined. Single use, up to 24h or until the room closes.')
      : t('Envie o código em privado. Uso único, válido por 24 horas.','Send the code privately. Single use, valid for 24 hours.');
    el('copiar').textContent=t('Copiar','Copy');
    mostrar('segredo',true);
    el('copiar').focus();
  }
  async function conectarDireto(pedido) {
    conectando=true;
    mostrar('aguarde',true);
    const botoes=el('inicio').querySelectorAll('button');
    botoes.forEach(b=>b.disabled=true);
    try {
      const r=await requisitar(pedido);
      if (!painel.open) return enviar({acao:pedido.acao==='retomar'?'cancelar':'sair'});
      rede=pedido.rede || (pedido.acao==='retomar'?memoria?.salva?.rede:pedido.codigo.startsWith('ayllu://sala/1/internet/')?'internet':'local');
      lembrada=pedido.acao==='retomar' || !!pedido.lembrar;
      direta=true;
      perfil=r.perfil;
      el('link').value=el('token').value='';
      await entrar(r.sala);
      if (r.convite) revelar(r.convite);
    } finally {
      conectando=false;
      mostrar('aguarde',false);
      botoes.forEach(b=>b.disabled=false);
    }
  }
  formulario('hospedar',()=>conectarDireto({acao:'hospedar',lembrar:el('lembrar-host').checked,nome:el('sala-nome').value.trim(),
    apelido:el('apelido').value.trim(),rede:el('rede').value,
    ...(el('rede').value==='internet' && el('permitir-lan').checked ? {permitirLan:true} : {}),
    papel:el('permissao').value,...github.incluir('permissao')}));
  formulario('participar',()=>conectarDireto({acao:'participar',lembrar:el('lembrar-visita').checked,codigo:el('link').value.trim(),apelido:el('visitante').value.trim()}));
  el('copiar').onclick=async()=>{
    const valor=el('convite').value;
    if (!valor) return;
    try {
      await navigator.clipboard.writeText(valor);
      if (el('convite').value===valor) el('copiar').textContent=t('Copiado','Copied');
    } catch {
      el('convite').select();
      erro(t('Copie a seleção com ⌘C ou Ctrl+C.','Copy the selection with ⌘C or Ctrl+C.'));
    }
  };
  formulario('login',async()=>{
    const token=el('token').value;
    el('token').value='';
    perfil=await requisitar({acao:'conectar',url:el('url').value.trim(),token});
    exibir();
  });
  formulario('criar',async()=>{
    const nova=await post('/v1/salas',{nome:el('nome').value.trim()});
    el('nome').value='';
    await entrar(nova);
  });
  formulario('entrar',async()=>{
    const codigo=el('codigo').value; el('codigo').value='';
    await entrar(await post('/v1/entrar',{codigo}));
  });
  formulario('convidar',async()=>{
    apagarCodigo();
    const papel=el('papel').value;
    const acesso={papel,...github.incluir('papel')};
    const r=direta ? await requisitar({acao:'convidar',...acesso}) : await postar('/convites',{usuario:el('usuario').value.trim(),...acesso});
    revelar(r);
    el('convidar').reset();
    await atualizar();
  });
  el('convite').onclick=()=>el('convite').select();
  el('voltar').onclick=()=>executar(async()=>{
    try { await pausar(); }
    finally { encerrarSala(); }
    perfil=await consultar('/v1/me'); exibir();
  });
  el('pausar').onclick=()=>executar(async()=>{
    if (!pausa) await pausar();
    else { geracao++; trabalho=null; pausa=false; exibir(); prepararProjetos(); await atualizar(); }
  });
  el('cancelar').onclick=()=>mostrar('confirmar',false);
  el('sair').onclick=()=>{
    if (direta) {
      const dono=sala?.papel==='responsavel';
      el('confirmar').querySelector('span').textContent=dono
        ? t('Encerrar a sala para todos e apagar o histórico e o acesso salvo?', 'End the room for everyone and clear history and saved access?')
        : t('Sair e apagar seu acesso? Para voltar, peça outro convite.', 'Leave and clear your access? You will need another invite to return.');
      el('encerrar').textContent=dono ? t('Encerrar sala','End room') : t('Sair da sala','Leave room');
      mostrar('confirmar',true);
      el('cancelar').focus();
    } else sair();
  };
  el('encerrar').onclick=()=>sair();
  const sair=()=>executar(async()=>{
    try {
      if (direta && sala.papel!=='responsavel') {
        const limite=new Promise(resolve=>setTimeout(resolve,700));
        await Promise.race([pausar().catch(()=>{}),limite]);
      } else await pausar();
    }
    finally {
      const resposta=await enviar({acao:'sair'});
      perfil=preferido=null; identidades.clear(); encerrarSala();
      if (!resposta.ok) throw new Error(resposta.erro);
    }
  });
  indicador();
  const abrirSala = () => abrir(sala ? undefined : projetoAtivo());
  if (!window.aylluBridge?.conta) el('ativa').onclick = abrirSala;
  el('abrir').hidden=false;
  el('abrir').onclick=()=>{$('atlas').close();preferido=null;abrir();};
  el('fechar').onclick=()=>painel.close();
  painel.onclose=()=>{
    github.fechar();
    if (conectando && !perfil) void enviar({acao:'cancelar'});
    mostrar('confirmar',false);
    el('token').value=el('codigo').value=el('link').value='';
    apagarCodigo();
  };
  return { abrir, abrirSala, sincronizar, atualizarMapa, coordenacao:codigo.coordenacao, delegacao:codigo.delegacao, receberCodigo:codigo.receber, vinculado:id=>publicacao?.id===id || codigo.projetoPublicado()===id || codigo.inspecao.projetoPublicado()===id, suspender:()=>{void pausar().catch(e=>tratar(e));} };
}
