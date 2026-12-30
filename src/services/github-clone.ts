import { lstat, mkdtemp, realpath, rename, rm } from 'node:fs/promises';
import type { Stats } from 'node:fs';
import { devNull, homedir } from 'node:os';
import path from 'node:path';
import { publicacaoCodigo } from '../../collaboration/codigo.js';
import { obterRaizesSensiveisSistema, resolverCaminhoSeguro } from '../security/pathGuard.js';
import { criarExecutorCli } from './cli-runner.js';
import type { ConfigGithubEquipe } from './team-github.js';

export class ErroCloneGithub extends Error {}

interface OpcoesClone {
  repositorio: string;
  destino: string;
  config?: ConfigGithubEquipe;
  signal: AbortSignal;
  bloqueadas?: readonly string[];
  localizar?: (nome: 'git' | 'gh') => string | undefined;
}

const conflito = 'Já existe uma pasta ou arquivo com esse nome. Escolha outra pasta ou adicione a cópia local.';
const falha = 'Não foi possível clonar. Confira a conexão, o nome do repositório e a permissão de leitura no GitHub.';

async function conferirLivre(pasta: string) {
  try { await lstat(pasta); }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw new ErroCloneGithub('Não foi possível verificar a pasta de destino.');
  }
  throw new ErroCloneGithub(conflito);
}

// Só recebe o nome validado da sala. Credenciais e pasta vêm do computador do convidado.
export async function clonarGithub({ repositorio, destino, config, signal, bloqueadas = [], localizar }: OpcoesClone): Promise<string> {
  const valido = publicacaoCodigo.shape.repositorio.safeParse(repositorio);
  const nome = valido.success && valido.data.split('/')[1];
  if (!nome || nome.startsWith('.') || nome.endsWith('.') ||
      /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(nome)) {
    throw new ErroCloneGithub('Identificador de repositório inválido para a clonagem.');
  }
  if (!path.isAbsolute(destino)) throw new ErroCloneGithub('Escolha uma pasta local no computador.');
  const pasta = resolverCaminhoSeguro(nome, destino, { blockedRoots: obterRaizesSensiveisSistema([...bloqueadas]) });
  if (!pasta.realRoot || !pasta.realPath || pasta.relPath !== nome) {
    throw new ErroCloneGithub('Escolha uma pasta acessível fora dos diretórios protegidos.');
  }
  const final = pasta.realPath;
  await conferirLivre(final);
  const executor = criarExecutorCli({ homeDir: homedir(), obterExtraPath: () => '' });
  const caminho = localizar ?? executor.procurarBinarioNoSistema;
  const git = caminho('git');
  if (!git || !path.isAbsolute(git)) throw new ErroCloneGithub('Instale o Git para clonar este projeto.');

  const limite = AbortSignal.timeout(10 * 60_000);
  const sinal = AbortSignal.any([signal, limite]);
  const executar = (bin: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) =>
    new Promise<string>((resolve, reject) => executor.execFileSeguro(
      bin, args, { cwd, env, signal: sinal, maxBuffer: 128 * 1024 },
      (erro, saida) => erro ? reject(new ErroCloneGithub(falha)) : resolve(saida.trim())
    ));
  const ambiente: NodeJS.ProcessEnv = {
    PATH: executor.montarEnvCli().PATH?.split(path.delimiter).filter(path.isAbsolute).join(path.delimiter)
  };
  for (const k of ['SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'PATHEXT']) {
    if (process.env[k]) ambiente[k] = process.env[k];
  }
  let temporaria: string | undefined, identidade: Stats | undefined;
  // O destino pode ser uma pasta sincronizada. Não publique ou apague uma
  // árvore que outro processo colocou no lugar da nossa durante o clone.
  async function mesmaPasta() {
    if (!temporaria || !identidade) return false;
    const atual = await lstat(temporaria);
    return atual.isDirectory() && atual.dev === identidade.dev && atual.ino === identidade.ino &&
      await realpath(temporaria) === temporaria;
  }
  try {
    sinal.throwIfAborted();
    temporaria = await mkdtemp(path.join(pasta.realRoot, '.ayllu-clone-'));
    identidade = await lstat(temporaria);
    const copia = path.join(temporaria, 'copia');
    let token = config?.token;
    if (config?.metodo === 'cli') {
      const gh = caminho('gh');
      if (!gh || !path.isAbsolute(gh)) throw new ErroCloneGithub('Conecte o GitHub CLI ou configure um token em Integrações.');
      const env: NodeJS.ProcessEnv = { ...ambiente, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' };
      for (const k of ['HOME','USERPROFILE','APPDATA','LOCALAPPDATA','XDG_CONFIG_HOME','GH_CONFIG_DIR','GH_TOKEN','GITHUB_TOKEN']) {
        if (process.env[k]) env[k] = process.env[k];
      }
      token = await executar(gh, ['auth','token','--hostname','github.com'], temporaria, env).catch(() => {
        throw new ErroCloneGithub('Entre no GitHub CLI para continuar.');
      });
    }
    if (config && (!token || token.length > 400 || !/^[\x21-\x7e]+$/.test(token))) {
      throw new ErroCloneGithub('Reconecte sua conta do GitHub.');
    }

    // Perfil vazio também evita .netrc e a reescrita de URLs via insteadOf.
    const env: NodeJS.ProcessEnv = {
      ...ambiente, HOME: temporaria, USERPROFILE: temporaria, XDG_CONFIG_HOME: temporaria,
      GIT_CEILING_DIRECTORIES: pasta.realRoot, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: devNull,
      GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: 'https', GIT_LFS_SKIP_SMUDGE: '1'
    };
    const url = 'https://github.com/' + repositorio + '.git';
    const opcoes = ['-c','core.hooksPath=' + devNull, '-c','credential.helper=', '-c','http.followRedirects=false'];
    // Somente na chamada de rede. Nunca em argumentos, origem, configuração gravada ou saída de erro.
    const auth = token ? {
      GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.https://github.com/.extraHeader',
      GIT_CONFIG_VALUE_0: 'Authorization: Basic ' + Buffer.from('x-access-token:' + token).toString('base64')
    } : {};
    await executar(git, [...opcoes, 'clone','--quiet','--template=','--no-recurse-submodules','--',url,'copia'],
      temporaria, { ...env, ...auth });
    if (!await mesmaPasta() || !(await lstat(copia)).isDirectory() || !(await lstat(path.join(copia, '.git'))).isDirectory() ||
        await executar(git, ['config','--local','--get','remote.origin.url'], copia, env) !== url) {
      throw new ErroCloneGithub('A origem do clone não corresponde ao convite.');
    }
    await conferirLivre(final);
    sinal.throwIfAborted();
    await rename(copia, final);
    return final;
  } catch (e) {
    if (signal.aborted) throw new ErroCloneGithub('Clonagem cancelada.');
    if (limite.aborted) throw new ErroCloneGithub('Tempo de clonagem excedido. Confira a conexão e tente novamente.');
    if (e instanceof ErroCloneGithub) throw e;
    throw new ErroCloneGithub('Confira o espaço em disco e a permissão de escrita na pasta de destino.');
  } finally {
    if (temporaria && await mesmaPasta().catch(() => false)) {
      await rm(temporaria, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    }
  }
}
