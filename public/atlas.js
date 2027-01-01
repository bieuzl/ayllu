import { CAPACIDADE, distribuir, regiaoDe, filtrarProjetos } from './regions.js';
import { caminhoCurto } from './cli.js';
import { icone } from './icons.js?v=2.0.0';

// Pequenas paisagens, desenhadas na grade do mapa para reconhecer cada destino.
function paisagem(canvas, regiao) {
  const c = canvas.getContext('2d'), tipo = regiao % 3;
  const ret = (x,y,w,h,cor) => { c.fillStyle = cor; c.fillRect(x,y,w,h); };
  const pico = (x,y,h,cor) => { for(let i=0;i<h;i++) ret(x-i,y+i,2*i+1,1,cor); };
  ret(0,0,64,34,['#69b9c8','#eba16a','#84bbb2'][tipo]);
  ret(0,16,64,18,['#f4db9a','#f6c274','#d9d8aa'][tipo]);
  ret(45,5,7,11,'#ffefb0'); ret(43,7,11,7,'#ffefb0');
  for(let i=0;i<6;i++) pico(i*15,7+(i*7)%9,21,'#588589');
  if (tipo===0) {
    ret(0,20,64,14,'#22788f');
    for(let i=0;i<18;i++) ret((i*19)%62,22+(i*7)%12,4+i%3,1,'#65ced1');
    pico(12,13,11,'#295555'); ret(0,23,28,3,'#e3b770');
    ret(16,7,5,14,'#ffebbc'); ret(16,11,5,4,'#ce5a36');
    ret(15,5,7,3,'#243845'); ret(17,5,3,2,'#ffde72'); pico(18,2,4,'#b14d31');
    pico(44,14,9,'#fcedc9'); ret(44,14,6,9,'#489ca6');ret(38,24,12,2,'#633b2e');
  } else if (tipo===1) {
    for (let i=0;i<9;i++) {
      const x=i*8-2, y=12+(i*7)%12;
      ret(x,y,8,22,i%2?'#ae6243':'#db8f57'); pico(x+3,y-5,6,'#703632');
      for(let a=y+2;a<34;a+=5) ret(x+2,a,3,3,a%2?'#ffd77a':'#3e4143');
    }
    ret(24,7,10,24,'#f4cc87'); pico(28,0,8,'#863731');
    ret(26,10,6,6,'#944a34'); ret(27,11,4,4,'#ffefa1'); ret(27,22,4,8,'#643b32');
    ret(0,30,64,4,'#653f35');
  } else {
    pico(21,1,23,'#385d69'); pico(21,1,8,'#e7efe0');
    ret(0,24,64,10,'#5f904f');
    for(let i=0;i<11;i++) {
      const x=(i*17)%67, y=9+(i*13)%13;
      ret(x,y,2,21,'#543f2a');
      pico(x,y,10,'#1c5047'); pico(x,y+5,10,'#28644a');
    }
    for(let i=0;i<10;i++) ret(24+i,24+i,i+3,1,'#dfb47b');
  }
}

export function criarAtlas({ $, esc, t, abrir, novo, viajar, reposicionar, enviar, compartilhar }) {
  const modal = $('atlas'), lista = $('atlas-lista'), trilhas = $('atlas-cidades');
  const busca = $('atlas-busca'), status = $('atlas-status'), escolhas = $('lote-cidade');
  const chave = 'ayllu:atlas:v1';
  let posicoes = new Map(), nomes = new Map(), favoritos = new Set();
  const perfil = window.aylluBridge?.atlas;
  async function restaurar() {
    try {
      const dados = perfil ? await perfil() : JSON.parse(localStorage.getItem(chave));
      if (dados) {
        posicoes = new Map(dados.posicoes);
        favoritos = new Set(dados.favoritos);
        nomes = new Map(dados.nomes.filter(([,nome]) => typeof nome === 'string'));
      }
    } catch { status.textContent = t('Não foi possível ler as preferências.','Could not read preferences.'); }
  }
  async function salvar() {
    const dados = {posicoes:[...posicoes], nomes:[...nomes], favoritos:[...favoritos]};
    try {
      if (perfil) await perfil(dados);
      else localStorage.setItem(chave, JSON.stringify(dados));
    } catch { status.textContent = t('Não foi possível salvar o Atlas.','Could not save Atlas.'); }
  }
  let ativos = [], arquivos = [], ordem = new Map(), mapa = distribuir([]), atual = 0, ativo = '';
  let filtro = 'todos', recorte = null, editar = '', confirmar = '', assinatura = '';
  const nome = r => nomes.get(r) || [t('Baía do Sol','Sun Bay'),t('Vila do Cobre','Copper Town'),t('Serra dos Cedros','Cedar Ridge')][r%3] +
    (r >= 3 ? ' ' + (Math.floor(r/3)+1) : '');
  const regiao = p => regiaoDe(mapa.posicoes.get(p?.id) ?? posicoes.get(p?.id) ?? p?.lote ?? 0);
  const posicao = p => mapa.posicoes.get(p.id) % CAPACIDADE;
  const destinos = () => [...new Set([...mapa.indices,...nomes.keys(),0,1,2,(mapa.indices.at(-1) ?? -1)+1])].sort((a,b)=>a-b);
  const rotulo = p => !p.pastaValida ? t('Pasta indisponível','Folder unavailable')
    : p.precisamDeVoce ? t('Revisão pendente','Needs review')
    : p.trabalhandoQtd ? t('Em execução','Working') : t('Disponível','Available');
  function carregar(projetos, arquivados, projeto, recentes) {
    ativos = projetos;
    arquivos = arquivados;
    ativo = projeto?.id;
    ordem = new Map(recentes.map((id,i)=>[id,i]));
    mapa = distribuir(ativos, posicoes);
    atual = regiao(projeto);
    const indice = mapa.indices.indexOf(atual);
    $('regiao-nome').textContent = nome(atual);
    $('regiao-numero').textContent = (indice+1)+' / '+mapa.indices.length;
    for (const [id,pulo] of [['regiao-anterior',-1],['regiao-proxima',1]]) {
      const destino = mapa.indices[indice+pulo], b = $(id);
      b.disabled = destino === undefined;
      b.title = b.disabled ? '' : nome(destino);
      b.onclick = () => ir(destino);
    }
    $('atlas-abrir').title = t('Todos os projetos','All projects') + ' · ' + ativos.length;
    if (modal.open) renderizar();
  }
  function ir(r) {
    const destino = mapa.regioes.get(r);
    if (!destino?.length) return;
    modal.close();
    viajar(destino.find(p => p.id===ativo) || destino[0]);
  }
  function montarDestinos(select, escolhido, permitirAtual) {
    select.replaceChildren(...destinos().map(r => {
      const cheio = mapa.vaga(r) === undefined;
      const option = new Option(nome(r) + (cheio && !(permitirAtual && escolhido===r) ? t(' · cheia',' · full') : ''),String(r));
      option.disabled = cheio && !(permitirAtual && escolhido===r);
      return option;
    }));
    select.value = String(escolhido);
  }
  function mover(id, destino) {
    // O navegador pode manter a seleção aberta enquanto um novo snapshot chega.
    if (!mapa.posicoes.has(id)) return;
    const livre = mapa.vaga(destino);
    if (livre === undefined) return;
    // Fixar os endereços já distribuídos antes de liberar a origem.
    for (const [projeto, lugar] of mapa.posicoes) posicoes.set(projeto,lugar);
    posicoes.set(id,livre);
    salvar();
    reposicionar();
  }
  function adicionar(id) {
    const r = Number(escolhas.value);
    if (escolhas.value && mapa.posicoes.has(id) &&
        regiaoDe(mapa.posicoes.get(id)) !== r) mover(id,r);
  }
  function renderizar(forcar = false) {
    if (!forcar && lista.querySelector('select:focus')) return;
    const dados = JSON.stringify([ativo,ativos.map(p=>[p.id,p.nome,p.pasta,regiao(p),rotulo(p),p.precisamDeVoce,p.trabalhandoQtd,compartilhar?.vinculado(p.id)]),arquivos]);
    if (!forcar && dados === assinatura) return;
    assinatura = dados;
    if (recorte !== null && !mapa.regioes.has(recorte)) { recorte = null; $('atlas-nome').hidden=true; }
    const antes = document.activeElement?.dataset.foco;
    const rolagem = lista.scrollTop;
    const acoes = [['todos',t('Todos os projetos','All projects'),'layers'],['favoritos',t('Favoritos','Favorites'),'star'],
      ['ativos',t('Em execução','Working'),'play'],['revisao',t('Precisam de mim','Needs me'),'bell'],
      ...(compartilhar ? [['meus',t('Privados','Private'),'lock'],['equipe',t('Compartilhados','Shared'),'users']] : []),
      ['arquivos',t('Arquivados','Archived'),'archive']];
    const opcoes = $('atlas-filtros');
    opcoes.replaceChildren();
    for(const [id,txt,ico] of acoes) {
      const b=document.createElement('button');
      b.dataset.filtro=id; b.dataset.foco=id;
      b.setAttribute('aria-pressed',String(filtro===id && recorte===null));
      b.innerHTML=icone(ico,15)+'<span>'+txt+'</span>';
      b.onclick=()=>selecionar(id,null);
      opcoes.append(b);
    }
    trilhas.replaceChildren();
    for(const r of mapa.indices) {
      const ps=mapa.regioes.get(r);
      const b=document.createElement('button');
      b.dataset.cidade=r; b.dataset.foco='cidade'+r;
      b.setAttribute('aria-pressed',String(r===recorte));
      const trabalhando=ps.filter(p=>p.trabalhandoQtd).length, pendencias=ps.filter(p=>p.precisamDeVoce).length;
      b.innerHTML='<canvas width="64" height="34" aria-hidden="true"></canvas><span>'+esc(nome(r))+
        '<small>'+ps.length+(ps.length===1?t(' projeto',' project'):t(' projetos',' projects'))+
        (pendencias?' · '+pendencias+t(' em revisão',' for review'):trabalhando?' · '+trabalhando+t(' ativos',' active'):'')+'</small></span>';
      paisagem(b.firstChild,r);
      b.onclick=()=>selecionar('todos',r);
      trilhas.append(b);
    }
    const emArquivo=filtro==='arquivos';
    const base=emArquivo?arquivos:recorte===null?ativos:mapa.regioes.get(recorte);
    const itens=filtrarProjetos(base,busca.value,filtro,favoritos,p=>nome(regiao(p)), id=>compartilhar?.vinculado(id))
      .sort((a,b)=>Number(favoritos.has(b.id))-Number(favoritos.has(a.id)) ||
        (ordem.get(a.id)??Infinity)-(ordem.get(b.id)??Infinity) || a.nome.localeCompare(b.nome));
    $('atlas-titulo').textContent=recorte===null?acoes.find(([id])=>id===filtro)[1]:nome(recorte);
    $('atlas-total').textContent=String(itens.length);
    $('atlas-ir').hidden=$('atlas-renomear').hidden=recorte===null;
    lista.replaceChildren();
    for (const p of itens) {
      const linha=document.createElement('div');
      linha.className='atlas-linha';
      const botao=(acao,titulo,conteudo,click)=>{
        const b=document.createElement('button');
        b.dataset.acao=acao; b.dataset.foco=acao+p.id;
        b.title=titulo; b.setAttribute('aria-label',titulo);
        b.innerHTML=conteudo; b.onclick=click;
        linha.append(b);return b;
      };
      if (!emArquivo) {
        const b=botao('favorito',t('Favorito','Favorite')+' · '+p.nome,icone('star',16),()=>{
          if(favoritos.has(p.id)) favoritos.delete(p.id); else favoritos.add(p.id);
          salvar(); renderizar(true);
        });
        b.setAttribute('aria-pressed',String(favoritos.has(p.id)));
      }
      const detalhes='<span><strong>'+esc(p.nome)+'</strong><small dir="rtl">'+esc(caminhoCurto(p.pasta))+'</small></span>';
      if(emArquivo) {
        const texto=document.createElement('div'); texto.innerHTML=detalhes; linha.append(texto);
        botao('restaurar',t('Restaurar','Restore')+' · '+p.nome,t('Restaurar','Restore'),()=>acaoArquivo(p,true));
      } else {
        const b=botao('abrir',p.nome+' · '+p.pasta,detalhes+'<span class="atlas-estado">'+esc(nome(regiao(p)))+
          '<small>'+rotulo(p)+'</small></span>',()=>{modal.close();abrir(p.id);});
        if (p.id===ativo) b.setAttribute('aria-current','true');
        if (compartilhar) {
          const acao=botao('partilhar',t('Compartilhar','Share')+' · '+p.nome,icone('users'),()=>{modal.close(); compartilhar.abrir(p);});
          acao.classList.toggle('em-publicacao',compartilhar.vinculado(p.id));
        }
        const op=botao('editar',t('Organizar','Organize')+' · '+p.nome,icone('sliders'),()=>{
          editar=editar===p.id?'':p.id; confirmar='';renderizar(true);
        });
        op.setAttribute('aria-expanded',String(editar===p.id));
        if (editar===p.id) {
          const painel=document.createElement('div'); painel.className='atlas-editar';
          if(confirmar===p.id) {
            painel.textContent=t('Arquivar mantendo a pasta e o histórico?','Archive and keep files and history?');
            painel.append(botao('cancelar',t('Cancelar','Cancel'),t('Cancelar','Cancel'),()=>{confirmar='';renderizar(true);}),
              botao('arquivar',t('Confirmar','Confirm'),t('Confirmar','Confirm'),()=>acaoArquivo(p,false)));
          } else {
            const select=document.createElement('select');
            select.setAttribute('aria-label',t('Mover para cidade','Move to city'));
            montarDestinos(select,regiao(p),true);
            select.onchange=()=>{editar='';recorte=null;mover(p.id,Number(select.value));renderizar(true);};
            painel.append(t('Cidade','City'),select,botao('arquivo',t('Arquivar','Archive'),t('Arquivar','Archive'),()=>{confirmar=p.id;renderizar(true);}));
          }
          linha.append(painel);
        }
      }
      lista.append(linha);
    }
    if (!itens.length) lista.textContent=filtro==='equipe'
      ?t('Use o botão de equipe em um projeto para publicar seus agentes.','Use the team button on a project to share agents.')
      :t('Nenhum projeto nesta seleção.','No projects in this view.');
    lista.scrollTop = rolagem;
    if(antes) modal.querySelector('[data-foco="'+CSS.escape(antes)+'"]')?.focus({preventScroll:true});
  }
  function acaoArquivo(p,restaurar) {
    status.textContent=enviar({t:restaurar?'restaurarProjeto':'arquivarProjeto',projetoId:p.id}) ?
      t('Salvando…','Saving…') : t('Sem conexão. Tente novamente.','Offline. Please retry.');
  }
  function selecionar(f,r) {
    filtro=f; recorte=r; editar=confirmar=status.textContent=busca.value='';
    $('atlas-nome').hidden=true; lista.scrollTop=0; renderizar(true);
  }
  function mostrar(r=null) {
    selecionar('todos',r);
    modal.showModal(); busca.focus();
    trilhas.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
  }
  $('atlas-abrir').onclick=()=>mostrar();
  $('atlas-menu').onclick=()=>{$('menu-projetos').hidePopover(); mostrar();};
  $('regiao-atual').onclick=()=>mostrar(atual);
  $('atlas-fechar').onclick=()=>modal.close();
  $('atlas-novo').onclick=()=>{modal.close();novo(recorte);};
  $('atlas-ir').onclick=()=>ir(recorte);
  $('atlas-renomear').onclick=()=>{
    $('atlas-nome').hidden=false; $('atlas-texto').value=nome(recorte); $('atlas-texto').select();
  };
  $('atlas-nome').onsubmit=e=>{
    e.preventDefault();
    const valor=$('atlas-texto').value.trim();
    if (valor) nomes.set(recorte,valor); else nomes.delete(recorte);
    salvar(); $('atlas-nome').hidden=true; $('regiao-nome').textContent=nome(atual); renderizar(true);
  };
  busca.oninput=()=>{lista.scrollTop=0;renderizar(true);};
  busca.onkeydown = e => {
    if (e.key !== 'Enter' || e.isComposing) return;
    // Fechar o diálogo devolve o foco ao botão que o abriu. O Enter nativo
    // também ativaria esse botão e reabriria o Atlas sem o filtro.
    e.preventDefault();
    lista.querySelector('[data-acao=abrir]')?.click();
  };
  function limpar() {
    posicoes.clear(); nomes.clear(); favoritos.clear(); salvar();
  }
  return { carregar, restaurar, limpar, regiao, posicao, adicionar, mostrar, atualizar:()=>{if(modal.open)renderizar();},
    projetos:()=>mapa.regioes.get(atual) || [],
    preparar:r=>montarDestinos(escolhas,mapa.sugestao(r??atual),false),
    resultado:m=>{status.textContent=m.detalhe; if(m.ok){editar=confirmar=''; renderizar(true);}}
  };
}
