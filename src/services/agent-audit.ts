import type { DatabaseSync } from 'node:sqlite';
import { stripVTControlCharacters } from 'node:util';
import { z } from 'zod';
import { conteudoSensivel, nomeSensivel } from '../security/context-files.js';

const MAX_EXECUCOES = 100;
const MAX_EVENTOS = 100;
const MAX_ARQUIVOS = 100;
const MAX_BYTES_CAMINHOS = 16 * 1024;
const controles = /[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/u;

function rotulo(texto: string) {
  const limpo = stripVTControlCharacters(texto).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').trim();
  if (!limpo || conteudoSensivel(limpo) || /(?:^|\s)(?:[a-z]+:|~)?[\\/]/i.test(limpo)) return '[oculto]';
  return limpo.slice(0, 128);
}

const id = z.string().min(1).max(256).refine(v => !/[\\/]/.test(v) && !controles.test(v) && !conteudoSensivel(v));
const nome = z.string().transform(rotulo);
const motivo = z.enum(['delegacao', 'consulta', 'limite', 'revisao', 'retorno', 'refinamento', 'transferencia']);
const inicioSchema = z.object({
  execucaoId: id, projetoId: id, agenteId: id, agente: nome, motor: nome,
  origem: nome.optional(), motivo: motivo.optional().catch(undefined),
  inicio: z.int().nonnegative(), tipo: z.enum(['tarefa', 'conversa', 'parecer'])
});
const eventoSchema = z.object({
  servidor: nome, ferramenta: nome,
  acao: z.enum(['solicitada', 'aprovada', 'negada', 'expirada', 'revogada', 'executada', 'falhou', 'cancelada', 'automatica'])
});
const arquivoSchema = z.object({
  caminho: z.string().min(1).max(1024).refine(p => !p.includes('\\') && !controles.test(p) && !nomeSensivel(p) && !conteudoSensivel(p)),
  estado: z.enum(['novo', 'alterado', 'removido'])
});
const encerramento = z.enum(['ok', 'erro', 'cancelado']);
const cobertura = z.enum(['completa', 'parcial', 'indisponivel']);
const linhaSchema = inicioSchema.extend({
  fim: z.int().nullable(), estado: z.enum([...encerramento.options, 'executando', 'interrompido']),
  tokens: z.int().nonnegative().nullable(), estimado: z.number().transform(Boolean),
  simultanea: z.number().transform(Boolean), eventosOmitidos: z.int().nonnegative(),
  cobertura: z.enum([...cobertura.options, 'pendente']),
  eventos: z.array(eventoSchema.extend({ instante: z.int() })).max(MAX_EVENTOS),
  arquivos: z.array(arquivoSchema).max(MAX_ARQUIVOS)
});

export type MotivoPassagem = z.infer<typeof motivo>;
export type EventoAuditoriaMcp = z.input<typeof eventoSchema>;
type Execucao = z.output<typeof linhaSchema>;
type Arquivos = { arquivos: z.input<typeof arquivoSchema>[]; cobertura: z.infer<typeof cobertura> };

// Histórico exclusivo do dispositivo. Não entra na fila de sincronização ou no backup de configuração.
export function criarAuditoriaAgentes(db: DatabaseSync, alterou: (projetoId: string) => void) {
  let avisou = false;
  function proteger<T>(acao: () => T, padrao: T): T {
    try { return acao(); }
    catch {
      if (!avisou) console.warn('[Ayllu] Falha na auditoria local dos agentes. O histórico pode estar incompleto.');
      avisou = true;
      return padrao;
    }
  }

  proteger(() => db.exec(`
    CREATE TABLE IF NOT EXISTS agent_audit (
      execucaoId TEXT PRIMARY KEY, projetoId TEXT NOT NULL, agenteId TEXT NOT NULL,
      agente TEXT NOT NULL, motor TEXT NOT NULL, tipo TEXT NOT NULL,
      origem TEXT, motivo TEXT,
      inicio INTEGER NOT NULL, fim INTEGER, estado TEXT NOT NULL DEFAULT 'executando',
      tokens INTEGER, estimado INTEGER NOT NULL DEFAULT 0, simultanea INTEGER NOT NULL DEFAULT 0,
      eventos TEXT NOT NULL DEFAULT '[]', eventosOmitidos INTEGER NOT NULL DEFAULT 0,
      arquivos TEXT NOT NULL DEFAULT '[]', cobertura TEXT NOT NULL DEFAULT 'pendente'
    ) STRICT;
    CREATE INDEX IF NOT EXISTS agent_audit_project ON agent_audit(projetoId, inicio DESC);
    CREATE TRIGGER IF NOT EXISTS agent_audit_retention AFTER UPDATE OF estado ON agent_audit
      WHEN NEW.estado <> 'executando' BEGIN
        DELETE FROM agent_audit WHERE rowid IN (
          SELECT rowid FROM agent_audit WHERE projetoId = NEW.projetoId AND estado <> 'executando'
          ORDER BY inicio DESC, rowid DESC LIMIT -1 OFFSET ${MAX_EXECUCOES}
        );
      END;
    UPDATE agent_audit SET estado = 'interrompido' WHERE estado = 'executando';
    UPDATE agent_audit SET cobertura = 'indisponivel' WHERE cobertura = 'pendente';
  `), undefined);
  // Esta tabela local é independente da versão do banco sincronizado.
  proteger(() => {
    const colunas = db.prepare('PRAGMA table_info(agent_audit)').all();
    if (!colunas.some(c => c.name === 'origem')) db.exec('ALTER TABLE agent_audit ADD COLUMN origem TEXT');
    if (!colunas.some(c => c.name === 'motivo')) db.exec('ALTER TABLE agent_audit ADD COLUMN motivo TEXT');
  }, undefined);

  function gravar(acao: () => string | undefined) {
    proteger(() => {
      const projetoId = acao();
      if (projetoId) alterou(projetoId);
    }, undefined);
  }

  // A chave de correlação é gerada pelo orquestrador. Nunca grave o objeto de execução inteiro.
  function iniciar(inicio: z.input<typeof inicioSchema>) {
    gravar(() => {
      const m = inicioSchema.parse(inicio);
      const inserida = db.prepare(`
        INSERT INTO agent_audit(execucaoId, projetoId, agenteId, agente, motor, tipo, inicio, origem, motivo)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(execucaoId) DO NOTHING
      `).run(m.execucaoId, m.projetoId, m.agenteId, m.agente, m.motor, m.tipo, m.inicio, m.origem ?? null, m.motivo ?? null);
      if (!inserida.changes) return;
      db.prepare(`
        UPDATE agent_audit SET simultanea = 1 WHERE projetoId = ? AND estado = 'executando'
          AND EXISTS (SELECT 1 FROM agent_audit WHERE projetoId = ? AND estado = 'executando' AND execucaoId <> ?)
      `).run(m.projetoId, m.projetoId, m.execucaoId);
      return m.projetoId;
    });
  }

  function atualizar(execucaoId: string, campos: string, valores: (string | number)[], condicao = "estado = 'executando'") {
    const linha = db.prepare(`
      UPDATE agent_audit SET ${campos} WHERE execucaoId = ? AND ${condicao} RETURNING projetoId
    `).get(...valores, execucaoId);
    return linha?.projetoId as string | undefined;
  }

  function evento(execucaoId: string, evento: EventoAuditoriaMcp) {
    gravar(() => {
      const registro = { ...eventoSchema.parse(evento), instante: Date.now() };
      return atualizar(execucaoId, `
        eventosOmitidos = eventosOmitidos + (json_array_length(eventos) >= ${MAX_EVENTOS}),
        eventos = json_insert(CASE WHEN json_array_length(eventos) >= ${MAX_EVENTOS}
          THEN json_remove(eventos, '$[0]') ELSE eventos END, '$[#]', json(?))
      `, [JSON.stringify(registro)], registro.acao === 'cancelada' ? "estado <> 'interrompido'" : undefined);
    });
  }

  function consumo(execucaoId: string, tokens: number, estimado = false) {
    if (!Number.isSafeInteger(tokens) || tokens < 0) return;
    gravar(() => atualizar(execucaoId, 'tokens = COALESCE(tokens, 0) + ?, estimado = estimado OR ?', [tokens, Number(estimado)]));
  }

  function finalizar(execucaoId: string, estado: z.infer<typeof encerramento>) {
    gravar(() => atualizar(execucaoId, 'estado = ?, fim = MAX(inicio, ?)', [encerramento.parse(estado), Date.now()]));
  }

  function arquivos(execucaoId: string, dados: Arquivos) {
    gravar(() => {
      let alcance = cobertura.parse(dados.cobertura);
      const seguros: Arquivos['arquivos'] = [];
      let bytes = 0;
      if (alcance !== 'indisponivel') {
        if (dados.arquivos.length > MAX_ARQUIVOS) alcance = 'parcial';
        for (const item of dados.arquivos.slice(0, MAX_ARQUIVOS)) {
          const validado = arquivoSchema.safeParse(item);
          if (!validado.success) { alcance = 'parcial'; continue; }
          bytes += Buffer.byteLength(validado.data.caminho);
          if (bytes > MAX_BYTES_CAMINHOS) { alcance = 'parcial'; break; }
          seguros.push(validado.data);
        }
      }
      return atualizar(execucaoId, 'arquivos = ?, cobertura = ?', [JSON.stringify(seguros), alcance], "cobertura = 'pendente'");
    });
  }

  function listar(projetoId: string): Execucao[] {
    const dados = proteger(() => {
      const linhas = db.prepare(`
        SELECT * FROM agent_audit WHERE projetoId = ? ORDER BY inicio DESC, rowid DESC LIMIT ?
      `).all(projetoId, MAX_EXECUCOES);
      const execucoes: Execucao[] = [];
      for (const linha of linhas) {
        if (linha.origem == null) delete linha.origem;
        if (linha.motivo == null) delete linha.motivo;
        const registro = proteger(() => linhaSchema.parse({
          ...linha, eventos: JSON.parse(String(linha.eventos)), arquivos: JSON.parse(String(linha.arquivos))
        }), undefined);
        if (registro) execucoes.push(registro);
      }
      return execucoes;
    }, undefined);
    if (!dados) throw new Error('Auditoria local indisponível.');
    return dados;
  }

  function limpar(projetoId?: string) {
    proteger(() => {
      if (projetoId !== undefined) {
        if (db.prepare('DELETE FROM agent_audit WHERE projetoId = ?').run(projetoId).changes) alterou(projetoId);
      } else {
        const projetos = db.prepare('SELECT DISTINCT projetoId FROM agent_audit').all();
        db.exec('DELETE FROM agent_audit');
        for (const p of projetos) alterou(String(p.projetoId));
      }
    }, undefined);
  }

  return { iniciar, evento, consumo, finalizar, arquivos, listar, limpar };
}
