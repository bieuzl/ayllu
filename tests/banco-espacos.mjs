import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

export async function bancoEspacos(t){
  const db=new PGlite();
  t.after(()=>db.close());
  // Banco PostgreSQL real em memória. Apenas auth.uid() e as identidades de teste
  // substituem o contexto preenchido pelo gateway Supabase em produção.
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb,email_confirmed_at timestamptz,
      banned_until timestamptz, deleted_at timestamptz, is_anonymous boolean default false,
      raw_app_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now());
    create function auth.uid() returns uuid language sql stable as $$select current_setting('request.jwt.claim.sub')::uuid$$;`);
  await db.exec(fs.readFileSync(new URL('../supabase/migrations/202612310001_espacos.sql',import.meta.url),'utf8'));
  await db.exec(fs.readFileSync(new URL('../supabase/migrations/202612310002_perfis_handles_notificacoes.sql',import.meta.url),'utf8'));
  await db.exec(fs.readFileSync(new URL('../supabase/migrations/202701010003_perfil_completo_busca.sql',import.meta.url),'utf8'));
  const validacao=await db.exec(fs.readFileSync(new URL('../supabase/tests/espacos.sql',import.meta.url),'utf8'));
  assert.equal(validacao.at(-1).rows[0].resultado,'Ayllu OK');
  assert.equal((await db.query('select * from auth.users')).rows.length,0);
  const ids=Array.from({length:4},randomUUID.bind(null,{}));
  for (const [i,id] of ids.entries()) await db.query("insert into auth.users values($1,$2,'{}',now())",[id,'p'+i+'@example.org']);
  await db.exec('set role anon');
  await assert.rejects(db.query("select public.ayllu_espacos('{}')"),/permission denied/);
  await db.exec('set role authenticated');
  await assert.rejects(db.query('select * from ayllu_privado.membro'),/permission denied/);
  await assert.rejects(db.query('select * from ayllu_privado.perfil'),/permission denied/);
  await assert.rejects(db.query('select * from ayllu_privado.notificacao'),/permission denied/);
  async function rpc(uid,acao,extras={}){
    return db.transaction(async tx=>{
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[uid]);
      return (await tx.query("select public.ayllu_espacos($1::jsonb) as resultado",[JSON.stringify({acao,...extras})])).rows[0].resultado;
    });
  }
  async function expirar(){
    await db.transaction(async tx=>{
      await tx.exec(`reset role;
        update ayllu_privado.convite set expira=now()-interval '1 minute';
        update ayllu_privado.presenca set atualizado=now()-interval '2 minutes';
        set role authenticated;`);
    });
  }
  async function bloquear(uid,modo){
    const estados={banida:"banned_until=now()+interval '1 hour'",anonima:'is_anonymous=true',
      removida:'deleted_at=now()',pendente:'email_confirmed_at=null'};
    if(!Object.hasOwn(estados,modo))throw new Error('Estado de teste desconhecido');
    await db.transaction(async tx=>{
      await tx.exec('reset role');
      await tx.query('update auth.users set '+estados[modo]+' where id=$1',[uid]);
      await tx.exec('set role authenticated');
    });
  }
  return {ids,rpc,expirar,bloquear};
}
