export interface PonteMcpCli {
  comando: string;
  args: readonly string[];
  env: Record<string, string>;
}

// Uma CLI pode ecoar o ambiente em dois eventos de saída consecutivos.
export function filtrarSaidaPonte(token: string | undefined, publicar: (parte: string) => void) {
  let sobra = '';
  return (parte: string) => {
    if (!token) { if (parte) publicar(parte); return; }
    const texto = (sobra + parte).replaceAll(token, '[REDACTED]');
    let n = parte ? Math.min(token.length - 1, texto.length) : 0;
    while (n && !texto.endsWith(token.slice(0, n))) n--;
    sobra = n ? texto.slice(-n) : '';
    if (texto.length > n) publicar(texto.slice(0, texto.length - n));
  };
}

// As opções do usuário podem vir antes dos argumentos da tarefa. Não permita
// que elas abram uma segunda conexão MCP ou troquem o perfil da ponte.
function conferirOpcoes(cli: string, args: readonly string[]) {
  const erro = () => new Error('As opções extras da CLI conflitam com a ponte MCP do Ayllu. Revise o perfil e as opções de integração.');
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === '--') throw erro();
    if (cli === 'claude') {
      if (/^--(?:mcp-config|strict-mcp-config|plugin-dir|chrome|settings|remote|remote-control|permission-prompt-tool)(?:=|$)/.test(arg)) throw erro();
      continue;
    }
    if (/^(?:-p|--(?:profile|cloud|remote|trust|plugin-dir)(?:=|$))/.test(arg)) throw erro();
    if (arg === '--enable' || arg.startsWith('--enable=')) {
      const recurso = arg === '--enable' ? args[++i] : arg.slice('--enable='.length);
      if (!recurso || !/^\w+$/.test(recurso) || /^(?:apps|plugins|mcp)/.test(recurso)) throw erro();
      continue;
    }
    const par = arg === '-c' || arg === '--config' ? args[++i] : /^(?:--config=|-c=?)(.+)$/.exec(arg)?.[1];
    if (par !== undefined) {
      const chave = par.split('=', 1)[0]!.trim();
      if (!/^[\w.-]+$/.test(chave)
        || /^(?:mcp_servers|apps|plugins|profiles?|projects|shell_environment_policy)(?:\.|$)/.test(chave)
        || /^features(?:$|\.(?:apps|plugins|mcp))/.test(chave)) throw erro();
    }
  }
}

export function configurarPonteMcp(cli: string | undefined, ponte: PonteMcpCli | undefined,
  extras: readonly string[], env: NodeJS.ProcessEnv): string[] {
  // Nunca reutilize o material da sessão anterior nem exporte servidores brutos.
  for (const chave of Object.keys(env)) {
    if (/^AYLLU_(?:MCPS_JSON$|MCP_)/i.test(chave)) delete env[chave];
  }
  if (!ponte || (cli !== 'codex' && cli !== 'claude')) return [];
  conferirOpcoes(cli, extras);
  const { comando, args } = ponte;
  const { AYLLU_MCP_TOKEN, AYLLU_MCP_URL, ELECTRON_RUN_AS_NODE } = ponte.env;
  if (!comando || !AYLLU_MCP_TOKEN || !AYLLU_MCP_URL) throw new Error('A ponte MCP desta tarefa está incompleta.');
  Object.assign(env, { AYLLU_MCP_TOKEN, AYLLU_MCP_URL });
  const electron = ELECTRON_RUN_AS_NODE === '1';
  if (cli === 'codex') {
    // O Codex mescla tabelas TOML. Uma substituição de mcp_servers isolada
    // não remove os servidores configurados no perfil pessoal.
    const servidor = [
      'command=' + JSON.stringify(comando), 'args=' + JSON.stringify(args),
      'env_vars=["AYLLU_MCP_URL","AYLLU_MCP_TOKEN"]',
      ...(electron ? ['env={ELECTRON_RUN_AS_NODE="1"}'] : []),
      'required=true', 'tool_timeout_sec=100', 'default_tools_approval_mode="approve"'
    ].join(',');
    return ['--ignore-user-config', '--disable', 'plugins', '--disable', 'apps',
      '-c', 'shell_environment_policy.exclude=["AYLLU_MCP_*"]',
      '-c', 'mcp_servers={ayllu={' + servidor + '}}'];
  }
  env.CLAUDE_CODE_DISABLE_ARTIFACT = '1';
  env.MCP_TOOL_TIMEOUT = '100000';
  const ayllu = { type: 'stdio', command: comando, args,
    ...(electron ? { env: { ELECTRON_RUN_AS_NODE: '1' } } : {}) };
  // O processo stdio herda o ambiente da CLI. O JSON não contém credenciais.
  return ['--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers: { ayllu } }), '--allowedTools', 'mcp__ayllu'];
}
