import { randomUUID } from 'node:crypto';
import { realpathSync, statSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { ehValorEncriptado, type CofreSegredos } from '../security/secretVault.js';
import type { ProjetoRuntime } from './project-runtime.js';

const pedido = z.strictObject({
  id: z.uuid(), criadoEm: z.int().nonnegative(), texto: z.string().min(1).max(4000),
  modo: z.enum(['auto', 'chat', 'tarefa']), revisarPrompt: z.boolean(),
  agenteAlvo: z.string().max(256), salaAlvo: z.string().max(256)
});
const fila = z.strictObject({
  projeto: z.string(), pasta: z.string().min(1), revisao: z.uuid(),
  versao: z.int().nonnegative(), pedidos: z.array(pedido).min(1)
});

type Projeto = Pick<ProjetoRuntime, 'id' | 'WD' | 'pastaFisica' | 'fila' | 'filaVersao' | 'gravarFila' | 'bloqueioFila'>;

function identificarPasta(rt: Projeto) {
  try {
    const pasta = realpathSync(rt.WD);
    const stat = statSync(pasta, { bigint: true });
    if (pasta === rt.pastaFisica && stat.isDirectory()) {
      return JSON.stringify([pasta, String(stat.dev), String(stat.ino), String(stat.birthtimeNs)]);
    }
  } catch { /* Pasta removida, inacessível ou atalho quebrado. */ }
  return '';
}

// Snapshot local cifrado, independente de backups da configuração e da fila de sincronização.
// Cada alteração exige a revisão que o processo leu. Só quem confirmou a retirada pode executar.
export function criarPersistenciaFilas(db: DatabaseSync, vault: CofreSegredos) {
  db.exec(`CREATE TABLE IF NOT EXISTS project_pending_queue (
    projeto TEXT PRIMARY KEY, revisao TEXT NOT NULL, dados TEXT NOT NULL
  ) STRICT`);
  const ler = db.prepare('SELECT revisao,dados FROM project_pending_queue WHERE projeto=?');
  const criar = db.prepare('INSERT OR IGNORE INTO project_pending_queue VALUES (?,?,?)');
  const salvar = db.prepare('UPDATE project_pending_queue SET revisao=?,dados=? WHERE projeto=? AND revisao=?');
  const apagar = db.prepare('DELETE FROM project_pending_queue WHERE projeto=? AND revisao=?');

  return function vincularFila(rt: Projeto) {
    const projeto = rt.id;
    const row = ler.get(projeto);
    let revisao = row ? String(row.revisao) : '';
    let pasta = '';
    rt.bloqueioFila = '';
    if (row) {
      try {
        if (!ehValorEncriptado(row.dados)) throw new Error();
        const dados = fila.parse(JSON.parse(vault.decrypt(row.dados)));
        if (dados.projeto !== projeto || dados.revisao !== revisao ||
            new Set(dados.pedidos.map(p => p.id)).size !== dados.pedidos.length) throw new Error();
        pasta = dados.pasta;
        if (pasta !== identificarPasta(rt)) throw new Error();
        rt.fila = dados.pedidos;
        rt.filaVersao = dados.versao;
      } catch {
        rt.bloqueioFila = 'Fila bloqueada. Confira o cofre e a pasta original ou use Parar para descartar os pedidos pendentes.';
      }
    }

    rt.gravarFila = (pedidos, versao, descartar) => {
      if (!descartar) {
        if (rt.bloqueioFila) throw new Error(rt.bloqueioFila);
        const atual = identificarPasta(rt);
        if (!atual || (pasta && pasta !== atual)) throw new Error('A pasta do projeto mudou ou está indisponível.');
        pasta = atual;
      }
      const nova = pedidos.length ? randomUUID() : '';
      if (nova && !pedido.safeParse(pedidos.at(-1)).success) throw new Error('Pedido inválido.');
      let alteradas;
      try {
        if (nova) {
          const dados = vault.encrypt(JSON.stringify({ projeto, pasta, revisao: nova, versao, pedidos }));
          alteradas = revisao ? salvar.run(nova, dados, projeto, revisao).changes : criar.run(projeto, nova, dados).changes;
        } else {
          alteradas = revisao ? apagar.run(projeto, revisao).changes : 1;
        }
      } catch {
        throw new Error('Falha ao salvar a fila local. Verifique o armazenamento antes de continuar.');
      }
      if (!alteradas) throw new Error('A fila mudou em outra instância do Ayllu. Reinicie o aplicativo.');
      revisao = nova;
      if (!nova) pasta = '';
      rt.bloqueioFila = '';
    };
  };
}
