-- Ninho Caiman. Migração 0008: criar time e adicionar membros.
-- Rode no SQL Editor do Supabase, como postgres. Não edita as anteriores.
-- Nada de service_role. O app nao tem tela para isso ainda (teams e team_members so tem policy de leitura).

create or replace function public.adicionar_membro(p_team_nome text, p_email text, p_papel text default 'operador')
returns text language plpgsql security definer set search_path = public as $$
declare v_team uuid; v_user uuid;
begin
  if p_papel not in ('admin','operador') then raise exception 'Papel invalido: %', p_papel; end if;
  select id into v_user from public.profiles where lower(email) = lower(p_email);
  if v_user is null then raise exception 'Sem perfil para %. Crie o usuario em Authentication > Users primeiro.', p_email; end if;
  select id into v_team from public.teams where nome = p_team_nome order by criado_em limit 1;
  if v_team is null then insert into public.teams (nome) values (p_team_nome) returning id into v_team; end if;
  insert into public.team_members (team_id, user_id, papel) values (v_team, v_user, p_papel)
  on conflict (team_id, user_id) do update set papel = excluded.papel;
  return p_email || ' em ' || p_team_nome || ' como ' || p_papel;
end $$;
revoke all on function public.adicionar_membro(text,text,text) from public, anon, authenticated;
grant execute on function public.adicionar_membro(text,text,text) to service_role;

-- Conta de time (canal compartilhado). Cria se nao existir, no time indicado.
create or replace function public.criar_conta_time(p_team_nome text, p_conta_nome text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_team uuid; v_acc uuid;
begin
  select id into v_team from public.teams where nome = p_team_nome order by criado_em limit 1;
  if v_team is null then raise exception 'Time % nao existe. Rode adicionar_membro antes.', p_team_nome; end if;
  select id into v_acc from public.accounts where escopo = 'time' and team_id = v_team and nome = p_conta_nome;
  if v_acc is null then
    insert into public.accounts (nome, escopo, team_id, modo_aprovacao) values (p_conta_nome, 'time', v_team, 'quem_opera') returning id into v_acc;
  end if;
  return v_acc;
end $$;
revoke all on function public.criar_conta_time(text,text) from public, anon, authenticated;
grant execute on function public.criar_conta_time(text,text) to service_role;
