import { atividadePublica } from './shared-activity.js';
import { saldoJanela, saldoLocal } from './usage-status.js';
import { afinidadePedido } from './delegation-ranking.js';

// Desempate pela menor pressão de uso conhecida. Nunca troca a conta do agente.
export function ordenarResponsaveis(texto, opcoes, equipe, { contas={}, cotas={} } = {}) {
  return opcoes.filter(a=>a.disponivel).map(a=>{
    const local=equipe.find(x=>x.id===a.id) || a;
    const papel=atividadePublica(local).funcao;
    const especialidade=afinidadePedido(texto,papel);
    const janelas=(cotas[a.conta]?.cotas || []).map(c=>saldoJanela(c));
    const conhecidos=[saldoLocal(contas[a.conta] || {}),...janelas].filter(Number.isFinite);
    const saldo=conhecidos.length ? Math.min(...conhecidos) : null;
    const carga=saldo==null ? .5 : saldo;
    const pontos=(especialidade?4:0)+(a.escolherIa ? 0 : 1)+carga+(local.energia??100)/1000;
    return {...a, especialidade, saldo, pontos};
  }).sort((a,b)=>b.pontos-a.pontos);
}

export function criarSimulacao({ $, projetoAtivo, uso, dados }) {
  const painel=$('plano-diretor'), sugestao=$('plano-sugestao'), aplicar=$('plano-aplicar');
  const verificar=$('plano-verificar'), corrigir=$('plano-corrigir'), revisor=$('plano-revisor');
  const pedido=$('ficha-pedido'), agente=$('ficha-agente'), comando=$('ficha-comando');
  function atualizar() {
    const { agentes, especialistas, aprovacao, reserva }=dados();
    const p=projetoAtivo();
    const texto=pedido.value.trim();
    const [alvo]=ordenarResponsaveis(texto,agentes,p?.agentes||[],uso?.());
    const proposto=texto && alvo && !reserva;
    sugestao.textContent=!texto ? 'Descreva o pedido para comparar a equipe disponível.' : reserva ?
      'O agente desta entrega já está reservado pela equipe.' : !alvo ? 'Nenhum responsável disponível agora.' :
      [alvo.nome,alvo.motor,alvo.especialidade?'especialidade compatível':'disponível',
        alvo.saldo!=null ? Math.round(alvo.saldo*100)+'% na menor cota conhecida' : 'cota desconhecida'].join(' · ');
    aplicar.hidden=!proposto || alvo.id===agente.value;
    aplicar.onclick=()=>{
      agente.value=alvo.id;
      agente.dispatchEvent(new Event('change',{bubbles:true}));
      atualizar();
    };
    const revisores=especialistas.filter(a=>a.papel==='revisor' && a.disponivel && a.id!==agente.value && a.conta);
    const anterior=revisor.value;
    const assinatura=JSON.stringify(revisores.map(a=>[a.id,a.nome,a.motor,a.conta]));
    if (revisor.dataset.lista!==assinatura) {
      revisor.dataset.lista=assinatura;
      revisor.replaceChildren(new Option(revisores.length?'Sem parecer automático':'Nenhum revisor disponível',''),
        ...revisores.map(a=>new Option(a.nome+' · '+a.motor,a.id)));
      if (revisores.some(a=>a.id===anterior)) revisor.value=anterior;
    }
    revisor.disabled=!revisores.length;
    verificar.disabled=aprovacao;
    if (aprovacao) verificar.checked=false;
    corrigir.disabled=!verificar.checked;
    if (corrigir.disabled) corrigir.checked=false;
    const atual=agentes.find(a=>a.id===agente.value);
    const roteiro=[
      p?.gitInicializado ? 'Isolar uma cópia Git de '+(p.gitInfo?.branch || 'HEAD') : 'Vincule um repositório Git com pelo menos um commit.',
      atual ? 'Implementar com '+atual.nome+' · '+atual.motor : 'Escolher responsável',
      (verificar.checked?'Executar ':'Verificar manualmente · ')+(comando.value.trim()||'defina o comando'),
      ...(corrigir.checked?['Corrigir uma vez se o teste falhar e verificar de novo']:[]),
      ...(revisor.value?['Pedir parecer a '+revisor.selectedOptions[0].text]:[]),
      'Aguardar seu aceite'
    ];
    $('plano-roteiro').replaceChildren(...roteiro.map(texto=>{const li=document.createElement('li');li.textContent=texto;return li;}));
    $('plano-nota').textContent=aprovacao?'A configuração de segurança exige aprovação manual da verificação.':
      'A simulação é local. Após iniciar, correções e pareceres usam a cota dos agentes.';
    $('ficha-verificacao-ajuda').hidden=verificar.checked;
    painel.querySelector('summary span').textContent=verificar.checked||revisor.value?'Automação ativa':'Simular sem gastar tokens';
  }
  $('ficha-form').addEventListener('input',atualizar);
  $('ficha-form').addEventListener('change',atualizar);
  painel.ontoggle=atualizar;
  function opcoes() {
    const alvo=dados().especialistas.find(a=>a.id===revisor.value);
    if (!alvo && !verificar.checked) return {};
    return {plano:{verificar:verificar.checked, corrigir:corrigir.checked,
      ...(alvo && {revisor:{id:alvo.id, motor:alvo.motor, conta:alvo.conta}})}};
  }
  return {atualizar,opcoes};
}
