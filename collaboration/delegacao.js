import { z } from 'zod';
import { novaReserva } from './coordenacao.js';

// A oferta identifica um agente desta sessão. Não há comando, caminho absoluto,
// configuração de IA ou credencial de Git no contrato entre computadores.
const { id, agente, funcao, repositorio } = novaReserva.shape;
const usuario = z.string().regex(/^[a-z0-9_-]{2,40}$/);
const em = z.int().nonnegative();
const limite = 32;
const oferta = z.strictObject({ agente, funcao, repositorio, disponivel:z.boolean() });
const retirar = z.strictObject({ agente });
const resumo = z.string().min(3).max(240).refine(valor => {
  const texto = valor.normalize('NFKC');
  const privado = /(?:\w+:\/\/|www\.|[A-Z]:\\|\\\\|(?:~|\/Users|\/home|\/private|\/var|\/root)\/|(?:^|[ /])\.env\b)/i;
  const segredo = /-----BEGIN |\bBearer\s|\b(?:senha|password|token|secret|api[_ -]?key|private[_ -]?key)\s*[:=]|(?:gh[pousr]_|github_pat_|glpat-|xox[baprs]-|\b[sr]k[-_]|AKIA|ASIA)[\w-]{10,}|[\w-]{43,}/i;
  return texto.trim().length >= 3 && !/[\p{C}\p{Zl}\p{Zp}]/u.test(texto) &&
    !privado.test(texto) && !segredo.test(texto);
});
const nova = novaReserva.extend({ destino:usuario, resumo })
  .refine(d => Buffer.byteLength(JSON.stringify(d)) <= 2048);
const decidir = z.strictObject({
  id, estado:z.enum(['aceita','recusada','cancelada','executando','concluida','falhou'])
});
const publicadas = z.strictObject({
  agentes:z.array(oferta.extend({ autor:usuario, em })).max(limite),
  itens:z.array(z.strictObject({
    ...nova.shape, autor:usuario, em, estado:z.union([z.literal('pendente'),decidir.shape.estado])
  }).refine(i => i.autor !== i.destino)).max(2 * limite)
}).refine(({agentes,itens}) => {
  const ofertas = new Map(agentes.map(a => [a.autor+'/'+a.agente,a]));
  const ocupados = new Set();
  return ofertas.size === agentes.length && new Set(itens.map(i => i.id)).size === itens.length &&
    itens.every(i => {
      if (!['pendente','aceita','executando'].includes(i.estado)) return true;
      const chave = i.destino+'/'+i.agente;
      const a = ofertas.get(chave);
      if (!a || a.disponivel || ocupados.has(chave) || a.funcao !== i.funcao || a.repositorio !== i.repositorio) return false;
      ocupados.add(chave);
      return true;
    });
});

// A lista fechada restringe as chamadas diretas e define os esquemas do IPC.
export const rotasDelegacao = [
  { acao:'oferecer', metodo:'POST', rota:'/oferecer', entrada:oferta },
  { acao:'retirar', metodo:'POST', rota:'/retirar', entrada:retirar },
  { acao:'lerDelegacoes', metodo:'GET', rota:'/delegacoes', saida:publicadas },
  { acao:'delegar', metodo:'POST', rota:'/delegacoes', entrada:nova },
  { acao:'decidir', metodo:'POST', rota:'/decidir', entrada:decidir }
];

const hora = 3600000;
const dia = 24 * hora;
const ativa = "estado IN ('pendente','aceita','executando')";
const transicoes = {
  pendente:['aceita','recusada'],
  aceita:['executando','cancelada','falhou'],
  executando:['concluida','cancelada','falhou']
};

// O serviço usa a mesma transação do controle de membros. As ofertas, os
// resumos e a proteção contra reenvio ficam somente no banco TEMP da sessão.
export function criarDelegacoes({ db, exec, um, todos, validar, exigir }) {
  db.exec(`
    CREATE TEMP TABLE ofertas(
      sala TEXT NOT NULL, autor TEXT NOT NULL, agente TEXT NOT NULL,
      funcao TEXT NOT NULL, repositorio TEXT NOT NULL, disponivel INTEGER NOT NULL,
      em INTEGER NOT NULL, PRIMARY KEY(sala,autor,agente)
    );
    CREATE TEMP TABLE ids_delegacao(
      sala TEXT NOT NULL, id TEXT NOT NULL, autor TEXT NOT NULL, em INTEGER NOT NULL,
      PRIMARY KEY(sala,id)
    );
    CREATE INDEX temp.ids_delegacao_autor ON ids_delegacao(sala,autor,em);
    CREATE TEMP TABLE delegacoes(
      sala TEXT NOT NULL, id TEXT NOT NULL, autor TEXT NOT NULL, destino TEXT NOT NULL,
      agente TEXT NOT NULL, dados TEXT NOT NULL, estado TEXT NOT NULL, decisor TEXT,
      em INTEGER NOT NULL, expira INTEGER NOT NULL, PRIMARY KEY(sala,id)
    );
    CREATE UNIQUE INDEX temp.agente_ocupado ON delegacoes(sala,destino,agente) WHERE ${ativa};
  `);

  function limpar(em, sala) {
    const filtro = sala ? ' AND sala=?' : '';
    const params = sala ? [sala] : [];
    exec('DELETE FROM ofertas WHERE em<=?' + filtro, em - 90000, ...params);
    exec('DELETE FROM ids_delegacao WHERE em<=?' + filtro, em - 2 * dia, ...params);
    exec(`DELETE FROM delegacoes WHERE NOT (${ativa}) AND expira<=?` + filtro, em, ...params);
    // Uma oferta renovada depois de expirar nunca reativa a tarefa antiga.
    exec(`UPDATE delegacoes SET estado=CASE WHEN estado='pendente' THEN 'cancelada' ELSE 'falhou' END,
      decisor=NULL, em=?, expira=? WHERE ${ativa} AND (expira<=? OR NOT EXISTS (
        SELECT 1 FROM ofertas o WHERE o.sala=delegacoes.sala AND o.autor=delegacoes.destino
          AND o.agente=delegacoes.agente))` + filtro, em, em+hora, em, ...params);
  }

  function retirarAcesso(sala, autor) {
    exec('DELETE FROM ofertas WHERE sala=? AND autor=?', sala, autor);
    exec('DELETE FROM delegacoes WHERE sala=? AND (autor=? OR destino=?)', sala, autor, autor);
  }

  function listar(sala, autor) {
    // A disponibilidade pública considera trabalhos de outros participantes,
    // sem expor a eles quem solicitou, os caminhos ou o resumo.
    const agentes = todos(`SELECT autor,agente,funcao,repositorio,em,disponivel AND NOT EXISTS (
      SELECT 1 FROM delegacoes d WHERE d.sala=o.sala AND d.destino=o.autor
      AND d.agente=o.agente AND ${ativa}) AS livre FROM ofertas o WHERE sala=? ORDER BY autor,agente`,sala)
      .map(({livre,...a}) => ({...a,disponivel:!!livre}));
    const itens = todos(`SELECT dados,autor,estado,em FROM delegacoes
      WHERE sala=? AND (autor=? OR destino=?) ORDER BY em DESC,rowid DESC`, sala, autor, autor)
      .map(({dados,...i})=>({...JSON.parse(dados),...i}));
    return { agentes,itens };
  }

  function oferecer(sala, autor, a, em) {
    const anterior = um('SELECT funcao,repositorio FROM ofertas WHERE sala=? AND autor=? AND agente=?',sala,autor,a.agente);
    exigir(!anterior || (anterior.funcao===a.funcao && anterior.repositorio===a.repositorio),409,'Oferta alterada.');
    exigir(anterior || um('SELECT count(*) AS n FROM ofertas WHERE sala=?',sala).n < limite,429,'Limite de ofertas atingido.');
    exec(`INSERT INTO ofertas VALUES(?,?,?,?,?,?,?) ON CONFLICT(sala,autor,agente)
      DO UPDATE SET em=excluded.em, disponivel=excluded.disponivel`,
      sala, autor, a.agente, a.funcao, a.repositorio, Number(a.disponivel), em);
  }

  function exigirDisponivel(sala, d) {
    exigir(um(`SELECT 1 FROM ofertas WHERE sala=? AND autor=? AND agente=? AND funcao=?
      AND repositorio=? AND disponivel=1`,sala,d.destino,d.agente,d.funcao,d.repositorio),409,'Oferta indisponível.');
  }

  function delegar(sala, autor, d, em) {
    exigir(autor!==d.destino,400,'Escolha outro participante.');
    const texto = JSON.stringify(d);
    const anterior = um('SELECT dados,autor FROM delegacoes WHERE sala=? AND id=?',sala,d.id);
    if (anterior) {
      exigir(anterior.autor===autor && anterior.dados===texto,409,'Pedido alterado.');
      return;
    }
    exigir(!um('SELECT 1 FROM ids_delegacao WHERE sala=? AND id=?',sala,d.id),409,'Pedido expirado.');
    exigirDisponivel(sala,d);
    exigir(!um(`SELECT 1 FROM delegacoes WHERE sala=? AND destino=? AND agente=? AND ${ativa}`,
      sala,d.destino,d.agente),409,'Agente ocupado.');
    exigir(um('SELECT count(*) AS n FROM ids_delegacao WHERE sala=? AND autor=?',sala,autor).n < 4096,
      429,'Limite de solicitações atingido.');
    // No máximo 32 agentes ocupados e 32 resultados recentes na sala.
    exec(`DELETE FROM delegacoes WHERE rowid IN (SELECT rowid FROM delegacoes
      WHERE sala=? AND NOT (${ativa}) ORDER BY em DESC,rowid DESC LIMIT -1 OFFSET ?)`,sala,limite);
    exec('INSERT INTO ids_delegacao VALUES(?,?,?,?)',sala,d.id,autor,em);
    exec("INSERT INTO delegacoes VALUES(?,?,?,?,?,?,'pendente',NULL,?,?)",
      sala,d.id,autor,d.destino,d.agente,texto,em,em+600000);
  }

  function decidirPedido(sala, autor, {id,estado}, em) {
    const d = um('SELECT autor,destino,dados,estado,decisor,expira FROM delegacoes WHERE sala=? AND id=?',sala,id);
    exigir(d && (d.destino===autor || d.autor===autor));
    if (d.estado===estado && d.decisor===autor) return;
    if (autor===d.autor) {
      exigir(estado==='cancelada');
      exigir(d.estado==='pendente',409,'Pedido já respondido.');
    } else {
      exigir(transicoes[d.estado]?.includes(estado),409,'Etapa indisponível.');
      if (estado==='aceita') exigirDisponivel(sala,JSON.parse(d.dados));
    }
    const expira = estado==='aceita' ? em+dia : estado==='executando' ? d.expira : em+hora;
    exec('UPDATE delegacoes SET estado=?,decisor=?,em=?,expira=? WHERE sala=? AND id=?',
      estado,autor,em,expira,sala,id);
  }

  function processar(sala, autor, papel, metodo, recurso, dados, em, token) {
    exigir(papel!=='observador');
    const rota = rotasDelegacao.find(r=>r.rota===recurso && r.metodo===metodo);
    exigir(rota,404,'Rota desconhecida.');
    limpar(em,sala);
    if (rota.acao==='lerDelegacoes') {
      exigir(dados===undefined,400,'Dados inválidos.');
      return listar(sala,autor);
    }
    const entrada=validar(rota.entrada,dados);
    exigir(!JSON.stringify(entrada).includes(token),400,'Dados inválidos.');
    switch (rota.acao) {
      case 'oferecer': oferecer(sala,autor,entrada,em); break;
      case 'retirar':
        exec('DELETE FROM ofertas WHERE sala=? AND autor=? AND agente=?',sala,autor,entrada.agente);
        limpar(em,sala);
        break;
      case 'delegar': delegar(sala,autor,entrada,em); break;
      case 'decidir': decidirPedido(sala,autor,entrada,em); break;
    }
    return {ok:true};
  }
  return { processar, limpar, retirarAcesso };
}
