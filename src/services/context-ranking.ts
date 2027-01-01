const normalizar = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const termos = (s: string) => normalizar(s.replace(/([a-z])([A-Z])/g, '$1 $2')).split(/[^\p{L}\d]+/u);
const grupos = [
  'pagamento pagamentos pagar checkout payment payments', 'carrinho cart basket', 'autenticacao login auth signin',
  'cadastro register signup', 'usuarios usuario user users', 'produtos produto products product', 'busca pesquisa search',
  'pedidos pedido order orders', 'perfil profile', 'configuracoes configuracao settings config', 'preco price pricing',
  'testes teste tests test spec', 'cabecalho header', 'rodape footer', 'banco database db', 'estilos estilo styles css',
  'inicio home', 'clientes cliente customer customers', 'senha password', 'fatura invoice', 'notificacoes notifications'
].map(g => g.split(' '));
const comuns = new Set('para por com dos das uma que como mais projeto arquivo arquivos corrigir alterar criar app lib components public ajuste fazer adicione melhorar implementar src the for and from'.split(' '));
const manifestos = /^(?:package\.json|pyproject\.toml|go\.mod|cargo\.toml|pom\.xml|build\.gradle(?:\.kts)?|composer\.json|requirements\.txt|gemfile|pubspec\.yaml|readme\.md)$/i;

// A seleção só altera a ordem de caminhos já filtrados. Nenhum termo vira um caminho de leitura.
export function priorizarArquivos(caminhos: string[], consulta: string) {
  const chaves = new Map<string, number>();
  for (const termo of termos(consulta)) {
    if (termo.length < 3 || comuns.has(termo)) continue;
    chaves.set(termo, 10);
    for (const alt of grupos.find(grupo => grupo.includes(termo)) || []) if (!chaves.has(alt)) chaves.set(alt, 7);
    if (chaves.size >= 80) break;
  }
  const citados = new Set(normalizar(consulta).replaceAll('\\', '/').split(/[^\p{L}\d._/-]+/u).map(c => c.replace(/^\.\//, '').replace(/\.$/, '')));
  const resultados: { caminho: string; pontos: number }[] = [];
  for (const caminho of caminhos) {
    const pos = caminho.lastIndexOf('/');
    const nome = caminho.slice(pos + 1);
    const explicito = citados.has(normalizar(caminho)) || citados.has(normalizar(nome));
    if (!explicito && /(?:^|\/)(?:package-lock\.json|.*\.lock|.*\.min\.\w+|.*\.map|pnpm-lock\.yaml)$/i.test(caminho)) continue;
    let pontos = explicito ? 10000 : 0;
    if (pos < 0 && manifestos.test(nome)) pontos += 15;
    for (const t of new Set(termos(nome.replace(/\.[^.]+$/, '')))) pontos += 4 * (chaves.get(t) || 0);
    if (pos >= 0) for (const t of new Set(termos(caminho.slice(0, pos)))) pontos += chaves.get(t) || 0;
    if (pontos || /^(?:src\/)?(?:app|main|index|server)\.\w+$/i.test(caminho)) resultados.push({ caminho, pontos });
  }
  // Em projetos sem convenções conhecidas, preserve uma amostra pequena.
  if (!resultados.length) return caminhos.filter(c => !/lock|\.map$|\.min\./i.test(c)).slice(0, 8);
  return resultados.sort((a, b) => b.pontos - a.pontos || a.caminho.length - b.caminho.length)
    .slice(0, 256).map(r => r.caminho);
}
