import type { DatabaseSync } from 'node:sqlite';
import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { chaveEscopo, type EscopoPrune } from './prune.js';

function dia(d: Date) {
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
}

// Lê só os contadores do fim de cada arquivo. Limites valem para a consulta inteira.
async function lerPrune(dir: string, escopos: EscopoPrune[], desde: number, ate: number) {
  let restante = 8 * 1024 * 1024, parcial = false;
  const linhas = [];
  const pasta = path.join(dir,'prune-stats-agentes');
  const conhecidos = new Map(escopos.map(e=>[chaveEscopo(e)+'.jsonl',e]));
  const arquivos: string[] = [];
  try {
    if ((await fs.lstat(pasta)).isDirectory()) {
      for await (const arq of await fs.opendir(pasta)) {
        if (!/^[0-9a-f]{64}\.jsonl$/.test(arq.name)) continue;
        if (arquivos.length>=512) { parcial=true; break; }
        arquivos.push(arq.name);
      }
    } else parcial=true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') parcial=true;
  }
  for (const arq of ['', ...arquivos.sort()]) {
    const escopo = conhecidos.get(arq);
    if (!restante) { parcial = true; break; }
    const nome = arq ? path.join(pasta,arq) : path.join(dir,'prune-stats.jsonl');
    let arquivo;
    try {
      if (!(await fs.lstat(nome)).isFile()) { parcial = true; continue; }
      arquivo = await fs.open(nome, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
      const stat = await arquivo.stat();
      if (!stat.isFile()) continue;
      const tamanho = Math.min(restante,stat.size,1024*1024);
      restante -= tamanho;
      const buf = Buffer.alloc(tamanho);
      const {bytesRead} = await arquivo.read(buf,0,tamanho,stat.size-tamanho);
      const regs = buf.toString('utf8',0,bytesRead).split('\n');
      if (tamanho < stat.size) { parcial = true; regs.shift(); }
      let saldo = 0, execucoes = 0;
      for (const reg of regs) {
        if (!reg) continue;
        try {
          const {ts,raw_bytes:antes,out_bytes:depois} = JSON.parse(reg);
          if (![ts,antes,depois].every(v=>Number.isSafeInteger(v) && v>=0)) { parcial = true; continue; }
          if (ts * 1000 < desde || ts * 1000 > ate) continue;
          saldo += antes-depois;
          execucoes++;
        } catch { parcial = true; }
      }
      if (execucoes) linhas.push({...escopo, bytes: Math.max(0,saldo), execucoes});
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') parcial = true;
    } finally { await arquivo?.close(); }
  }
  return {linhas, parcial};
}

export function criarHistoricoUso(db: DatabaseSync, dir: string, agora = () => new Date()) {
  db.exec('CREATE TABLE IF NOT EXISTS historico_uso (dia TEXT, projeto TEXT, agente TEXT, conta TEXT, informados INTEGER NOT NULL, estimados INTEGER NOT NULL, PRIMARY KEY(dia,projeto,agente,conta)) STRICT');
  const salvar = db.prepare('INSERT INTO historico_uso VALUES(?,?,?,?,?,?) ON CONFLICT(dia,projeto,agente,conta) DO UPDATE SET informados=informados+excluded.informados, estimados=estimados+excluded.estimados');
  const consulta = db.prepare('SELECT * FROM historico_uso WHERE dia BETWEEN ? AND ? ORDER BY dia DESC LIMIT 10001');
  let parcial = false, ultimo = '', geracao = 0;
  function registrar(projeto: string, agente: string, conta: string, tokens: number, estimado: boolean) {
    if (!Number.isSafeInteger(tokens) || tokens<=0) return;
    try {
      const hoje = agora(), chave = dia(hoje);
      salvar.run(chave,projeto,agente,conta,estimado ? 0 : tokens,estimado ? tokens : 0);
      if (ultimo !== chave) {
        db.prepare('DELETE FROM historico_uso WHERE dia < ?').run(dia(new Date(hoje.getFullYear(),hoje.getMonth(),hoje.getDate()-29)));
        ultimo = chave;
      }
    } catch { parcial = true; }
  }
  async function listar(dias: 1 | 7 | 30, escopos: EscopoPrune[]) {
    const id = geracao, hoje = agora();
    const inicio = new Date(hoje.getFullYear(),hoje.getMonth(),hoje.getDate()-dias+1);
    const registros = consulta.all(dia(inicio),dia(hoje));
    const prune = await lerPrune(dir,escopos,inicio.getTime(),hoje.getTime());
    if (id !== geracao) throw new Error('Histórico redefinido.');
    return {registros: registros.slice(0,10000), prune, parcial: parcial || registros.length>10000 || prune.parcial};
  }
  function limpar() { geracao++; db.exec('DELETE FROM historico_uso'); parcial = false; }
  return {registrar,listar,limpar};
}
