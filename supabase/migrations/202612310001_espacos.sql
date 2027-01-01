-- A conta vem do JWT verificado pelo Supabase. O cliente só pode invocar a operação pública.
begin;
create schema ayllu_privado;
revoke all on schema ayllu_privado from public, anon, authenticated;

create table ayllu_privado.espaco (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (char_length(nome) between 1 and 64)
);
create table ayllu_privado.membro (
  espaco uuid references ayllu_privado.espaco on delete cascade,
  usuario uuid references auth.users on delete cascade,
  nome text not null,
  papel text not null check (papel in ('proprietario','admin','colaborador','observador')),
  primary key (espaco,usuario)
);
create index por_usuario on ayllu_privado.membro(usuario);
create unique index um_proprietario on ayllu_privado.membro(espaco) where papel='proprietario';
create table ayllu_privado.projeto (
  espaco uuid references ayllu_privado.espaco on delete cascade,
  id uuid default gen_random_uuid(),
  nome text not null check(char_length(nome) between 1 and 64),
  primary key (espaco,id),
  unique (espaco,nome)
);
create table ayllu_privado.acesso (
  espaco uuid, projeto uuid, usuario uuid,
  nivel text not null check(nivel in ('observador','colaborador','nenhum')),
  primary key(espaco,projeto,usuario),
  foreign key (espaco,projeto) references ayllu_privado.projeto on delete cascade,
  foreign key (espaco,usuario) references ayllu_privado.membro on delete cascade
);
create table ayllu_privado.convite (
  id uuid primary key default gen_random_uuid(),
  espaco uuid not null, criado_por uuid not null,
  destino text, resumo bytea unique not null,
  papel text not null check(papel in ('admin','colaborador','observador')),
  expira timestamptz not null default now()+interval '7 days',
  foreign key (espaco,criado_por) references ayllu_privado.membro on delete cascade
);
create table ayllu_privado.presenca (
  espaco uuid, projeto uuid, usuario uuid,
  atualizado timestamptz not null, agentes jsonb not null,
  primary key(espaco,projeto,usuario),
  foreign key (espaco,projeto) references ayllu_privado.projeto on delete cascade,
  foreign key (espaco,usuario) references ayllu_privado.membro on delete cascade
);
-- Histórico administrativo limitado. Nunca registra mensagens, códigos ou e-mails de convite.
create table ayllu_privado.evento (
  espaco uuid references ayllu_privado.espaco on delete cascade,
  sequencia bigint generated always as identity,
  instante timestamptz not null default now(),
  autor uuid not null,
  acao text not null,
  alvo uuid,
  projeto uuid,
  acesso text,
  primary key (espaco,sequencia)
);
revoke all on all tables in schema ayllu_privado from public, anon, authenticated;
revoke all on all sequences in schema ayllu_privado from public, anon, authenticated;
-- O dono da função pode acessar as tabelas. A API não ganha acesso direto,
-- mesmo se o esquema for exposto por engano no painel do Supabase.
alter table ayllu_privado.espaco enable row level security;
alter table ayllu_privado.membro enable row level security;
alter table ayllu_privado.projeto enable row level security;
alter table ayllu_privado.acesso enable row level security;
alter table ayllu_privado.convite enable row level security;
alter table ayllu_privado.presenca enable row level security;
alter table ayllu_privado.evento enable row level security;

create function public.ayllu_espacos(pedido jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := auth.uid();
  acao text := pedido->>'acao';
  e uuid := (pedido->>'espaco')::uuid;
  p uuid := (pedido->>'projeto')::uuid;
  alvo uuid := (pedido->>'membro')::uuid;
  nivel text := pedido->>'papel';
  titulo text := btrim(pedido->>'nome');
  perfil text;
  conta text;
  meu text;
  outro text;
  meu_acesso text;
  chave text;
  item ayllu_privado.convite%rowtype;
begin
  select lower(email),left(coalesce(nullif(raw_user_meta_data->>'user_name',''), nullif(raw_user_meta_data->>'full_name',''),nullif(split_part(email,'@',1),''),'Integrante'),64)
    into conta,perfil from auth.users
    where id=eu and email_confirmed_at is not null and nullif(email,'') is not null
      and deleted_at is null and is_anonymous is not true
      and (banned_until is null or banned_until<=now());
  if not found then raise exception 'Conta indisponível'; end if;
  -- A RPC também pode ser chamada sem passar pela validação do Electron.
  if acao in ('criar','projeto') and (jsonb_typeof(pedido->'nome') is distinct from 'string'
      or char_length(titulo) not between 1 and 64 or titulo ~ '[[:cntrl:]]') then
    raise exception 'Nome inválido';
  end if;
  if acao='listar' then
    return jsonb_build_object('espacos',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'nome',s.nome,'papel',m.papel) order by s.nome,s.id)
      from ayllu_privado.espaco s join ayllu_privado.membro m on m.espaco=s.id where m.usuario=eu),'[]'));
  end if;
  if acao='criar' then
    perform pg_advisory_xact_lock(hashtextextended(eu::text,0));
    if (select count(*) from ayllu_privado.membro where usuario=eu and papel='proprietario')>=100 then raise exception 'Limite'; end if;
    insert into ayllu_privado.espaco(nome) values(titulo) returning id into e;
    insert into ayllu_privado.membro values(e,eu,perfil,'proprietario');
    return jsonb_build_object('id',e);
  end if;
  if acao='entrar' then
    if coalesce(pedido->>'codigo','') !~ '^[a-f0-9]{64}$' then raise exception 'Convite indisponível'; end if;
    select * into item from ayllu_privado.convite where resumo=sha256(convert_to(pedido->>'codigo','UTF8'));
    if not found then raise exception 'Convite indisponível'; end if;
    e:=item.espaco;
    perform 1 from ayllu_privado.espaco where id=e for update;
    delete from ayllu_privado.convite where id=item.id and expira>now() and (destino is null or destino=conta) returning * into item;
    if not found or exists(select 1 from ayllu_privado.membro where espaco=e and usuario=eu) then raise exception 'Convite indisponível'; end if;
    insert into ayllu_privado.membro values(e,eu,perfil,item.papel);
    delete from ayllu_privado.evento where espaco=e and sequencia in
      (select sequencia from ayllu_privado.evento where espaco=e order by sequencia desc offset 99);
    insert into ayllu_privado.evento(espaco,autor,acao,acesso) values(e,eu,acao,item.papel);
    return jsonb_build_object('id',e);
  end if;
  -- Uma consulta deve observar a mesma associação do início ao fim.
  if acao='consultar' then
    perform 1 from ayllu_privado.espaco where id=e and exists(select 1 from ayllu_privado.membro where espaco=e and usuario=eu) for share;
  else
    perform 1 from ayllu_privado.espaco where id=e and exists(select 1 from ayllu_privado.membro where espaco=e and usuario=eu) for update;
  end if;
  if not found then raise exception 'Sem acesso'; end if;
  select papel into meu from ayllu_privado.membro where espaco=e and usuario=eu;
  if not found then raise exception 'Sem acesso'; end if;
  if acao in ('projeto','convidar','revogar','remover','papel','acesso') then
    delete from ayllu_privado.evento where espaco=e and sequencia in
      (select sequencia from ayllu_privado.evento where espaco=e order by sequencia desc offset 99);
  end if;
  if acao='consultar' then
    return jsonb_build_object(
      'papel',meu,
      'eventos',case when meu in ('admin','proprietario') then coalesce((select jsonb_agg(jsonb_build_object(
        'quando',ev.instante,'autor',ev.autor,'acao',ev.acao,'alvo',ev.alvo,'projeto',ev.projeto,'acesso',ev.acesso
      ) order by ev.sequencia desc) from (select * from ayllu_privado.evento where espaco=e order by sequencia desc limit 50) ev),'[]') end,
      'membros',(select jsonb_agg(jsonb_build_object('id',m.usuario,'nome',m.nome,'papel',m.papel) order by m.nome) from ayllu_privado.membro m where m.espaco=e),
      'projetos',coalesce((select jsonb_agg(jsonb_build_object('id',pr.id,'nome',pr.nome,'acesso',coalesce(a.nivel,meu),
        'permissoes',case when meu in ('admin','proprietario') then (select jsonb_object_agg(v.usuario,v.nivel) from ayllu_privado.acesso v where v.espaco=e and v.projeto=pr.id) end,
        'presencas',coalesce((select jsonb_agg(jsonb_build_object('usuario',prc.usuario,'agentes',prc.agentes))
          from ayllu_privado.presenca prc where prc.espaco=e and prc.projeto=pr.id and prc.atualizado>now()-interval '60 seconds'),'[]')) order by pr.nome)
        from ayllu_privado.projeto pr left join ayllu_privado.acesso a on a.espaco=e and a.projeto=pr.id and a.usuario=eu
        where pr.espaco=e and coalesce(a.nivel,meu)<>'nenhum'),'[]'),
      'convites',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'papel',c.papel,'email',c.destino,'expira',c.expira))
        from ayllu_privado.convite c where c.espaco=e and c.expira>now() and (meu='proprietario' or (meu='admin' and c.papel<>'admin'))),'[]'));
  end if;
  if acao='pausar' then
    delete from ayllu_privado.presenca where espaco=e and usuario=eu and projeto=p;
  elsif acao='presenca' then
    select coalesce(a.nivel,meu) into meu_acesso from ayllu_privado.projeto pr
      left join ayllu_privado.acesso a on a.espaco=e and a.projeto=p and a.usuario=eu where pr.espaco=e and pr.id=p;
    if not found or meu_acesso not in ('colaborador','admin','proprietario') then raise exception 'Sem acesso'; end if;
    if jsonb_typeof(pedido->'agentes') is distinct from 'array' or jsonb_array_length(pedido->'agentes')>100
       or exists (select 1 from jsonb_array_elements(pedido->'agentes') x
         where jsonb_typeof(x)<>'object' or (x-'funcao'-'estado')<>'{}'::jsonb
          or coalesce(x->>'funcao','') not in ('diretor','prompt','release','qa','design','frontend','backend','integracao','agente')
          or coalesce(x->>'estado','') not in ('aguardando','executando','pausado','concluido','erro','disponivel')) then raise exception 'Atividade inválida'; end if;
    insert into ayllu_privado.presenca values(e,p,eu,now(),pedido->'agentes')
      on conflict (espaco,projeto,usuario) do update set atualizado=now(),agentes=excluded.agentes;
  elsif acao='remover' and alvo=eu and meu<>'proprietario' then
    delete from ayllu_privado.membro where espaco=e and usuario=eu;
  elsif meu not in ('admin','proprietario') then raise exception 'Sem acesso';
  elsif acao='projeto' then
    insert into ayllu_privado.projeto(espaco,nome) values(e,titulo) returning id into p;
    insert into ayllu_privado.evento(espaco,autor,acao,projeto) values(e,eu,acao,p);
    return jsonb_build_object('id',p);
  elsif acao='convidar' then
    if nivel='admin' and meu<>'proprietario' then raise exception 'Sem acesso'; end if;
    if pedido ? 'email' and (jsonb_typeof(pedido->'email') is distinct from 'string'
        or pedido->>'email' !~ '^[^@[:space:]]+@[^@[:space:]]+$') then raise exception 'E-mail inválido'; end if;
    delete from ayllu_privado.convite where espaco=e and expira<=now();
    if (select count(*) from ayllu_privado.convite where espaco=e)>=100 or char_length(pedido->>'email')>254 then raise exception 'Limite'; end if;
    chave:=replace(gen_random_uuid()::text || gen_random_uuid()::text,'-','');
    insert into ayllu_privado.convite(espaco,criado_por,resumo,papel,destino)
      values(e,eu,sha256(convert_to(chave,'UTF8')),nivel,lower(pedido->>'email'));
    insert into ayllu_privado.evento(espaco,autor,acao,acesso) values(e,eu,acao,nivel);
    return jsonb_build_object('codigo',chave);
  elsif acao='revogar' then
    delete from ayllu_privado.convite where espaco=e and id=(pedido->>'convite')::uuid and (meu='proprietario' or papel<>'admin');
    if not found then raise exception 'Sem acesso'; end if;
  elsif acao in ('acesso','papel','remover') then
    select papel into outro from ayllu_privado.membro where espaco=e and usuario=alvo;
    if not found or alvo=eu or outro='proprietario' or (meu='admin' and (outro='admin' or nivel='admin')) then raise exception 'Sem acesso'; end if;
    if acao='remover' then
      delete from ayllu_privado.membro where espaco=e and usuario=alvo;
    elsif acao='papel' then
      if nivel not in ('admin','colaborador','observador') then raise exception 'Sem acesso'; end if;
      update ayllu_privado.membro set papel=nivel where espaco=e and usuario=alvo;
      delete from ayllu_privado.presenca where espaco=e and usuario=alvo;
      delete from ayllu_privado.convite where espaco=e and criado_por=alvo;
      -- Mudar o papel não deve reabrir um projeto restrito.
      delete from ayllu_privado.acesso a where a.espaco=e and a.usuario=alvo
        and (pedido->>'papel'='admin' or (pedido->>'papel'='observador' and a.nivel='colaborador'));
    else
      if outro='admin' then raise exception 'Sem acesso'; end if;
      if coalesce(pedido->>'acesso','') not in ('herdar','nenhum','observador','colaborador')
        or not exists(select 1 from ayllu_privado.projeto where espaco=e and id=p)
        then raise exception 'Acesso inválido'; end if;
      delete from ayllu_privado.presenca where espaco=e and projeto=p and usuario=alvo;
      delete from ayllu_privado.acesso where espaco=e and projeto=p and usuario=alvo;
      if pedido->>'acesso'<>'herdar' then
        insert into ayllu_privado.acesso values(e,p,alvo,pedido->>'acesso');
      end if;
    end if;
  elsif acao='excluir' and meu='proprietario' then
    delete from ayllu_privado.espaco where id=e;
  else raise exception 'Sem acesso';
  end if;
  if acao in ('revogar','remover','papel','acesso') then
    insert into ayllu_privado.evento(espaco,autor,acao,alvo,projeto,acesso)
      values(e,eu,acao,case when acao<>'revogar' then alvo end,case when acao='acesso' then p end,
        case when acao='papel' then nivel when acao='acesso' then pedido->>'acesso' end);
  end if;
  return '{}'::jsonb;
end;
$$;
revoke all on function public.ayllu_espacos(jsonb) from public,anon;
grant execute on function public.ayllu_espacos(jsonb) to authenticated;
commit;
