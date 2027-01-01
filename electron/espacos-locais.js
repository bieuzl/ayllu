// Agrupamento pessoal por ID do GitHub. Não concede acesso e não guarda caminhos.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

export const referenciaLocal=z.string().min(1).max(160);
const espacos=z.array(z.object({id:z.uuid(),nome:z.string().max(64),projetos:z.array(referenciaLocal).max(500)})).max(100);
export function espacosLocais(dir,usuario,p) {
  if(!/^github:[0-9]+$/.test(usuario))throw new Error('Perfil inválido');
  const arquivo=path.join(dir,'espacos-'+usuario.slice(7)+'.json');
  const lista=fs.existsSync(arquivo)?espacos.parse(JSON.parse(fs.readFileSync(arquivo,'utf8'))):[];
  const grupo=lista.find(g=>g.id===p.espaco);
  if(p.acao==='listar')return {espacos:lista.map(({id,nome})=>({id,nome,local:true}))};
  if(p.acao==='consultar' && grupo)return grupo;
  let novo;
  if(p.acao==='criar'){
    novo=randomUUID();
    lista.push({id:novo,nome:p.nome,projetos:[]});
  } else if(grupo&&p.acao==='vincular')grupo.projetos=[...new Set([...grupo.projetos,p.local])];
  else if(grupo&&p.acao==='desvincular')grupo.projetos=grupo.projetos.filter(id=>id!==p.local);
  else if(grupo&&p.acao==='excluir')lista.splice(lista.indexOf(grupo),1);
  else throw new Error('Ação indisponível');
  const tmp=arquivo+'.'+randomUUID();
  try{
    fs.writeFileSync(tmp,JSON.stringify(espacos.parse(lista)),{mode:0o600,flag:'wx',flush:true});
    fs.renameSync(tmp,arquivo);
  } finally {fs.rmSync(tmp,{force:true});}
  return {id:novo||grupo.id};
}
