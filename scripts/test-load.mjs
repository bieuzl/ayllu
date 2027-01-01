// A fila e os sockets rodam no Node do servidor. O terminal usa o runtime
// do Electron. No Linux, a libuv do Node 22 pode sinalizar EOF após uma
// leitura parcial de um PTY quando POLLHUP e POLLIN chegam juntos.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

function testar(bin, args, env=process.env) {
  const resultado = spawnSync(bin,['--test', ...args], {stdio:'inherit',env});
  if (resultado.error) throw resultado.error;
  if (resultado.status !== 0) process.exit(resultado.status ?? 1);
}

if (process.platform === 'linux') {
  testar(process.execPath,['--test-concurrency=1','--test-skip-pattern=seis PTYs','tests/carga-filas.mjs','tests/carga-fluxo.mjs']);
  const electron = createRequire(import.meta.url)('electron');
  testar(electron,['--test','--test-name-pattern=seis PTYs','tests/carga-fluxo.mjs'],{...process.env,ELECTRON_RUN_AS_NODE:'1'});
} else {
  testar(process.execPath,['--test-concurrency=1','tests/carga-filas.mjs','tests/carga-fluxo.mjs']);
}
