// Cada cenário usa um perfil descartável. Execute em série para não disputar
// foco, memória e CPU entre os pares de janelas do Electron.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const desktop = process.argv.includes('--electron');
const chrome = ['espacos', 'foto-perfil', 'atlas-keyboard', 'chat-controls', 'onboarding-flow', 'tools-controls', 'ui-audit', 'updates', 'monitor'];
const electron = ['launch', 'conta', 'navegacao', 'agent-choice', 'usage-rest', 'desktop-terminal', 'background', 'delivery-review', 'atlas', 'mcp', 'shared', 'room-resume', 'github-invite'];
const casos = (desktop ? electron : chrome).map(nome => ({ nome }));
if (desktop) {
  for (const direto of ['0', '1']) {
    for (const modo of ['codigo', 'inspecao', 'coordenacao', 'delegacao']) {
      casos.push({ nome: 'shared-code', direto, modo });
    }
  }
}

const falhas = [];
for (const { nome, direto, modo } of casos) {
  const env = { ...process.env };
  if (desktop) env.AYLLU_TEST_DESKTOP = '1';
  // O modo demonstração deixa janelas abertas de propósito. Uma suíte precisa terminar.
  delete env.AYLLU_CODIGO_DEMO;
  if (modo) {
    env.AYLLU_CODIGO_DIRETO = direto;
    for (const opcao of ['inspecao', 'coordenacao', 'delegacao']) {
      env['AYLLU_' + opcao.toUpperCase()] = modo === opcao ? '1' : '0';
    }
  }
  const titulo = modo ? modo + (direto === '1' ? ' · sala direta' : ' · servidor local') : nome;
  console.log('\nAyllu · ' + titulo);
  const resultado = spawnSync(process.execPath, ['--test', 'tests/' + nome + '.playwright.mjs'], {
    cwd, env, stdio: 'inherit'
  });
  if (resultado.error) throw resultado.error;
  if (resultado.signal) process.exit(1);
  if (resultado.status !== 0) falhas.push(titulo);
}
console.log('\nAyllu · ' + casos.length + ' grupos · ' + falhas.length + ' com falha');
if (falhas.length) {
  console.error(falhas.join('\n'));
  process.exitCode = 1;
}
