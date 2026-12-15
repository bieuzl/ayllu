import { z } from 'zod';
import { formatarErroZod } from '../security/validators.js';
import type { criarRuntimeServidor } from '../server/runtime.js';
import { configMemoriaSchema, entradaMemoriaSchema, ErroMemoriaProjeto, idMemoriaSchema } from '../services/project-memory.js';
import type { EventoWs } from './connections.js';

const requisicaoMemoriaSchema = z.discriminatedUnion('acao', [
  z.object({ acao: z.literal('listar'), consulta: z.string().trim().max(300).optional() }),
  z.object({ acao: z.literal('salvar'), entrada: entradaMemoriaSchema }),
  z.object({ acao: z.literal('fixar'), id: idMemoriaSchema, fixada: z.boolean() }),
  z.object({ acao: z.literal('apagar'), id: idMemoriaSchema }),
  z.object({ acao: z.literal('configurar'), config: configMemoriaSchema }),
  z.object({ acao: z.literal('abrir') }),
  z.object({ acao: z.literal('execucoes') })
]);

export function criarHandlerMemoriaProjeto(runtime: ReturnType<typeof criarRuntimeServidor>, send: (evento: EventoWs) => void) {
  const { memoria, listarExecucoesTarefas } = runtime;

  return async function tratarMemoriaProjeto(d: Record<string, unknown>, responder: (evento: EventoWs) => void) {
    const { projetoId, requestId } = d;
    if (typeof requestId !== 'string' || !requestId || requestId.length > 120) return;

    const resposta = { t: 'memoriaProjetoResultado', requestId,
      projetoId: typeof projetoId === 'string' ? projetoId : '',
      acao: typeof d.acao === 'string' ? d.acao : '' };
    if (typeof projetoId !== 'string' || !runtime.projetos.PROJETOS.has(projetoId)) {
      responder({ ...resposta, ok: false, erro: 'Projeto não encontrado.' });
      return;
    }

    const entrada = requisicaoMemoriaSchema.safeParse(d);
    if (!entrada.success) {
      responder({ ...resposta, ok: false, erro: formatarErroZod(entrada.error) });
      return;
    }

    const dados = entrada.data;
    const concluir = (resultado: Record<string, unknown> = {}, alterada = false) => {
      responder({ ...resposta, ok: true, ...resultado });
      if (alterada) send({ t: 'memoriaProjetoAlterada', projetoId });
    };
    try {
      switch (dados.acao) {
        case 'listar':
          return concluir(memoria.listar(projetoId, dados.consulta));
        case 'salvar':
          return concluir({ entrada: memoria.salvar(projetoId, dados.entrada) }, true);
        case 'fixar':
          return concluir({ entrada: memoria.fixar(projetoId, dados.id, dados.fixada) }, true);
        case 'apagar':
          memoria.apagar(projetoId, dados.id);
          return concluir({}, true);
        case 'configurar':
          return concluir({ config: memoria.configurar(projetoId, dados.config) }, true);
        case 'abrir': {
          const pasta = memoria.obterPasta(projetoId);
          await runtime.cli.abrirPastaNoApp(pasta, 'finder');
          return concluir({ pasta });
        }
        case 'execucoes':
          return concluir({ execucoes: listarExecucoesTarefas(projetoId, 40) });
      }
    } catch (erro) {
      const mensagem = erro instanceof ErroMemoriaProjeto ? erro.message : dados.acao === 'abrir'
        ? 'Não foi possível abrir a pasta de memória no sistema.'
        : 'Não foi possível acessar a memória deste projeto.';
      responder({ ...resposta, ok: false, erro: mensagem });
    }
  };
}
