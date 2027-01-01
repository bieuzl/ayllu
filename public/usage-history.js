// Projeta só o orçamento configurado no Ayllu, com pelo menos dois dias completos.
export function diasDeSaldo(conta, registros, hoje) {
  if (!(conta?.orcamentoTokens > 0) || !Number.isFinite(conta.tokensUsados)) return null;
  const anteriores = registros.filter(r=>r.conta===conta.id && r.dia<hoje);
  const dias = new Set(anteriores.map(r=>r.dia)).size;
  const soma = anteriores.reduce((n,r)=>n+r.informados+r.estimados,0);
  if (dias < 2 || soma<=0) return null;
  return Math.max(0, (conta.orcamentoTokens-conta.tokensUsados)*dias/soma);
}

export function criarHistoricoUso({enviar, projetos, contas, fechar, esc, traduzir: t}) {
  const dialog = document.getElementById('historico-uso');
  const periodo = dialog.querySelector('#historico-periodo');
  const por = dialog.querySelector('#historico-grupo');
  const corpo = dialog.querySelector('[role=status]');
  const fmt = n => n.toLocaleString();
  let dados, id, timer, origem;
  function desenhar() {
    if (!dados) return;
    const grupos = new Map(), porDia = new Map();
    const lista = projetos(), contasAtuais = contas();
    function grupo(p,a,c) {
      const key = JSON.stringify(por.value === 'agente' ? [p,a] : por.value === 'projeto' ? [p] : [c]);
      if (!grupos.has(key)) {
        const projeto = lista.find(x=>x.id===p);
        const nome = por.value === 'conta' ? contasAtuais[c]?.nome || c :
          por.value === 'projeto' ? projeto?.nome || p :
          p && [(projeto?.agentes || []).find(x=>x.id===a)?.nome || a,projeto?.nome || p].join(' · ');
        grupos.set(key,{nome:nome || t('Sem atribuição','Unassigned'), reais:0, estimados:0, bytes:0});
      }
      return grupos.get(key);
    }
    let reais=0, estimados=0, bytes=0, execucoes=0;
    for (const r of dados.registros) {
      const g=grupo(r.projeto,r.agente,r.conta);
      g.reais+=r.informados;
      g.estimados+=r.estimados;
      reais+=r.informados;
      estimados+=r.estimados;
      porDia.set(r.dia,(porDia.get(r.dia)||0)+r.informados+r.estimados);
    }
    for (const r of dados.prune.linhas) {
      if (por.value!=='conta') grupo(r.projetoId,r.agenteId).bytes+=r.bytes;
      bytes+=r.bytes;
      execucoes+=r.execucoes;
    }
    const linhas=[...grupos.values()].sort((a,b)=>b.reais+b.estimados-a.reais-a.estimados || b.bytes-a.bytes);
    const prune=por.value!=='conta', pico=Math.max(1,...porDia.values());
    const barras=Array.from({length:Number(periodo.value)},(_,i)=>{
      const d=new Date();
      d.setDate(d.getDate()-Number(periodo.value)+1+i);
      const dia=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
      const total=porDia.get(dia)||0, legenda=d.toLocaleDateString()+' · '+fmt(total)+' tokens';
      const altura=Math.round(56*total/pico);
      return `<svg viewBox="0 0 10 56" preserveAspectRatio="none" role="img" aria-label="${esc(legenda)}">
        <title>${esc(legenda)}</title><rect width="10" height="56" fill="#303336"/>
        <rect y="${56-altura}" width="10" height="${altura}" fill="#f0bc73"/></svg>`;
    });
    const data=new Date();
    const hoje=[data.getFullYear(),String(data.getMonth()+1).padStart(2,'0'),String(data.getDate()).padStart(2,'0')].join('-');
    const previsoes=prune || dados.parcial ? [] : Object.values(contasAtuais).flatMap(c=>{
      const dias=diasDeSaldo(c,dados.registros,hoje);
      if (dias==null) return [];
      return [esc(c.nome || c.id)+' · ≈ '+dias.toLocaleString(undefined,{maximumFractionDigits:1})+t(' dias de uso',' days of use')];
    });
    corpo.innerHTML = `<div class="hist-total"><b>${fmt(reais+estimados)}</b> tokens
      <small>${fmt(reais)} ${t('informados','reported')} · ${fmt(estimados)} ${t('estimados','estimated')}</small></div>
      ${barras.length>1 ? '<div class="hist-dias">'+barras.join('')+'</div><small>'+t('Uso diário até hoje, da esquerda para a direita','Daily usage through today, left to right')+'</small>' : ''}
      <p><strong>Prune</strong> · ${fmt(execucoes)} ${t('execuções','runs')} · ${fmt(bytes)} bytes ${t('poupados','saved')} (≈ ${fmt(Math.floor(bytes/4))} tokens)</p>
      ${dados.parcial ? '<p>'+t('Dados parciais. Alguns registros ficaram fora da leitura.','Partial data. Some records could not be read.')+'</p>' : ''}
      ${linhas.length ? `<table><thead><tr><th>${esc(por.selectedOptions[0].textContent)}</th><th>${t('Informados','Reported')}</th><th>${t('Estimados','Estimated')}</th>${prune?'<th>Prune ≈</th>':''}</tr></thead>
      <tbody>${linhas.map(g=>`<tr><td>${esc(g.nome)}</td><td>${fmt(g.reais)}</td><td>${fmt(g.estimados)}</td>${prune?'<td>'+fmt(Math.floor(g.bytes/4))+'</td>':''}</tr>`).join('')}</tbody></table>` : '<p>'+t('Nenhum consumo registrado neste período.','No usage recorded in this period.')+'</p>'}
      ${previsoes.length?`<p>${t('Saldo do orçamento local','Local budget remaining')}<br>${previsoes.join('<br>')}<small>${t('Projeção pela média dos dias com consumo, excluindo hoje. A cota da IA pode variar.','Based on active days excluding today. Provider quotas may vary.')}</small></p>`:''}
      <small>${t('Histórico local. O Prune mede a redução de saída por agente. Cada 4 bytes poupados equivalem a cerca de 1 token. Essa estimativa não é descontada do consumo.','Local history. Prune measures output reduction per agent. About 4 bytes saved per token. Savings are not subtracted from usage.')}</small>`;
  }
  function falha() {
    id=null;
    periodo.disabled=false;
    corpo.textContent=t('Histórico indisponível. Tente novamente.','History unavailable. Try again.');
  }
  function carregar() {
    dados=null;
    id=crypto.randomUUID();
    periodo.disabled=true;
    corpo.textContent=t('Consultando histórico…','Loading history…');
    if (!enviar({t:'historicoUso',dias:Number(periodo.value),requestId:id})) return falha();
    timer=setTimeout(falha,8000);
  }
  for (const b of document.querySelectorAll('[data-historico]')) b.onclick=()=>{
    origem=document.getElementById(b.dataset.historico);
    fechar();
    dialog.showModal();
    carregar();
  };
  dialog.onclose=()=>{ clearTimeout(timer); id=null; origem?.focus(); };
  periodo.onchange=carregar;
  por.onchange=desenhar;
  return m=>{
    if (!dialog.open || m.requestId!==id) return;
    clearTimeout(timer);
    if (m.erro) return falha();
    periodo.disabled=false;
    dados=m;
    desenhar();
  };
}
