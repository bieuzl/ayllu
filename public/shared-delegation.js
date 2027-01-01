import { recomendar } from './delegation-ranking.js';
import { atividadePublica } from './shared-activity.js';
import { retratoEquipe } from './shared-map.js';
import { analisarTrabalho, validarEscopo } from './shared-coordination.js';

function no(tag,texto,classe) {
  const n=document.createElement(tag);
  if (texto) n.textContent=texto;
  if (classe) n.className=classe;
  return n;
}
function retrato(funcao) {
  const img=no('img');
  img.alt='';
  img.src=retratoEquipe(funcao);
  return img;
}
const ativa=i=>['pendente','aceita','executando'].includes(i.estado);
const chave=a=>a.autor+'/'+a.agente;

export function criarDelegacao({$,t,estado,agente,projetos,projetoAtivo,consultar,funcoes,indicador,avisar,
  coordenacao,enviarLocal,contexto,abrirCodigo,abrirFila}) {
  const el=id=>$('deleg-'+id);
  const aba=$('equipe-aba-delegacao');
  const visivel=()=>$('equipe').open && !el('painel').hidden;
  const nome=id=>estado()?.membros.find(m=>m.id===id)?.nome || '#'+id;
  const erro=texto=>{el('erro').textContent=texto;};
  const pode=()=>estado() && estado().sala.papel!=='observador';
  const situacoes={
    pendente:t('Aguardando aceite','Pending'), aceita:t('Aceita','Accepted'), executando:t('Em execução','In progress'),
    recusada:t('Recusada','Declined'), cancelada:t('Cancelada','Canceled'), concluida:t('Concluída','Completed'), falhou:t('Interrompida','Interrupted')
  };
  const ofertas=new Map(), leituras=new Map(), pendentes=[];
  let geracao=0, proxima=0, operacao, ocupado=false, online=false, agentes=[], itens=[], reservas=[];
  let assinatura='', fonte, sugestao, fixado='', ultimaRede=false;
  const local=uuid=>coordenacao.reservas().find(r=>r.delegacao?.id===uuid);
  const projeto=p=>p && projetos().find(o=>o.id===p.projeto && o.pasta===p.pasta);
  const livre=a=>a?.papel==='codador' && !['trabalhando','dormindo','cansado','exausto'].includes(a.estado) &&
    !coordenacao.reservas().some(r=>r.agenteId===a.id);
  const selecionado=()=>agente(el('agente').value);
  const arquivos=()=>el('arquivos').value.split('\n').map(s=>s.trim()).filter(Boolean);
  const resumo=()=>el('resumo').value.trim().replace(/[\r\n]+/g,' ');
  const base=()=>contexto()?.codigo.repositorio;
  const invalido=t('Confira o projeto, a disponibilidade do agente e a fila.','Check project, availability and queue.');
  el('funcao').replaceChildren(new Option(t('Automática','Automatic'),''),
    ...Object.entries(funcoes).filter(([f])=>['frontend','backend','integracao','design','agente'].includes(f))
      .map(([id,nome])=>new Option(nome,id)));
  el('repo').onclick=abrirCodigo;

  function limpar() {
    geracao++;
    for (const resolver of leituras.values()) resolver([]);
    ofertas.clear(); pendentes.length=0;
    itens=[]; agentes=[]; reservas=[];
    proxima=0; online=ocupado=ultimaRede=false; fonte=sugestao=null; assinatura=fixado='';
    el('form').reset();
    for (const id of ['nome','agente','recomendacao','recebidas','enviadas','ofertas','sinal']) el(id).replaceChildren();
    el('contagem').hidden=true; erro('');
  }
  function exibir(sim) {
    aba.setAttribute('aria-pressed',String(sim));
    el('painel').hidden=!sim;
    if (sim) { proxima=0; assinatura=''; desenhar(); }
  }

  // A disponibilidade é consultada no runtime do próprio projeto. A sala
  // só recebe o UUID aleatório, a função, o repositório e um booleano.
  function consultarLocais(projetoId) {
    const requestId=crypto.randomUUID();
    return new Promise(resolve=>{
      const timer=setTimeout(()=>terminar([]),7000);
      function terminar(lista) {
        clearTimeout(timer);
        leituras.delete(requestId);
        resolve(lista);
      }
      leituras.set(requestId,terminar);
      if (!enviarLocal({t:'fichaEntrega',acao:'disponibilidade',projetoId,requestId})) terminar([]);
    });
  }
  function receber(m) { leituras.get(m.requestId)?.(m.ok ? m.agentes : []); }
  function notificar(id,estado) {
    pendentes.push({id,estado});
    proxima=0;
    sincronizar();
  }
  function dadosOferta(o,disponivel) {
    const {agente,funcao,repositorio}=o;
    return {agente,funcao,repositorio,disponivel};
  }
  function agenteLocal(o) {
    const a=agente(o.id);
    if (projeto(o) && a?.projetoId===o.projeto && atividadePublica(a).funcao===o.funcao) return a;
  }
  async function renovar(api) {
    const consultas=new Map();
    for (const o of ofertas.values()) {
      const a=agenteLocal(o);
      if (!a) {
        await api('retirar',{agente:o.agente});
        ofertas.delete(o.agente); indicador();
        continue;
      }
      if (o.renovar>Date.now() && o.livre===livre(a)) continue;
      if (!consultas.has(o.projeto)) consultas.set(o.projeto,await consultarLocais(o.projeto));
      const disponivel=livre(a) && consultas.get(o.projeto).some(i=>i.id===a.id && i.disponivel);
      await api('oferecer',dadosOferta(o,disponivel));
      o.livre=livre(a); o.disponivel=disponivel; o.renovar=Date.now()+25000;
    }
  }
  async function atualizar(api) {
    await renovar(api);
    // Preservar a ordem dos eventos da entrega, inclusive se uma conexão cair.
    while (pendentes.length) {
      const msg=pendentes[0];
      try { await api('decidir',msg); }
      catch (e) { if (![403,409].includes(e.status)) throw e; }
      pendentes.shift();
    }
    const dados=await api('delegacoes');
    const lista=visivel()? (await api('reservas')).itens : [];
    const usuario=estado().usuario;
    const antes=new Map(itens.map(i=>[i.id,i.estado]));
    itens=dados.itens; agentes=dados.agentes; reservas=lista;
    for (const i of itens) {
      if (antes.get(i.id)===i.estado) continue;
      if (i.destino===usuario && i.estado==='pendente') {
        avisar(nome(i.autor)+t(' enviou um pedido. Abra Salas da equipe → Delegação.',' sent a request. Open Team rooms → Delegation.'));
      } else if (i.autor===usuario && antes.has(i.id)) avisar(nome(i.destino)+' · '+situacoes[i.estado]);
    }
    for (const r of coordenacao.reservas()) {
      if (r.delegacao && !r.ficha && !r.pedido && !itens.some(i=>i.id===r.delegacao.id && ativa(i))) {
        void coordenacao.liberar(r.dados.id);
      }
    }
    const total=itens.filter(i=>i.destino===usuario && i.estado==='pendente').length;
    el('contagem').hidden=!total; el('contagem').textContent=String(total);
    online=true;
    if (ultimaRede) erro('');
    ultimaRede=false;
  }
  function ciclo(acao) {
    if (!pode() || (acao && ocupado) || (!acao && operacao)) return;
    const versao=geracao;
    const prefixo='/v1/salas/'+estado().sala.id+'/';
    const vigente=()=>geracao===versao && pode();
    async function api(rota,dados) {
      if (!vigente()) throw new Error(invalido);
      const resultado=await consultar(prefixo+rota,dados?'POST':'GET',dados);
      if (!vigente()) throw new Error(invalido);
      return resultado;
    }
    if (acao) { ocupado=true; erro(''); desenhar(); }
    const iniciar=async()=>{
      if (!vigente()) return;
      let falha='';
      if (acao) {
        try { await acao(api,vigente); }
        catch(e) {
          falha=e.status===409 ? t('O pedido ou o agente mudou. Confira a lista.','The request or agent changed. Check the list.') :
            e.status===400 ? t('Confira os caminhos e remova links ou credenciais do pedido.','Check paths and remove links or credentials.') : e.message;
        }
      }
      if (!vigente()) return;
      await atualizar(api);
      if (falha && vigente()) erro(falha);
    };
    const anterior=operacao;
    const atual=Promise.resolve(anterior).then(iniciar).catch(e=>{
      if (!vigente()) return;
      online=false; ultimaRede=true;
      erro(e.status===404?t('Atualize a sala para usar delegação.','Update the room to use delegation.'):
        t('Sem confirmação da sala. Tentando reconectar…','Waiting for the room. Reconnecting…'));
    }).finally(()=>{
      if (operacao!==atual) return;
      operacao=null;
      if (vigente()) {
        ocupado=false;
        proxima=Date.now()+(online?1400:5000);
        desenhar();
      }
    });
    operacao=atual;
  }
  function sincronizar() {
    if (!pode()) return;
    if (visivel()) desenhar();
    if (Date.now()>=proxima && (visivel() || ofertas.size || pendentes.length || itens.some(ativa))) ciclo();
  }

  el('oferecer').onclick=()=>{
    const p=contexto(), a=selecionado();
    if (!p || !livre(a) || a.projetoId!==p.projeto) return;
    const o={projeto:p.projeto,pasta:p.pasta,id:a.id,agente:coordenacao.identidade(a,p.codigo.repositorio),
      repositorio:p.codigo.repositorio,funcao:atividadePublica(a).funcao};
    ciclo(async(api,vigente)=>{
      const disponiveis=await consultarLocais(o.projeto);
      if (!disponiveis.some(d=>d.id===o.id && d.disponivel) || !livre(agenteLocal(o))) {
        throw new Error(t('Agente indisponível. Confira a IA conectada e as tarefas locais.','Agent unavailable. Check connected AI and local tasks.'));
      }
      const git=await coordenacao.gitLocal(o.projeto);
      if (!vigente() || git?.repositorio!==o.repositorio || !livre(agenteLocal(o))) throw new Error(invalido);
      await api('oferecer',dadosOferta(o,true));
      ofertas.set(o.agente,{...o,renovar:Date.now()+25000,disponivel:true,livre:true}); indicador();
    });
  };
  function aceitar(i) {
    const o=ofertas.get(i.agente);
    if (!o) return;
    ciclo(async(api,vigente)=>{
      const git=await coordenacao.gitLocal(o.projeto);
      if (!vigente() || git?.repositorio!==i.repositorio || o.repositorio!==i.repositorio ||
        i.funcao!==o.funcao || projetoAtivo()?.id!==o.projeto) throw new Error(invalido);
      const lista=await consultarLocais(o.projeto);
      const a=agenteLocal(o);
      if (!livre(a) || !lista.some(d=>d.id===a.id && d.disponivel)) throw new Error(invalido);
      await api('decidir',{id:i.id,estado:'aceita'});
      const r=await coordenacao.solicitarReserva(a,{...o,codigo:git},i.arquivos,i);
      if (!vigente()) return;
      if (!r) {
        try { await api('decidir',{id:i.id,estado:'falhou'}); }
        catch (e) { if (vigente() && ![403,409].includes(e.status)) notificar(i.id,'falhou'); }
        throw new Error(t('Não foi possível reservar os arquivos. Confira a fila.','Could not reserve files. Check the queue.'));
      }
    });
  }
  el('form').onsubmit=e=>{
    e.preventDefault();
    if (!sugestao || el('enviar').disabled) return;
    const pedido={id:crypto.randomUUID(),destino:sugestao.autor,agente:sugestao.agente,funcao:sugestao.funcao,
      repositorio:sugestao.repositorio,arquivos:arquivos(),resumo:resumo()};
    const p=contexto();
    ciclo(async(api,vigente)=>{
      const git=await coordenacao.gitLocal(p.projeto);
      if (!vigente() || git?.repositorio!==pedido.repositorio || p!==contexto()) throw new Error(invalido);
      await api('delegacoes',pedido);
      if (resumo()===pedido.resumo && JSON.stringify(arquivos())===JSON.stringify(pedido.arquivos)) el('form').reset();
      fixado='';
    });
  };

  function botao(id,texto,fn,principal=false,bloqueado=false) {
    const b=no('button',texto,principal?'equipe-principal':'');
    b.type='button';
    b.dataset[id]='';
    b.disabled=ocupado || !online || bloqueado;
    b.onclick=fn;
    return b;
  }
  function recomendarAgente() {
    const caixa=el('recomendacao');
    const usuario=estado()?.usuario;
    const lista=recomendar({usuario,agentes,itens,reservas,arquivos:arquivos(),resumo:resumo(),
      funcao:el('funcao').value,repositorio:base()});
    sugestao=fixado?lista.find(a=>chave(a)===fixado):lista[0];
    caixa.replaceChildren();
    const validos=validarEscopo(arquivos());
    el('enviar').disabled=!sugestao || ocupado || !online || !validos || resumo().length<3;
    el('enviar').textContent=sugestao ? t('Enviar para ','Send to ')+nome(sugestao.autor):t('Enviar pedido','Send request');
    if (!sugestao) {
      caixa.append(no('p',fixado?t('O agente escolhido ficou indisponível.','Selected agent unavailable.'):
        t('Nenhum agente disponível. Peça a outro participante que ofereça um agente neste repositório.','Ask a teammate to offer an agent for this repository.')));
      if (fixado) caixa.append(botao('auto',t('Voltar à sugestão','Use suggestion'),()=>{fixado=''; recomendarAgente();}));
      return;
    }
    const nomeAgente=a=>nome(a.autor)+' · '+funcoes[a.funcao]+
      (lista.some(b=>b!==a && nome(b.autor)===nome(a.autor) && b.funcao===a.funcao)?' · '+a.agente.slice(0,6):'');
    const linha=no('div','','deleg-linha');
    linha.append(retrato(sugestao.funcao));
    if (lista.length>1) {
      const select=no('select');
      select.setAttribute('aria-label',t('Destinatário','Recipient'));
      select.append(...lista.map(a=>new Option(nomeAgente(a),chave(a))));
      select.value=chave(sugestao);
      select.onchange=()=>{fixado=select.value; recomendarAgente();};
      linha.append(select);
    } else linha.append(no('strong',nomeAgente(sugestao)));
    caixa.append(linha,no('p',t(sugestao.motivo,'Available for this project')));
    if (!validos && arquivos().length) caixa.append(no('p',t('Até 12 caminhos distintos e 1.000 bytes.','Up to 12 unique paths and 1,000 bytes.')));
    const [disputa]=analisarTrabalho(base(),arquivos(),[],reservas).ocupados;
    if (disputa) caixa.append(no('p',disputa.nome+t(' entrará na fila de ',' will queue behind ')+nome(disputa.dono.autor)+'.'));
  }
  el('form').oninput=e=>{
    if (e.target===el('funcao')) fixado='';
    recomendarAgente();
  };
  el('agente').onchange=()=>{assinatura=''; desenhar();};
  function mostrarPedido(i,recebido) {
    const r=local(i.id);
    const o=ofertas.get(i.agente);
    const bloco=no('article','','deleg-pedido');
    bloco.dataset.estado=i.estado;
    const linha=no('div','','deleg-linha');
    const titulo=recebido?t('De ','From ')+nome(i.autor):t('Para ','To ')+nome(i.destino);
    const funcao=recebido && o ? agenteLocal(o)?.nome : null;
    const situacao=no('time',situacoes[i.estado]);
    if (Number.isFinite(new Date(i.em).getTime())) situacao.dateTime=new Date(i.em).toISOString();
    situacao.title=new Date(i.em).toLocaleString();
    linha.append(retrato(i.funcao),no('strong',titulo+' · '+(funcao || funcoes[i.funcao])),situacao);
    bloco.append(linha,no('p',i.resumo,'deleg-resumo'));
    if (i.repositorio!==base()) bloco.append(no('strong',i.repositorio));
    for (const caminho of i.arquivos) bloco.append(no('code',caminho));
    const acoes=no('div','','deleg-botoes');
    const decidir=estado=>()=>ciclo(api=>api('decidir',{id:i.id,estado}));
    if (i.estado==='pendente') {
      if (Number.isFinite(new Date(i.em+600000).getTime())) {
        const hora=new Date(i.em+600000).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
        bloco.append(no('small',t('Responder até ','Reply by ')+hora));
      }
      if (recebido) {
        const habilitado=o && livre(agenteLocal(o)) && projetoAtivo()?.id===o.projeto;
        bloco.append(no('small',habilitado ?
          t('Ao aceitar, os caminhos ficam visíveis na fila da sala. A execução exige outra confirmação.','Accepting shares paths with the room. Starting requires confirmation.') :
          t('Confira o projeto ativo e a disponibilidade do agente.','Check the active project and local agent.')));
        acoes.append(botao('aceitar',t('Aceitar e reservar','Accept and reserve'),()=>aceitar(i),true,!habilitado),
          botao('recusar',t('Recusar','Decline'),decidir('recusada')));
      } else acoes.append(botao('cancelar',t('Cancelar pedido','Cancel request'),decidir('cancelada')));
    } else if (recebido && ativa(i)) {
      if (r && projetoAtivo()?.id!==r.projeto) bloco.append(no('small',t('Abra o projeto da reserva para continuar.','Open the reserved project to continue.')));
      if (r?.estado==='ativa') {
        const iniciar=botao('iniciar',r.ficha?t('Ver entrega','View delivery'):t('Revisar e iniciar','Review and start'),
          ()=>coordenacao.abrirReserva(r),true,!coordenacao.conectado() || !!r.pedido || projetoAtivo()?.id!==r.projeto);
        acoes.append(iniciar);
      } else if (r) acoes.append(botao('fila',t('Ver fila de arquivos','View file queue'),abrirFila));
      if (i.estado==='aceita' && !r?.pedido && !r?.ficha) acoes.append(botao('cancelar',t('Cancelar','Cancel'),
        r?()=>coordenacao.liberar(r.dados.id):decidir('cancelada')));
    }
    bloco.append(acoes);
    return bloco;
  }
  function desenhar() {
    if (!visivel() || !pode()) return;
    const previa=contexto();
    const p=projeto(previa);
    const usuario=estado().usuario;
    const candidatos=(p?.agentes || []).filter(a=>a.papel==='codador');
    const mudou=fonte!==previa;
    if (mudou) {
      if (fonte && (fonte.projeto!==previa?.projeto || fonte.codigo.repositorio!==base())) {
        el('form').reset(); fixado='';
      }
      fonte=previa; assinatura='';
    }
    const nova=JSON.stringify([online,ocupado,projetoAtivo()?.id,coordenacao.conectado(),estado().membros.map(m=>[m.id,m.nome]),
      candidatos.map(a=>[a.id,a.nome,livre(a)]),[...ofertas.values()].map(o=>[o.agente,o.disponivel]),
      agentes.map(({em,...a})=>a),itens,reservas.map(({em,...r})=>r),
      coordenacao.reservas().map(r=>[r.dados.id,r.estado,r.pedido,r.ficha])]);
    if (nova===assinatura) return;
    assinatura=nova;
    el('sinal').textContent=online?t('Sincronizado','Synced'):t('Aguardando sala','Waiting for room');
    el('sinal').classList.toggle('deleg-ok',online);
    el('nome').textContent=base() || t('Escolher repositório em Código','Select a repository in Code');
    el('form').hidden=!p;
    const select=el('agente');
    const anterior=select.value;
    select.replaceChildren(...candidatos.map(a=>new Option(a.nome,a.id)));
    if (candidatos.some(a=>a.id===anterior)) select.value=anterior;
    if (!candidatos.length) select.append(new Option(t('Sem agente de desenvolvimento','No development agent'),''));
    const oferecido=[...ofertas.values()].some(o=>o.id===select.value);
    el('oferecer').disabled=ocupado || !online || !livre(selecionado()) || oferecido;
    el('oferecer').textContent=oferecido?t('Oferecido','Offered'):t('Oferecer agente','Offer agent');
    const caixa=el('ofertas');
    caixa.replaceChildren();
    for (const o of ofertas.values()) {
      const linha=no('div','','deleg-linha');
      const emUso=itens.some(i=>i.destino===usuario && i.agente===o.agente && ativa(i));
      const retirar=botao('retirar',t('Retirar','Withdraw'),()=>ciclo(async api=>{
        await api('retirar',{agente:o.agente}); ofertas.delete(o.agente); indicador();
      }),false,emUso);
      linha.append(retrato(o.funcao),no('strong',agente(o.id)?.nome || funcoes[o.funcao]),
        no('small',emUso?t('Com pedido','Assigned'):o.disponivel?t('Disponível','Available'):t('Ocupado','Busy')),retirar);
      if (o.repositorio!==base()) linha.querySelector('strong').append(no('small',o.repositorio));
      if ([...ofertas.values()].some(outro=>outro!==o && outro.funcao===o.funcao)) {
        linha.querySelector('strong').append(no('small',o.agente.slice(0,6)));
      }
      caixa.append(linha);
    }
    for (const direcao of ['recebidas','enviadas']) {
      const recebida=direcao==='recebidas';
      const grupo=itens.filter(i=>(recebida?i.destino:i.autor)===usuario).sort((a,b)=>Number(ativa(b))-Number(ativa(a)));
      el(direcao).replaceChildren(...grupo.map(i=>mostrarPedido(i,recebida)));
      if (!grupo.length) el(direcao).append(no('p',recebida?t('Nenhum pedido recebido.','No incoming requests.'):t('Nenhum pedido enviado.','No outgoing requests.')));
    }
    recomendarAgente();
  }
  return { limpar, exibir, visivel, sincronizar, notificar, receber, publicando:()=>!!ofertas.size, aguardar:()=>operacao };
}
