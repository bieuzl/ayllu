import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { sanitizarTexto } from '../logging/logger.js';
import { ehValorEncriptado, type CofreSegredos } from '../security/secretVault.js';
import type { AgenteRuntime, ContaRuntime, ProjetoRuntime } from './project-runtime.js';

export interface AutomacaoAgendada {
  id: string;
  titulo: string;
  projetoId: string;
  agenteId: string;
  cron: string;
  tarefa: string;
  ativa: boolean;
  criadaEm: number;
  ativadaEm?: number;
  destino?: string;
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

const automacoesEmDisco = z.array(automacaoCriarSchema.extend({
  id: z.string().min(1),
  cron: automacaoCriarSchema.shape.cron.refine(validarExpressaoCron),
  ativa: z.boolean(),
  criadaEm: z.int().nonnegative(),
  ativadaEm: z.int().nonnegative().optional(),
  destino: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  ultimaExecucaoEm: z.int().nonnegative().nullable(),
  ultimoStatus: z.enum(['ok', 'erro', 'executando']).nullable(),
  ultimoResumo: z.string()
}));

function parsearCampoCron(campo: string, min: number, max: number): Set<number> | null {
  const valores = new Set<number>();
  const partes = campo.split(',');
  for (const parte of partes) {
    const p = parte.trim();
    if (!/^(?:\*|\d+(?:-\d+)?)(?:\/\d+)?$/.test(p)) return null;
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

function compilarCron(expr: string) {
  const [c0, c1, c2, c3, c4, ...extra] = String(expr || '').trim().split(/\s+/);
  if (extra.length || !c0 || !c1 || !c2 || !c3 || !c4) return null;
  const min = parsearCampoCron(c0, 0, 59);
  const hora = parsearCampoCron(c1, 0, 23);
  const diaMes = parsearCampoCron(c2, 1, 31);
  const mes = parsearCampoCron(c3, 1, 12);
  const diaSem = parsearCampoCron(c4, 0, 7);
  if (!min || !hora || !diaMes || !mes || !diaSem) return null;

  return (data: Date) => min.has(data.getMinutes())
    && hora.has(data.getHours())
    && diaMes.has(data.getDate())
    && mes.has(data.getMonth() + 1)
    && (diaSem.has(data.getDay()) || (data.getDay() === 0 && diaSem.has(7)));
}

export function validarExpressaoCron(expr: string): boolean {
  return compilarCron(expr) !== null;
}

export function correspondeCron(expr: string, data: Date): boolean {
  return compilarCron(expr)?.(data) ?? false;
}

const minuto = 60_000;
const tolerancia = 10 * minuto;
const limiteSimultaneas = 3;

// Na volta do repouso, consolida vários horários vencidos em uma única execução.
// Um horário iniciado antes da criação, reativação ou última execução não é elegível.
function pendente(item: AutomacaoAgendada, agora: number) {
  const desde = Math.max(item.criadaEm, item.ativadaEm ?? 0, (item.ultimaExecucaoEm ?? -1) + 1, agora - tolerancia);
  const corresponde = compilarCron(item.cron);
  if (!corresponde) return false;
  for (let t = agora - agora % minuto; t >= desde; t -= minuto) {
    if (corresponde(new Date(t))) return true;
  }
  return false;
}

interface DependenciasAutomacoes {
  dataDir: string;
  vault?: Pick<CofreSegredos, 'encrypt' | 'decrypt'>;
  PROJETOS: ReadonlyMap<string, ProjetoRuntime>;
  limiteDiario?: () => boolean;
  contaAtual?: (agente: AgenteRuntime) => ContaRuntime | undefined;
  executarAgente: (
    rt: ProjetoRuntime,
    agente: AgenteRuntime,
    tarefa: string,
    origem: string
  ) => Promise<{ texto: string; motor: string }>;
  retomarFila?: (rt: ProjetoRuntime) => void;
  aoAlterar?: (lista: AutomacaoAgendada[]) => void;
  agora?: () => Date;
}

export function criarServicoAutomacoes({
  dataDir,
  vault,
  PROJETOS,
  contaAtual,
  limiteDiario,
  executarAgente,
  retomarFila,
  aoAlterar,
  agora = () => new Date()
}: DependenciasAutomacoes) {
  const arquivo = path.join(dataDir, 'automacoes.json');
  const emExecucao = new Set<AutomacaoAgendada>();
  let arquivoInvalido = false;
  let encerrado = false;
  let lista: AutomacaoAgendada[] = carregar();

  function carregar(): AutomacaoAgendada[] {
    try {
      const info = fs.lstatSync(arquivo, { throwIfNoEntry: false });
      if (!info) return [];
      if (!info.isFile() || info.nlink !== 1) throw new Error('Arquivo inseguro.');
      const dados: unknown = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
      let migrar = Boolean(vault && Array.isArray(dados));
      const conteudo = vault && ehValorEncriptado(dados) ? JSON.parse(vault.decrypt(dados)) : dados;
      const itens = automacoesEmDisco.parse(conteudo);
      for (const item of itens) {
        if (item.ultimoStatus === 'executando') {
          migrar = true;
          item.ativa = false;
          item.ultimoStatus = 'erro';
          item.ultimoResumo = 'Execução interrompida. Confira o projeto antes de reativar a automação.';
        }
      }
      if (migrar) gravar(itens);
      return itens;
    } catch {
      arquivoInvalido = true;
      console.warn('Não foi possível ler automacoes.json. Automações suspensas para preservar os dados.');
      return [];
    }
  }

  function gravar(itens: AutomacaoAgendada[]) {
    if (arquivoInvalido) throw new Error('Corrija o arquivo automacoes.json antes de alterar as automações.');
    const tmp = `${arquivo}.${randomUUID()}.tmp`;
    try {
      fs.mkdirSync(path.dirname(arquivo), { recursive: true });
      const dados = vault ? vault.encrypt(JSON.stringify(itens)) : itens;
      fs.writeFileSync(tmp, JSON.stringify(dados, null, 2) + '\n', { encoding: 'utf8', mode: 0o600, flush: true, flag: 'wx' });
      fs.renameSync(tmp, arquivo);
    } catch {
      fs.rmSync(tmp, { force: true });
      throw new Error('Não foi possível salvar as automações. Confira o espaço e as permissões da pasta de dados.');
    }
  }

  function salvar(itens = lista) {
    gravar(itens);
    lista = itens;
    aoAlterar?.(listar());
  }

  function limpar() {
    fs.rmSync(arquivo, { force: true });
    arquivoInvalido = false;
    lista = [];
    aoAlterar?.([]);
  }

  function listar(): AutomacaoAgendada[] {
    return lista.map(item => ({ ...item }));
  }

  // Guarda apenas a assinatura da configuração, sem expor pastas ou credenciais.
  function destino(rt: ProjetoRuntime, agente: AgenteRuntime) {
    const conta = contaAtual?.(agente);
    return createHash('sha256').update(JSON.stringify([
      rt.id, rt.WD, rt.pastaFisica, agente.id, agente.nome, agente.papel, agente.conta,
      conta?.id, conta?.cliId, agente.adapter || conta?.adapter, agente.modelo || conta?.modelo,
      agente.url || conta?.url, agente.comando || conta?.comando, agente.args || conta?.args
    ])).digest('hex');
  }

  function pastaConfere(rt: ProjetoRuntime) {
    if (rt.pastaValida === false) return false;
    if (!rt.pastaFisica) return true;
    try { return fs.realpathSync(rt.WD) === rt.pastaFisica; }
    catch { return false; }
  }

  function criar(dados: unknown): AutomacaoAgendada {
    const parsed = automacaoCriarSchema.parse(dados);
    if (!validarExpressaoCron(parsed.cron)) {
      throw new Error('Expressão cron inválida. Use 5 campos (ex.: "0 9 * * 1-5" ou "*/30 * * * *").');
    }
    const rt = PROJETOS.get(parsed.projetoId);
    if (!rt) throw new Error('Projeto não encontrado para a automação.');
    const agente = rt.A?.[parsed.agenteId];
    if (!agente || agente.id !== parsed.agenteId) throw new Error('Agente não encontrado no projeto.');
    const nova: AutomacaoAgendada = {
      id: `auto_${randomUUID()}`,
      titulo: parsed.titulo,
      projetoId: parsed.projetoId,
      agenteId: parsed.agenteId,
      cron: parsed.cron,
      tarefa: parsed.tarefa,
      ativa: parsed.ativa !== false,
      criadaEm: agora().getTime(),
      destino: destino(rt, agente),
      ultimaExecucaoEm: null,
      ultimoStatus: null,
      ultimoResumo: ''
    };
    salvar([nova, ...lista]);
    return { ...nova };
  }

  function alternar(id: string, ativa?: boolean): AutomacaoAgendada {
    const item = lista.find(a => a.id === id);
    if (!item) throw new Error('Automação não encontrada.');
    const habilitar = typeof ativa === 'boolean' ? ativa : !item.ativa;
    if (habilitar && !PROJETOS.has(item.projetoId)) throw new Error('Restaure o projeto antes de ativar esta automação.');
    if (item.ativa === habilitar) return { ...item };
    const { ativa: anterior, ativadaEm, destino: destinoAnterior } = item;
    if (habilitar) {
      const rt = PROJETOS.get(item.projetoId);
      const agente = rt?.A[item.agenteId];
      if (!rt || !agente || agente.id !== item.agenteId || !pastaConfere(rt)) {
        throw new Error('Confira a pasta e o agente do projeto antes de reativar a automação.');
      }
      item.destino = destino(rt, agente);
      item.ativadaEm = agora().getTime();
    }
    item.ativa = habilitar;
    try { salvar(); }
    catch (erro) {
      item.ativa = anterior;
      item.ativadaEm = ativadaEm;
      item.destino = destinoAnterior;
      throw erro;
    }
    return { ...item };
  }

  function remover(id: string): boolean {
    const outras = lista.filter(a => a.id !== id);
    if (outras.length === lista.length) return false;
    salvar(outras);
    return true;
  }

  function ocupado(rt: ProjetoRuntime) {
    return rt.rodando || rt.fila?.length || rt.bloqueioFila ||
      [...emExecucao].some(item => item.projetoId === rt.id) ||
      Object.values(rt.A).some(a => a.ctrl || a.fichaEntregaId || a.cancelarEscolhaIa);
  }

  function executarAgora(id: string): Promise<AutomacaoAgendada> {
    const item = lista.find(a => a.id === id);
    if (!item) throw new Error('Automação não encontrada.');
    if (encerrado) throw new Error('O serviço de automações foi encerrado.');
    if (emExecucao.has(item)) return Promise.resolve({ ...item });
    if (limiteDiario?.()) throw new Error('Limite diário do Ayllu atingido. Confira a seção Limites.');
    const rt = PROJETOS.get(item.projetoId);
    if (emExecucao.size >= limiteSimultaneas || (rt && ocupado(rt))) {
      throw new Error('Aguarde as execuções em andamento e confira a fila do projeto.');
    }
    return executar(item, agora().getTime());
  }

  // Antes de chamar a IA, registra a reserva em disco. Se o processo cair depois,
  // a próxima sessão solicita revisão em vez de tentar repetir a operação.
  function registrar(item: AutomacaoAgendada): boolean {
    try {
      salvar();
      return true;
    } catch {
      item.ativa = false;
      item.ultimoStatus = 'erro';
      item.ultimoResumo = 'Falha ao gravar o estado. Automação suspensa nesta sessão. Confira o disco antes de reativar.';
      aoAlterar?.(listar());
      return false;
    }
  }

  async function executar(item: AutomacaoAgendada, inicio: number): Promise<AutomacaoAgendada> {
    const rt = PROJETOS.get(item.projetoId);
    const agente = rt?.A?.[item.agenteId];
    item.ultimaExecucaoEm = inicio;
    const atual = rt && agente && agente.id === item.agenteId ? destino(rt, agente) : undefined;
    if (!rt || !agente || !atual || !pastaConfere(rt) || (item.destino && item.destino !== atual)) {
      item.ativa = false;
      item.ultimoStatus = 'erro';
      item.ultimoResumo = 'Destino indisponível ou alterado. Confira a pasta, o agente e a conta antes de reativar.';
      registrar(item);
      return { ...item };
    }

    item.destino = atual;
    emExecucao.add(item);
    item.ultimoStatus = 'executando';
    item.ultimoResumo = '';
    if (!registrar(item)) {
      emExecucao.delete(item);
      return { ...item };
    }
    rt.automacoesAtivas = (rt.automacoesAtivas ?? 0) + 1;
    try {
      const res = await executarAgente(rt, agente, item.tarefa, `Automação · ${item.titulo}`);
      item.ultimoStatus = 'ok';
      item.ultimoResumo = sanitizarTexto(String(res.texto || 'Concluída com sucesso.')).replace(/\s+/g, ' ').trim().slice(0, 280);
    } catch (err) {
      item.ultimoStatus = 'erro';
      item.ultimoResumo = sanitizarTexto(err instanceof Error ? err.message : String(err)).slice(0, 280);
    } finally {
      emExecucao.delete(item);
      rt.automacoesAtivas = Math.max(0, (rt.automacoesAtivas ?? 1) - 1);
      item.ultimaExecucaoEm = Math.max(inicio, agora().getTime());
      if (!encerrado && lista.includes(item)) registrar(item);
      if (!encerrado && !rt.automacoesAtivas && rt.fila?.length && PROJETOS.get(rt.id) === rt) {
        try {
          if (retomarFila) retomarFila(rt);
          else rt.retomarFila?.();
        } catch {}
      }
    }
    return { ...item };
  }

  function verificarAgendamentos(data = agora()) {
    const disparadas: string[] = [];
    if (encerrado || emExecucao.size >= limiteSimultaneas || limiteDiario?.()) return disparadas;
    const instante = data.getTime();
    // Priorizar quem esperou mais evita que uma rotina frequente monopolize o projeto.
    const candidatas = lista.filter(item => item.ativa && pendente(item, instante))
      .sort((a,b) => (a.ultimaExecucaoEm ?? a.criadaEm) - (b.ultimaExecucaoEm ?? b.criadaEm));
    for (const item of candidatas) {
      if (emExecucao.size >= limiteSimultaneas) break;
      const rt = PROJETOS.get(item.projetoId);
      if (!rt || ocupado(rt)) continue;
      if (rt.A[item.agenteId]?.estado === 'dormindo') continue;
      void executar(item, instante).catch(() => {});
      if (emExecucao.has(item)) disparadas.push(item.id);
    }
    return disparadas;
  }

  const timer = setInterval(() => verificarAgendamentos(), 25_000);
  timer.unref();

  return {
    listar,
    limpar,
    criar,
    alternar,
    remover,
    executarAgora,
    verificarAgendamentos,
    encerrar() {
      encerrado = true;
      clearInterval(timer);
    }
  };
}
