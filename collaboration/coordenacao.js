import { z } from 'zod';
import { publicacaoCodigo } from './codigo.js';
import { chaveCaminho, sobrepoeChaves } from '../public/shared-paths.js';

// O par repositório/caminho identifica o recurso em todas as branches.
// Evite conceder duas vezes o mesmo nome em volumes insensíveis à caixa.
const { id, repositorio, arquivos, funcao } = publicacaoCodigo.shape;
export const limiteReservas = 32;
export const novaReserva = z.strictObject({
  id, agente:id, funcao:funcao.unwrap(), repositorio,
  arquivos:arquivos.min(1).max(12).refine(lista =>
    Buffer.byteLength(JSON.stringify(lista)) <= 1000 &&
    new Set(lista.map(chaveCaminho)).size === lista.length)
});
export const liberarReserva = z.strictObject({ id });

// O SQLite fornece a ordem de chegada, estável mesmo quando o relógio empata
// ou o cliente renova sua reserva. Grupos na fila também guardam a posição
// de cada arquivo para evitar que solicitações curtas ultrapassem as demais.
export function ordenarReservas(grupos) {
  const anteriores = new Map();
  return grupos.map(grupo => {
    const fila = anteriores.get(grupo.repositorio) ?? [];
    const chaves = grupo.arquivos.map(chaveCaminho);
    const bloqueios = new Set();
    for (const chave of chaves) {
      for (const anterior of fila) {
        if (anterior.chaves.some(a => sobrepoeChaves(a, chave))) bloqueios.add(anterior.id);
      }
    }
    // Insere o grupo inteiro depois de comparar. Uma mesma tarefa pode
    // substituir um arquivo por uma pasta sem acabar esperando por ela mesma.
    fila.push({ id:grupo.id, chaves });
    anteriores.set(grupo.repositorio, fila);
    return { ...grupo, estado:bloqueios.size ? 'fila' : 'ativa', bloqueios:[...bloqueios] };
  });
}

const reserva = novaReserva.extend({
  autor:z.string().regex(/^[a-z0-9_-]{2,40}$/), em:z.int().nonnegative(),
  estado:z.enum(['ativa','fila']), bloqueios:z.array(id).max(limiteReservas - 1)
});
export const reservasDaSala = z.strictObject({ itens:z.array(reserva).max(limiteReservas) })
  .refine(({itens}) => {
    // A interface só recebe uma fila coerente, inclusive em um servidor externo.
    const ids = new Set(itens.map(i => i.id));
    const agentes = new Set(itens.map(i => i.autor+'/'+i.agente+'/'+i.repositorio));
    return ids.size === itens.length && agentes.size === itens.length &&
      ordenarReservas(itens).every(({estado,bloqueios}, i) =>
        estado === itens[i].estado && bloqueios.length === itens[i].bloqueios.length &&
        bloqueios.every((valor,j) => valor === itens[i].bloqueios[j]));
  });
