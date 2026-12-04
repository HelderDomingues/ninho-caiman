-- Ninho Caiman. Migração 0006: endurecimento de grants, escrita e performance.
-- Rode depois da 0005. É idempotente: rodar duas vezes não muda o resultado.

revoke all on function public.can_access_account(uuid) from public, anon;
revoke all on function public.can_approve(uuid) from public, anon;
revoke all on function public.is_account_admin(uuid) from public, anon;
revoke all on function public.is_team_member(uuid) from public, anon;
revoke all on function public.configurar_conta_padrao() from public, anon;
revoke all on function public.criar_perfil_e_conta() from public, anon;
revoke all on function public.criar_tema(uuid, text, uuid, text, text[], uuid, text) from public, anon;
revoke all on function public.aprovar_peca(uuid, uuid) from public, anon;
revoke all on function public.marcar_publicada(uuid, text) from public, anon;
revoke all on function public.pedir_ajuste_peca(uuid, text) from public, anon;
revoke all on function public.recusar_peca(uuid, text) from public, anon;

grant execute on function public.can_access_account(uuid) to authenticated, service_role;
grant execute on function public.can_approve(uuid) to authenticated, service_role;
grant execute on function public.is_account_admin(uuid) to authenticated, service_role;
grant execute on function public.is_team_member(uuid) to authenticated, service_role;
grant execute on function public.configurar_conta_padrao() to authenticated, service_role;
grant execute on function public.criar_perfil_e_conta() to authenticated, service_role;
grant execute on function public.criar_tema(uuid, text, uuid, text, text[], uuid, text) to authenticated, service_role;
grant execute on function public.aprovar_peca(uuid, uuid) to authenticated, service_role;
grant execute on function public.marcar_publicada(uuid, text) to authenticated, service_role;
grant execute on function public.pedir_ajuste_peca(uuid, text) to authenticated, service_role;
grant execute on function public.recusar_peca(uuid, text) to authenticated, service_role;

alter function public.bloquear_edicao_versao_aprovada() set search_path = public;

create or replace function public.aprovar_peca(p_peca_id uuid, p_versao_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_conta uuid;
  v_estado text;
  v_versao peca_versoes%rowtype;
  v_ultima int;
begin
  select account_id, estado into v_conta, v_estado from pecas where id = p_peca_id;
  if not found then raise exception 'Peça não encontrada.'; end if;
  if not public.can_access_account(v_conta) then raise exception 'Você não tem acesso a esta conta.'; end if;
  if not public.can_approve(v_conta) then raise exception 'Só quem tem permissão de aprovar pode aprovar nesta conta.'; end if;
  if v_estado <> 'em_revisao' then raise exception 'Só é possível aprovar peça em revisão.'; end if;

  select max(n) into v_ultima from peca_versoes where peca_id = p_peca_id;
  if p_versao_id is null then
    select * into v_versao from peca_versoes where peca_id = p_peca_id order by n desc limit 1;
  else
    select * into v_versao from peca_versoes where id = p_versao_id and peca_id = p_peca_id;
  end if;
  if v_versao.id is null then raise exception 'Versão não encontrada.'; end if;
  if v_versao.n <> v_ultima then raise exception 'Só a última versão pode ser aprovada.'; end if;
  if v_versao.status <> 'aguardando' then raise exception 'Esta versão não está aguardando aprovação.'; end if;

  update peca_versoes set status = 'aprovada' where id = v_versao.id;
  update pecas set estado = 'aprovada' where id = p_peca_id;
  insert into aprovacoes (versao_id, user_id, resumo, conteudo_hash)
  values (v_versao.id, auth.uid(), 'Aprovação da versão ' || v_versao.n,
    md5(coalesce(v_versao.chamada,'') || '|' || coalesce(v_versao.legenda,'') || '|' ||
        coalesce(v_versao.texto_alternativo,'') || '|' || v_versao.slides::text || '|' ||
        array_to_string(v_versao.asset_paths, '|')));
  insert into auditoria (account_id, user_id, acao, entidade, entidade_id, detalhe)
  values (v_conta, auth.uid(), 'aprovou_peca', 'pecas', p_peca_id,
    jsonb_build_object('versao_id', v_versao.id, 'versao_n', v_versao.n));
  return jsonb_build_object('peca_id', p_peca_id, 'versao_id', v_versao.id, 'estado', 'aprovada');
end;
$$;

do $$
declare r record;
begin
  for r in
    select schemaname, tablename, policyname from pg_policies
    where schemaname = 'public'
      and tablename in ('lotes','pecas','peca_versoes','aprovacoes','publicacoes','jobs','uso_eventos','auditoria')
      and cmd <> 'SELECT'
  loop
    execute format('drop policy if exists %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

drop policy if exists profiles_ler on public.profiles;
create policy profiles_ler on public.profiles for select using (id = (select auth.uid()));
drop policy if exists profiles_editar on public.profiles;
create policy profiles_editar on public.profiles for update
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
drop policy if exists profiles_criar on public.profiles;
create policy profiles_criar on public.profiles for insert with check (id = (select auth.uid()));

drop policy if exists accounts_criar on public.accounts;
create policy accounts_criar on public.accounts for insert
  with check (escopo = 'pessoal' and owner_user_id = (select auth.uid()));

drop policy if exists team_members_ler on public.team_members;
create policy team_members_ler on public.team_members for select
  using (user_id = (select auth.uid()) or is_team_member(team_id));

drop policy if exists avisos_proprios on public.avisos;
drop policy if exists avisos_ler on public.avisos;
drop policy if exists avisos_inserir on public.avisos;
drop policy if exists avisos_editar on public.avisos;
drop policy if exists avisos_apagar on public.avisos;
create policy avisos_ler on public.avisos for select using (user_id = (select auth.uid()));
create policy avisos_inserir on public.avisos for insert with check (user_id = (select auth.uid()));
create policy avisos_editar on public.avisos for update using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy avisos_apagar on public.avisos for delete using (user_id = (select auth.uid()));

drop policy if exists formatos_leitura on public.formatos;
create policy formatos_leitura on public.formatos for select using ((select auth.role()) = 'authenticated');

do $$
declare t text;
begin
  foreach t in array array['account_formatos','personas','fontes','rotina_pesquisa','limites'] loop
    execute format('drop policy if exists %I_escrever on public.%I', t, t);
    execute format('drop policy if exists %I_inserir on public.%I', t, t);
    execute format('drop policy if exists %I_editar on public.%I', t, t);
    execute format('drop policy if exists %I_apagar on public.%I', t, t);
    execute format('create policy %I_inserir on public.%I for insert with check (is_account_admin(account_id))', t, t);
    execute format('create policy %I_editar on public.%I for update using (is_account_admin(account_id)) with check (is_account_admin(account_id))', t, t);
    execute format('create policy %I_apagar on public.%I for delete using (is_account_admin(account_id))', t, t);
  end loop;

  foreach t in array array['pautas','matriz_meses','matriz_linhas'] loop
    execute format('drop policy if exists %I_escrever on public.%I', t, t);
    execute format('drop policy if exists %I_inserir on public.%I', t, t);
    execute format('drop policy if exists %I_editar on public.%I', t, t);
    execute format('drop policy if exists %I_apagar on public.%I', t, t);
    execute format('create policy %I_inserir on public.%I for insert with check (can_access_account(account_id))', t, t);
    execute format('create policy %I_editar on public.%I for update using (can_access_account(account_id)) with check (can_access_account(account_id))', t, t);
    execute format('create policy %I_apagar on public.%I for delete using (can_access_account(account_id))', t, t);
  end loop;
end $$;

create index if not exists idx_account_formatos_formato_id on public.account_formatos(formato_id);
create index if not exists idx_aprovacoes_user_id on public.aprovacoes(user_id);
create index if not exists idx_auditoria_account_id on public.auditoria(account_id);
create index if not exists idx_auditoria_user_id on public.auditoria(user_id);
create index if not exists idx_avisos_account_id on public.avisos(account_id);
create index if not exists idx_avisos_pauta_id on public.avisos(pauta_id);
create index if not exists idx_avisos_peca_id on public.avisos(peca_id);
create index if not exists idx_fontes_account_id on public.fontes(account_id);
create index if not exists idx_jobs_account_id on public.jobs(account_id);
create index if not exists idx_jobs_criado_por on public.jobs(criado_por);
create index if not exists idx_lotes_criado_por on public.lotes(criado_por);
create index if not exists idx_lotes_pauta_id on public.lotes(pauta_id);
create index if not exists idx_matriz_linhas_account_id on public.matriz_linhas(account_id);
create index if not exists idx_matriz_linhas_formato_id on public.matriz_linhas(formato_id);
create index if not exists idx_matriz_linhas_pauta_id on public.matriz_linhas(pauta_id);
create index if not exists idx_matriz_linhas_persona_id on public.matriz_linhas(persona_id);
create index if not exists idx_matriz_meses_aprovada_por on public.matriz_meses(aprovada_por);
create index if not exists idx_pautas_decidida_por on public.pautas(decidida_por);
create index if not exists idx_pecas_criada_por on public.pecas(criada_por);
create index if not exists idx_pecas_formato_id on public.pecas(formato_id);
create index if not exists idx_pecas_linha_id on public.pecas(linha_id);
create index if not exists idx_pecas_pauta_id on public.pecas(pauta_id);
create index if not exists idx_pecas_pedido_por on public.pecas(pedido_por);
create index if not exists idx_pecas_persona_id on public.pecas(persona_id);
create index if not exists idx_publicacoes_marcada_por on public.publicacoes(marcada_por);
create index if not exists idx_publicacoes_versao_id on public.publicacoes(versao_id);
create index if not exists idx_team_members_user_id on public.team_members(user_id);
create index if not exists idx_uso_eventos_pauta_id on public.uso_eventos(pauta_id);
create index if not exists idx_uso_eventos_peca_id on public.uso_eventos(peca_id);
create index if not exists idx_uso_eventos_versao_id on public.uso_eventos(versao_id);
