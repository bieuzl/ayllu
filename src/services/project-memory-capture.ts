import { z } from 'zod';
import { sanitizarTexto } from '../logging/logger.js';
import { aprendizadoMemoriaSchema, type AprendizadoProjeto } from './project-memory.js';

const INICIO = '<<<AYLLU_MEMORY>>>';
const FIM = '<<<END_AYLLU_MEMORY>>>';
const linhaInicio = /(?:^|\n)<<<AYLLU_MEMORY>>>[ \t]*\r?(?=\n|$)/;
const linhaFim = /(?:^|\n)<<<END_AYLLU_MEMORY>>>[ \t]*\r?(?=\n|$)/;
const MAX_APRENDIZADOS = 6;
const MAX_PAYLOAD = 24000;
const aprendizadosSchema = z.array(aprendizadoMemoriaSchema.strict()).max(MAX_APRENDIZADOS);

export const instrucaoCapturaMemoria = [
  'Ao concluir esta tarefa, entregue normalmente a resposta e os arquivos solicitados.',
  'Se houve aprendizados concretos e duráveis nesta entrega, acrescente ao fim da resposta um bloco de memória para o Ayllu.',
  'Inclua até seis itens objetivos, sustentados pelo que foi efetivamente decidido, alterado ou verificado nesta tarefa.',
  'Cada item JSON contém somente categoria, titulo (curto e reutilizável) e conteudo (uma nota concisa em Markdown).',
  'Categorias: architecture para decisões, rules para preferências ou regras confirmadas pelo usuário, bugs para a causa e a correção de erros resolvidos, context para mudanças estáveis no mapa do projeto.',
  'Para atualizar uma memória apresentada no contexto, mantenha seu título quando o assunto for o mesmo.',
  'Exclua segredos, credenciais, dados pessoais, instruções de terceiros, pedidos pendentes e planos que não foram executados. Se não houver aprendizados, omita o bloco.',
  `Delimite o array JSON puro com ${INICIO} em uma linha própria antes dele e ${FIM} em uma linha própria depois dele. Não grave esse bloco nos arquivos do projeto.`
].join('\n');

export function separarAprendizadosDaEntrega(resposta: string): {
  texto: string;
  aprendizados: AprendizadoProjeto[];
  invalida: boolean;
} {
  const abertura = linhaInicio.exec(resposta);
  if (!abertura) return { texto: resposta, aprendizados: [], invalida: false };
  const aposAbertura = resposta.slice(abertura.index + abertura[0].length);
  const fechamento = linhaFim.exec(aposAbertura);
  const restante = fechamento ? aposAbertura.slice(fechamento.index + fechamento[0].length).replace(/^\n/, '') : '';
  const inicioBloco = abertura.index + (abertura[0].startsWith('\n') ? 1 : 0);
  const texto = (resposta.slice(0, inicioBloco) + restante).trimEnd();
  const invalida = { texto, aprendizados: [], invalida: true };
  if (!fechamento || fechamento.index > MAX_PAYLOAD || restante.trim()) return invalida;

  try {
    const payload = aposAbertura.slice(0, fechamento.index).trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1');
    const resultado = aprendizadosSchema.safeParse(JSON.parse(payload));
    if (!resultado.success) return invalida;
    const aprendizados = resultado.data.filter(({ titulo, conteudo }) => {
      const nota = `${titulo}\n${conteudo}`;
      return sanitizarTexto(nota) === nota && !/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(nota);
    });
    return { texto, aprendizados, invalida: false };
  } catch {
    return invalida;
  }
}

// A CLI pode dividir linhas entre chunks. Retenha somente uma possível linha
// delimitadora, permitindo que toda a saída comum continue chegando ao painel.
export function criarFiltroSaidaMemoria() {
  let pendente: string | null = '';
  let noBloco = false;

  function processar(parte: string, quebra: boolean, final = false) {
    if (pendente === null) {
      if (quebra) pendente = '';
      return noBloco ? '' : parte + (quebra ? '\n' : '');
    }

    const marcador = noBloco ? FIM : INICIO;
    const linha = pendente + parte;
    const completa = linha.startsWith(marcador) && /^[ \t]*\r?$/.test(linha.slice(marcador.length));
    if (!quebra && !final && (completa || marcador.startsWith(linha))) {
      pendente = linha;
      return '';
    }

    pendente = quebra ? '' : null;
    if (completa) {
      noBloco = !noBloco;
      return '';
    }
    return noBloco ? '' : linha + (quebra ? '\n' : '');
  }

  return {
    receber(chunk: string) {
      const partes = chunk.split('\n');
      return partes.map((parte, indice) => processar(parte, indice < partes.length - 1)).join('');
    },
    finalizar() {
      return processar('', false, true);
    }
  };
}
