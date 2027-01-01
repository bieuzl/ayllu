// Os sinais são locais. Uma especialidade explícita sempre prevalece sobre a
// inferência. Arquivos de teste de um componente, por exemplo, indicam QA.
const sinais = {
  qa: /\b(?:qa|tests?|testes?|testar|specs?|e2e|playwright|cypress|regressao|revisar|coverage|cobertura)\b/,
  release: /\b(?:release|deploy|publicar|ci|cd|pipeline|workflows|dockerfile|changelog|empacotar)\b/,
  prompt: /\b(?:prompts?|instrucoes|instructions|escopo)\b/,
  integracao: /\b(?:integracao|integracoes|integrar|integrations?|webhooks?|oauth|conector(?:es)?|adapters?|sdk|mcp)\b/,
  design: /\b(?:design|figma|layout|tipografia|cores|paleta|icones|icons?|svg|tema|themes?)\b/,
  backend: /\b(?:back ?end|api|endpoints?|rotas?|routes?|server|servidor|sql|banco de dados|db|migrations?|controllers?|prisma|graphql)\b/,
  frontend: /\b(?:front ?end|ui|telas?|botoes|botao|paginas?|interface|formularios?|componentes?|components?|pages?|views?|react|jsx|tsx|vue|svelte|html|css|scss)\b/,
  diretor: /\b(?:diretor|planejar|coordenar|distribuir|delegar|roadmap)\b/
};
const normalizar = valor => valor.normalize('NFD').replace(/\p{M}/gu,'')
  .replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().replace(/[-_]+/g,' ');
export const afinidadePedido = (texto, funcao) => !!sinais[funcao]?.test(normalizar(texto));
const ativas = new Set(['pendente','aceita','executando']);
const comparar = (a,b) => a < b ? -1 : a > b ? 1 : 0;

export function recomendar({usuario, repositorio, arquivos=[], resumo='', funcao='', agentes=[], itens=[], reservas=[]}) {
  if (!usuario || !repositorio) return [];

  // Uma delegação aceita e a respectiva reserva ocupam um único agente.
  // A disponibilidade e a validade temporal da oferta vêm do servidor.
  const ocupados = new Map();
  function ocupar(autor,agente) {
    if (!ocupados.has(autor)) ocupados.set(autor,new Set());
    ocupados.get(autor).add(agente);
  }
  for (const r of reservas) ocupar(r.autor,r.agente);
  for (const item of itens) if (ativas.has(item.estado)) ocupar(item.destino,item.agente);

  const texto = normalizar(resumo);
  const caminhos = arquivos.map(nome => {
    const caminho = normalizar(nome);
    return Object.keys(sinais).find(papel => sinais[papel].test(caminho));
  });
  const resultado = [];
  for (const a of agentes) {
    if (a.autor === usuario || a.repositorio !== repositorio || a.disponivel !== true ||
        (funcao && funcao !== a.funcao) || ocupados.get(a.autor)?.has(a.agente)) continue;

    // O resumo vale até 50 pontos, os caminhos até 30 e a carga visível
    // até 20. O resultado só ordena as ofertas, não mede probabilidade.
    const peloPedido = sinais[a.funcao]?.test(texto);
    const pelosArquivos = caminhos.filter(papel => papel === a.funcao).length;
    const afinidade = funcao ? 80 : (peloPedido ? 50 : 0) + Math.round(30 * pelosArquivos / (arquivos.length || 1));
    const carga = ocupados.get(a.autor)?.size || 0;
    const pontos = afinidade + Math.round(2000 / (1 + carga)) / 100;
    const criterio = funcao ? 'Função escolhida' : peloPedido && pelosArquivos ? 'Pedido e arquivos compatíveis'
      : peloPedido ? 'Função indicada pelo pedido' : pelosArquivos ? 'Afinidade com os arquivos' : 'Disponível';
    const trabalho = !carga ? 'sem carga visível' : carga === 1 ? '1 agente ocupado' : carga + ' agentes ocupados';
    resultado.push({...a,pontos,motivo:criterio + ' · ' + trabalho});
  }
  // Desempate estável para a lista não saltar a cada renovação.
  return resultado.sort((a,b) => b.pontos-a.pontos || comparar(a.autor,b.autor) || comparar(a.agente,b.agente));
}
