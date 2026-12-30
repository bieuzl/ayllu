import { z } from 'zod';
import { publicacaoCodigo } from './codigo.js';

const id=z.uuid();
const caminho=publicacaoCodigo.shape.arquivos.element.refine(c=>!c.split('/').some(p=>p.startsWith('.') && p!=='.github'));
const corpo=z.string().max(65536).refine(s=>!(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]|-----BEGIN [^\n]*PRIVATE KEY-----|\b(?:gh[pousr]_|github_pat_|glpat-|xox[baprs]-|sk[-_]|AKIA|ASIA)[\w-]{12,}|(?:api[_-]?key|token|password|senha|secret|private[_-]?key)["']?\s*[:=]\s*["']?[^\s,;}]{4,}/i.test(s)));
const arquivo=z.strictObject({caminho,conteudo:corpo});
export const limiteInspecao=160*1024;
const principal=z.strictObject({id,observadores:z.boolean()});
const publicar=principal.extend({arquivos:z.array(arquivo).min(1).max(32)})
  .refine(p=>Buffer.byteLength(JSON.stringify(p))<=limiteInspecao &&
    new Set(p.arquivos.map(a=>a.caminho)).size===p.arquivos.length);
const ref=z.strictObject({id});
const alvo=ref.extend({caminho});
const nota=alvo.extend({nota:id,linha:z.int().min(1).max(65537),
  texto:z.string().trim().min(1).max(500).refine(s=>corpo.safeParse(s).success && Buffer.byteLength(JSON.stringify(s))<=1000)});
const comentario=nota.extend({autor:z.string().regex(/^[a-z0-9_-]{2,40}$/),em:z.int().nonnegative(),resolvido:z.boolean()});
export const notasFinais=ref.extend({notas:z.array(comentario).max(64)});
const lista=principal.extend({caminhos:z.array(caminho).min(1).max(32),notas:notasFinais.shape.notas});
const resolver=ref.extend({nota:id});
export const rotasInspecao=[
  {acao:'publicarInspecao',metodo:'POST',rota:'/inspecao',entrada:publicar},
  {acao:'lerInspecao',metodo:'GET',rota:'/inspecao',saida:z.strictObject({atual:lista.nullable()})},
  {acao:'renovarInspecao',metodo:'POST',rota:'/renovar-inspecao',entrada:ref},
  {acao:'retirarInspecao',metodo:'POST',rota:'/retirar-inspecao',entrada:ref},
  {acao:'verArquivo',metodo:'POST',rota:'/ver-arquivo',entrada:alvo,saida:arquivo},
  {acao:'anotarLinha',metodo:'POST',rota:'/anotar',entrada:nota},
  {acao:'resolverLinha',metodo:'POST',rota:'/resolver-nota',entrada:resolver}
];

// O convidado consulta uma cópia congelada, nunca o sistema de arquivos do anfitrião.
export function criarInspecao({db,exec,um,todos,validar,exigir}) {
  db.exec('CREATE TEMP TABLE inspecoes(sala TEXT PRIMARY KEY,id TEXT,autor TEXT,dados TEXT,em INTEGER);'+
    'CREATE TEMP TABLE notas_inspecao(sala TEXT REFERENCES inspecoes(sala) ON DELETE CASCADE,nota TEXT,autor TEXT,dados TEXT,em INTEGER,resolvido INTEGER DEFAULT 0,PRIMARY KEY(sala,nota));'+
    'CREATE TEMP TABLE ids_inspecao(sala TEXT,id TEXT,em INTEGER,PRIMARY KEY(sala,id));');
  function limpar(agora) {
    exec('DELETE FROM inspecoes WHERE em<=?',agora-90000);
    exec('DELETE FROM ids_inspecao WHERE em<=?',agora-86400000);
  }
  function retirar(sala,autor) {
    exec('DELETE FROM inspecoes WHERE sala=? AND autor=?',sala,autor);
  }
  function processar(sala,autor,papel,metodo,recurso,dados,em,token) {
    const rota=rotasInspecao.find(r=>r.metodo===metodo && r.rota===recurso);
    exigir(rota,404,'Rota desconhecida.');
    const dono=papel==='responsavel';
    if (['publicarInspecao','retirarInspecao','renovarInspecao','resolverLinha'].includes(rota.acao)) exigir(dono);
    const valor=rota.entrada ? validar(rota.entrada,dados) : undefined;
    if (valor) exigir(!JSON.stringify(valor).includes(token),400,'Dados inválidos.');
    limpar(em);
    const registro=um('SELECT * FROM inspecoes WHERE sala=?',sala);
    const copia=registro && JSON.parse(registro.dados);
    if (rota.acao==='lerInspecao') {
      exigir(dados===undefined,400,'Dados inválidos.');
      if (!copia) return {atual:null};
      const notas=todos('SELECT * FROM notas_inspecao WHERE sala=? ORDER BY em,rowid',sala)
        .map(n=>({...JSON.parse(n.dados),autor:n.autor,em:n.em,resolvido:!!n.resolvido}));
      return {atual:{id:copia.id,observadores:copia.observadores,caminhos:copia.arquivos.map(a=>a.caminho),notas}};
    }
    if (rota.acao==='publicarInspecao') {
      exigir(!registro && !um('SELECT id FROM ids_inspecao WHERE sala=? AND id=?',sala,valor.id),409,'Inspeção já iniciada ou encerrada.');
      exigir(um('SELECT count(*) AS n FROM ids_inspecao WHERE sala=?',sala).n<1024,429,'Limite de inspeções.');
      exec('INSERT INTO ids_inspecao VALUES(?,?,?)',sala,valor.id,em);
      exec('INSERT INTO inspecoes VALUES(?,?,?,?,?)',sala,valor.id,autor,JSON.stringify(valor),em);
      return {ok:true};
    }
    exigir(copia && copia.id===valor.id,409,'Inspeção encerrada.');
    if (rota.acao==='retirarInspecao') retirar(sala,autor);
    else if (rota.acao==='renovarInspecao') exec('UPDATE inspecoes SET em=? WHERE sala=?',em,sala);
    else if (rota.acao==='resolverLinha') {
      exigir(exec('UPDATE notas_inspecao SET resolvido=1 WHERE sala=? AND nota=?',sala,valor.nota).changes,409,'Comentário ausente.');
    } else {
      const item=copia.arquivos.find(a=>a.caminho===valor.caminho);
      exigir(item);
      if (rota.acao==='verArquivo') return item;
      exigir(rota.acao==='anotarLinha' && (papel!=='observador' || copia.observadores));
      exigir(valor.linha<=item.conteudo.split(/\r\n?|\n/).length,400,'Linha inexistente.');
      exigir(!um('SELECT nota FROM notas_inspecao WHERE sala=? AND nota=?',sala,valor.nota),409,'Comentário repetido.');
      exigir(um('SELECT count(*) AS n FROM notas_inspecao WHERE sala=?',sala).n<64,429,'Limite de comentários.');
      exec('INSERT INTO notas_inspecao(sala,nota,autor,dados,em) VALUES(?,?,?,?,?)',sala,valor.nota,autor,JSON.stringify(valor),em);
    }
    return {ok:true};
  }
  return {processar,limpar,retirar};
}
