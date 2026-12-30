// Uma chamada opt-in por sessão autorizada. Sem arquivos do projeto, só texto público.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import { criarExecutorCli } from '../build-ts/src/services/cli-runner.js';
import { criarAdaptadoresIa } from '../build-ts/src/services/ai-adapters.js';
import { criarConfigLimpa, criarEstadoConfig } from '../build-ts/src/config/settings.js';
import { AGENT_PROFILES, MOTORES_SISTEMA_BLOQUEADOS } from '../build-ts/src/config/agent-profiles.js';
import { criarCofreSegredos } from '../build-ts/src/security/secretVault.js';
import { consultarCotasCodex } from '../build-ts/src/services/codex-usage.js';
const ids = [...new Set(process.argv.slice(2))];
if (!ids.length || ids.some(id=>!['codex','agy'].includes(id))) throw new Error('Escolha codex e/ou agy com cota incluída.');
const raiz = fs.mkdtempSync(path.join(os.tmpdir(),'ayllu-inferencia-'));
const dataDir = path.join(raiz,'dados'), cwd = path.join(raiz,'vazio');
fs.mkdirSync(cwd);
fs.mkdirSync(dataDir);
const cfg = criarEstadoConfig(criarConfigLimpa,criarCofreSegredos({dataDir}));
const executorCli = criarExecutorCli({homeDir:os.homedir(),dataDir,obterExtraPath:()=>''});
const ad = criarAdaptadoresIa({executorCli,perfis:AGENT_PROFILES,obterConfigAgentes:cfg.agCfg,
  motoresBloqueados:MOTORES_SISTEMA_BLOQUEADOS,dataDir,verificarComandoDestrutivo:cfg.verificarComandoDestrutivo});
try {
  const aptos = [];
  for (const id of ids) {
    const {bin}=ad.resolverCli({cliId:id});
    if (!bin) throw new Error('CLI ausente: '+id);
    let cotas = [];
    if (id==='codex') {
      const conta = spawnSync(bin,['login','status'],{cwd,encoding:'utf8',timeout:15000});
      if (conta.status!==0 || !(conta.stdout+conta.stderr).includes('ChatGPT')) throw new Error('Confira o tipo de conta do Codex.');
      const limites = await consultarCotasCodex(executorCli,bin,cwd,executorCli.montarEnvCli());
      cotas = limites.filter(l=>l.id.startsWith('codex-')).map(l=>l.fracao);
    } else {
      const uso=execFileSync(bin,['usage'],{cwd,encoding:'utf8',timeout:15000});
      cotas = [...uso.matchAll(/Remaining\s+(\d+(?:\.\d+)?)%/g)].map(m=>Number(m[1])/100);
    }
    if (cotas.length<2 || !cotas.every(x=>x>0.05)) {console.log(id,'cota indisponível ou baixa');process.exitCode=1;continue;}
    aptos.push(id);
  }
  if (process.env.AYLLU_INFERENCIA_REAL==='1') {
    const arquivo=process.env.AYLLU_TAP_PUBLICO;
    const entrada=arquivo ? fs.readFileSync(arquivo,'utf8') : '';
    if (arquivo && (!entrada.startsWith('TAP version 13') || entrada.length>2000 || !entrada.includes('# pass 7'))) throw new Error('Confira o TAP público.');
    const prompt=arquivo ? 'No tools. Return only the integer after "# pass" in the TAP output.\n'+entrada :
      'No tools. Return only the decimal integer: how many minutes are in 8 hours?';
    const resultados = await Promise.allSettled(aptos.map(async id => {
      const r = await ad.cli(prompt,
        AbortSignal.timeout(60000),{cliId:id,conversa:true},cwd);
      if (r.texto.trim()!==(arquivo?'7':'480')) throw new Error('Resposta divergente');
      console.log(id,'resposta confirmada',r.estimado?'sem uso medido':r.tokens+' tokens informados');
    }));
    resultados.forEach((r,i)=>{if(r.status==='rejected'){
      console.log(aptos[i],r.reason?.name,String(r.reason?.message).split('\n')[0].slice(0,130));process.exitCode=1;
    }});
  } else console.log('Com cota disponível:',aptos);
} finally {await executorCli.encerrarFilhos();fs.rmSync(raiz,{recursive:true,force:true});}
