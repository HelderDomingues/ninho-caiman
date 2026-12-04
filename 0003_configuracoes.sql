-- Ninho Caiman. Migração 0003: configurações por conta.
-- Rode uma vez no SQL Editor do Supabase de teste, como postgres, depois da 0002.
-- Não edita nem repete a 0001 ou a 0002.

-- =========================================================
-- 1. Conta nova nasce com limites, rotina e os 7 formatos
-- =========================================================
create or replace function public.configurar_conta_padrao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.limites (account_id)
  values (new.id)
  on conflict (account_id) do nothing;

  insert into public.rotina_pesquisa (account_id)
  values (new.id)
  on conflict (account_id) do nothing;

  insert into public.account_formatos (account_id, formato_id, ativo)
  select new.id, f.id, true
  from public.formatos f
  on conflict (account_id, formato_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_account_created on public.accounts;
create trigger on_account_created
  after insert on public.accounts
  for each row execute function public.configurar_conta_padrao();

-- Contas criadas antes desta migração
insert into public.limites (account_id)
select a.id from public.accounts a
where not exists (select 1 from public.limites l where l.account_id = a.id);

insert into public.rotina_pesquisa (account_id)
select a.id from public.accounts a
where not exists (select 1 from public.rotina_pesquisa r where r.account_id = a.id);

insert into public.account_formatos (account_id, formato_id, ativo)
select a.id, f.id, true
from public.accounts a
cross join public.formatos f
where not exists (
  select 1 from public.account_formatos af
  where af.account_id = a.id and af.formato_id = f.id
);

-- =========================================================
-- 2. Marca da conta: todos leem, só admin edita
-- =========================================================
drop policy if exists accounts_editar on public.accounts;
create policy accounts_editar on public.accounts for update
  using (is_account_admin(id)) with check (is_account_admin(id));

-- =========================================================
-- 3. Fontes e personas: todos leem, só admin escreve
-- =========================================================
drop policy if exists fontes_escrever on public.fontes;
create policy fontes_escrever on public.fontes for all
  using (is_account_admin(account_id))
  with check (is_account_admin(account_id));

drop policy if exists personas_escrever on public.personas;
create policy personas_escrever on public.personas for all
  using (is_account_admin(account_id))
  with check (is_account_admin(account_id));

-- =========================================================
-- 4. Formatos da conta: todos leem, só admin liga, desliga e ajusta
-- =========================================================
drop policy if exists account_formatos_escrever on public.account_formatos;
create policy account_formatos_escrever on public.account_formatos for all
  using (is_account_admin(account_id))
  with check (is_account_admin(account_id));

-- =========================================================
-- 5. Limites e rotina: todos leem, só admin edita
-- =========================================================
drop policy if exists limites_escrever on public.limites;
create policy limites_escrever on public.limites for all
  using (is_account_admin(account_id))
  with check (is_account_admin(account_id));

drop policy if exists rotina_pesquisa_escrever on public.rotina_pesquisa;
create policy rotina_pesquisa_escrever on public.rotina_pesquisa for all
  using (is_account_admin(account_id))
  with check (is_account_admin(account_id));

-- =========================================================
-- 6. Catálogo de formatos: leitura para quem está logado, sem escrita
-- A policy formatos_leitura veio da 0001. Não existe policy de escrita.
-- =========================================================
