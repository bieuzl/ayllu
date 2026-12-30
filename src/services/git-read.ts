import { execFile } from 'node:child_process';
import { devNull } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { ehExecutavel } from './cli-runner.js';

const executar = promisify(execFile);

export function repositorioGitHub(remoto: string) {
  const partes = remoto.match(/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([a-zA-Z0-9][\w-]{0,38})\/([\w.-]{1,100}?)(?:\.git)?\/?$/);
  if (!partes?.[2] || /^\.+$|^\.git$/i.test(partes[2])) throw new Error('Configure o remoto origin como um repositório GitHub.');
  return partes[1] + '/' + partes[2];
}

// Ambiente mínimo e nenhum transporte Git, inclusive ao abrir clones parciais.
// Os consumidores passam argumentos fixos, nunca comandos vindos da sala.
export function criarLeituraGitLocal(cwd: string, signal?: AbortSignal) {
  const env: NodeJS.ProcessEnv = { GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '' };
  for (const k of ['HOME', 'USERPROFILE', 'SystemRoot', 'LOCALAPPDATA', 'XDG_CONFIG_HOME']) env[k] = process.env[k];
  // No Windows a busca implícita de executáveis pode começar na pasta do projeto.
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(p =>
    path.isAbsolute(p) && p !== cwd && !p.startsWith(cwd + path.sep));
  const bin = dirs.map(dir => path.join(dir, process.platform === 'win32' ? 'git.exe' : 'git')).find(ehExecutavel);
  if (!bin) throw new Error('Git indisponível.');
  env.PATH = dirs.join(path.delimiter);
  return async (pasta: string, args: readonly string[]) => {
    const { stdout } = await executar(bin, [
      '--no-optional-locks', '--no-replace-objects', '-c', 'core.fsmonitor=false',
      '-c', 'core.untrackedCache=false', '-c', 'core.hooksPath=' + devNull, ...args
    ], { cwd: pasta, env, windowsHide: true, timeout: 1500, maxBuffer: 2 * 1024 * 1024, signal });
    return stdout;
  };
}
