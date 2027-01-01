// Somente estes dois valores públicos podem ser derivados de um agente local.
export function atividadePublica(a, revisao = false) {
  const funcao = a.papel === 'lider' ? 'diretor'
    : a.papel === 'engenheiro-de-prompt' ? 'prompt'
    : /release/i.test(a.nome) ? 'release'
    : a.papel === 'revisor' ? 'qa'
    : /design/i.test(a.nome) ? 'design'
    : /front[ -]?end/i.test(a.nome) ? 'frontend'
    : /back[ -]?end/i.test(a.nome) ? 'backend'
    : /integra/i.test(a.nome) ? 'integracao' : 'agente';
  const estado = revisao && funcao === 'diretor' ? 'aguardando'
    : a.estado === 'trabalhando' ? 'executando'
    : ['dormindo','cansado','exausto'].includes(a.estado) ? 'pausado'
    : a.statusTipo === 'ok' ? 'concluido'
    : a.statusTipo === 'warn' && /^Erro:/i.test(a.statusTexto) ? 'erro'
    : a.statusTipo === 'warn' ? 'aguardando' : 'disponivel';
  return {funcao, estado};
}

export function agruparAtividade(eventos) {
  const grupos = new Map();
  for (const evento of eventos) {
    const chave = evento.autor + '/' + evento.agente;
    const historico = grupos.get(chave) || [];
    if (historico.length && historico.at(-1).sequencia >= evento.sequencia) continue;
    historico.push(evento);
    grupos.set(chave,historico);
  }
  return grupos;
}
