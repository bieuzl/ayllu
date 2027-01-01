import { instalarGrokMac } from './grok-install.js';
import { AGENT_PROFILES, CATALOGO_CLIS } from '../config/agent-profiles.js';
import type { criarEstadoConfig } from '../config/settings.js';
import type { criarExecutorCli } from './cli-runner.js';

interface StatusCliAuth {
  instalado: boolean;
  logado: boolean;
  conta: string;
  detalhe: string;
}

interface StatusInstalacao {
  id: string;
  estado: 'instalando' | 'cancelado' | 'concluido' | 'erro';
  detalhe: string;
}

interface DependenciasCli {
  executorCli: ReturnType<typeof criarExecutorCli>;
  config: Pick<ReturnType<typeof criarEstadoConfig>, 'perfis' | 'agCfg'>;
  dataDir: string;
  instalarGrok?: ((signal: AbortSignal, progresso: (bytes: number) => void) => Promise<void>) | null;
}

function mensagemErro(erro: unknown) {
  return erro instanceof Error ? erro.message : String(erro);
}

export function criarFerramentasCli({
  executorCli, config, dataDir,
  instalarGrok = process.platform === 'darwin' && process.arch === 'arm64' ? (signal, progresso) => instalarGrokMac(signal, undefined, undefined, progresso) : null
}: DependenciasCli) {
  const { perfis, agCfg } = config;
  const {
    montarEnvCli, procurarBinarioNoSistema, procurarBinarioComAliases, extrairVersaoBinario,
    spawnSeguro, execFileSeguro, pararProcesso, executarCliTextoEstrito
  } = executorCli;
  const instalacoesAtivas = new Map<string, { parar: () => void }>();

  function comandoInstalacao(item: typeof CATALOGO_CLIS[number]) {
    if (item.id === 'grok' && instalarGrok && !procurarBinarioNoSistema('bun')) {
      return 'Download do GitHub · superagent-ai/grok-cli · SHA-256 verificado antes de instalar em ~/.grok/bin';
    }
    return item.installCmd || '';
  }

  let clisDetectadas = CATALOGO_CLIS.map(item => {
    const pf = perfis()[item.id];
    const cmdAlvo = pf?.comando || item.comando;
    const caminho = procurarBinarioNoSistema(cmdAlvo);
    return {
      id: item.id, nome: item.nome, comando: cmdAlvo, categoria: item.categoria,
      installCmd: comandoInstalacao(item), instalado: Boolean(caminho), caminho, versao: '',
      presetArgs: Array.isArray(pf?.args) ? [...pf.args] : [...item.presetArgs],
      descricao: pf?.descricao || item.descricao
    };
  });

  async function escanearClisSistema() {
    const mapa = perfis();
    const acPrefs = agCfg().preferencias || {};
    clisDetectadas = await Promise.all(CATALOGO_CLIS.map(async item => {
      const pf = mapa[item.id];
      const pref = acPrefs[item.id];
      const cmdAlvo = pref?.comando || pf?.comando || item.comando;
      const found = procurarBinarioComAliases(cmdAlvo, item.aliases);
      const instalado = Boolean(found.caminho);
      return {
        id: item.id, nome: item.nome, comando: found.comando || cmdAlvo, categoria: item.categoria,
        installCmd: comandoInstalacao(item),
        instalado, caminho: found.caminho, versao: found.caminho ? await extrairVersaoBinario(found.caminho) : '',
        presetArgs: Array.isArray(pf?.args) ? [...pf.args] : [...item.presetArgs],
        descricao: pf?.descricao || item.descricao
      };
    }));
    return clisDetectadas;
  }
  async function checarCliAuth(comando: string, args: string[]): Promise<StatusCliAuth> {
    const bin = procurarBinarioNoSistema(comando);
    if (!bin) return { instalado: false, logado: false, conta: '', detalhe: '' };
    return new Promise(resolve => {
      execFileSeguro(bin, args, { timeout: 3500, env: montarEnvCli() }, (err, out, errOut) => {
        const txt = `${out || ''}\n${errOut || ''}`.trim();
        const logado = !err && /logged in/i.test(txt);
        const mAcc = txt.match(/account\s+([^\s(]+)/i) || txt.match(/as\s+([^\s(]+)/i);
        resolve({ instalado: true, logado, conta: mAcc?.[1] || '', detalhe: txt.split(/\r?\n/)[0]?.slice(0, 100) || '' });
      });
    });
  }

  function abrirPastaNoSistema(wdAlvo: string) {
    const bin = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'linux' ? 'xdg-open' : 'open';
    return new Promise<void>((resolve, reject) => {
      execFileSeguro(bin, [wdAlvo], { cwd: wdAlvo, env: montarEnvCli(), timeout: 10000 }, erro => {
        // O Explorer também retorna 1 ao encaminhar a abertura para a instância já ativa.
        if (!erro || (process.platform === 'win32' && erro.code === 1)) resolve();
        else reject(erro);
      });
    });
  }

  async function abrirPastaNoApp(wdAlvo: string, app: string) {
    if (app === 'finder') return abrirPastaNoSistema(wdAlvo);
    const mapaEdit: Record<string, [string, string]> = { vscode: ['code', 'Visual Studio Code'], cursor: ['cursor', 'Cursor'], zed: ['zed', 'Zed'] };
    const opcoes = { timeout: 10000 };
    if (process.platform === 'win32') {
      if (app === 'terminal') {
        const wt = procurarBinarioNoSistema('wt');
        if (wt) return executarCliTextoEstrito(wdAlvo, wt, ['-d', wdAlvo], opcoes);
        return executarCliTextoEstrito(wdAlvo, process.env.ComSpec || 'cmd.exe', ['/c', 'start', '""', '/D', wdAlvo, 'cmd.exe'], opcoes);
      }
      const info = mapaEdit[app];
      if (!info) throw new Error('Editor inválido');
      const bin = procurarBinarioNoSistema(info[0]);
      if (bin) return executarCliTextoEstrito(wdAlvo, bin, [wdAlvo], opcoes);
      throw new Error(`${info[1]} não encontrado no PATH do Windows`);
    }
    if (process.platform === 'linux') {
      if (app === 'terminal') {
        const termBin = procurarBinarioNoSistema('x-terminal-emulator') || procurarBinarioNoSistema('gnome-terminal') || procurarBinarioNoSistema('konsole');
        if (!termBin) throw new Error('Emulador de terminal não encontrado no PATH');
        return executarCliTextoEstrito(wdAlvo, termBin, ['--working-directory', wdAlvo], opcoes);
      }
      const info = mapaEdit[app];
      if (!info) throw new Error('Editor inválido');
      const bin = procurarBinarioNoSistema(info[0]);
      if (bin) return executarCliTextoEstrito(wdAlvo, bin, [wdAlvo], opcoes);
      throw new Error(`${info[1]} não encontrado no PATH`);
    }
    if (app === 'terminal') return executarCliTextoEstrito(wdAlvo, 'open', ['-a', 'Terminal', wdAlvo], opcoes);
    const info = mapaEdit[app];
    if (!info) throw new Error('Editor inválido');
    const bin = procurarBinarioNoSistema(info[0]);
    if (bin) return executarCliTextoEstrito(wdAlvo, bin, [wdAlvo], opcoes);
    return executarCliTextoEstrito(wdAlvo, 'open', ['-a', info[1], wdAlvo], opcoes);
  }

  function instalarAgenteCli(id: string, publicar: (status: StatusInstalacao) => void, notificarAtualizacao: () => void) {
    const profile = AGENT_PROFILES[id];
    if (!profile || !Object.hasOwn(AGENT_PROFILES, id)) {
      publicar({ id, estado: 'erro', detalhe: 'Agente desconhecido.' });
      return;
    }
    if (instalacoesAtivas.has(id)) {
      publicar({ id, estado: 'instalando', detalhe: 'Instalação já em andamento…' });
      return;
    }
    if (!profile.installSpec) {
      publicar({ id, estado: 'erro', detalhe: profile.installCmd || 'Instalação manual necessária.' });
      return;
    }
    const bin = procurarBinarioNoSistema(profile.installSpec.cmd);
    const baixarGrok = !bin && id === 'grok' ? instalarGrok : null;
    if (!bin && !baixarGrok) {
      publicar({ id, estado: 'erro', detalhe: id === 'grok'
        ? 'Bun ausente. Instale o Bun (bun.sh) ou o Grok CLI pelo guia do Superagent e busque as CLIs novamente.'
        : `Gerenciador "${profile.installSpec.cmd}" não encontrado no PATH.` });
      return;
    }
    publicar({ id, estado: 'instalando', detalhe: baixarGrok
      ? 'Conectando ao GitHub para baixar o Grok…'
      : `Instalando ${profile.nome}… Limite de 3 minutos.` });
    try {
      const controller = new AbortController();
      const proc = baixarGrok ? null : spawnSeguro(bin, profile.installSpec.args, { cwd: dataDir, env: montarEnvCli(), entrada: '' });
      let avisoEm = 0;
      let inativo: ReturnType<typeof setTimeout> | undefined;
      const rec = {
        parar() {
          clearTimeout(timer);
          clearTimeout(inativo);
          instalacoesAtivas.delete(id);
          if (proc) void pararProcesso(proc);
          else controller.abort();
        }
      };
      // Em redes lentas o binário pode levar mais de dez minutos. Cada bloco
      // recebido renova o prazo de inatividade, sem perder o limite absoluto.
      const minutos = baixarGrok ? 120 : 3;
      const timer = setTimeout(() => {
        rec.parar();
        publicar({ id, estado: 'erro', detalhe: `A instalação excedeu ${minutos} minutos. Verifique a conexão e busque as CLIs antes de tentar novamente.` });
      }, minutos * 60_000);
      instalacoesAtivas.set(id, rec);
      const finalizar = (estado: StatusInstalacao['estado'], detalhe: string) => {
        if (instalacoesAtivas.get(id) !== rec) return;
        clearTimeout(timer);
        clearTimeout(inativo);
        instalacoesAtivas.delete(id);
        publicar({ id, estado, detalhe });
      };
      const verificar = async () => {
        clearTimeout(inativo);
        if (instalacoesAtivas.get(id) !== rec) return;
        publicar({ id, estado: 'instalando', detalhe: `Verificando ${profile.bin} no PATH…` });
        try {
          const lista = await escanearClisSistema();
          if (instalacoesAtivas.get(id) !== rec) return;
          notificarAtualizacao();
          if (lista.some(item => item.id === id && item.instalado)) finalizar('concluido', 'Instalado');
          else finalizar('erro', `O instalador terminou, mas “${profile.bin}” não foi encontrado. Informe o caminho em Comando e busque novamente.`);
        } catch (e) {
          finalizar('erro', `Falha na verificação: ${mensagemErro(e)}`);
        }
      };
      if (baixarGrok) {
        const semDados = () => {
          rec.parar();
          publicar({ id, estado: 'erro', detalhe: 'Sem dados do GitHub há 45 segundos. Confira a conexão e tente novamente.' });
        };
        inativo = setTimeout(semDados, 45_000);
        void baixarGrok(controller.signal, bytes => {
          if (instalacoesAtivas.get(id) !== rec) return;
          clearTimeout(inativo);
          inativo = setTimeout(semDados, 45_000);
          const agora = Date.now();
          if (agora < avisoEm) return;
          avisoEm = agora + 1500;
          publicar({ id, estado: 'instalando', detalhe: `Baixando Grok do GitHub · ${(bytes / 1e6).toFixed(1)} MB recebidos` });
        }).then(verificar).catch(e => finalizar('erro', mensagemErro(e)));
        return;
      }
      if (!proc) return;
      let out = '', err = '';
      proc.stdout.on('data', chunk => { out = (out + chunk).slice(-4096); });
      proc.stderr.on('data', chunk => { err = (err + chunk).slice(-4096); });
      proc.on('error', e => finalizar('erro', e.message));
      proc.on('close', async (code, signal) => {
        if (instalacoesAtivas.get(id) !== rec) return;
        if (code !== 0) {
          const linhas = (err || out).trim().split(/\r?\n/).filter(Boolean);
          const motivo = linhas.find(l => /EACCES|ENOTFOUND|ETIMEDOUT|E404|permission denied|error:/i.test(l)) || linhas.pop();
          finalizar('erro', motivo?.slice(0, 180) || `Falha na instalação (${signal || code})`);
          return;
        }
        await verificar();
      });
    } catch (e) {
      instalacoesAtivas.delete(id);
      publicar({ id, estado: 'erro', detalhe: mensagemErro(e) });
    }
  }

  function cancelarInstalacaoCli(id: string, publicar: (status: StatusInstalacao) => void) {
    const rec = instalacoesAtivas.get(id);
    if (rec) {
      rec.parar();
      publicar({ id, estado: 'cancelado', detalhe: 'Cancelado' });
    }
  }

  function encerrarInstalacoesCli() {
    for (const rec of instalacoesAtivas.values()) rec.parar();
  }

  function obterClisDetectadas() { return clisDetectadas; }

  return { obterClisDetectadas, escanearClisSistema, checarCliAuth, abrirPastaNoApp, instalarAgenteCli, cancelarInstalacaoCli, encerrarInstalacoesCli };
}
