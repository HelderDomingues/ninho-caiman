-- Teste da 0011: falha terminal e proteção do conteúdo de jobs.
-- Rode depois da 0011. Termina em rollback.
begin;

do $$
begin
  create temp table _r (
    ordem int, teste text, esperado text, obtido text, ok boolean
  ) on commit drop;
end $$;
grant insert, select on _r to authenticated, service_role;

insert into auth.users (id, email, raw_user_meta_data)
values ('61111111-1111-1111-1111-111111111111', 'p2-a@teste.local', '{"nome":"P2 A"}');
insert into teams (id, nome)
values ('62222222-2222-2222-2222-222222222222', 'Time P2');
insert into team_members (team_id, user_id, papel)
values ('62222222-2222-2222-2222-222222222222', '61111111-1111-1111-1111-111111111111', 'admin');
insert into accounts (id, nome, escopo, team_id)
values ('63333333-3333-3333-3333-333333333333', 'Conta P2', 'time', '62222222-2222-2222-2222-222222222222');
insert into lotes (id, account_id, tema)
values ('64444444-4444-4444-4444-444444444444', '63333333-3333-3333-3333-333333333333', 'Teste P2');
insert into pecas (id, account_id, lote_id, formato_id)
values ('65555555-5555-5555-5555-555555555555', '63333333-3333-3333-3333-333333333333',
  '64444444-4444-4444-4444-444444444444', 'ig_imagem_unica');
insert into jobs (id, account_id, tipo, status, peca_id, lote_id, saida)
values
  ('66666666-6666-6666-6666-666666666666', '63333333-3333-3333-3333-333333333333',
    'gerar_texto', 'pendente', '65555555-5555-5555-5555-555555555555',
    '64444444-4444-4444-4444-444444444444', '{"visual_conceito":"conteúdo interno"}'),
  ('67777777-7777-7777-7777-777777777777', '63333333-3333-3333-3333-333333333333',
    'gerar_imagem', 'rodando', '65555555-5555-5555-5555-555555555555',
    '64444444-4444-4444-4444-444444444444', null);

set local role authenticated;
set local request.jwt.claims = '{"sub":"61111111-1111-1111-1111-111111111111","role":"authenticated"}';

do $$
declare
  v_saida text;
  v_status text;
begin
  select status into v_status
    from public.jobs where id = '66666666-6666-6666-6666-666666666666';
  insert into _r values (1, 'membro autorizado lê metadado seguro de job', 'pendente',
    coalesce(v_status, 'sem linha'), v_status = 'pendente');

  begin
    select saida::text into v_saida
      from public.jobs where id = '66666666-6666-6666-6666-666666666666';
    insert into _r values (2, 'membro não lê jobs.saida pela API', 'sem permissão',
      coalesce(v_saida, 'sem linha'), false);
  exception when insufficient_privilege then
    insert into _r values (2, 'membro não lê jobs.saida pela API', 'sem permissão',
      'sem permissão', true);
  when others then
    insert into _r values (2, 'membro não lê jobs.saida pela API', 'sem permissão',
      'erro SQL inesperado', false);
  end;
end $$;

insert into _r values
  (3, 'membro não tem privilégio SELECT na coluna saida', 'false',
    has_column_privilege('authenticated', 'public.jobs', 'saida', 'SELECT')::text,
    not has_column_privilege('authenticated', 'public.jobs', 'saida', 'SELECT')),
  (4, 'progresso do lote segue consultável', 'texto',
    (select etapa from public.v_lote_progresso where lote_id = '64444444-4444-4444-4444-444444444444'),
    (select etapa = 'texto' from public.v_lote_progresso where lote_id = '64444444-4444-4444-4444-444444444444'));

reset role;
insert into _r
select 5, 'falhar_job_final só executa por service_role', 'service_role|false|false',
  coalesce(has_function_privilege('service_role', p.oid, 'EXECUTE')::text, 'false') || '|' ||
  coalesce(has_function_privilege('anon', p.oid, 'EXECUTE')::text, 'false') || '|' ||
  coalesce(has_function_privilege('authenticated', p.oid, 'EXECUTE')::text, 'false'),
  p.oid is not null
    and has_function_privilege('service_role', p.oid, 'EXECUTE')
    and not has_function_privilege('anon', p.oid, 'EXECUTE')
    and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
from (select to_regprocedure('public.falhar_job_final(uuid,text)') as oid) p;

set local role service_role;
do $$
declare v_saida text;
begin
  select saida::text into v_saida from public.jobs
   where id = '66666666-6666-6666-6666-666666666666';
  insert into _r values (6, 'service_role mantém leitura de jobs.saida',
    '{"visual_conceito": "conteúdo interno"}', coalesce(v_saida, 'sem linha'),
    v_saida = '{"visual_conceito": "conteúdo interno"}');
end $$;

do $$
begin
  begin
    execute 'select public.falhar_job_final($1, $2)'
      using '67777777-7777-7777-7777-777777777777'::uuid, repeat('x', 600);
    insert into _r values (7, 'falha terminal marca erro e corta mensagem', 'erro|500|true|true',
      (select status || '|' || length(erro) || '|' || (terminado_em is not null) || '|' ||
          (max_tentativas = tentativas)
       from public.jobs where id = '67777777-7777-7777-7777-777777777777'),
      (select status = 'erro' and length(erro) = 500 and terminado_em is not null
          and max_tentativas = tentativas
       from public.jobs where id = '67777777-7777-7777-7777-777777777777'));
  exception when undefined_function then
    insert into _r values (7, 'falha terminal marca erro e corta mensagem', 'erro|500|true|true',
      'função ausente', false);
  when others then
    insert into _r values (7, 'falha terminal marca erro e corta mensagem', 'erro|500|true|true',
      'erro SQL inesperado', false);
  end;
end $$;

reset role;
select teste, esperado, obtido, case when ok then 'ok' else 'falhou' end as resultado
from _r order by ordem;

rollback;
