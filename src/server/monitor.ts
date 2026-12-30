import http from 'node:http';
import { prepararSocket } from './private-socket.js';
import type { ProjetoRuntime } from '../services/project-runtime.js';

type Projeto = Pick<ProjetoRuntime,'rodando'|'fila'|'revisaoAtiva'|'A'>;

export function resumoMonitor(projetos: Iterable<Projeto>) {
  return Array.from(projetos, p => {
    const agentes = Object.values(p.A);
    return {
      executando: Boolean(p.rodando),
      revisao: Boolean(p.revisaoAtiva),
      fila: p.fila.length,
      ativos: agentes.filter(a=>a.estado==='trabalhando').length,
      descanso: agentes.filter(a=>a.estado==='dormindo').length,
      agentes: agentes.length,
      tokens: agentes.reduce((s,a)=>s+a.usados,0),
      estimados: agentes.reduce((s,a)=>s+(a.tokensEstimados || 0),0)
    };
  });
}

const pagina = `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Ayllu · Monitor</title>
<style>body{background:#141517;color:#f1f0ec;font:16px/1.45 system-ui;margin:24px auto;max-width:560px;padding:0 20px}
h1{font-size:22px}article{padding:15px 0;border-top:1px solid #37383a;white-space:pre-line}strong{color:#f0bc73}
p{color:#c2c5c6;font-size:14px}button{background:#303133;border:1px solid #595b5e;border-radius:8px;color:inherit;padding:9px 14px;font:inherit}</style>
<h1>Ayllu · Monitor</h1><p>Somente leitura · Totais da sessão, incluindo estimativas</p>
<button>Atualizar</button><p role="status"></p><main></main><script src="/monitor.js"></script></html>`;
const script = `
const main = document.querySelector('main'), statusEl = document.querySelector('[role=status]');
const botao = document.querySelector('button');
async function atualizar() {
  if (botao.disabled || document.hidden) return;
  botao.disabled = true;
  try {
    const r = await fetch('/estado',{signal:AbortSignal.timeout(6500)});
    if (!r.ok) throw Error();
    const dados = await r.json();
    main.replaceChildren(...dados.map((p,i)=>{
      const linha = document.createElement('article'), nome = document.createElement('strong');
      nome.textContent = 'Projeto '+(i+1)+' · '+(p.revisao?'Em revisão':p.executando||p.ativos?'Em execução':'Em espera');
      linha.append(nome,'\\n'+p.ativos+' de '+p.agentes+' trabalhando · '+p.descanso+' em descanso\\n'+
        p.fila+' na fila · '+p.tokens.toLocaleString('pt-BR')+' tokens ('+p.estimados+' estimados)');
      return linha;
    }));
    statusEl.textContent = dados.length ? 'Atualizado às '+new Date().toLocaleTimeString('pt-BR') : 'Nenhum projeto ativo';
  } catch { main.replaceChildren(); statusEl.textContent='Sem conexão. Confira o túnel SSH.'; }
  finally { botao.disabled=false; }
}
botao.onclick=atualizar;
document.addEventListener('visibilitychange',atualizar);
atualizar();
setInterval(atualizar,15000);`;

// Somente em socket Unix privado. A sessão SSH autentica o acesso ao socket.
// Nunca reutilizar o servidor, os cookies ou o WebSocket de controle do desktop.
export function criarMonitor(projetos: () => Iterable<Projeto>) {
  return http.createServer((req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'");
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    const origem='http://127.0.0.1:14761';
    if (req.headers.host!=='127.0.0.1:14761' || (req.headers.origin && req.headers.origin!==origem)
      || req.headers['sec-fetch-site']==='cross-site') return res.writeHead(403).end();
    if (req.method!=='GET') return res.writeHead(405).end();
    const servir=(tipo:string, texto:string)=>res.writeHead(200,{'Content-Type':tipo+'; charset=utf-8'}).end(texto);
    if (req.url==='/') return servir('text/html',pagina);
    if (req.url==='/monitor.js') return servir('application/javascript',script);
    if (req.url==='/estado') return servir('application/json',JSON.stringify(resumoMonitor(projetos())));
    return res.writeHead(404).end();
  });
}

export async function iniciarMonitor(dir: string, projetos: () => Iterable<Projeto>) {
  const socket=prepararSocket(dir);
  const server=criarMonitor(projetos);
  try {
    await new Promise<void>((resolve,reject)=>{
      server.once('error', reject);
      server.listen(socket.destino,()=>{server.off('error',reject);resolve();});
    });
  } catch (e) { socket.liberar(); throw e; }
  return () => new Promise<void>(resolve=>{
    server.close(()=>{ socket.liberar(); resolve(); });
    server.closeAllConnections();
  });
}
