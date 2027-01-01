import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { normalizarMcps } from '../config/settings.js';
import { objetoConfig } from '../config/values.js';
import { sanitizarTexto } from '../logging/logger.js';
import { MARCADOR_REDACTED, nomeDeSegredo } from '../security/secretVault.js';
import { validarCwdProjetoSeguro } from '../security/pathGuard.js';
import type { EventoAuditoriaMcp } from './agent-audit.js';
import type { EventoWs } from '../ws/connections.js';
import type { McpConfig, ProjetoRuntime } from './project-runtime.js';
import { abrirPonteMcp, falhaMcp, nomePonte } from './mcp-bridge.js';
import { executarFerramentaMcp, listarFerramentasMcp, type FerramentaMcp } from './mcp-client.js';

type Ferramenta = NonNullable<McpConfig['ferramentas']>[number];
type Opcoes = {
  obter: () => McpConfig[];
  enviar: (evento: EventoWs) => void;
  localizar: (comando: string) => string;
  caminho: () => string;
  dataDir: string;
  projetos: ReadonlyMap<string, ProjetoRuntime>;
};
const entrada = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,48}$/), transporte: z.enum(['stdio', 'http']),
  comando: z.string().max(120).optional(), args: z.array(z.string().max(200)).max(24).optional(),
  env: z.record(z.string().max(64), z.string().max(500)).optional(), url: z.string().max(300).optional(),
  escopo: z.string().max(128).optional(), nome: z.string().max(64).optional()
});
function resolverSegredos(m: McpConfig, atuais: McpConfig[]) {
  const anterior = atuais.find(a => a.id === m.id);
  for (const [k, v] of Object.entries(m.env)) {
    if (v !== MARCADOR_REDACTED || !nomeDeSegredo(k)) continue;
    if (!anterior?.env[k] || identidade({ ...m, env: {} }) !== identidade({ ...anterior, env: {} })) {
      throw new Error('Conexão MCP alterada. Informe novamente as credenciais.');
    }
    m.env[k] = anterior.env[k];
  }
  return m;
}

function identidade(m: McpConfig) {
  return JSON.stringify([m.id, m.transporte, m.comando, m.args, m.url, m.escopo, Object.entries(m.env).sort()]);
}

function registrar(f: FerramentaMcp): Ferramenta {
  return { name: f.name, description: f.description || '', esquema: JSON.stringify(f.inputSchema, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v) };
}

export function criarMcp({ obter, enviar, localizar, caminho, dataDir, projetos }: Opcoes) {
  const descobertas = new Map<string, { servidor: string; ferramentas: Ferramenta[]; validade: number }>();
  const pendentes = new Map<string, { pedido: EventoWs; resolver: (permitir: boolean) => void }>();
  const fim = new AbortController();
  let descobrindo = 0;
  async function testar(raw: unknown, projeto: unknown, requestId: unknown) {
    const inicio = Date.now();
    const base = { t: 'resultadoTesteMcp', id: String(objetoConfig(raw).id || '').slice(0, 48), requestId };
    let temporaria = '';
    if (descobrindo >= 3) return { ...base, ok: false, detalhe: 'Aguarde as descobertas em andamento.' };
    descobrindo++;
    try {
      const dados = entrada.safeParse(raw);
      if (!dados.success) throw new Error('Configuração MCP inválida. Confira os campos e os limites de tamanho.');
      const servidor = resolverSegredos(normalizarMcps([dados.data])[0]!, obter());
      const projetoId = servidor.escopo === 'global' ? projeto : servidor.escopo;
      let cwd: string;
      if (projetoId) {
        const rt = projetos.get(String(projetoId));
        const valido = validarCwdProjetoSeguro(rt?.pastaValida ? rt.WD : '', dataDir);
        if (!valido.ok || !valido.cwd) throw new Error('Selecione um projeto com pasta disponível.');
        cwd = valido.cwd;
      } else cwd = temporaria = await mkdtemp(path.join(os.tmpdir(), 'ayllu-mcp-'));
      const lista = await listarFerramentasMcp(servidor, { cwd, localizar, path: caminho(), signal: fim.signal });
      if (lista.length > 128 || lista.some(f => Object.hasOwn(Object.prototype, f.name))) throw new Error('Catálogo MCP incompatível. O limite é 128 ferramentas com nomes válidos.');
      const descoberta = randomUUID();
      for (const [id, valor] of descobertas) if (valor.validade <= Date.now()) descobertas.delete(id);
      if (descobertas.size >= 32) descobertas.delete(descobertas.keys().next().value!);
      const ferramentas = lista.map(registrar);
      const anterior = obter().find(a => identidade(a) === identidade(servidor));
      const inalteradas = ferramentas.filter(f => anterior?.ferramentas?.some(a =>
        a.name === f.name && a.description === f.description && a.esquema === f.esquema)).map(f => f.name);
      descobertas.set(descoberta, { servidor: identidade(servidor), ferramentas, validade: Date.now() + 1800000 });
      return { ...base, ok: true, descoberta, inalteradas, ferramentas: lista, detalhe: 'Servidor MCP conectado.', ms: Date.now() - inicio };
    } catch (err) {
      return { ...base, ok: false, ms: Date.now() - inicio, detalhe: err instanceof Error ? sanitizarTexto(err.message).slice(0, 250) : 'Falha na descoberta MCP.' };
    } finally {
      descobrindo--;
      if (temporaria) await rm(temporaria, { recursive: true, force: true }).catch(() => {});
    }
  }

  // Nunca aceitar esquemas ou nomes de ferramentas fornecidos pelo renderer.
  function autorizarConfig(items: unknown[]) {
    const atuais = obter();
    return items.map(raw => {
      const item = objetoConfig(raw);
      const novo = normalizarMcps([item])[0];
      if (!novo) throw new Error('Configuração MCP inválida.');
      resolverSegredos(novo, atuais);
      const anterior = atuais.find(a => identidade(a) === identidade(novo));
      const recibo = descobertas.get(String(item.descoberta));
      const confiavel = recibo && recibo.servidor === identidade(novo) && recibo.validade > Date.now();
      const ferramentas = confiavel ? recibo.ferramentas : anterior?.ferramentas ?? [];
      const regras = { ...objetoConfig(item.permissoes) };
      if (confiavel) for (const f of ferramentas) {
        const salva = anterior?.ferramentas?.find(a => a.name === f.name);
        if (salva && (salva.description !== f.description || salva.esquema !== f.esquema)
          && !(Array.isArray(item.revisadas) && item.revisadas.includes(f.name))) regras[f.name] = 'bloquear';
      }
      if (Object.entries(regras).some(([nome, valor]) => valor !== 'bloquear' && !ferramentas.some(f => f.name === nome))) {
        throw new Error('Descubra as ferramentas do servidor antes de conceder acesso.');
      }
      return { ...novo, ferramentas, permissoes: regras };
    });
  }

  function aprovar(info: Record<string, string>, sig: AbortSignal) {
    if (sig.aborted) return Promise.resolve('cancelada' as const);
    if (pendentes.size >= 16) return Promise.resolve('falhou' as const);
    return new Promise<'aprovada' | 'negada' | 'cancelada' | 'expirada'>(resolve => {
      const id = randomUUID();
      const expiraEm = Date.now() + 45000;
      const pedido = { t: 'aprovarFerramentaMcp', id, expiraEm, ...info };
      const cancelar = () => resolver(false);
      const timer = setTimeout(cancelar, 45000);
      const resolver = (permitir: boolean) => {
        if (!pendentes.delete(id)) return;
        clearTimeout(timer);
        sig.removeEventListener('abort', cancelar);
        resolve(sig.aborted ? 'cancelada' : Date.now() >= expiraEm ? 'expirada' : permitir ? 'aprovada' : 'negada');
        enviar({ t: 'fimAprovacaoMcp', id });
      };
      pendentes.set(id, { pedido, resolver });
      sig.addEventListener('abort', cancelar, { once: true });
      enviar(pedido);
    });
  }

  async function abrir(rt: ProjetoRuntime, agente: string, cwd: string, signal: AbortSignal, atividade: (texto: string) => void,
    auditar?: (evento: EventoAuditoriaMcp) => void) {
    const entradas = new Map<string, { servidor: McpConfig; ferramenta: Ferramenta }>();
    for (const servidor of structuredClone(obter())) {
      if (!servidor.ativo || !['global', rt.id].includes(servidor.escopo)) continue;
      for (const ferramenta of servidor.ferramentas || []) {
        const regra = servidor.permissoes?.[ferramenta.name];
        if (regra === 'permitir' || regra === 'perguntar') entradas.set(nomePonte(servidor.id, ferramenta.name), { servidor, ferramenta });
      }
    }
    if (!entradas.size) return;
    function vigente(servidor: McpConfig, f: Ferramenta) {
      const agora = obter().find(m => m.id === servidor.id);
      const atual = agora?.ferramentas?.find(x => x.name === f.name);
      return agora?.ativo && identidade(agora) === identidade(servidor) && atual?.esquema === f.esquema &&
        atual.description === f.description && agora.permissoes?.[f.name] === servidor.permissoes?.[f.name];
    }
    const listar = () => [...entradas].flatMap(([name, { servidor, ferramenta: f }]) => vigente(servidor, f)
      ? [{ name, description: servidor.nome + ' · ' + f.name + '\n' + f.description, inputSchema: JSON.parse(f.esquema) }] : []);
    return abrirPonteMcp(AbortSignal.any([signal, fim.signal]), listar, async (nome, args, sig) => {
      const alvo = entradas.get(nome);
      if (!alvo) {
        // Não grave nomes arbitrários recebidos da CLI.
        auditar?.({ servidor: 'Ayllu', ferramenta: 'Indisponível', acao: 'negada' });
        return falhaMcp('Ferramenta indisponível ou bloqueada.');
      }
      const { servidor, ferramenta } = alvo;
      const registrarEvento = (acao: EventoAuditoriaMcp['acao']) =>
        auditar?.({ servidor: servidor.nome, ferramenta: ferramenta.name, acao });
      if (!vigente(servidor, ferramenta)) {
        registrarEvento('revogada');
        return falhaMcp('Ferramenta indisponível ou bloqueada.');
      }
      const rotulo = servidor.nome + ' · ' + ferramenta.name;
      if (servidor.permissoes?.[ferramenta.name] === 'perguntar') {
        const argumentos = sanitizarTexto(JSON.stringify(args, null, 2));
        if (argumentos.length > 16000) {
          registrarEvento('negada');
          return falhaMcp('Argumentos grandes demais para revisão. Reduza a solicitação.');
        }
        registrarEvento('solicitada');
        atividade('Aguardando autorização MCP · ' + rotulo);
        const decisao = await aprovar({ projeto: rt.nome, agente, servidor: servidor.nome, ferramenta: ferramenta.name, argumentos }, sig);
        registrarEvento(decisao);
        if (decisao !== 'aprovada') {
          atividade('Chamada MCP recusada · ' + rotulo);
          return falhaMcp('Autorização negada ou expirada.');
        }
      } else registrarEvento('automatica');
      if (sig.aborted || !vigente(servidor, ferramenta)) {
        registrarEvento(sig.aborted ? 'cancelada' : 'revogada');
        return falhaMcp('Autorização MCP revogada.');
      }
      atividade('Executando MCP · ' + rotulo);
      try {
        const resultado = await executarFerramentaMcp(servidor, ferramenta.name, args, {
          cwd, localizar, path: caminho(), signal: sig, conferir: atual =>
            vigente(servidor, ferramenta) === true && JSON.stringify(registrar(atual)) === JSON.stringify(ferramenta)
        });
        registrarEvento(resultado.isError ? 'falhou' : 'executada');
        atividade((resultado.isError ? 'Falha MCP · ' : 'Concluído MCP · ') + rotulo);
        return resultado;
      } catch (err) {
        registrarEvento(sig.aborted ? 'cancelada' : !vigente(servidor, ferramenta) ? 'revogada' : 'falhou');
        atividade('Falha MCP · ' + rotulo);
        return falhaMcp(err instanceof Error ? sanitizarTexto(err.message).slice(0, 250) : 'Falha na chamada MCP.');
      }
    });
  }

  return { testar, abrir, autorizarConfig, encerrar: () => fim.abort(),
    pendentes: () => [...pendentes.values()].map(p => p.pedido),
    decidir: (id: string, permitir: boolean) => pendentes.get(id)?.resolver(permitir) };
}
