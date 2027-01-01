import type { DatabaseSync } from 'node:sqlite';
import { realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { confirmarExclusoesGit, lerTextoContexto, listarCandidatos, nomeSensivel } from '../security/context-files.js';
import type { ProjetoRuntime } from './project-runtime.js';

const caminho=z.string().min(1).max(220).refine(v=>!nomeSensivel(v) && !v.includes('\\') &&
  !v.split('/').some(p=>p.startsWith('.') && p!=='.github'));
const versao=(texto:string)=>createHash('sha256').update(texto).digest('hex');
const nota=z.strictObject({
  nota:z.uuid(),id:z.uuid(),caminho,linha:z.int().min(1).max(65537),autor:z.string().min(1).max(100),
  texto:z.string().trim().min(1).max(500),resolvido:z.boolean(),em:z.int().nonnegative(),
  versao:z.string().regex(/^[a-f0-9]{64}$/)
});
const acao=z.discriminatedUnion('acao',[
  z.strictObject({acao:z.literal('listar')}),
  z.strictObject({acao:z.literal('prever'),caminhos:z.array(caminho).min(1).max(32)}),
  z.strictObject({acao:z.literal('guardar'),notas:z.array(nota).min(1).max(64)}),
  z.strictObject({acao:z.literal('pendencias')}),
  z.strictObject({acao:z.literal('resolver'),id:z.uuid(),nota:z.uuid()})
]);

export function criarInspecaoLocal(db:DatabaseSync) {
  db.exec('CREATE TABLE IF NOT EXISTS inspection_notes (projeto TEXT, copia TEXT, nota TEXT, dados TEXT, resolvido INTEGER, PRIMARY KEY (projeto,copia,nota))');
  db.exec('CREATE INDEX IF NOT EXISTS inspection_notes_estado ON inspection_notes(projeto,resolvido)');
  // A retenção só se aplica ao histórico resolvido. Uma pendência continua
  // visível mesmo que o projeto acumule mais de mil comentários posteriores.
  const limitarHistorico=db.prepare(`
    DELETE FROM inspection_notes WHERE rowid IN (
      SELECT rowid FROM inspection_notes WHERE projeto=? AND resolvido=1
      ORDER BY rowid DESC LIMIT -1 OFFSET 1000
    )
  `);
  function executar(rt:Pick<ProjetoRuntime,'WD'|'pastaFisica'|'id'>,dados:unknown) {
    const alvo=acao.parse(dados);
    const raiz=realpathSync(rt.WD);
    if (!rt.pastaFisica || raiz!==rt.pastaFisica) throw new Error('A pasta foi alterada.');
    const projeto=versao(JSON.stringify([rt.id,raiz]));
    if (alvo.acao==='guardar') {
      // A pasta original nunca recebe arquivos ou comandos da sala. Apenas
      // comentários e a assinatura da cópia aprovada persistem no banco local.
      const salvar=db.prepare('INSERT INTO inspection_notes VALUES(?,?,?,?,?) ON CONFLICT(projeto,copia,nota) DO UPDATE SET resolvido=max(resolvido,excluded.resolvido)');
      for (const n of alvo.notas) salvar.run(projeto,n.id,n.nota,JSON.stringify(n),Number(n.resolvido));
      limitarHistorico.run(projeto);
      return {};
    }
    if (alvo.acao==='resolver') {
      db.prepare('UPDATE inspection_notes SET resolvido=1 WHERE projeto=? AND copia=? AND nota=?').run(projeto,alvo.id,alvo.nota);
      limitarHistorico.run(projeto);
      return {};
    }
    const notas=()=>db.prepare('SELECT dados FROM inspection_notes WHERE projeto=? AND resolvido=0 ORDER BY rowid DESC').all(projeto)
      .map(r=>nota.parse(JSON.parse(String(r.dados))));
    if (alvo.acao==='pendencias') return {notas:notas()};
    const lista=listarCandidatos(raiz,4097);
    const permitidos=confirmarExclusoesGit(raiz,lista.slice(0,4096).filter(c=>caminho.safeParse(c).success));
    if (alvo.acao==='listar') return {caminhos:permitidos,parcial:lista.length>4096};
    const arquivos=alvo.caminhos.map(caminho=>{
      if (!permitidos.includes(caminho)) throw new Error('Caminho não autorizado.');
      const conteudo=lerTextoContexto(raiz,caminho,65536);
      if (conteudo===undefined) throw new Error('Arquivo privado ou indisponível.');
      return {caminho,conteudo,versao:versao(conteudo)};
    });
    if (Buffer.byteLength(JSON.stringify(arquivos))>160*1024) throw new Error('Seleção grande demais.');
    return {arquivos};
  }
  return {executar,limpar:()=>db.exec('DELETE FROM inspection_notes')};
}
