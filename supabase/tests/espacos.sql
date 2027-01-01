-- Executar inteiro no editor SQL do projeto de homologação. Nenhuma sessão ou mensagem real.
begin;
set local statement_timeout = '10s';
do $teste$
declare
  dono uuid := gen_random_uuid();
  colega uuid := gen_random_uuid();
  equipe jsonb;
  projeto jsonb;
  convite jsonb;
  atividade jsonb;
  resposta jsonb;
begin
  if has_function_privilege('anon','public.ayllu_espacos(jsonb)','execute')
    or has_schema_privilege('authenticated','ayllu_privado','usage') then
    raise exception 'Privilégios excessivos';
  end if;
  insert into auth.users(id, email, email_confirmed_at,raw_user_meta_data)
    values (dono,dono::text||'@example.invalid',now(),'{}'),
           (colega,colega::text||'@example.invalid',now(),'{}');
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',dono::text,true);
  resposta := public.ayllu_espacos('{"acao":"criar","nome":"Verificação temporária"}');
  equipe := jsonb_build_object('espaco',resposta->>'id');
  resposta := public.ayllu_espacos(equipe||'{"acao":"projeto","nome":"Projeto temporário"}'::jsonb);
  projeto := equipe||jsonb_build_object('projeto',resposta->>'id');
  convite := public.ayllu_espacos(equipe||'{"acao":"convidar","papel":"observador"}'::jsonb);
  perform set_config('request.jwt.claim.sub',colega::text,true);
  perform public.ayllu_espacos(jsonb_build_object('acao','entrar','codigo',convite->>'codigo'));
  atividade := projeto||'{"acao":"presenca","agentes":[{"funcao":"qa","estado":"executando"}]}'::jsonb;
  begin
    perform public.ayllu_espacos(atividade);
    raise exception 'Observador publicou atividade';
  exception when raise_exception then
    if sqlerrm <> 'Sem acesso' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub',dono::text,true);
  perform public.ayllu_espacos(projeto||jsonb_build_object('acao','acesso','membro',colega,'acesso','colaborador'));
  perform set_config('request.jwt.claim.sub',colega::text,true);
  perform public.ayllu_espacos(atividade);
  perform set_config('request.jwt.claim.sub',dono::text,true);
  resposta := public.ayllu_espacos(equipe||'{"acao":"consultar"}'::jsonb);
  if resposta#>>'{projetos,0,presencas,0,usuario}' is distinct from colega::text then
    raise exception 'Presença não encontrada';
  end if;
  perform public.ayllu_espacos(equipe||jsonb_build_object('acao','remover','membro',colega));
  perform set_config('request.jwt.claim.sub',colega::text,true);
  if public.ayllu_espacos('{"acao":"listar"}')->'espacos' is distinct from '[]'::jsonb then
    raise exception 'Acesso após remoção';
  end if;
end;
$teste$;
rollback;
select 'Ayllu OK' as resultado, 'transação desfeita' as dados;
