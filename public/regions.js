// A posição na tela pertence ao perfil local. O lote persistido continua sendo o do servidor.
export const CAPACIDADE = 6;
export const regiaoDe = pos => Math.floor(pos / CAPACIDADE);

export function distribuir(projetos, preferencias = new Map()) {
  const vagas = new Map(), posicoes = new Map(), regioes = new Map();
  function colocar(p, pos) {
    if (!Number.isSafeInteger(pos) || pos < 0 || pos >= Number.MAX_SAFE_INTEGER - 12 || vagas.has(pos)) return false;
    vagas.set(pos, p);
    posicoes.set(p.id, pos);
    const r = regiaoDe(pos);
    if (!regioes.has(r)) regioes.set(r, []);
    regioes.get(r).push(p);
    return true;
  }
  // Reservar as escolhas explícitas primeiro evita deslocar prédios ao reabrir o app.
  const restantes = projetos.filter(p => !colocar(p, preferencias.get(p.id)));
  const pendentes = restantes.filter(p => !colocar(p, p.lote));
  let livre = 0;
  for (const p of pendentes) {
    while (vagas.has(livre)) livre++;
    colocar(p, livre);
  }
  const indices = [...regioes.keys()].sort((a,b) => a-b);
  const vaga = r => {
    for (let i = 0; i < CAPACIDADE; i++) {
      const n = r * CAPACIDADE + i;
      if (!vagas.has(n)) return n;
    }
  };
  const sugestao = atual => {
    if (vaga(atual) !== undefined) return atual;
    return indices.find(r => vaga(r) !== undefined) ?? ((indices.at(-1) ?? -1) + 1);
  };
  return { posicoes, regioes, indices, vaga, sugestao };
}

export const normalizarBusca = s => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
export function filtrarProjetos(lista, termo, filtro, favoritos, nomeCidade, compartilhado) {
  const busca = normalizarBusca(termo);
  return lista.filter(p => {
    if (filtro === 'favoritos' && !favoritos.has(p.id)) return false;
    if (filtro === 'ativos' && !p.trabalhandoQtd) return false;
    if (filtro === 'revisao' && !p.precisamDeVoce) return false;
    if (filtro === 'equipe' && !compartilhado(p.id)) return false;
    if (filtro === 'meus' && compartilhado(p.id)) return false;
    return !busca || normalizarBusca([p.nome,p.pasta,nomeCidade(p)].join(' ')).includes(busca);
  });
}
