import { aiIcon } from './ai-icons.js';

export function criarEscolhaIa(enviar) {
  const dialog = document.getElementById('escolha-ia');
  const cancelar = dialog.querySelector('[data-cancelar]');
  const lista = dialog.querySelector('[data-opcoes]');
  const fila = new Map();
  let atual;

  function responder(contaId) {
    if (!atual) return;
    const { id, projetoId, agenteId } = atual;
    if (enviar({ t: 'responderEscolhaIa', id, projetoId, agenteId, contaId })) {
      for (const btn of dialog.querySelectorAll('button')) btn.disabled = true;
    }
  }

  function mostrar() {
    if (atual && fila.has(atual.id)) return;
    atual = fila.values().next().value;
    if (!atual) {
      dialog.close();
      lista.replaceChildren();
      return;
    }
    dialog.querySelector('[data-agente]').textContent = atual.agente;
    dialog.querySelector('[data-projeto]').textContent = atual.projeto;
    lista.replaceChildren(...atual.opcoes.map(c => {
      const botao = document.createElement('button');
      botao.type = 'button';
      botao.innerHTML = aiIcon(c.nome, 20, c.modelo);
      const nome = document.createElement('span');
      nome.textContent = c.nome;
      const detalhe = document.createElement('small');
      detalhe.textContent = [c.modelo, c.id].filter(Boolean).join(' · ');
      botao.append(nome, detalhe);
      botao.onclick = () => responder(c.id);
      return botao;
    }));
    cancelar.disabled = false;
    if (!dialog.open) dialog.showModal();
    cancelar.focus();
  }

  cancelar.onclick = () => responder(null);
  dialog.addEventListener('cancel', e => {
    e.preventDefault();
    if (!cancelar.disabled) responder(null);
  });
  return {
    receber(m) {
      if (m.t === 'escolhaIa') fila.set(m.id, m);
      else if (m.t === 'escolhaIaEncerrada') fila.delete(m.id);
      else return false;
      mostrar();
      return true;
    },
    desconectar() { fila.clear(); mostrar(); }
  };
}
