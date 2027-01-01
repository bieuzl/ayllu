import { randomUUID } from 'node:crypto';
import { conteudoSensivel } from '../security/context-files.js';
import type { ProjetoRuntime } from './project-runtime.js';
import { Cancelado } from './ai-adapters.js';

export interface PedidoProjeto {
  texto: string;
  modo: 'auto' | 'chat' | 'tarefa';
  revisarPrompt: boolean;
  salaAlvo: string;
  agenteAlvo: string;
}

type PedidoNaFila = PedidoProjeto & { id: string; criadoEm: number };

export interface EstadoFilaProjeto {
  fila: PedidoNaFila[];
  pedidoAtual: PedidoNaFila | null;
  filaVersao: number;
  gravarFila?: (pedidos: PedidoNaFila[], versao: number, descartar: boolean) => void;
  bloqueioFila?: string;
  rodando: boolean;
  abortAtual: AbortController | null;
}

function confirmarFila(rt: EstadoFilaProjeto, pedidos: PedidoNaFila[], descartar = false) {
  rt.gravarFila?.(pedidos, rt.filaVersao + 1, descartar);
  rt.fila = pedidos;
  rt.filaVersao++;
}

export function adicionarPedido(rt: EstadoFilaProjeto, item: PedidoProjeto) {
  confirmarFila(rt, [...rt.fila, { ...item, id: randomUUID(), criadoEm: Date.now() }]);
}

export function consultarFila(rt: ProjetoRuntime) {
  const visualizar = (item: PedidoNaFila) => ({
    id: item.id, criadoEm: item.criadoEm, modo: item.modo, revisarPrompt: item.revisarPrompt,
    destino: rt.A[item.agenteAlvo]?.nome || rt.SALAS[item.salaAlvo]?.nome || '',
    resumo: conteudoSensivel(item.texto) ? '' : item.texto.replace(/\s+/g, ' ').trim().slice(0, 180)
  });
  return {
    ...(rt.bloqueioFila && { erro: rt.bloqueioFila }),
    versao: rt.filaVersao, rodando: rt.rodando,
    atual: rt.pedidoAtual ? visualizar(rt.pedidoAtual) : null,
    pendentes: rt.fila.map(visualizar)
  };
}

// Uma segunda janela pode ter alterado a ordem ou o próximo pedido já pode ter iniciado.
export function alterarFila(rt: EstadoFilaProjeto, pedidoId: unknown, versao: unknown, acao: unknown) {
  if (versao !== rt.filaVersao) return 'A fila mudou. Confira a ordem atual.';
  const indice = rt.fila.findIndex(item => item.id === pedidoId);
  if (indice < 0) return 'Este pedido não está mais na fila.';
  const pedidos = rt.fila.slice();
  if (acao === 'cancelar') {
    pedidos.splice(indice, 1);
  } else if (acao === 'subir' || acao === 'descer') {
    const destino = indice + (acao === 'subir' ? -1 : 1);
    if (destino < 0 || destino >= rt.fila.length) return 'Não é possível mover o pedido nessa direção.';
    [pedidos[indice], pedidos[destino]] = [pedidos[destino]!, pedidos[indice]!];
  } else {
    return 'Ação de fila inválida.';
  }
  try { confirmarFila(rt, pedidos, pedidos.length === 0); }
  catch (erro) { return erro instanceof Error ? erro.message : 'Falha ao atualizar a fila.'; }
  return '';
}

export function cancelarFilaProjeto(rt: EstadoFilaProjeto, preservarFila = false) {
  // No encerramento do servidor, esvazie só a cópia em memória para impedir a
  // partida de um próximo pedido pelo finally do executor enquanto desligamos.
  try {
    if (preservarFila) rt.fila.length = 0;
    else if (rt.fila.length || rt.bloqueioFila) confirmarFila(rt, [], true);
  } catch (erro) {
    rt.bloqueioFila = 'Não foi possível descartar a fila no disco. Verifique o armazenamento e use Parar novamente.';
    throw erro;
  } finally {
    rt.abortAtual?.abort(new Cancelado());
  }
}

interface DependenciasFila<Projeto extends EstadoFilaProjeto> {
  podeIniciar?: (rt: Projeto) => boolean;
  executar: (rt: Projeto, item: PedidoProjeto, sig: AbortSignal) => Promise<void>;
  aoAtualizar: () => void;
  aoFalhar: (rt: Projeto, erro: unknown) => void;
}

export function criarFilaProjeto<Projeto extends EstadoFilaProjeto>({
  executar, aoAtualizar, aoFalhar, podeIniciar
}: DependenciasFila<Projeto>) {
  const notificarAtualizacao = () => {
    try { aoAtualizar(); } catch {}
  };
  const notificarFalha = (rt: Projeto, erro: unknown) => {
    try { aoFalhar(rt, erro); } catch {}
  };

  return async function processarFilaProjeto(rt: Projeto) {
    if (rt.rodando) return;
    rt.rodando = true;
    try {
      while (rt.fila.length && !rt.bloqueioFila) {
        if (podeIniciar) {
          let liberado = false;
          try { liberado = Boolean(podeIniciar(rt)); }
          catch (erro) { notificarFalha(rt, erro); break; }
          if (!liberado) break;
        }
        const item = rt.fila[0]!;
        // Confirma a retirada em disco antes de qualquer efeito externo. Se o
        // processo cair depois disso, o pedido iniciado nunca será repetido.
        try { confirmarFila(rt, rt.fila.slice(1)); }
        catch (erro) { notificarFalha(rt, erro); break; }
        rt.pedidoAtual = item;
        const ctrl = new AbortController();
        rt.abortAtual = ctrl;
        try {
          notificarAtualizacao();
          await executar(rt, item, ctrl.signal);
        } catch (erro) {
          if (!(erro instanceof Cancelado)) notificarFalha(rt, erro);
        } finally {
          rt.abortAtual = null;
        }
      }
    } finally {
      rt.pedidoAtual = null;
      rt.filaVersao++;
      rt.rodando = false;
      notificarAtualizacao();
    }
  };
}
