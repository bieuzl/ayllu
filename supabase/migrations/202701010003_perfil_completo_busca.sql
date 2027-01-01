-- Perfil completo (cargo, bio, avatar data-URI compacto), busca por @handle/nome e enriquecimento de membros/notificações.
begin;

alter table ayllu_privado.perfil add column if not exists cargo text;
alter table ayllu_privado.perfil add column if not exists bio text;

alter table ayllu_privado.perfil drop constraint if exists perfil_cargo_check;
alter table ayllu_privado.perfil add constraint perfil_cargo_check
  check (cargo is null or (char_length(btrim(cargo)) between 1 and 48 and cargo !~ '[[:cntrl:]]'));

alter table ayllu_privado.perfil drop constraint if exists perfil_bio_check;
alter table ayllu_privado.perfil add constraint perfil_bio_check
  check (bio is null or (char_length(btrim(bio)) between 1 and 160 and bio !~ '[[:cntrl:]]'));

do $$
declare
  con record;
begin
  for con in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'ayllu_privado'
      and t.relname = 'perfil'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%avatar_url%'
  loop
    execute format('alter table ayllu_privado.perfil drop constraint %I', con.conname);
  end loop;
end
$$;

alter table ayllu_privado.perfil add constraint perfil_avatar_url_check check (
  avatar_url is null
  or (char_length(avatar_url) <= 500 and avatar_url ~ '^https://')
  or (char_length(avatar_url) <= 98304 and avatar_url ~ '^data:image/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$')
);

create or replace function public.ayllu_espacos(pedido jsonb) returns jsonb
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
  meta_user jsonb;
  meta_app jsonb;
  criado_em timestamptz;
  meu_perfil ayllu_privado.perfil%rowtype;
  meu_handle text;
  sugerido text;
  espacos_total int;
  handle_req text;
  nome_req text;
  cargo_req text;
  bio_req text;
  prov text;
  tem_avatar boolean;
  avatar text;
  termo_req text;
  alvo_usuario uuid;
  alvo_handle text;
  espaco_nome text;
  notif ayllu_privado.notificacao%rowtype;
  decisao text;
  meu text;
  outro text;
  meu_acesso text;
  chave text;
  item ayllu_privado.convite%rowtype;
begin
  select lower(email),
         raw_user_meta_data,
         raw_app_meta_data,
         created_at,
         left(
           coalesce(
             nullif(btrim(regexp_replace(coalesce(raw_user_meta_data->>'user_name',''), '[[:cntrl:]]', '', 'g')), ''),
             nullif(btrim(regexp_replace(coalesce(raw_user_meta_data->>'full_name',''), '[[:cntrl:]]', '', 'g')), ''),
             nullif(btrim(regexp_replace(coalesce(split_part(email,'@',1),''), '[[:cntrl:]]', '', 'g')), ''),
             'Integrante'
           ),
           64
         )
    into conta, meta_user, meta_app, criado_em, perfil
    from auth.users
    where id=eu and email_confirmed_at is not null and nullif(email,'') is not null
      and deleted_at is null and is_anonymous is not true
      and (banned_until is null or banned_until<=now());
  if not found then raise exception 'Conta indisponível'; end if;

  select * into meu_perfil from ayllu_privado.perfil where usuario=eu;
  if found then
    perfil := meu_perfil.nome;
    meu_handle := meu_perfil.handle;
  end if;

  if acao='perfilConsultar' then
    sugerido := lower(coalesce(nullif(meta_user->>'user_name',''), split_part(conta,'@',1), ''));
    sugerido := regexp_replace(sugerido, '[^a-z0-9._-]+', '-', 'g');
    sugerido := regexp_replace(sugerido, '^[._-]+|[._-]+$', '', 'g');
    sugerido := left(sugerido, 24);
    sugerido := regexp_replace(sugerido, '[._-]+$', '', 'g');
    if sugerido !~ '^[a-z0-9][a-z0-9._-]{1,22}[a-z0-9]$' then
      sugerido := 'user-' || substr(replace(eu::text, '-', ''), 1, 8);
    end if;
    select count(*)::int into espacos_total from ayllu_privado.membro where usuario = eu;
    return jsonb_build_object(
      'perfil', case when meu_perfil.usuario is not null then jsonb_build_object(
        'handle', meu_perfil.handle,
        'nome', meu_perfil.nome,
        'provedor', meu_perfil.provedor,
        'avatarUrl', meu_perfil.avatar_url,
        'cargo', meu_perfil.cargo,
        'bio', meu_perfil.bio,
        'atualizado', meu_perfil.atualizado,
        'criadoEm', criado_em,
        'espacosTotal', espacos_total
      ) else null end,
      'sugerido', sugerido
    );
  end if;

  if acao='perfilSalvar' then
    if jsonb_typeof(pedido->'handle') is distinct from 'string' then
      raise exception 'Handle inválido';
    end if;
    handle_req := lower(btrim(pedido->>'handle'));
    if handle_req !~ '^[a-z0-9][a-z0-9._-]{1,22}[a-z0-9]$' then
      raise exception 'Handle inválido';
    end if;
    if pedido ? 'nome' and jsonb_typeof(pedido->'nome') <> 'null' then
      if jsonb_typeof(pedido->'nome') is distinct from 'string' then
        raise exception 'Nome inválido';
      end if;
      nome_req := btrim(pedido->>'nome');
      if char_length(nome_req) not between 1 and 64 or nome_req ~ '[[:cntrl:]]' then
        raise exception 'Nome inválido';
      end if;
    else
      nome_req := perfil;
    end if;
    prov := coalesce(meta_app->>'provider', '');
    if prov not in ('github', 'google', 'email') then
      prov := 'github';
    end if;
    tem_avatar := pedido ? 'avatarUrl';
    if tem_avatar then
      if jsonb_typeof(pedido->'avatarUrl') = 'null' then
        avatar := null;
      elsif jsonb_typeof(pedido->'avatarUrl') = 'string' then
        avatar := btrim(pedido->>'avatarUrl');
        if avatar = '' then
          avatar := null;
        elsif not (
          (char_length(avatar) <= 500 and avatar ~ '^https://')
          or (char_length(avatar) <= 98304 and avatar ~ '^data:image/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$')
        ) then
          raise exception 'Avatar inválido';
        end if;
      else
        raise exception 'Avatar inválido';
      end if;
    else
      avatar := nullif(btrim(coalesce(meta_user->>'avatar_url', meta_user->>'picture', '')), '');
      if avatar is not null and (char_length(avatar) > 500 or avatar !~ '^https://') then
        avatar := null;
      end if;
    end if;
    if pedido ? 'cargo' then
      if jsonb_typeof(pedido->'cargo') = 'null' then
        cargo_req := null;
      elsif jsonb_typeof(pedido->'cargo') = 'string' then
        cargo_req := nullif(btrim(pedido->>'cargo'), '');
        if cargo_req is not null and (char_length(cargo_req) > 48 or cargo_req ~ '[[:cntrl:]]') then
          raise exception 'Cargo inválido';
        end if;
      else
        raise exception 'Cargo inválido';
      end if;
    else
      cargo_req := meu_perfil.cargo;
    end if;
    if pedido ? 'bio' then
      if jsonb_typeof(pedido->'bio') = 'null' then
        bio_req := null;
      elsif jsonb_typeof(pedido->'bio') = 'string' then
        bio_req := nullif(btrim(pedido->>'bio'), '');
        if bio_req is not null and (char_length(bio_req) > 160 or bio_req ~ '[[:cntrl:]]') then
          raise exception 'Bio inválida';
        end if;
      else
        raise exception 'Bio inválida';
      end if;
    else
      bio_req := meu_perfil.bio;
    end if;
    insert into ayllu_privado.perfil(usuario, handle, nome, provedor, avatar_url, cargo, bio, atualizado)
      values(eu, handle_req, nome_req, prov, avatar, cargo_req, bio_req, now())
      on conflict (usuario) do update
        set handle = excluded.handle,
            nome = excluded.nome,
            provedor = excluded.provedor,
            avatar_url = case when tem_avatar then excluded.avatar_url else ayllu_privado.perfil.avatar_url end,
            cargo = excluded.cargo,
            bio = excluded.bio,
            atualizado = now()
      returning * into meu_perfil;
    update ayllu_privado.membro set nome = meu_perfil.nome where usuario = eu;
    return jsonb_build_object(
      'perfil', jsonb_build_object(
        'handle', meu_perfil.handle,
        'nome', meu_perfil.nome,
        'provedor', meu_perfil.provedor,
        'avatarUrl', meu_perfil.avatar_url,
        'cargo', meu_perfil.cargo,
        'bio', meu_perfil.bio,
        'atualizado', meu_perfil.atualizado,
        'criadoEm', criado_em
      )
    );
  end if;

  if acao='buscarPerfis' then
    if jsonb_typeof(pedido->'termo') is distinct from 'string' then
      raise exception 'Termo inválido';
    end if;
    termo_req := lower(ltrim(btrim(pedido->>'termo'), '@'));
    if char_length(termo_req) < 1 or char_length(termo_req) > 40 then
      return jsonb_build_object('perfis', '[]'::jsonb);
    end if;
    return jsonb_build_object(
      'perfis', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', x.usuario,
          'handle', x.handle,
          'nome', x.nome,
          'avatarUrl', x.avatar_url,
          'cargo', x.cargo,
          'provedor', x.provedor
        ) order by (lower(x.handle) = termo_req) desc,
                   (left(lower(x.handle), char_length(termo_req)) = termo_req) desc,
                   x.atualizado desc,
                   x.handle asc)
        from (
          select pf.usuario, pf.handle, pf.nome, pf.avatar_url, pf.cargo, pf.provedor, pf.atualizado
          from ayllu_privado.perfil pf
          where strpos(lower(pf.handle), termo_req) > 0
             or strpos(lower(pf.nome), termo_req) > 0
          order by (lower(pf.handle) = termo_req) desc,
                   (left(lower(pf.handle), char_length(termo_req)) = termo_req) desc,
                   pf.atualizado desc,
                   pf.handle asc
          limit 12
        ) x
      ), '[]'::jsonb)
    );
  end if;

  if acao='notificacoes' then
    update ayllu_privado.notificacao n
      set estado = 'arquivada'
      where n.usuario = eu
        and n.tipo = 'convite_espaco'
        and n.estado = 'pendente'
        and (n.convite is null or not exists(
          select 1 from ayllu_privado.convite c
          where c.id = n.convite and c.expira > now()
        ));
    return jsonb_build_object(
      'notificacoes', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', n.id,
          'tipo', n.tipo,
          'espaco', n.espaco,
          'convite', n.convite,
          'titulo', n.titulo,
          'mensagem', n.mensagem,
          'dados', n.dados,
          'estado', n.estado,
          'lidaEm', n.lida_em,
          'criadaEm', n.criada_em
        ) order by n.criada_em desc, n.id desc)
        from (
          select * from ayllu_privado.notificacao
          where usuario = eu
          order by criada_em desc, id desc
          limit 50
        ) n
      ), '[]'::jsonb),
      'naoLidas', (
        select count(*)::int from ayllu_privado.notificacao
        where usuario = eu and lida_em is null and estado <> 'arquivada'
      )
    );
  end if;

  if acao='marcarNotificacao' then
    if pedido->>'todas' = 'true' then
      update ayllu_privado.notificacao
        set lida_em = coalesce(lida_em, now())
        where usuario = eu and lida_em is null;
    else
      if pedido->>'id' is null then
        raise exception 'Notificação inválida';
      end if;
      update ayllu_privado.notificacao
        set lida_em = coalesce(lida_em, now())
        where id = (pedido->>'id')::uuid and usuario = eu;
    end if;
    return jsonb_build_object('ok', true);
  end if;

  if acao='responderConvite' then
    decisao := pedido->>'decisao';
    if decisao not in ('aceitar', 'recusar') or pedido->>'notificacao' is null then
      raise exception 'Convite indisponivel';
    end if;
    select * into notif
      from ayllu_privado.notificacao
      where id = (pedido->>'notificacao')::uuid
        and usuario = eu
        and tipo = 'convite_espaco'
        and estado = 'pendente'
      for update;
    if not found then
      raise exception 'Convite indisponivel';
    end if;
    if decisao = 'recusar' then
      delete from ayllu_privado.convite where id = notif.convite and destino_usuario = eu;
      update ayllu_privado.notificacao
        set estado = 'recusada', lida_em = now()
        where id = notif.id;
      return jsonb_build_object('ok', true);
    end if;
    perform 1 from ayllu_privado.espaco where id = notif.espaco for update;
    if not found then
      raise exception 'Convite indisponivel';
    end if;
    delete from ayllu_privado.convite
      where id = notif.convite and destino_usuario = eu and expira > now()
      returning * into item;
    if not found then
      raise exception 'Convite indisponivel';
    end if;
    insert into ayllu_privado.membro(espaco, usuario, nome, papel)
      values(notif.espaco, eu, perfil, item.papel)
      on conflict (espaco, usuario) do nothing;
    delete from ayllu_privado.evento where espaco = notif.espaco and sequencia in
      (select sequencia from ayllu_privado.evento where espaco = notif.espaco order by sequencia desc offset 99);
    insert into ayllu_privado.evento(espaco, autor, acao, acesso)
      values(notif.espaco, eu, 'entrar', item.papel);
    update ayllu_privado.notificacao
      set estado = 'aceita', lida_em = now()
      where id = notif.id;
    return jsonb_build_object('id', notif.espaco);
  end if;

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
    delete from ayllu_privado.convite
      where id=item.id and expira>now()
        and (destino is null or destino=conta)
        and (destino_usuario is null or destino_usuario=eu)
      returning * into item;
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
  if acao in ('projeto','convidar','convidarHandle','revogar','remover','papel','acesso') then
    delete from ayllu_privado.evento where espaco=e and sequencia in
      (select sequencia from ayllu_privado.evento where espaco=e order by sequencia desc offset 99);
  end if;
  if acao='consultar' then
    return jsonb_build_object(
      'papel',meu,
      'eventos',case when meu in ('admin','proprietario') then coalesce((select jsonb_agg(jsonb_build_object(
        'quando',ev.instante,'autor',ev.autor,'acao',ev.acao,'alvo',ev.alvo,'projeto',ev.projeto,'acesso',ev.acesso
      ) order by ev.sequencia desc) from (select * from ayllu_privado.evento where espaco=e order by sequencia desc limit 50) ev),'[]') end,
      'membros',(select jsonb_agg(jsonb_build_object(
        'id',m.usuario,'nome',m.nome,'papel',m.papel,'handle',pf.handle,'avatarUrl',pf.avatar_url,'cargo',pf.cargo
      ) order by m.nome)
        from ayllu_privado.membro m left join ayllu_privado.perfil pf on pf.usuario=m.usuario where m.espaco=e),
      'projetos',coalesce((select jsonb_agg(jsonb_build_object('id',pr.id,'nome',pr.nome,'acesso',coalesce(a.nivel,meu),
        'permissoes',case when meu in ('admin','proprietario') then (select jsonb_object_agg(v.usuario,v.nivel) from ayllu_privado.acesso v where v.espaco=e and v.projeto=pr.id) end,
        'presencas',coalesce((select jsonb_agg(jsonb_build_object('usuario',prc.usuario,'agentes',prc.agentes))
          from ayllu_privado.presenca prc where prc.espaco=e and prc.projeto=pr.id and prc.atualizado>now()-interval '60 seconds'),'[]')) order by pr.nome)
        from ayllu_privado.projeto pr left join ayllu_privado.acesso a on a.espaco=e and a.projeto=pr.id and a.usuario=eu
        where pr.espaco=e and coalesce(a.nivel,meu)<>'nenhum'),'[]'),
      'convites',coalesce((select jsonb_agg(jsonb_build_object(
        'id',c.id,'papel',c.papel,'email',c.destino,'handle',pfc.handle,'avatarUrl',pfc.avatar_url,'expira',c.expira
      ))
        from ayllu_privado.convite c left join ayllu_privado.perfil pfc on pfc.usuario=c.destino_usuario
        where c.espaco=e and c.expira>now() and (meu='proprietario' or (meu='admin' and c.papel<>'admin'))),'[]'));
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
  elsif acao='convidarHandle' then
    if nivel not in ('admin','colaborador','observador') or (nivel='admin' and meu<>'proprietario') then
      raise exception 'Sem acesso';
    end if;
    if jsonb_typeof(pedido->'handle') is distinct from 'string' then
      raise exception 'Usuario nao encontrado';
    end if;
    handle_req := lower(btrim(pedido->>'handle'));
    select usuario, handle into alvo_usuario, alvo_handle
      from ayllu_privado.perfil
      where lower(handle) = handle_req;
    if not found then
      raise exception 'Usuario nao encontrado';
    end if;
    if alvo_usuario = eu or exists(select 1 from ayllu_privado.membro where espaco = e and usuario = alvo_usuario) then
      raise exception 'Integrante ja participa';
    end if;
    delete from ayllu_privado.convite where espaco = e and expira <= now();
    if (select count(*) from ayllu_privado.convite where espaco = e) >= 100 then
      raise exception 'Limite';
    end if;
    select nome into espaco_nome from ayllu_privado.espaco where id = e;
    insert into ayllu_privado.convite(espaco, criado_por, destino_usuario, resumo, papel)
      values(
        e,
        eu,
        alvo_usuario,
        sha256(convert_to(replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-',''), 'UTF8')),
        nivel
      )
      returning * into item;
    delete from ayllu_privado.notificacao
      where usuario = alvo_usuario and id in (
        select id from ayllu_privado.notificacao
        where usuario = alvo_usuario
        order by criada_em desc, id desc
        offset 99
      );
    insert into ayllu_privado.notificacao(usuario, tipo, espaco, convite, titulo, mensagem, dados)
      values(
        alvo_usuario,
        'convite_espaco',
        e,
        item.id,
        'Convite de equipe',
        left(coalesce('@'||meu_handle, perfil) || ' convidou você para ' || espaco_nome, 280),
        jsonb_build_object(
          'espacoNome', espaco_nome,
          'papel', nivel,
          'remetenteHandle', meu_handle,
          'remetenteNome', perfil,
          'remetenteAvatar', meu_perfil.avatar_url
        )
      );
    insert into ayllu_privado.evento(espaco, autor, acao, acesso)
      values(e, eu, 'convidar', nivel);
    return jsonb_build_object('convite', item.id, 'handle', alvo_handle);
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
