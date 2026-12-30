// Ensaio opt-in Mac/Windows. Apenas convite descartável e eventos de uma sala vazia.
// As chaves de teste nunca pertencem ao app. O convite sai do host apenas cifrado.
import fs from 'node:fs';
import path from 'node:path';
import { publicEncrypt, privateDecrypt, randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { hospedar, participar } from '../electron/sala-direta.js';
import { criarLeituraGitLocal } from '../build-ts/src/services/git-read.js';
const [modo, dir] = process.argv.slice(2);
const envelope = path.join(dir,'sala.bin');
const ctrl = new AbortController();
const timeout = setTimeout(()=>{ ctrl.abort(); process.exit(1); }, 240000);
const stamp = (msg) => console.log(new Date().toISOString(),msg);
try {
  if (modo==='host') {
    const h = await hospedar({apelido:'Windows',nome:'Validacao',rede:'internet',permitirLan:false,papel:'colaborador'},ctrl.signal);
    const rota = '/v1/salas/'+h.dados.sala.id;
    const key = Buffer.from(process.env.AYLLU_PUBLIC_KEY,'base64');
    fs.writeFileSync(envelope,publicEncrypt({key,oaepHash:'sha256'},Buffer.from(h.dados.convite.codigo)),{flag:'wx'});
    stamp('Host pronto');
    while (true) {
      const dados = h.consultar('GET',rota);
      const visitante = dados.membros.find(m=>m.nome==='Mac');
      if (visitante && dados.eventos.some(e=>e.estado==='concluido')) {
        stamp('Atividade recebida');
        const membro = rota+'/membros/'+visitante.id;
        h.consultar('POST',membro,{papel:'observador'});
        await esperar(8000);
        h.consultar('DELETE',membro);
        stamp('Acesso revogado');
        await esperar(8000);
        break;
      }
      await esperar(400);
    }
  } else if (modo==='visita') {
    const codigo = privateDecrypt({key:fs.readFileSync(path.join(dir,'priv.pem')),oaepHash:'sha256'},fs.readFileSync(envelope)).toString();
    const v = await participar({codigo,apelido:'Mac'},ctrl.signal);
    const rota = '/v1/salas/'+v.dados.sala.id;
    assert.equal(v.dados.sala.papel,'colaborador');
    stamp('Conexão estabelecida');
    const agente=randomUUID();
    const publicar=(estado,sequencia)=>v.consultar('POST',rota+'/eventos',{agente,funcao:'qa',estado,sequencia});
    await publicar('executando',1);
    assert.equal((await criarLeituraGitLocal(process.cwd())(process.cwd(),['rev-parse','--is-inside-work-tree'])).trim(),'true');
    await publicar('concluido',2);
    while ((await v.consultar('GET',rota)).papel!=='observador') await esperar(300);
    await assert.rejects(publicar('executando',3),{status:403});
    stamp('Observador sem publicação');
    await esperar(9000);
    await assert.rejects(v.consultar('GET',rota),{status:403});
    stamp('Acesso revogado confirmado');
  } else throw new Error('Modo desconhecido');
} catch(e) {
  console.error('Conexão ou verificação falhou',e.name,e.status||e.code||'');
  process.exitCode=1;
} finally {
  clearTimeout(timeout);
  ctrl.abort();
}
