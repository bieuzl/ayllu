import { randomUUID } from 'node:crypto';
import { Cancelado } from './ai-adapters.js';
import type { AgenteRuntime, ContaRuntime, ProjetoRuntime } from './project-runtime.js';

type Pedido = {
  t: 'escolhaIa'; id: string; projetoId: string; projeto: string; agenteId: string; agente: string;
  opcoes: { id: string; nome: string; modelo: string }[];
};

type Dependencias = {
  PROJETOS: ReadonlyMap<string, ProjetoRuntime>;
  CONTAS: Readonly<Record<string, ContaRuntime>>;
  contaEstaPronta: (c: ContaRuntime) => boolean;
  send: (evento: { t: string } & Record<string, unknown>) => void;
  persistirConfigDisco: () => void;
  snap: () => void;
};

export function criarEscolhasIa({ PROJETOS, CONTAS, contaEstaPronta, send, persistirConfigDisco, snap }: Dependencias) {
  const fila = new Map<string, { pedido: Pedido; concluir: (id: string | null) => void }>();
  const prontas = () => Object.values(CONTAS).filter(contaEstaPronta);
  function atual(a: AgenteRuntime) {
    if (a.conta && Object.hasOwn(CONTAS, a.conta)) return CONTAS[a.conta];
    if (a.adapter) return undefined;
    const opcoes = prontas();
    return opcoes.length === 1 ? opcoes[0] : undefined;
  }

  async function resolver(rt: ProjetoRuntime, a: AgenteRuntime, sinal?: AbortSignal) {
    sinal?.throwIfAborted();
    if (a.conta && Object.hasOwn(CONTAS, a.conta)) return CONTAS[a.conta];
    if (a.adapter) return undefined;
    const opcoes = prontas();
    if (!opcoes.length) throw new Error(`Conecte uma IA para executar a tarefa de ${a.nome}.`);
    if (opcoes.length === 1) return opcoes[0];
    for (const { pedido } of fila.values()) {
      if (pedido.projetoId === rt.id && pedido.agenteId === a.id) {
        throw new Error(`${a.nome} já aguarda a escolha de IA no Ayllu.`);
      }
    }
    const anterior = a.conta;
    const pedido: Pedido = {
      t: 'escolhaIa', id: randomUUID(), projetoId: rt.id, projeto: rt.nome, agenteId: a.id, agente: a.nome,
      opcoes: opcoes.map(c => ({ id: c.id, nome: c.nome || c.cliId || c.adapter || c.id, modelo: a.modelo || c.modelo || '' }))
    };
    let timer: NodeJS.Timeout | undefined;
    let cancelar: () => void = () => {};
    try {
      const id = await new Promise<string | null>((resolve, reject) => {
        cancelar = () => reject(sinal?.reason ?? new Cancelado('Pedido interrompido.'));
        a.cancelarEscolhaIa = cancelar;
        sinal?.addEventListener('abort', cancelar, { once: true });
        timer = setTimeout(() => reject(new Cancelado(`O tempo para escolher a IA de ${a.nome} acabou.`)), 120_000);
        timer.unref();
        fila.set(pedido.id, { pedido, concluir: resolve });
        send(pedido);
      });
      sinal?.throwIfAborted();
      if (id === null) throw new Cancelado(`Escolha de IA para ${a.nome} cancelada.`);
      const c = opcoes.find(item => item.id === id);
      if (!c || CONTAS[id] !== c || !contaEstaPronta(c) || PROJETOS.get(rt.id) !== rt ||
          rt.A[a.id] !== a || a.conta !== anterior || a.ctrl || a.estado === 'dormindo') {
        throw new Error('A equipe ou a conexão mudou. Faça o pedido novamente.');
      }
      a.conta = id;
      try { persistirConfigDisco(); }
      catch (erro) { a.conta = anterior; throw erro; }
      snap();
      return c;
    } finally {
      delete a.cancelarEscolhaIa;
      clearTimeout(timer);
      sinal?.removeEventListener('abort', cancelar);
      fila.delete(pedido.id);
      send({ t: 'escolhaIaEncerrada', id: pedido.id });
    }
  }

  function responder(d: Record<string, unknown>) {
    const pendente = typeof d.id === 'string' && fila.get(d.id);
    if (!pendente || pendente.pedido.projetoId !== d.projetoId || pendente.pedido.agenteId !== d.agenteId) return;
    if (d.contaId === null || (typeof d.contaId === 'string' && pendente.pedido.opcoes.some(c => c.id === d.contaId))) {
      pendente.concluir(d.contaId);
    }
  }

  return { atual, prontas, resolver, responder, pendentes: () => Array.from(fila.values(), p => p.pedido) };
}
