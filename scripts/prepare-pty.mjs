import { chmodSync, existsSync } from 'node:fs';

// O tarball do node-pty 1.1.0 distribui o helper macOS sem o bit executável.
// Corrigir antes do empacotamento e da assinatura, também em desenvolvimento.
if (process.platform === 'darwin') {
  for (const arch of ['arm64', 'x64']) {
    const helper = new URL(`../node_modules/node-pty/prebuilds/darwin-${arch}/spawn-helper`, import.meta.url);
    if (existsSync(helper)) chmodSync(helper, 0o755);
  }
}
