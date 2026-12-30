import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const cli = createRequire(import.meta.url).resolve('electron-builder/cli.js');
// O makensis legado não roda em Apple Silicon. No Windows use o pacote nativo padrão.
const host = process.platform === 'darwin' && process.arch === 'arm64'
  ? ['--config.toolsets.nsis=1.2.1'] : [];
execFileSync(process.execPath,[cli,'--win','--x64','--publish','never',...host,...process.argv.slice(2)],{stdio:'inherit'});
