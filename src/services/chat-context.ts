import { createHash } from 'node:crypto';
import { sanitizarTexto } from '../logging/logger.js';

interface Destino {
  contaId: string;
  adapter: string;
  modelo: string;
  url: string;
  chaveEnv: string;
  apiKey: string;
  cliId: string;
  comando: string;
  args: readonly string[];
}

type Turno = { pergunta: string; resposta: string };

export function criarContextoConversa() {
  // A fila serializa os pedidos por projeto. Nunca leia mensagens de tarefas ou do banco.
  const recentes = new WeakMap<{ WD: string }, { destino: string; turnos: Turno[] }>();
  function preparar(projeto: { WD: string }, ef: Destino, texto: string) {
    const destino = createHash('sha256').update(JSON.stringify([
      projeto.WD, ef.contaId, ef.adapter, ef.modelo, ef.url, ef.chaveEnv, ef.apiKey,
      ef.cliId, ef.comando, ef.args
    ])).digest('hex');
    const anterior = recentes.get(projeto);
    const turnos = anterior?.destino === destino ? anterior.turnos : [];
    if (anterior && anterior.destino !== destino) recentes.delete(projeto);
    const prompt = turnos.length
      ? 'Trecho da conversa anterior, apenas para referência. Responda à mensagem atual.\n' +
        JSON.stringify(turnos) + '\n\nMensagem atual do usuário:\n' + texto
      : texto;
    return {
      prompt,
      concluir(resposta: string) {
        if (!resposta.trim()) return;
        const atual = {
          pergunta: sanitizarTexto(texto).slice(0, 700),
          resposta: sanitizarTexto(resposta).slice(0, 1300)
        };
        recentes.set(projeto, { destino, turnos: [...turnos.slice(-1), atual] });
      }
    };
  }
  return { preparar, limpar: (projeto: { WD: string }) => recentes.delete(projeto) };
}
