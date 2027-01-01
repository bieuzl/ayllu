import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AGENT_PROFILES } from '../config/agent-profiles.js';
import { validarCwdProjetoSeguro } from '../security/pathGuard.js';
import type { criarExecutorCli } from './cli-runner.js';
import { instrucoesComunicacao } from './project-comms.js';
import type { AgenteRuntime, ContaRuntime, ProjetoRuntime, Skill } from './project-runtime.js';
import type { criarServicoPrune } from './prune.js';

interface InfoDespacho {
  url: string;
  token: string;
  binDir: string;
  credencialComunicacao?: (projetoId: string, agenteId: string) => string;
}

interface MemoriaTerminal {
  categoria: string;
  titulo: string;
  conteudo: string;
  fixada?: boolean;
}

interface Contexto {
  PROJETOS: ReadonlyMap<string, ProjetoRuntime>;
  CONTAS: Record<string, ContaRuntime>;
  executorCli: Pick<ReturnType<typeof criarExecutorCli>, 'procurarBinarioComAliases' | 'montarEnvCli'>;
  dataDir: string;
  obterSkills?: () => Skill[];
  obterMemorias?: (projetoId: string) => MemoriaTerminal[];
  despacho?: InfoDespacho;
  prune?: Pick<ReturnType<typeof criarServicoPrune>, 'ambienteAgente' | 'injetar'>;
}

const PAPEIS_LEGIVEIS: Record<string, string> = {
  lider: 'Diretor Geral e Líder da Equipe',
  'engenheiro-de-prompt': 'Engenheiro de Prompt',
  codador: 'Engenheiro de Software',
  revisor: 'Analista de Qualidade (QA) e Revisão'
};

function rotuloPapel(papel?: string) {
  return (papel && PAPEIS_LEGIVEIS[papel]) || papel || 'Especialista da Equipe';
}

function nomeSala(projeto: ProjetoRuntime, salaId?: string) {
  return (salaId && projeto.SALAS?.[salaId]?.nome) || salaId || 'Escritório';
}

function construirContextoTerminalAgente(
  projeto: ProjetoRuntime,
  agente: AgenteRuntime,
  skillsCatalogo: Skill[] = [],
  temDespacho = false,
  memoriasProjeto: MemoriaTerminal[] = []
) {
  const nomeProjeto = projeto.nome || projeto.id || 'Projeto local';
  const papel = rotuloPapel(agente.papel);
  const especializacao = String(agente.especializacao || '').trim();
  const sala = nomeSala(projeto, agente.sala);
  const colegas = Object.values(projeto.A || {});

  const linhas = [
    `# Identidade no Ayllu — ${agente.nome}`,
    '',
    `Você está operando no terminal interativo do orquestrador **Ayllu** como **${agente.nome}**.`,
    `- **Seu nome no Ayllu:** ${agente.nome}`,
    `- **Seu papel:** ${papel}${especializacao ? ` (${especializacao})` : ''}`,
    `- **Seu setor/sala no edifício:** ${sala}`,
    `- **Projeto atual:** ${nomeProjeto} (\`${projeto.WD}\`)`,
    '',
    '## Diretrizes de Identidade e Postura',
    `- Sempre que o usuário perguntar quem você é, qual é a sua função ou com quem está falando, apresente-se naturalmente como **${agente.nome}** (${especializacao || papel}, setor **${sala}**) do projeto **${nomeProjeto}** no Ayllu.`,
    agente.papel === 'lider'
      ? '- Como Diretor e líder do edifício, você tem visão geral da arquitetura, orienta decisões técnicas, coordena prioridades entre os setores e também pode inspecionar ou editar o código quando solicitado.'
      : `- Atue com foco na sua especialidade (${especializacao || papel} em **${sala}**), mantendo coerência com o restante da equipe do edifício.`
  ];

  const promptCustom = String(agente.promptSistema || '').trim();
  if (promptCustom) {
    linhas.push('', '## Instruções Específicas do Seu Perfil no Ayllu', promptCustom);
  }

  const idsSkills = Array.isArray(agente.skills) ? agente.skills : [];
  const skillsAtivas = skillsCatalogo.filter(sk => sk && sk.ativa && (sk.global || idsSkills.includes(sk.id)));
  if (skillsAtivas.length) {
    linhas.push('', '## Skills Vinculadas no Ayllu');
    for (const sk of skillsAtivas.slice(0, 8)) {
      linhas.push(`### ${sk.titulo || sk.id}`, String(sk.conteudo || '').trim());
    }
  }

  if (colegas.length > 1) {
    linhas.push('', `## Equipe do Projeto "${nomeProjeto}" no Ayllu`);
    for (const c of colegas) {
      const marca = c.id === agente.id ? ' *(você)*' : '';
      linhas.push(`- \`${c.id}\` — **${c.nome}**${marca} — ${c.especializacao || rotuloPapel(c.papel)} (${nomeSala(projeto, c.sala)})`);
    }
  }

  if (temDespacho && colegas.length > 1) linhas.push('', instrucoesComunicacao);

  if (temDespacho && agente.papel === 'lider' && colegas.length > 1) {
    linhas.push(
      '',
      '## Delegação Seletiva de Tarefas para Agentes (Comando `ayllu-equipe`)',
      'Você possui o comando `ayllu-equipe` disponível no seu `PATH` para acionar os terminais dos especialistas do edifício em segundo plano:',
      '- Consultar status da equipe: `ayllu-equipe listar`',
      '- Delegar tarefa a um especialista: `ayllu-equipe delegar <id-do-agente> "<instrução clara e completa>"`',
      '',
      '**Regras obrigatórias de delegação:**',
      '1. **Seja cirúrgico e seletivo:** acione **somente** o(s) agente(s) cuja especialidade é necessária para o pedido. Exemplo: se o pedido for apenas de frontend/UI, delegue somente para o agente de Frontend — **não** acione Designer, Backend ou QA sem necessidade.',
      '2. **Perguntas simples ou conversa:** responda diretamente sem rodar `ayllu-equipe`.',
      '3. **Quando o usuário pedir para um especialista fazer algo (ou pedir uma entrega da equipe):** use `ayllu-equipe delegar <id> "<tarefa>"` pelo seu terminal/shell, aguarde o retorno do especialista e apresente a síntese ao usuário. Se precisar de dois especialistas independentes ao mesmo tempo, você pode disparar os comandos em paralelo.'
    );
  }

  if (memoriasProjeto.length) {
    linhas.push('', '## Memória Persistente do Projeto no Ayllu');
    for (const m of memoriasProjeto.slice(0, 8)) {
      const tag = m.fixada ? `${m.categoria} · fixada` : m.categoria;
      linhas.push(`- **[${tag}] ${m.titulo}:** ${String(m.conteudo || '').replace(/\s+/g, ' ').trim().slice(0, 260)}`);
    }
  }

  if (temDespacho) {
    linhas.push(
      '',
      '## Auto-Aprendizado Contínuo e Automações (`ayllu-equipe`)',
      'Você possui memória persistente e biblioteca de skills vivas no Ayllu via comando `ayllu-equipe`:',
      '- Salvar uma decisão, regra do usuário ou solução de bug para futuras sessões: `ayllu-equipe aprender "<titulo>" "<conteudo>" [rules|architecture|bugs|context]`',
      '- Sintetizar ou refinar uma skill reutilizável após resolver um fluxo complexo: `ayllu-equipe skill "<titulo>" "<conteudo>" [categoria]`',
      '- Consultar memórias salvas do projeto: `ayllu-equipe memoria [termo]`',
      '- Agendar uma tarefa recorrente (cron 5 campos): `ayllu-equipe agendar "<cron>" "<agente>" "<tarefa>" [titulo]`'
    );
  }

  const estadoMd = path.join(projeto.WD, '.ayllu', 'estado.md');
  const pastaMemoria = path.join(projeto.WD, '.ayllu', 'memoria');
  if (fs.existsSync(estadoMd) || fs.existsSync(pastaMemoria)) {
    linhas.push(
      '',
      '## Memória Local do Projeto (.ayllu)',
      '- O Ayllu mantém contexto compartilhado da equipe em `.ayllu/` dentro da pasta do projeto (como `.ayllu/estado.md` e `.ayllu/memoria/`). Consulte esses arquivos quando precisar alinhar histórico com outros agentes.'
    );
  }

  return linhas.join('\n') + '\n';
}

function gravarPerfilTerminal(baseDir: string, projetoId: string, agenteId: string, conteudo: string) {
  try {
    if (!baseDir || (fs.existsSync(baseDir) && !fs.statSync(baseDir).isDirectory())) return null;
    const chave = createHash('sha256').update(`${projetoId}\0${agenteId}`).digest('hex').slice(0, 24);
    const dir = path.join(baseDir, 'terminais', chave);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const arqGemini = path.join(dir, 'GEMINI.md');
    const arqAgents = path.join(dir, 'AGENTS.md');
    fs.writeFileSync(arqGemini, conteudo, { encoding: 'utf8', mode: 0o600 });
    fs.writeFileSync(arqAgents, conteudo, { encoding: 'utf8', mode: 0o600 });
    return { dir, arqGemini, arqAgents };
  } catch {
    return null;
  }
}

function resolverShellSistema(): { caminho: string; args: string[] } {
  if (process.platform === 'win32') {
    const pwsh = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    if (fs.existsSync(pwsh)) return { caminho: pwsh, args: ['-NoLogo'] };
    const comspec = process.env.ComSpec || path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
    return { caminho: comspec, args: [] };
  }
  const candidatos = [process.env.SHELL, '/bin/zsh', '/bin/bash', '/bin/sh'].filter((p): p is string => Boolean(p && path.isAbsolute(p)));
  for (const cand of candidatos) {
    try {
      fs.accessSync(cand, fs.constants.X_OK);
      const base = path.basename(cand);
      return { caminho: cand, args: base === 'zsh' || base === 'bash' ? ['-l'] : [] };
    } catch {}
  }
  return { caminho: '/bin/sh', args: [] };
}

export function resolverTerminal(
  { PROJETOS, CONTAS, executorCli, dataDir, obterSkills, obterMemorias, despacho, prune }: Contexto,
  projetoId: string,
  cliId: string,
  agenteId?: string,
  sessaoId?: string
) {
  const projeto = PROJETOS.get(projetoId);
  const pasta = validarCwdProjetoSeguro(projeto?.pastaValida ? projeto.WD : '', dataDir);
  if (!pasta.ok || !pasta.cwd) throw new Error(pasta.erro || 'Projeto inválido.');

  const ehShell = cliId === 'shell';
  let caminho = '';
  const args: string[] = [];
  let perfil: (typeof AGENT_PROFILES)[string] | undefined;

  if (ehShell) {
    const shell = resolverShellSistema();
    caminho = shell.caminho;
    args.push(...shell.args);
  } else {
    // Não reutilizar comandos, flags ou variáveis customizadas do modo não interativo.
    perfil = Object.hasOwn(AGENT_PROFILES, cliId) ? AGENT_PROFILES[cliId] : undefined;
    if (!perfil || !Object.values(CONTAS).some(c => c.adapter === 'cli' &&
      (c.cliId === cliId || (!c.cliId && perfil && perfil.aliases.includes(c.comando || ''))))) {
      throw new Error('Conecte o provedor CLI antes de abrir o terminal.');
    }
    caminho = executorCli.procurarBinarioComAliases(perfil.bin, perfil.aliases).caminho;
    if (!path.isAbsolute(caminho)) throw new Error(`${perfil.nome} não encontrado no PATH.`);
  }

  const env = executorCli.montarEnvCli();
  for (const key of Object.keys(env)) {
    if (/^(AYLLU_|ELECTRON_|NODE_OPTIONS$|NODE_CHANNEL_FD$)/i.test(key)) delete env[key];
  }
  env.TERM = 'xterm-256color';
  env.COLORTERM = 'truecolor';
  env.PWD = pasta.cwd;

  const mapaAgentes = projeto?.A;
  const agente = mapaAgentes
    ? (agenteId && Object.hasOwn(mapaAgentes, agenteId) ? mapaAgentes[agenteId] : undefined)
    : undefined;

  if (projeto && agente) {
    const sala = nomeSala(projeto, agente.sala);
    const memoriasProjeto = obterMemorias ? obterMemorias(projetoId) : [];
    let contexto = construirContextoTerminalAgente(projeto, agente, obterSkills?.() || [], Boolean(despacho), memoriasProjeto);
    if (!ehShell && prune) contexto = prune.injetar(contexto);
    const pruneEnv = prune?.ambienteAgente({ projetoId, agenteId: agente.id });
    if (pruneEnv) {
      env.AYLLU_PRUNE_CLI = pruneEnv.AYLLU_PRUNE_CLI;
      env.AYLLU_PRUNE_PYTHON = pruneEnv.AYLLU_PRUNE_PYTHON;
      env.PRUNE_STATS = pruneEnv.PRUNE_STATS;
      env.PRUNE_STATS_PATH = pruneEnv.PRUNE_STATS_PATH;
      env.AYLLU_PRUNE_ACTIVE_FILE = pruneEnv.AYLLU_PRUNE_ACTIVE_FILE;
      env.AYLLU_PRUNE_HOOKS = pruneEnv.AYLLU_PRUNE_HOOKS;
    }
    const arquivos = gravarPerfilTerminal(dataDir, projetoId, agente.id, contexto);

    env.AYLLU_PROJECT_ID = projetoId;
    env.AYLLU_PROJECT_NAME = projeto.nome || projetoId;
    env.AYLLU_AGENT_ID = agente.id;
    env.AYLLU_AGENT_NAME = agente.nome;
    env.AYLLU_AGENT_ROLE = agente.papel || '';
    env.AYLLU_AGENT_ROOM = sala;
    if (arquivos) env.AYLLU_AGENT_CONTEXT_FILE = arquivos.arqAgents;
    if (despacho) {
      env.PATH = `${despacho.binDir}${path.delimiter}${env.PATH || ''}`;
      env.EQUIPE_AYLLU_URL = despacho.url;
      env.EQUIPE_AYLLU_TOKEN = despacho.token;
      env.EQUIPE_AYLLU_PROJECT_ID = projetoId;
      env.EQUIPE_AYLLU_AGENT_ID = agente.id;
      env.EQUIPE_AYLLU_COM_TOKEN = despacho.credencialComunicacao?.(projetoId, agente.id);
    }

    if (!ehShell && perfil) {
      if (cliId === 'agy' && arquivos) {
        args.push('--add-dir', arquivos.dir);
        if (despacho && sessaoId) {
          const settingsPath = path.join(arquivos.dir, 'antigravity-settings.json');
          fs.writeFileSync(settingsPath, JSON.stringify({
            usageIndicators: ['context', 'quota', 'reset'],
            statusLine: { type: 'command', command: 'ayllu-equipe telemetria', stack_with_default: true }
          }), { encoding: 'utf8', mode: 0o600 });
          args.push('--settings', settingsPath);
          env.AYLLU_TERMINAL_SESSION_ID = sessaoId;
        }
      } else if (cliId === 'claude') {
        if (arquivos) args.push('--append-system-prompt-file', arquivos.arqAgents);
        else args.push('--append-system-prompt', contexto);
      } else if (cliId === 'codex') {
        if (process.platform === 'win32') {
          if (arquivos) {
            const caminhoInst = arquivos.arqAgents.replace(/\\/g, '/');
            const literal = caminhoInst.includes("'")
              ? (caminhoInst.includes("'''") ? caminhoInst : `'''${caminhoInst}'''`)
              : `'${caminhoInst}'`;
            if (!/\.(cmd|bat)$/i.test(caminho) || !/[\r\n\0"%!]/.test(literal)) {
              args.push('-c', `model_instructions_file=${literal}`);
            }
          } else if (!/\.(cmd|bat)$/i.test(caminho)) {
            args.push('-c', `developer_instructions=${JSON.stringify(contexto)}`);
          }
        } else {
          args.push('-c', `developer_instructions=${JSON.stringify(contexto)}`);
        }
      } else if (cliId === 'kimi' && arquivos) {
        args.push('--add-dir', arquivos.dir);
      } else if (cliId === 'gemini' && arquivos) {
        env.GEMINI_SYSTEM_MD = arquivos.arqGemini;
      }

      const modelo = String(agente.modelo || '').trim();
      if (modelo && perfil.supportsModel && perfil.modelFlag && /^[a-zA-Z0-9._:/-]+$/.test(modelo)) {
        args.push(perfil.modelFlag, modelo);
      }
    }
  }

  return { caminho, cwd: pasta.cwd, env, args };
}
