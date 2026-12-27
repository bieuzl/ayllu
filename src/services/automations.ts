import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { AgenteRuntime, ProjetoRuntime } from './project-runtime.js';

export interface AutomacaoAgendada {
  id: string;
  titulo: string;
  projetoId: string;
  agenteId: string;
  cron: string;
  tarefa: string;
  ativa: boolean;
  criadaEm: number;
  ultimaExecucaoEm: number | null;
  ultimoStatus: 'ok' | 'erro' | 'executando' | null;
  ultimoResumo: string;
}

export const automacaoCriarSchema = z.object({
  titulo: z.string().trim().min(1).max(120),
  projetoId: z.string().trim().min(1).max(256),
  agenteId: z.string().trim().min(1).max(256),
  cron: z.string().trim().min(5).max(80),
  tarefa: z.string().trim().min(1).max(4000),
  ativa: z.boolean().optional()
});

function parsearCampoCron(campo: string, min: number, max: number): Set<number> | null {
  const valores = new Set<number>();
  const partes = campo.split(',');
  for (const parte of partes) {
    const p = parte.trim();
    if (!p) return null;
    const [base = '', passoStr] = p.split('/');
    const passo = passoStr !== undefined ? Number(passoStr) : 1;
    if (!base || !Number.isInteger(passo) || passo < 1) return null;

    if (base === '*') {
      for (let v = min; v <= max; v += passo) valores.add(v);
      continue;
    }
    if (base.includes('-')) {
      const [aStr, bStr] = base.split('-');
      const a = Number(aStr), b = Number(bStr);
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < min || b > max || a > b) return null;
      for (let v = a; v <= b; v += passo) valores.add(v);
      continue;
    }
    const num = Number(base);
    if (!Number.isInteger(num) || num < min || num > max) return null;
    if (passoStr !== undefined) {
      for (let v = num; v <= max; v += passo) valores.add(v);
    } else {
      valores.add(num);
    }
  }
  return valores.size ? valores : null;
}

export function validarExpressaoCron(expr: string): boolean {
  const [c0, c1, c2, c3, c4, ...extra] = String(expr || '').trim().split(/\s+/);
  if (extra.length || !c0 || !c1 || !c2 || !c3 || !c4) return false;
  return parsearCampoCron(c0, 0, 59) !== null
    && parsearCampoCron(c1, 0, 23) !== null
    && parsearCampoCron(c2, 1, 31) !== null
    && parsearCampoCron(c3, 1, 12) !== null
    && parsearCampoCron(c4, 0, 7) !== null;
}

export function correspondeCron(expr: string, data: Date): boolean {
  const [c0, c1, c2, c3, c4, ...extra] = String(expr || '').trim().split(/\s+/);
  if (extra.length || !c0 || !c1 || !c2 || !c3 || !c4) return false;
  const min = parsearCampoCron(c0, 0, 59);
  const hora = parsearCampoCron(c1, 0, 23);
  const diaMes = parsearCampoCron(c2, 1, 31);
  const mes = parsearCampoCron(c3, 1, 12);
  const diaSem = parsearCampoCron(c4, 0, 7);
  if (!min || !hora || !diaMes || !mes || !diaSem) return false;

  const dow = data.getDay(); // 0 = domingo .. 6 = sábado
  const dowOk = diaSem.has(dow) || (dow === 0 && diaSem.has(7));
  return min.has(data.getMinutes())
    && hora.has(data.getHours())
    && diaMes.has(data.getDate())
    && mes.has(data.getMonth() + 1)
    && dowOk;
}

interface DependenciasAutomacoes {
  dataDir: string;
  PROJETOS: ReadonlyMap<string, ProjetoRuntime>;
  executarAgente: (
    rt: ProjetoRuntime,
    agente: AgenteRuntime,
    tarefa: string,
    origem: string
  ) => Promise<{ texto: string; motor: string }>;
  aoAlterar?: (lista: AutomacaoAgendada[]) => void;
  agora?: () => Date;
}

export function criarServicoAutomacoes({
  dataDir,
  PROJETOS,
  executarAgente,
  aoAlterar,
  agora = () => new Date()
}: DependenciasAutomacoes) {
  const arquivo = path.join(dataDir, 'automacoes.json');
  const emExecucao = new Set<string>();
  const ultimoMinutoDisparado = new Map<string, string>();
  let lista: AutomacaoAgendada[] = carregar();

  function carregar(): AutomacaoAgendada[] {
    try {
      if (!fs.existsSync(arquivo)) return [];
      const raw = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
      if (!Array.isArray(raw)) return [];
      return raw.filter(item => item && typeof item.id === 'string' && validarExpressaoCron(item.cron)).map(item => ({
        id: String(item.id),
        titulo: String(item.titulo || 'Automação').slice(0, 120),
        projetoId: String(item.projetoId || ''),
        agenteId: String(item.agenteId || ''),
        cron: String(item.cron || '').trim(),
        tarefa: String(item.tarefa || '').slice(0, 4000),
        ativa: item.ativa !== false,
        criadaEm: Number(item.criadaEm) || Date.now(),
        ultimaExecucaoEm: typeof item.ultimaExecucaoEm === 'number' ? item.ultimaExecucaoEm : null,
        ultimoStatus: item.ultimoStatus === 'ok' || item.ultimoStatus === 'erro' ? item.ultimoStatus : null,
        ultimoResumo: String(item.ultimoResumo || '').slice(0, 400)
      }));
    } catch {
      return [];
    }
  }

  function salvar() {
    try {
      fs.mkdirSync(path.dirname(arquivo), { recursive: true });
      const tmp = `${arquivo}.${randomUUID()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(lista, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, arquivo);
    } catch {}
    aoAlterar?.(listar());
  }

  function listar(): AutomacaoAgendada[] {
    return lista.map(item => ({ ...item }));
  }

  function criar(dados: unknown): AutomacaoAgendada {
    const parsed = automacaoCriarSchema.parse(dados);
    if (!validarExpressaoCron(parsed.cron)) {
      throw new Error('Expressão cron inválida. Use 5 campos (ex.: "0 9 * * 1-5" ou "*/30 * * * *").');
    }
    const rt = PROJETOS.get(parsed.projetoId);
    if (!rt) throw new Error('Projeto não encontrado para a automação.');
    if (!rt.A?.[parsed.agenteId]) throw new Error('Agente não encontrado no projeto.');
    const nova: AutomacaoAgendada = {
      id: `auto_${randomUUID().slice(0, 8)}`,
      titulo: parsed.titulo,
      projetoId: parsed.projetoId,
      agenteId: parsed.agenteId,
      cron: parsed.cron,
      tarefa: parsed.tarefa,
      ativa: parsed.ativa !== false,
      criadaEm: Date.now(),
      ultimaExecucaoEm: null,
      ultimoStatus: null,
      ultimoResumo: ''
    };
    lista.unshift(nova);
    salvar();
    return { ...nova };
  }

  function alternar(id: string, ativa?: boolean): AutomacaoAgendada {
    const item = lista.find(a => a.id === id);
    if (!item) throw new Error('Automação não encontrada.');
    item.ativa = typeof ativa === 'boolean' ? ativa : !item.ativa;
    salvar();
    return { ...item };
  }

  function remover(id: string): boolean {
    const antes = lista.length;
    lista = lista.filter(a => a.id !== id);
    if (lista.length === antes) return false;
    ultimoMinutoDisparado.delete(id);
    salvar();
    return true;
  }

  async function executarAgora(id: string): Promise<AutomacaoAgendada> {
    const item = lista.find(a => a.id === id);
    if (!item) throw new Error('Automação não encontrada.');
    if (emExecucao.has(id)) return { ...item };
    const rt = PROJETOS.get(item.projetoId);
    const agente = rt?.A?.[item.agenteId];
    if (!rt || !agente) {
      item.ultimoStatus = 'erro';
      item.ultimoResumo = 'Projeto ou agente não encontrado.';
      item.ultimaExecucaoEm = Date.now();
      salvar();
      return { ...item };
    }

    emExecucao.add(id);
    item.ultimoStatus = 'executando';
    item.ultimaExecucaoEm = Date.now();
    aoAlterar?.(listar());
    try {
      const res = await executarAgente(rt, agente, item.tarefa, `Automação · ${item.titulo}`);
      item.ultimoStatus = 'ok';
      item.ultimoResumo = String(res.texto || 'Concluída com sucesso.').replace(/\s+/g, ' ').trim().slice(0, 280);
    } catch (err) {
      item.ultimoStatus = 'erro';
      item.ultimoResumo = (err instanceof Error ? err.message : String(err)).slice(0, 280);
    } finally {
      emExecucao.delete(id);
      item.ultimaExecucaoEm = Date.now();
      salvar();
    }
    return { ...item };
  }

  function verificarAgendamentos(data = agora()) {
    const chaveMinuto = `${data.getFullYear()}-${data.getMonth()}-${data.getDate()}-${data.getHours()}-${data.getMinutes()}`;
    const disparadas: string[] = [];
    for (const item of lista) {
      if (!item.ativa || emExecucao.has(item.id)) continue;
      if (ultimoMinutoDisparado.get(item.id) === chaveMinuto) continue;
      if (!correspondeCron(item.cron, data)) continue;
      ultimoMinutoDisparado.set(item.id, chaveMinuto);
      disparadas.push(item.id);
      void executarAgora(item.id);
    }
    return disparadas;
  }

  const timer = setInterval(() => verificarAgendamentos(), 25_000);
  timer.unref();

  return {
    listar,
    criar,
    alternar,
    remover,
    executarAgora,
    verificarAgendamentos,
    encerrar() {
      clearInterval(timer);
    }
  };
}
