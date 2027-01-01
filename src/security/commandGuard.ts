import crypto from 'node:crypto';

export interface ResultadoAnaliseComando {
  destrutivo: boolean;
  regra: string;
  motivo: string;
}

export interface AprovacaoPendente {
  approvalId: string;
  comando: string;
  cwd: string;
  projetoId: string;
  sessaoId: string;
  origem: 'terminal' | 'pos-entrega';
  motivo: string;
  expiresAt: number;
  aprovado: boolean;
  usado: boolean;
}

export interface SolicitacaoAprovacaoInput {
  comando: string;
  cwd: string;
  projetoId: string;
  sessaoId: string;
  origem: 'terminal' | 'pos-entrega';
  motivo: string;
}

export function tokenizarComandoSeguro(linha: string): string[] {
  const matches = String(linha || '').trim().match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
  return matches.map(s => s.replace(/^["']|["']$/g, ''));
}

function extrairNomeBinario(token: string): string {
  const limpo = token.trim().replace(/^["']|["']$/g, '').toLowerCase();
  const partes = limpo.split(/[/\\]/);
  return (partes[partes.length - 1] || limpo).replace(/\.(exe|cmd|bat)$/i, '');
}

interface TokenAnalise {
  valor: string;
  citado: boolean;
  operador: boolean;
}

const SHELLS_POSIX = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);
const SHELLS_POWERSHELL = new Set(['powershell', 'pwsh']);
const MAX_PROFUNDIDADE_SHELL = 5;

function tokenizarParaAnalise(linha: string): { ok: boolean; tokens: TokenAnalise[] } {
  const tokens: TokenAnalise[] = [];
  let i = 0;
  const n = linha.length;

  while (i < n) {
    const ch = linha[i]!;
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++;
      continue;
    }
    if (ch === '\n' || ch === ';') {
      tokens.push({ valor: ch, citado: false, operador: true });
      i++;
      continue;
    }
    if (ch === '&' && linha[i + 1] === '&') {
      tokens.push({ valor: '&&', citado: false, operador: true });
      i += 2;
      continue;
    }
    if (ch === '|') {
      if (linha[i + 1] === '|') {
        tokens.push({ valor: '||', citado: false, operador: true });
        i += 2;
      } else {
        tokens.push({ valor: '|', citado: false, operador: true });
        i++;
      }
      continue;
    }

    let valor = '';
    let citado = false;
    while (i < n) {
      const c = linha[i]!;
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === ';' || c === '|') break;
      if (c === '&' && linha[i + 1] === '&') break;

      if (c === '\'') {
        citado = true;
        i++;
        let fechou = false;
        while (i < n) {
          if (linha[i] === '\'') {
            fechou = true;
            i++;
            break;
          }
          valor += linha[i++];
        }
        if (!fechou) return { ok: false, tokens };
      } else if (c === '"') {
        citado = true;
        i++;
        let fechou = false;
        while (i < n) {
          const dc = linha[i]!;
          if (dc === '"') {
            fechou = true;
            i++;
            break;
          }
          if (dc === '\\' && i + 1 < n) {
            const prox = linha[i + 1]!;
            if (prox === '"' || prox === '\\' || prox === '$' || prox === '`') {
              valor += prox;
              i += 2;
              continue;
            }
          }
          valor += dc;
          i++;
        }
        if (!fechou) return { ok: false, tokens };
      } else if (c === '\\' && i + 1 < n && /[\s"'`;|&]/.test(linha[i + 1]!)) {
        valor += linha[i + 1]!;
        i += 2;
      } else {
        valor += c;
        i++;
      }
    }
    tokens.push({ valor, citado, operador: false });
  }

  return { ok: true, tokens };
}

function extrairSubstituicoesComando(texto: string): { ok: boolean; trechos: string[] } {
  const trechos: string[] = [];
  let emAspasSimples = false;
  let emAspasDuplas = false;

  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]!;
    if (c === '\\' && !emAspasSimples && i + 1 < texto.length) {
      i++;
      continue;
    }
    if (c === '\'' && !emAspasDuplas) {
      emAspasSimples = !emAspasSimples;
      continue;
    }
    if (c === '"' && !emAspasSimples) {
      emAspasDuplas = !emAspasDuplas;
      continue;
    }
    if (emAspasSimples) continue;

    if (c === '$' && texto[i + 1] === '(') {
      let nivel = 1;
      let j = i + 2;
      let subSimples = false;
      let subDuplas = false;
      while (j < texto.length && nivel > 0) {
        const sc = texto[j]!;
        if (sc === '\\' && !subSimples && j + 1 < texto.length) {
          j += 2;
          continue;
        }
        if (sc === '\'' && !subDuplas) subSimples = !subSimples;
        else if (sc === '"' && !subSimples) subDuplas = !subDuplas;
        else if (!subSimples && !subDuplas) {
          if (sc === '(') nivel++;
          else if (sc === ')') nivel--;
        }
        j++;
      }
      if (nivel !== 0) return { ok: false, trechos };
      trechos.push(texto.slice(i + 2, j - 1));
      i = j - 1;
    } else if (c === '`') {
      let j = i + 1;
      let fechou = false;
      while (j < texto.length) {
        if (texto[j] === '\\' && j + 1 < texto.length) {
          j += 2;
          continue;
        }
        if (texto[j] === '`') {
          fechou = true;
          break;
        }
        j++;
      }
      if (!fechou) return { ok: false, trechos };
      trechos.push(texto.slice(i + 1, j));
      i = j;
    }
  }

  return { ok: true, trechos };
}

function detectarRmRecursivoForcado(tokens: string[]): boolean {
  for (let i = 0; i < tokens.length; i++) {
    const bin = extrairNomeBinario(tokens[i] || '');
    if (bin !== 'rm') continue;
    let temRec = false;
    let temForce = false;
    for (let j = i + 1; j < tokens.length; j++) {
      const arg = tokens[j] || '';
      if (arg === '--' || arg === '&&' || arg === '||' || arg === ';' || arg === '|' || arg === '\n') break;
      if (arg === '--recursive') temRec = true;
      else if (arg === '--force') temForce = true;
      else if (/^-[a-zA-Z]+$/.test(arg)) {
        if (/[rR]/.test(arg)) temRec = true;
        if (/f/.test(arg)) temForce = true;
      }
    }
    if (temRec && temForce) return true;
  }
  return false;
}

function detectarGitDestrutivo(tokens: string[]): { regra: string; motivo: string } | null {
  for (let i = 0; i < tokens.length; i++) {
    if (extrairNomeBinario(tokens[i] || '') !== 'git') continue;
    let j = i + 1;
    while (tokens[j]?.startsWith('-')) {
      if (['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env'].includes(tokens[j]!)) j++;
      j++;
    }
    const sub = (tokens[j] || '').toLowerCase();
    const resto = tokens.slice(j + 1);
    if ((sub === 'restore' && (!resto.includes('--staged') || resto.includes('--worktree'))) ||
        (sub === 'checkout' && (resto.includes('--') || resto.includes('-f') || resto.includes('--force'))) ||
        (sub === 'branch' && resto.includes('-D'))) {
      return { regra: 'git-discard', motivo: 'A operação pode descartar alterações locais ou excluir uma branch.' };
    }
    if (sub === 'push') {
      for (const arg of resto) {
        if (arg === '--' || arg === '&&' || arg === '||' || arg === ';' || arg === '|' || arg === '\n') break;
        if (arg === '-f' || arg === '--force' || arg.startsWith('--force-with-lease') || arg.startsWith('--force-if-includes')) {
          return { regra: 'git-push-force', motivo: 'git push com force pode sobrescrever historico remoto.' };
        }
      }
    }
    if (sub === 'reset') {
      if (resto.some(a => a === '--hard')) {
        return { regra: 'git-reset-hard', motivo: 'git reset --hard descarta alteracoes locais permanentemente.' };
      }
    }
    if (sub === 'clean') {
      let temF = false;
      let temD = false;
      for (const arg of resto) {
        if (arg === '--' || arg === '&&' || arg === '||' || arg === ';' || arg === '|' || arg === '\n') break;
        if (arg === '--force') temF = true;
        else if (/^-[a-zA-Z]+$/.test(arg)) {
          if (/f/.test(arg)) temF = true;
          if (/d/.test(arg)) temD = true;
        }
      }
      if (temF && !resto.some(a => a === '--dry-run' || /^-[a-zA-Z]*n[a-zA-Z]*$/.test(a))) {
        return { regra: temD ? 'git-clean-fd' : 'git-clean-f', motivo: 'git clean com força remove arquivos não rastreados.' };
      }
    }
  }
  return null;
}

const REGRAS_REGEX_DESTRUTIVAS: Array<{ regra: string; re: RegExp; motivo: string }> = [
  {
    regra: 'pipe-remote-exec',
    re: /\b(?:curl|wget)\b[^|;\n]*\|\s*(?:sudo\s+)?(?:\/[a-z0-9/_-]*\/)?(?:sh|bash|zsh|dash|ksh|pwsh|powershell)\b/i,
    motivo: 'Pipeline de execucao remota (curl/wget | shell) detectado.'
  },
  {
    regra: 'chmod-recursive-777',
    re: /\bchmod\b(?=.*(?:-R|--recursive))(?=.*\b0?777\b)/i,
    motivo: 'chmod recursivo 777 expoe permissoes totais no sistema de arquivos.'
  },
  {
    regra: 'mkfs',
    re: /(?:^|[\s;&|/])mkfs(?:\.[a-z0-9]+)?(?:\s|$)/i,
    motivo: 'Comando de formatacao de sistema de arquivos (mkfs) detectado.'
  },
  {
    regra: 'dd-if',
    re: /\bdd\b[^;\n]*\bif=/i,
    motivo: 'Gravacao de disco de baixo nivel (dd if=) detectada.'
  },
  {
    regra: 'shutdown-reboot',
    re: /(?:^|[\s;&|/])(?:shutdown|reboot|poweroff|halt)\b/i,
    motivo: 'Comando de desligamento/reinicio do sistema detectado.'
  },
  {
    regra: 'win-del-sq',
    re: /\b(?:del|erase)\b(?=.*\/s\b)(?=.*\/q\b)/i,
    motivo: 'Exclusao recursiva silenciosa do Windows (del /s /q) detectada.'
  },
  {
    regra: 'win-rd-sq',
    re: /\b(?:rd|rmdir)\b(?=.*\/s\b)(?=.*\/q\b)/i,
    motivo: 'Remocao recursiva silenciosa do Windows (rd /s /q) detectada.'
  },
  {
    regra: 'ps-remove-item',
    re: /\bremove-item\b(?=.*-recurse\b)(?=.*-force\b)/i,
    motivo: 'Remove-Item -Recurse -Force (PowerShell) detectado.'
  },
  {
    regra: 'sql-drop',
    re: /\b(?:drop\s+(?:database|schema|table)|truncate\s+table)\b/i,
    motivo: 'Operacao destrutiva de banco de dados (DROP/TRUNCATE) detectada.'
  }
];

function detectarShellWrapper(
  tokens: TokenAnalise[],
  parsedOk: boolean,
  padroesCustom: string[],
  profundidade: number
): ResultadoAnaliseComando | null {
  const unparseable = (motivo: string): ResultadoAnaliseComando => ({
    destrutivo: true,
    regra: 'shell-wrapper-unparseable',
    motivo
  });

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    if (tok.operador || tok.citado) continue;
    const bin = extrairNomeBinario(tok.valor);

    if (SHELLS_POSIX.has(bin)) {
      for (let j = i + 1; j < tokens.length && !tokens[j]!.operador; j++) {
        const arg = tokens[j]!.valor;
        if (arg === '--') break;
        if (arg === '-o' || arg === '+o') {
          j++;
          continue;
        }
        if (/^-[a-zA-Z]*c[a-zA-Z]*$/.test(arg)) {
          let k = j + 1;
          while (k < tokens.length && !tokens[k]!.operador) {
            const prox = tokens[k]!;
            if (prox.valor === '--') {
              k++;
              break;
            }
            if (prox.valor === '-o' || prox.valor === '+o') {
              k += 2;
              continue;
            }
            if (!prox.citado && /^[+-][a-zA-Z]+$/.test(prox.valor)) {
              k++;
              continue;
            }
            break;
          }
          if (!parsedOk) {
            return unparseable('Comando de shell com sintaxe incompleta ou aspas nao fechadas exige aprovacao.');
          }
          if (k >= tokens.length || tokens[k]!.operador) {
            return unparseable('Invocacao de shell (-c) sem comando interno analisavel exige aprovacao.');
          }
          const interno = tokens[k]!.valor;
          if (interno.trim()) {
            const res = analisarComandoInterno(interno, padroesCustom, profundidade + 1);
            if (res.destrutivo) return res;
          }
          break;
        }
        if (arg.startsWith('-') || arg.startsWith('+')) continue;
        break;
      }
      continue;
    }

    if (bin === 'cmd') {
      for (let j = i + 1; j < tokens.length && !tokens[j]!.operador; j++) {
        const arg = tokens[j]!.valor.toLowerCase();
        if (arg === '/c' || arg === '/k') {
          if (!parsedOk) {
            return unparseable('Comando cmd (/c) com sintaxe incompleta exige aprovacao.');
          }
          const resto: TokenAnalise[] = [];
          for (let k = j + 1; k < tokens.length && !tokens[k]!.operador; k++) {
            resto.push(tokens[k]!);
          }
          if (!resto.length) {
            return unparseable('Invocacao de cmd (/c) sem comando interno analisavel exige aprovacao.');
          }
          const interno = resto.length === 1 ? resto[0]!.valor : resto.map(t => t.valor).join(' ');
          if (interno.trim()) {
            const res = analisarComandoInterno(interno, padroesCustom, profundidade + 1);
            if (res.destrutivo) return res;
          }
          break;
        }
        if (arg.startsWith('/')) continue;
        break;
      }
      continue;
    }

    if (SHELLS_POWERSHELL.has(bin)) {
      for (let j = i + 1; j < tokens.length && !tokens[j]!.operador; j++) {
        const arg = tokens[j]!.valor.toLowerCase();
        const ehEncoded = /^[-/](?:ec|e(?:n(?:c(?:o(?:d(?:e(?:d(?:c(?:o(?:m(?:m(?:a(?:n(?:d)?)?)?)?)?)?)?)?)?)?)?)?)?)$/.test(arg);
        if (ehEncoded) {
          return {
            destrutivo: true,
            regra: 'shell-encoded-command',
            motivo: 'Execucao de comando codificado em shell (PowerShell -EncodedCommand) exige aprovacao.'
          };
        }
        const ehCommand = /^[-/]c(?:o(?:m(?:m(?:a(?:n(?:d)?)?)?)?)?)?$/.test(arg);
        if (ehCommand) {
          if (!parsedOk) {
            return unparseable('Comando PowerShell (-Command) com sintaxe incompleta exige aprovacao.');
          }
          const resto: TokenAnalise[] = [];
          for (let k = j + 1; k < tokens.length && !tokens[k]!.operador; k++) {
            resto.push(tokens[k]!);
          }
          if (!resto.length || (resto.length === 1 && resto[0]!.valor === '-')) {
            return unparseable('Invocacao de PowerShell (-Command) sem comando interno analisavel exige aprovacao.');
          }
          const interno = resto.length === 1 ? resto[0]!.valor : resto.map(t => t.valor).join(' ');
          if (interno.trim()) {
            const res = analisarComandoInterno(interno, padroesCustom, profundidade + 1);
            if (res.destrutivo) return res;
          }
          break;
        }
      }
      continue;
    }

    if (bin === 'eval' && profundidade > 0) {
      const resto: TokenAnalise[] = [];
      for (let k = i + 1; k < tokens.length && !tokens[k]!.operador; k++) {
        resto.push(tokens[k]!);
      }
      if (!parsedOk || !resto.length) {
        return unparseable('Uso de eval dentro de shell exige aprovacao.');
      }
      const interno = resto.length === 1 ? resto[0]!.valor : resto.map(t => t.valor).join(' ');
      if (interno.trim()) {
        const res = analisarComandoInterno(interno, padroesCustom, profundidade + 1);
        if (res.destrutivo) return res;
      }
    }
  }

  return null;
}

function analisarComandoInterno(
  linha: string,
  padroesCustom: string[],
  profundidade: number
): ResultadoAnaliseComando {
  const texto = String(linha || '').trim();
  if (!texto) return { destrutivo: false, regra: '', motivo: '' };

  if (profundidade > MAX_PROFUNDIDADE_SHELL) {
    return {
      destrutivo: true,
      regra: 'shell-wrapper-depth',
      motivo: 'Aninhamento excessivo de comandos de shell exige aprovacao.'
    };
  }

  const parsed = tokenizarParaAnalise(texto);
  const tokens = parsed.tokens.map(t => t.valor);

  if (detectarRmRecursivoForcado(tokens)) {
    return {
      destrutivo: true,
      regra: 'rm-recursive-force',
      motivo: 'Comando rm recursivo e forcado (rm -rf / rm -r -f) detectado.'
    };
  }

  const gitHit = detectarGitDestrutivo(tokens);
  if (gitHit) {
    return { destrutivo: true, regra: gitHit.regra, motivo: gitHit.motivo };
  }

  for (const r of REGRAS_REGEX_DESTRUTIVAS) {
    if (r.re.test(texto)) {
      return { destrutivo: true, regra: r.regra, motivo: r.motivo };
    }
  }

  const shellHit = detectarShellWrapper(parsed.tokens, parsed.ok, padroesCustom, profundidade);
  if (shellHit) {
    return shellHit;
  }

  if (profundidade > 0 && !parsed.ok) {
    return {
      destrutivo: true,
      regra: 'shell-wrapper-unparseable',
      motivo: 'Comando interno de shell com sintaxe invalida ou aspas nao fechadas exige aprovacao.'
    };
  }

  if (profundidade > 0) {
    const subs = extrairSubstituicoesComando(texto);
    if (!subs.ok) {
      return {
        destrutivo: true,
        regra: 'shell-wrapper-unparseable',
        motivo: 'Substituicao de comando incompleta dentro de shell exige aprovacao.'
      };
    }
    for (const trecho of subs.trechos) {
      const resSub = analisarComandoInterno(trecho, padroesCustom, profundidade + 1);
      if (resSub.destrutivo) return resSub;
    }
  }

  const low = texto.toLowerCase();
  for (const padrao of padroesCustom) {
    const p = String(padrao || '').trim().toLowerCase();
    if (p && low.includes(p)) {
      return { destrutivo: true, regra: `custom:${p}`, motivo: `Comando corresponde ao padrao bloqueado "${padrao}".` };
    }
  }

  return { destrutivo: false, regra: '', motivo: '' };
}

export function analisarComandoDestrutivo(
  linha: string,
  padroesCustom: string[] = []
): ResultadoAnaliseComando {
  return analisarComandoInterno(linha, padroesCustom, 0);
}

export class GerenciadorAprovacaoComandos {
  private readonly pendentes = new Map<string, AprovacaoPendente>();
  private readonly ttlMs: number;

  constructor(ttlMs = 120_000) {
    this.ttlMs = ttlMs;
  }

  private limparExpiradas(): void {
    const agora = Date.now();
    for (const [id, item] of this.pendentes.entries()) {
      if (item.usado || agora > item.expiresAt) {
        this.pendentes.delete(id);
      }
    }
  }

  solicitar(input: SolicitacaoAprovacaoInput): AprovacaoPendente {
    this.limparExpiradas();
    const approvalId = `apr_${crypto.randomBytes(16).toString('hex')}`;
    const item: AprovacaoPendente = {
      approvalId,
      comando: input.comando.trim(),
      cwd: input.cwd,
      projetoId: input.projetoId,
      sessaoId: input.sessaoId,
      origem: input.origem,
      motivo: input.motivo,
      expiresAt: Date.now() + this.ttlMs,
      aprovado: false,
      usado: false
    };
    this.pendentes.set(approvalId, item);
    return { ...item };
  }

  confirmar(approvalId: string, escopo?: Pick<AprovacaoPendente, 'projetoId' | 'sessaoId'>): AprovacaoPendente | null {
    this.limparExpiradas();
    const item = this.pendentes.get(String(approvalId || '').trim());
    if (!item || item.usado || Date.now() > item.expiresAt ||
      (escopo && (item.projetoId !== escopo.projetoId || item.sessaoId !== escopo.sessaoId))) {
      return null;
    }
    item.aprovado = true;
    return { ...item };
  }

  rejeitar(approvalId: string): boolean {
    return this.pendentes.delete(String(approvalId || '').trim());
  }

  consumir(approvalId: string, comando: string, cwd: string, projetoId?: string): boolean {
    this.limparExpiradas();
    const id = String(approvalId || '').trim();
    if (!id) return false;
    const item = this.pendentes.get(id);
    if (!item || !item.aprovado || item.usado || Date.now() > item.expiresAt) {
      return false;
    }
    if (item.comando !== comando.trim() || item.cwd !== cwd) {
      return false;
    }
    if (projetoId !== undefined && item.projetoId !== projetoId) {
      return false;
    }
    item.usado = true;
    this.pendentes.delete(id);
    return true;
  }
}
