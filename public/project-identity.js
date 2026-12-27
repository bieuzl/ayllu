export const estilos = [
  { nome: 'Oficina', cor: '#bf6143', clara: '#ffc783', escura: '#703938' },
  { nome: 'Jardim', cor: '#348e83', clara: '#8de4ca', escura: '#174d50' },
  { nome: 'Observatório', cor: '#426eaa', clara: '#a8dafa', escura: '#233858' }
];

// A preferência é visual e local, independente da configuração dos agentes.
const preferencias = new Map();
export function estiloProjeto(projeto) {
  if (!projeto) return 0;
  const chave = 'ayllu:predio:' + projeto.id;
  if (!preferencias.has(chave)) {
    const salvo = globalThis.window?.localStorage.getItem(chave);
    preferencias.set(chave, /^[012]$/.test(salvo) ? Number(salvo) : (projeto.lote || 0) % estilos.length);
  }
  return preferencias.get(chave);
}

export function escolherEstilo(projeto, tipo, storage = window.localStorage) {
  if (!projeto || !Number.isInteger(tipo) || !estilos[tipo]) return;
  const chave = 'ayllu:predio:' + projeto.id;
  storage.setItem(chave, String(tipo));
  preferencias.set(chave, tipo);
}
