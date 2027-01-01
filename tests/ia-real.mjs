// Opt-in. Executa inferência no aparelho e mede tokens com o mesmo tokenizador.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { criarExecutorCli } from '../build-ts/src/services/cli-runner.js';
import { criarServicoPrune } from '../build-ts/src/services/prune.js';
import { criarAdaptadoresIa } from '../build-ts/src/services/ai-adapters.js';
import { criarConfigLimpa, criarEstadoConfig } from '../build-ts/src/config/settings.js';
import { AGENT_PROFILES, MOTORES_SISTEMA_BLOQUEADOS } from '../build-ts/src/config/agent-profiles.js';
import { criarCofreSegredos } from '../build-ts/src/security/secretVault.js';

const bin = fs.realpathSync(process.argv[2]);
const raiz = fs.mkdtempSync(path.join(os.tmpdir(),'ayllu-ia-real-'));
const dataDir = path.join(raiz,'dados'), cwd = path.join(raiz,'pasta');
fs.mkdirSync(cwd);
const config = criarEstadoConfig(criarConfigLimpa,criarCofreSegredos({dataDir}));
const executorCli = criarExecutorCli({homeDir:os.homedir(),dataDir,obterExtraPath:()=>''});
const prune = criarServicoPrune({pasta:path.resolve('vendor/prune'),dataDir,executor:executorCli,
  habilitado:()=>true,alvos:()=>[],mudou(){}});
try {
  await prune.verificar();
  const diag = await prune.testarCompactacao();
  assert.ok(diag.antes > diag.depois && diag.depois > 0);
  assert.equal(await prune.stats(),null);
  const scope = {projetoId:'ayllu',agenteId:'validacao'};
  const env = prune.ambienteAgente(scope);
  const bruto = path.join(raiz,'bruto'), reduzido = path.join(raiz,'reduzido');
  const saida = execFileSync(env.AYLLU_PRUNE_PYTHON, ['-I','-B',env.AYLLU_PRUNE_CLI,'run','--capture',bruto,'--',
    process.execPath,'--test','--test-reporter=tap','tests/recuperacao-real.test.js','tests/database-migration.test.js',
    'tests/delivery-recovery.test.js'], {env,timeout:60000,encoding:'utf8'});
  fs.writeFileSync(reduzido,saida);
  const original = fs.readFileSync(bruto,'utf8');
  const resumo = s=>s.match(/^# (tests|pass|fail|skipped|cancelled) \d+/gm);
  assert.match(saida,/# fail 0/);
  assert.deepEqual(resumo(saida),resumo(original));
  const medido = await prune.stats(scope);
  assert.equal(medido.raw_bytes,Buffer.byteLength(original));
  assert.equal(medido.out_bytes,Buffer.byteLength(saida));
  const tokens = f=>Number(execFileSync(bin,['tokens',f],{encoding:'utf8',timeout:30000}));
  const antes=tokens(bruto), depois=tokens(reduzido);
  console.log({diag,bytes:[medido.raw_bytes,medido.out_bytes],tokensLocais:[antes,depois],resumo:resumo(saida)});
  assert.ok(antes>depois && depois>0);
  const ad = criarAdaptadoresIa({executorCli,perfis:AGENT_PROFILES,obterConfigAgentes:config.agCfg,
    motoresBloqueados:MOTORES_SISTEMA_BLOQUEADOS,dataDir,verificarComandoDestrutivo:config.verificarComandoDestrutivo,prune});
  const pedido = 'Read this test report and return just the integer after "# pass".\n' + saida;
  const [r, falhas] = await Promise.all([pedido, 'Return just the integer after "# fail" in this test summary.\n'+resumo(saida).join('\n')].map(
    texto => ad.cli(texto,AbortSignal.timeout(60000),{comando:bin,conversa:true},cwd)
  ));
  assert.equal(falhas.texto.trim(),'0');
  const passaram=saida.match(/^# pass (\d+)/m)[1];
  assert.equal(r.texto.trim(),passaram);
  console.log('Modelo local confirmou o total por meio do adaptador CLI do Ayllu:',passaram);
} finally {
  await prune.encerrar();
  await executorCli.encerrarFilhos();
  fs.rmSync(raiz,{recursive:true,force:true});
}
