import { atividadePublica } from './shared-activity.js';
import { retratoEquipe } from './shared-map.js';
import { icone } from './icons.js';
import { chaveCaminho as chave, sobrepoeChaves } from './shared-paths.js';

// O caminho só disputa a vez dentro do mesmo repositório, em qualquer branch.
// A dependência é um aviso local e nunca ocupa o lugar de uma reserva.
export function analisarTrabalho(repo, arquivos, dependencias, reservas) {
  const anteriores=reservas.filter(r=>r.repositorio===repo)
    .map(dono=>({dono,chaves:dono.arquivos.map(chave)}));
  const primeiro=nome=>{
    const alvo=chave(nome);
    return anteriores.find(r=>r.chaves.some(c=>sobrepoeChaves(c,alvo)))?.dono;
  };
  const livres=[], ocupados=[], avisos=[];
  for (const nome of arquivos) {
    const dono=primeiro(nome);
    if (dono) ocupados.push({nome,dono});
    else livres.push(nome);
  }
  for (const d of dependencias || []) {
    const dono=primeiro(d.dependeDe);
    if (dono && arquivos.includes(d.arquivo) && primeiro(d.arquivo)?.id!==dono.id) {
      avisos.push({...d,dono});
    }
  }
  return {livres,ocupados,avisos};
}

// Procure apenas referências explícitas. O texto do pedido nunca vai para a sala.
export function arquivosCitados(texto, caminhos) {
  const pedido=texto.normalize('NFC').toLowerCase().replaceAll('\\','/');
  const separador=c=>!c || !/[\p{L}\p{N}_/.-]/u.test(c);
  return [...new Set(caminhos)].filter(caminho=>{
    if (!caminho) return false;
    const alvo=chave(caminho);
    if (!alvo) return false;
    for (let pos=pedido.indexOf(alvo);pos!==-1;pos=pedido.indexOf(alvo,pos+1)) {
      const fim=pos+alvo.length;
      const inicio=pedido.slice(Math.max(0,pos-2),pos)==='./'?pos-2:pos;
      if (separador(pedido[inicio-1]) && (separador(pedido[fim]) || pedido[fim]==='/' ||
        (pedido[fim]==='.' && separador(pedido[fim+1])))) return true;
    }
    return false;
  });
}

export function validarEscopo(lista) {
  return lista.length>0 && lista.length<=12 && new Set(lista.map(chave)).size===lista.length &&
    new TextEncoder().encode(JSON.stringify(lista)).length<=1000;
}

function no(tag,classe,texto) {
  const el=document.createElement(tag);
  if (classe) el.className=classe;
  if (texto!==undefined) el.textContent=texto;
  return el;
}
function simbolo(id) {
  const el=no('span','coord-icon');
  el.innerHTML=icone(id,15);
  return el;
}
function botao(texto,acao) {
  const b=no('button','',texto);
  b.type='button';
  b.onclick=acao;
  return b;
}

export function criarCoordenacao({$,t,estado,agente,projetos,projetoAtivo,enviarLocal,tarefa,consultar,funcoes,indicador,avisar,contexto,atualizar,abrirCodigo,notificarDelegacao}) {
  const el=id=>$('coord-'+id);
  const botaoAba=$('equipe-aba-coordenacao');
  const dialog=$('equipe');
  const visivel=()=>dialog.open && !el('painel').hidden;
  const locais=new Map(), identidades=new Map(), leituras=new Map();
  let geracao=0, operacao, proxima=0, conectado=false, fila=[], assinatura='', fonte, lista=[], selecao=new Set();
  const erro=texto=>{el('erro').textContent=texto;};
  const pode=()=>estado() && estado().sala.papel!=='observador';
  const nome=id=>estado()?.membros.find(m=>m.id===id)?.nome || '#'+id;
  const localValido=r=>{
    const a=agente(r.agenteId);
    return a && a.projetoId===r.projeto && atividadePublica(a).funcao===r.dados.funcao &&
      projetos().some(p=>p.id===r.projeto && p.pasta===r.pasta);
  };
  function esquecer(id,estado='falhou') {
    const r=locais.get(id);
    if (r?.delegacao) notificarDelegacao(r.delegacao.id,estado);
    locais.delete(id); marcar();
  }
  function marcar() {
    el('contagem').hidden=!locais.size;
    el('contagem').textContent=String(locais.size);
    indicador();
  }
  function limpar() {
    geracao++;
    locais.clear(); identidades.clear();
    for (const l of leituras.values()) l.resolver(null);
    leituras.clear();
    conectado=false; proxima=0; fila=[]; assinatura=''; fonte=null; lista=[]; selecao.clear();
    for (const id of ['minhas','equipe','dependencias','arquivos','agente','resumo','sugestao','repo','sinal','aviso']) el(id).replaceChildren();
    el('caminho').value='';
    el('form').hidden=true;
    erro(''); marcar();
  }
  function exibir(sim) {
    botaoAba.setAttribute('aria-pressed',String(sim));
    el('painel').hidden=!sim;
    if (sim) { proxima=0; desenhar(); }
  }

  // Só o cliente que selecionou os caminhos pode renovar a reserva. Um registro
  // vindo da sala nunca é suficiente para iniciar uma tarefa ou montar o pedido.
  async function ciclo(acao) {
    if (!estado() || operacao) return;
    const vez=geracao;
    const atual=estado();
    const base='/v1/salas/'+atual.sala.id;
    const valido=()=>vez===geracao && !!estado();
    const api=(rota,corpo)=>consultar(base+'/'+rota,corpo?'POST':'GET',corpo);
    let recado='';
    proxima=Date.now()+1700;
    operacao=(async()=>{
      if (acao) {
        try { await acao(api,valido); }
        catch (e) {
          recado=e.status===409?t('A reserva mudou. Confira a fila e tente novamente.','Reservation changed. Check the queue and retry.'):
            e.status===400 || !e.status ? t('Confira os caminhos. Dados privados ou inválidos não são aceitos.','Check paths. Invalid or sensitive names are rejected.'):e.message;
        }
      }
      if (!valido()) return;
      const resposta=await api('reservas');
      if (!valido()) return;
      fila=resposta.itens;
      conectado=true;
      for (const [id,r] of locais) {
        const registro=fila.find(i=>i.id===id && i.autor===atual.usuario);
        if (r.encerramento) {
          if (registro) await api('liberar',{id});
          if (!valido()) return;
          esquecer(id,r.encerramento); proxima=0;
          continue;
        }
        if (!registro) {
          esquecer(id);
          const alerta=t('Reserva expirada ou retirada. Confira a fila antes de continuar.','Reservation expired or withdrawn. Check the queue before continuing.');
          recado=alerta;
          if (!visivel()) avisar(alerta,'erro');
          continue;
        }
        if (!localValido(r)) {
          await api('liberar',{id});
          if (!valido()) return;
          esquecer(id); proxima=0;
          continue;
        }
        if (r.estado==='fila' && registro.estado==='ativa') {
          avisar(agente(r.agenteId).nome+t(' já pode iniciar a tarefa.',' can now start the task.'));
        }
        r.estado=registro.estado;
        if (Date.now()>=r.renovar) {
          await api('reservas',r.dados);
          if (!valido()) return;
          r.renovar=Date.now()+30000;
        }
      }
      if (recado || el('erro').dataset.rede) erro(recado);
      delete el('erro').dataset.rede;
    })().catch(e=>{
      if (!valido()) return;
      conectado=false; proxima=Date.now()+4000;
      el('erro').dataset.rede='1';
      erro(e.status===404?t('Atualize o servidor da sala para coordenar tarefas.','Update the room server to coordinate tasks.'):
        t('Sem confirmação da sala. A fila pode ter mudado. Novas tarefas coordenadas estão em pausa.','Room unavailable. The queue may have changed. Coordinated starts are paused.'));
    }).finally(()=>{
      operacao=null;
      if (valido()) desenhar();
    });
    return operacao;
  }
  function sincronizar() {
    if (!estado()) return;
    if (visivel()) desenhar();
    if (Date.now()>=proxima && (visivel() || locais.size)) void ciclo();
  }
  async function executar(acao) {
    const versao=geracao;
    while (operacao) await operacao;
    if (versao!==geracao || !pode()) return;
    erro('');
    await ciclo(acao);
  }
  function reservar() {
    const {previa}=contexto();
    const a=agente(el('agente').value);
    const arquivos=[...selecao];
    if (!pode() || !conectado || !previa || !validarEscopo(arquivos) || a?.projetoId!==previa.projeto) return;
    void solicitarReserva(a,previa,arquivos);
  }
  function identidade(a,repositorio) {
    const chaveLocal=JSON.stringify([a.projetoId,a.id,repositorio]);
    if (!identidades.has(chaveLocal)) identidades.set(chaveLocal,crypto.randomUUID());
    return identidades.get(chaveLocal);
  }
  async function solicitarReserva(a,previa,arquivos,delegacao) {
    const repositorio=previa.codigo.repositorio;
    const dados={id:crypto.randomUUID(),agente:identidade(a,repositorio),funcao:atividadePublica(a).funcao,repositorio,arquivos};
    if (delegacao && (dados.agente!==delegacao.agente || dados.funcao!==delegacao.funcao ||
      repositorio!==delegacao.repositorio || delegacao.destino!==estado()?.usuario)) return;
    const registro={dados,delegacao,projeto:previa.projeto,pasta:previa.pasta,agenteId:a.id,renovar:Date.now()+30000};
    await executar(async(api,valido)=>{
      if (!localValido(registro)) return;
      await api('reservas',dados);
      if (!valido()) return;
      locais.set(dados.id,registro); marcar();
      if (!delegacao) { selecao.clear(); desenharArquivos(); }
    });
    return locais.get(dados.id);
  }
  function abrirReserva(local) {
    if (!local || local.encerramento || locais.get(local.dados.id)!==local || projetoAtivo()?.id!==local.projeto ||
        !localValido(local) || local.estado!=='ativa' || !conectado || local.pedido) return;
    dialog.close();
    tarefa(local.ficha, {agenteId:local.agenteId,reserva:local.dados.id,arquivos:local.dados.arquivos,
      pedido:local.delegacao?.resumo, delegada:!!local.delegacao});
  }
  function liberar(id,resultado='cancelada') {
    const reserva=locais.get(id);
    if (!reserva || reserva.encerramento) return;
    // Se a resposta se perder, tentar de novo no próximo ciclo sem renovar.
    reserva.encerramento=resultado;
    return executar(async(api,valido)=>{
      if (!locais.has(id)) return;
      await api('liberar',{id});
      if (!valido()) return;
      esquecer(id,resultado);
    });
  }

  function desenharArquivos() {
    const caixa=el('arquivos');
    caixa.replaceChildren();
    for (const nome of lista) {
      const linha=no('label','coord-caminho');
      const check=no('input');
      check.type='checkbox'; check.value=nome; check.checked=selecao.has(nome);
      check.onchange=()=>{
        if (check.checked) selecao.add(nome); else selecao.delete(nome);
        sugestao();
      };
      linha.append(check,no('code','',nome));
      caixa.append(linha);
    }
    if (!lista.length) caixa.append(no('p','',t('Sem mudanças locais. Adicione um caminho para planejar a tarefa.','No changes. Add a path to plan your task.')));
  }

  function sugestao() {
    const {previa}=contexto();
    if (!previa || !pode()) return;
    const caixa=el('sugestao');
    const {repositorio,dependencias}=previa.codigo;
    const {ocupados,livres,avisos}=analisarTrabalho(repositorio,[...selecao],dependencias,fila);
    const invalido=selecao.size && !validarEscopo([...selecao]);
    const repetido=[...locais.values()].some(r=>r.agenteId===el('agente').value && r.dados.repositorio===repositorio);
    caixa.replaceChildren();
    el('total').textContent=selecao.size+' / 12';
    if (repetido) caixa.append(t('Este agente já tem uma reserva. Escolha outro ou libere os arquivos.','This agent has a reservation. Choose another agent or release the files.'));
    else if (invalido) caixa.append(t('Escolha até 12 caminhos distintos, com no máximo 1.000 bytes no total.','Choose up to 12 distinct paths, at most 1,000 bytes.'));
    else if (ocupados.length) {
      const primeiro=ocupados[0];
      const caminho=primeiro.dono.arquivos.find(a=>sobrepoeChaves(chave(a),chave(primeiro.nome)));
      caixa.append(nome(primeiro.dono.autor)+t(' reservou ',' reserved '),no('code','',caminho));
      if (caminho!==primeiro.nome) caixa.append(t('. Conflito com ','. Conflicts with '),no('code','',primeiro.nome));
      if (ocupados.length>1) caixa.append(t('. A fila também inclui ','. Also queued ')+ocupados.slice(1).map(o=>o.nome).join(', '));
      caixa.append(t('. O grupo inteiro aguarda a liberação.','. The whole group waits for release.'));
      if (livres.length) caixa.append(botao(t('Selecionar só os livres','Select free files only'),()=>{
        selecao=new Set(livres); desenharArquivos(); sugestao();
      }));
    } else if (avisos.length) caixa.append(t('Dependência em trabalho. Confira o impacto antes de começar.','Dependency in use. Check impact before starting.'));
    el('reservar').textContent=ocupados.length?t('Entrar na fila','Join queue'):t('Reservar arquivos','Reserve files');
    el('reservar').disabled=!!invalido || !selecao.size || repetido || !conectado || !el('agente').value;
  }
  el('agente').onchange=sugestao;
  el('reservar').onclick=reservar;
  el('origem').onclick=abrirCodigo;
  el('atualizar').onclick=()=>{ atualizar(); proxima=0; sincronizar(); };
  el('incluir').onsubmit=e=>{
    e.preventDefault();
    const valor=el('caminho').value.trim();
    if (!valor || valor.split('/').some(p=>!p || p==='.' || p==='..') || /[:\\\p{C}]/u.test(valor)) {
      erro(t('Digite um caminho relativo à raiz do repositório.','Enter a repository-relative path.'));
      return;
    }
    const existente=lista.find(p=>chave(p)===chave(valor));
    if (!existente) lista.push(valor);
    selecao.add(existente || valor);
    el('caminho').value=''; erro(''); desenharArquivos(); sugestao();
  };
  function desenhar() {
    if (!visivel() || !estado()) return;
    const {previa,lendo,erro:falha}=contexto();
    const repo=previa?.codigo.repositorio;
    const p=previa && projetos().find(p=>p.id===previa.projeto && p.pasta===previa.pasta);
    el('repo').textContent=repo || t('Projeto local','Local project');
    el('atualizar').disabled=lendo;
    el('form').hidden=!p || !pode();
    el('aviso').textContent=!p ? (falha || t('Escolha um projeto com GitHub na aba Código.','Choose a GitHub project in Code.')):
      !pode() ? t('Como observador, você pode acompanhar a fila.','As a viewer, follow the queue.'):'';
    if (fonte!==previa) {
      fonte=previa;
      lista=[...(previa?.codigo.arquivos || [])];
      selecao=new Set();
      el('caminho').value='';
      const agentes=p?.agentes || [];
      const sugerido=previa?.codigo.agenteId || agentes.find(a=>atividadePublica(a).funcao==='frontend')?.id;
      el('agente').replaceChildren(...agentes.map(a=>new Option(a.nome,a.id)));
      if (sugerido) el('agente').value=sugerido;
      desenharArquivos();
      assinatura='';
    }
    const propria=estado().usuario;
    const visiveis=fila.filter(i=>i.repositorio===repo || i.autor===propria || !repo);
    const atual=JSON.stringify([visiveis.map(({em,...r})=>r),estado().membros.map(m=>[m.id,m.nome]),conectado,projetoAtivo()?.id,[...locais.values()].map(l=>[l.ficha,l.etapa,l.pedido])]);
    if (assinatura===atual) return;
    assinatura=atual;
    sugestao();
    const minhas=visiveis.filter(r=>r.autor===propria);
    const outras=visiveis.filter(r=>r.autor!==propria);
    const espera=visiveis.filter(r=>r.estado==='fila').length;
    el('sinal').textContent=conectado?t('Sincronizado','Synced'):t('Aguardando sinal','Waiting for signal');
    el('sinal').classList.toggle('coord-online',conectado);
    el('resumo').replaceChildren();
    if (espera) {
      const primeiro=visiveis.find(r=>r.estado==='fila');
      const dono=fila.find(r=>r.id===primeiro.bloqueios[0]);
      const titulo=no('strong');
      titulo.append(simbolo('clock'),nome(primeiro.autor)+t(' aguarda ',' is waiting for ')+nome(dono.autor));
      const comuns=primeiro.arquivos.filter(arq=>dono.arquivos.some(outro=>sobrepoeChaves(chave(outro),chave(arq))));
      const texto=no('p');
      texto.append(no('code','',comuns.join(', ')),t(' · A fila avança automaticamente após a liberação.',' · The queue advances automatically on release.'));
      el('resumo').append(titulo,texto);
    }
    for (const [id,grupos,vazio] of [
      ['minhas',minhas,t('Selecione arquivos para um agente local.','Select files for a local agent.')],
      ['equipe',outras,t('Nenhuma outra reserva neste repositório.','No other reservations in this repository.')]
    ]) {
      const caixa=el(id);
      caixa.replaceChildren(...grupos.map(r=>grupo(r,propria)));
      if (!grupos.length) caixa.append(no('p','',vazio));
    }
    const {avisos}=analisarTrabalho(repo,lista,previa?.codigo.dependencias,visiveis);
    const deps=el('dependencias');
    deps.replaceChildren();
    if (avisos.length) {
      deps.append(no('h5','',t('Dependências locais','Local dependencies')));
      for (const d of avisos) {
        const linha=no('div','coord-dep');
        linha.append(simbolo('workflow'),no('code','',d.arquivo),t('importa','imports'),no('code','',d.dependeDe),' · '+nome(d.dono.autor));
        deps.append(linha);
      }
    }
  }

  function grupo(r,usuario) {
    const local=locais.get(r.id);
    const meu=r.autor===usuario;
    const ativa=r.estado==='ativa';
    const titulo=no('div','coord-linha');
    const nomeAgente=meu && local ? agente(local.agenteId)?.nome : null;
    const pessoa=no('strong');
    const foto=no('img','coord-retrato');
    foto.alt='';
    foto.src=retratoEquipe(r.funcao);
    pessoa.append(foto,nome(r.autor)+' · '+(nomeAgente || funcoes[r.funcao]));
    const etapa=local?.etapa;
    const status=etapa==='revisao' ? t('Em revisão','In review') :
      ['executando','preparando','verificando'].includes(etapa) ? t('Em trabalho','In progress') : t('Reservado','Reserved');
    const situacao=no('span',ativa?'coord-ok':'coord-fila',ativa?status:t('Na fila','Queued'));
    titulo.append(pessoa,situacao);
    const item=no('article','coord-grupo');
    item.append(titulo);
    if (r.repositorio!==fonte?.codigo.repositorio) item.append(no('small','',r.repositorio));
    for (const arq of r.arquivos) {
      const linha=no('div','coord-caminho');
      linha.append(simbolo('fileCode'),no('code','',arq));
      item.append(linha);
    }
    if (!ativa) {
      const quem=r.bloqueios.map(id=>fila.find(g=>g.id===id)).map(b=>nome(b.autor)+' · '+funcoes[b.funcao]);
      item.append(no('p','',t('Aguarda ','Waiting for ')+quem.join(', ')));
    }
    if (meu && local) {
      const acoes=no('div','coord-acoes');
      if (ativa && projetoAtivo()?.id===local.projeto && localValido(local)) {
        const iniciar=botao(local.ficha ? t('Ver entrega','View delivery') : t('Criar tarefa isolada','Create isolated task'),()=>{
          abrirReserva(local);
        });
        iniciar.dataset.iniciar=r.id;
        iniciar.disabled=!conectado || !!local.pedido;
        acoes.append(iniciar);
      }
      const retirar=botao(ativa?t('Liberar arquivos','Release files'):t('Sair da fila','Leave queue'),()=>liberar(r.id));
      retirar.disabled=!!local.pedido || !!(local.delegacao && local.ficha);
      if (local.delegacao && local.ficha) retirar.title=t('Finalize ou cancele a entrega para liberar.','Finish or cancel the delivery to release.');
      retirar.dataset.liberar=r.id;
      acoes.append(retirar);
      item.append(acoes);
    }
    return item;
  }

  function receber(requisicao,projeto,codigo) {
    const l=leituras.get(requisicao);
    if (!l) return false;
    l.resolver(l.projeto===projeto ? codigo : null);
    return true;
  }
  function gitLocal(projeto) {
    const requisicao=crypto.randomUUID();
    return new Promise(resolve=>{
      const timer=setTimeout(()=>resolver(null),15000);
      function resolver(codigo) {
        clearTimeout(timer); leituras.delete(requisicao); resolve(codigo);
      }
      leituras.set(requisicao,{projeto,resolver});
      if (!enviarLocal({t:'lerCodigoEquipe',projetoId:projeto,requisicao})) resolver(null);
    });
  }
  async function confirmar(id,projeto,pedido) {
    const {agenteId}=pedido;
    const r=locais.get(id);
    const falha=t('Reserva indisponível. Confira a fila antes de iniciar.','Reservation unavailable. Check the queue before starting.');
    const vigente=()=>r && pode() && locais.get(id)===r && !r.encerramento && !r.ficha && !r.pedido &&
      r.projeto===projeto && r.agenteId===agenteId && localValido(r) && projetoAtivo()?.id===projeto;
    if (!vigente()) throw new Error(falha);
    const git=await gitLocal(projeto);
    if (!git || git.repositorio!==r.dados.repositorio) throw new Error(t('Confira a origem Git do projeto e a reserva.','Check the Git origin and reservation.'));
    while (operacao) await operacao;
    if (!vigente()) throw new Error(falha);
    let confirmado=false;
    await ciclo(async (api,valido)=>{
      const {itens}=await api('reservas');
      const item=itens.find(i=>i.id===id);
      if (!valido() || !vigente() || item?.autor!==estado().usuario || item.estado!=='ativa' ||
          item.agente!==r.dados.agente || item.repositorio!==r.dados.repositorio ||
          JSON.stringify(item.arquivos)!==JSON.stringify(r.dados.arquivos)) return;
      if (r.delegacao) {
        const {itens}=await api('delegacoes');
        if (!valido() || !vigente() || !itens.some(i=>i.id===r.delegacao.id && i.estado==='aceita' &&
            i.destino===estado().usuario && i.autor===r.delegacao.autor && i.agente===r.dados.agente &&
            i.repositorio===r.dados.repositorio && i.resumo===r.delegacao.resumo &&
            JSON.stringify(i.arquivos)===JSON.stringify(r.dados.arquivos))) return;
      }
      await api('reservas',r.dados);
      r.renovar=Date.now()+30000;
      confirmado=true;
    });
    if (!vigente() || !confirmado || !conectado || r.estado!=='ativa') throw new Error(falha);
    // Quem espera por esta reserva não impede o dono de começar.
    const outras=fila.filter(i=>i.id!==id && i.estado==='ativa');
    verificarCitacoes(r.dados.repositorio,pedido,outras);
  }
  function associar(id,pedido) {
    const r=locais.get(id);
    if (r && pedido) r.pedido=pedido;
  }
  function entrega(m) {
    for (const [id,r] of locais) {
      if (m.projetoId!==r.projeto) continue;
      if (m.t==='fichaEntregaResultado' && r.pedido && r.pedido===m.requestId) {
        r.pedido=null;
        if (m.ok && m.ficha) {
          r.ficha=m.ficha.id;
          if (r.delegacao) notificarDelegacao(r.delegacao.id,'executando');
        }
      }
      if (r.ficha && r.ficha===(m.id || m.ficha?.id)) {
        r.etapa=m.estado || m.ficha?.estado;
        if (r.etapa==='aceita') void liberar(id,'concluida');
        else if (r.etapa==='cancelada') void liberar(id);
        else if (r.delegacao && ['interrompida','preparoFalhou'].includes(r.etapa)) void liberar(id,'falhou');
      }
    }
  }
  // As fichas avulsas continuam locais. Só conferir a fila quando o usuário
  // associou o projeto à sala e o pedido cita arquivos desse repositório.
  function aplicavel(projeto) {
    const atual=estado();
    return atual && (atual.projeto===projeto || contexto().previa?.projeto===projeto ||
      [...locais.values()].some(r=>r.projeto===projeto));
  }
  function verificarCitacoes(repo,pedido,itens) {
    const texto=[pedido.pedido,...pedido.criterios].join('\n');
    const citados=arquivosCitados(texto,itens.flatMap(r=>r.arquivos));
    const [bloqueio]=analisarTrabalho(repo,citados,[],itens).ocupados;
    if (bloqueio) {
      throw new Error(bloqueio.nome+t(' já está reservado por ',' is already reserved by ')+nome(bloqueio.dono.autor)+
        t('. Abra Salas da equipe → Coordenação para conferir a fila.','. Open Team rooms → Coordination to check the queue.'));
    }
  }
  async function conferirPedido(projeto,pedido) {
    if (!aplicavel(projeto)) return;
    const vez=geracao;
    const texto=[pedido.pedido,...pedido.criterios].join('\n');
    const destino=projetoAtivo()?.pasta;
    let itens;
    try { ({itens}=await consultar('/v1/salas/'+estado().sala.id+'/reservas')); }
    catch (e) {
      // Salas anteriores à coordenação ainda permitem fichas avulsas.
      if (e.status===404 && !locais.size && !conectado && vez===geracao) return;
      throw e;
    }
    if (vez!==geracao) throw new Error('A sala mudou. Confira o pedido novamente.');
    if (!arquivosCitados(texto,itens.flatMap(r=>r.arquivos)).length) return;
    const git=await gitLocal(projeto);
    if (!git || vez!==geracao || destino!==projetoAtivo()?.pasta) throw new Error('Não foi possível conferir as reservas deste projeto.');
    verificarCitacoes(git.repositorio,pedido,itens);
  }
  return { exibir, limpar, visivel, desenhar, sincronizar, receber, confirmar, associar, entrega, conferirPedido, aplicavel,
    identidade, solicitarReserva, abrirReserva, liberar, gitLocal, reservas:()=>[...locais.values()], conectado:()=>conectado,
    publicando:()=>locais.size>0, aguardar:()=>operacao };
}
