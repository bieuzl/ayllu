// Avalia a saída JSON Lines do bench-carga.mjs sem interferir no processo em curso.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as esperar } from 'node:timers/promises';

function exigir(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem);
}

export function avaliar(texto) {
  const [cabecalho,...registros] = texto.trim().split('\n').map(l=>JSON.parse(l));
  exigir(cabecalho.modo==='8h' && cabecalho.projetos===20 && cabecalho.agentes===100 &&
    cabecalho.linhasP00===100000 && new Set(cabecalho.provedoresSimulados).size===5, 'Cenário inesperado');
  const final = registros.at(-1)?.concluido !== undefined ? registros.pop() : null;
  exigir(registros.length<=480,'Excesso de rodadas');
  for (const [i,r] of registros.entries()) {
    exigir(r.rodada===i+1 && r.pico===100 && r.chamadasAcumuladas===100*r.rodada &&
      r.tokensSimuladosAcumulados===1200*r.rodada, 'Contadores inconsistentes na rodada '+(i+1));
    exigir([r.ms,r.p95Ms,r.rssMiB].every(n=>Number.isFinite(n) && n>0),'Métricas inválidas na rodada '+(i+1));
  }
  const rodadas=registros.length, tarefas=rodadas*100;
  let estado='Em andamento';
  if (final) {
    exigir(final.rodadas===rodadas && final.tarefas===tarefas && Number.isFinite(final.segundos),'Resumo incompatível');
    if (final.concluido===false) estado='Interrompido';
    else {
      exigir(final.concluido===true && final.segundos>=28800,'Duração inferior a oito horas');
      // Mesmo um processo suspenso por horas pode gravar concluido=true ao acordar.
      estado=rodadas===480 ? 'Aprovado' : 'Concluído com cobertura parcial';
    }
  }
  return {estado, rodadas, tarefas, segundos:final?.segundos,
    picoAmostrado:Math.max(0,...registros.map(r=>r.rssMiB)),
    piorP95:Math.max(0,...registros.map(r=>r.p95Ms)), final:!!final};
}

export function relatorio(r, data) {
  const fmt = n=>n.toLocaleString('pt-BR');
  return [
    '# Ayllu 3.0.0 · Ensaio de oito horas','',
    '**'+r.estado+'**','',
    'Última leitura em '+data.toLocaleString('pt-BR')+' (horário local).','',
    '| Indicador | Medição |','|---|---:|',
    '| Rodadas com 100 agentes simultâneos | '+r.rodadas+' de 480 |',
    '| Tarefas | '+fmt(r.tarefas)+' |',
    '| Tokens simulados | '+fmt(12*r.tarefas)+' |',
    '| Maior RSS amostrado ao fim de uma rodada | '+fmt(r.picoAmostrado)+' MiB |',
    '| Maior percentil 95 por rodada | '+fmt(r.piorP95)+' ms |',
    ...(r.final ? ['| Duração registrada | '+fmt(r.segundos)+' s |'] : []),'',
    'Cenário local com 20 projetos, cinco provedores simulados e um projeto de 100 mil linhas. '+
    'O relatório exige as 480 rodadas previstas, os contadores corretos e a confirmação final de pelo menos oito horas. '+
    'A duração não comprova disponibilidade dos serviços externos.',''
  ].join('\n');
}

async function executar() {
  const [entrada,saida,pid]=process.argv.slice(2);
  exigir(entrada && (!saida || path.resolve(entrada)!==path.resolve(saida)) &&
    (!pid || /^[1-9][0-9]*$/.test(pid)), 'Uso: node scripts/avaliar-carga.mjs arquivo.jsonl [resumo.md [PID]]');
  for (;;) {
    let vivo=true;
    if (pid) {
      try { process.kill(Number(pid),0); }
      catch (e) { if (e.code!=='ESRCH') throw e; vivo=false; }
    }
    const texto=fs.readFileSync(entrada,'utf8');
    const r=avaliar(pid && vivo ? texto.slice(0,texto.lastIndexOf('\n')+1) : texto);
    if (!r.final && !vivo) r.estado='Interrompido sem registro final';
    else if (!r.final && Date.now()-fs.statSync(entrada).mtimeMs>180000) r.estado='Sem nova rodada há mais de três minutos';
    const resumo=relatorio(r,new Date());
    if (saida) {
      const temp=saida+'.'+process.pid+'.tmp';
      fs.writeFileSync(temp,resumo,{mode:0o600,flag:'wx'});
      fs.renameSync(temp,saida);
    }
    if (r.final || !vivo || !pid) {
      console.log(resumo);
      if (r.estado!=='Aprovado') process.exitCode=(!r.final && vivo)?2:1;
      return;
    }
    await esperar(30000);
  }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) await executar();
