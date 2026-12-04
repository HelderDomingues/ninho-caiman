-- Ninho Caiman. Migração 0002: login, contas e RLS.
-- Rode uma vez no SQL Editor do Supabase de teste, como postgres, depois da 0001.
-- Não edita nem repete a 0001.

-- =========================================================
-- 1. Cada usuário do Auth ganha perfil e conta pessoal
-- =========================================================
create or replace function public.criar_perfil_e_conta() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_email text := coalesce(new.email, new.id::text);
  v_nome text := coalesce(nullif(new.raw_user_meta_data->>'nome', ''), split_part(coalesce(new.email, new.id::text), '@', 1));
begin
  insert into public.profiles (id, nome, email)
  values (new.id, v_nome, v_email)
  on conflict (id) do update set nome = excluded.nome, email = excluded.email;

  insert into public.accounts (nome, escopo, owner_user_id, modo_aprovacao)
  select v_nome, 'pessoal', new.id, 'quem_opera'
  where not exists (
    select 1 from public.accounts a
    where a.owner_user_id = new.id and a.escopo = 'pessoal'
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.criar_perfil_e_conta();

-- Usuários criados antes desta migração
insert into public.profiles (id, nome, email)
select u.id,
       coalesce(nullif(u.raw_user_meta_data->>'nome', ''), split_part(coalesce(u.email, u.id::text), '@', 1)),
       coalesce(u.email, u.id::text)
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id);

insert into public.accounts (nome, escopo, owner_user_id)
select p.nome, 'pessoal', p.id
from public.profiles p
where not exists (
  select 1 from public.accounts a
  where a.owner_user_id = p.id and a.escopo = 'pessoal'
);

-- =========================================================
-- 2. Perfil: cada um lê e edita só o próprio
-- =========================================================
drop policy if exists profiles_ler on public.profiles;
create policy profiles_ler on public.profiles for select using (id = auth.uid());

drop policy if exists profiles_editar on public.profiles;
create policy profiles_editar on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists profiles_criar on public.profiles;
create policy profiles_criar on public.profiles for insert with check (id = auth.uid());

-- =========================================================
-- 3. Conta pessoal: o dono pode criar a sua
-- =========================================================
drop policy if exists accounts_criar on public.accounts;
create policy accounts_criar on public.accounts for insert
  with check (escopo = 'pessoal' and owner_user_id = auth.uid());

-- =========================================================
-- 4. A view da galeria passa a respeitar a RLS de quem consulta
-- =========================================================
alter view public.v_galeria_pecas set (security_invoker = true);
grant select on public.v_galeria_pecas to authenticated;

-- Conferência rápida: toda tabela do schema public com RLS ligada.
-- Se aparecer alguma linha, ligue a RLS antes de seguir.
select c.relname
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
  and not c.relrowsecurity
order by c.relname;
