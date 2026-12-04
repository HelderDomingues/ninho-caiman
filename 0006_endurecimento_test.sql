-- Teste da 0006. Rode depois da 0006. Termina em rollback.
-- Se o SQL Editor avisar de operação destrutiva, clique em "Run query".
begin;
-- As tabelas temporárias ficam dentro de um bloco para o editor do Supabase
-- não oferecer "Run and enable RLS", que põe um ALTER TABLE depois do rollback.
do $$
begin
  create temp table _r (ordem int, teste text, esperado text, obtido text, ok boolean) on commit drop;
  create temp table _c (pa uuid, va uuid, pb uuid, pc uuid) on commit drop;
end $$;
grant insert, select, update on _r to authenticated;
grant insert, select, update on _c to authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'um@teste.local', '{"nome":"Um"}'),
  ('22222222-2222-2222-2222-222222222222', 'dois@teste.local', '{"nome":"Dois"}'),
  ('33333333-3333-3333-3333-333333333333', 'tres@teste.local', '{"nome":"Três"}');

insert into teams (id, nome) values
  ('44444444-4444-4444-4444-444444444444', 'Time Um'),
  ('55555555-5555-5555-5555-555555555555', 'Time Dois');
insert into team_members (team_id, user_id, papel) values
  ('44444444-4444-4444-4444-444444444444', '11111111-1111-1111-1111-111111111111', 'admin'),
  ('44444444-4444-4444-4444-444444444444', '22222222-2222-2222-2222-222222222222', 'operador'),
  ('55555555-5555-5555-5555-555555555555', '33333333-3333-3333-3333-333333333333', 'admin');
insert into accounts (id, nome, escopo, team_id, modo_aprovacao) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Conta A', 'time', '44444444-4444-4444-4444-444444444444', 'quem_opera'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Conta B', 'time', '55555555-5555-5555-5555-555555555555', 'quem_opera'),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'Conta C', 'time', '44444444-4444-4444-4444-444444444444', 'so_admin');
insert into _c values (null, null, null, null);
insert into lotes (id, account_id, tema) values
  ('f1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Lote A'),
  ('f3333333-3333-3333-3333-333333333333', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'Lote C');
insert into pecas (id, account_id, lote_id, formato_id, estado) values
  ('d1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f1111111-1111-1111-1111-111111111111', 'ig_imagem_unica', 'em_revisao'),
  ('d2222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f1111111-1111-1111-1111-111111111111', 'ig_carrossel', 'em_revisao'),
  ('d3333333-3333-3333-3333-333333333333', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'f3333333-3333-3333-3333-333333333333', 'ig_imagem_unica', 'em_revisao');
insert into peca_versoes (id, peca_id, n, status, autor, chamada, legenda) values
  ('e1111111-1111-1111-1111-111111111111', 'd1111111-1111-1111-1111-111111111111', 1, 'aguardando', 'IA (simulado)', 'Chamada A1', 'Legenda A1'),
  ('e2222222-2222-2222-2222-222222222222', 'd2222222-2222-2222-2222-222222222222', 1, 'aguardando', 'IA (simulado)', 'Chamada A2', 'Legenda A2'),
  ('e3333333-3333-3333-3333-333333333333', 'd3333333-3333-3333-3333-333333333333', 1, 'aguardando', 'IA (simulado)', 'Chamada C', 'Legenda C');
insert into jobs (id, account_id, tipo, status, entrada) values
  ('f2222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'gerar_peca', 'pendente', '{}');
insert into uso_eventos (id, account_id, etapa) values
  ('f4444444-4444-4444-4444-444444444444', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'texto');
insert into personas (id, account_id, nome) values
  ('f5555555-5555-5555-5555-555555555555', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Persona A');
update _c set pa = 'd1111111-1111-1111-1111-111111111111', va = 'e1111111-1111-1111-1111-111111111111',
  pb = 'd2222222-2222-2222-2222-222222222222', pc = 'd3333333-3333-3333-3333-333333333333';

insert into _r
select 1, 'anon não executa as 11 funções', '0', count(*)::text, count(*) = 0
from (values ('public.can_access_account(uuid)'), ('public.can_approve(uuid)'), ('public.is_account_admin(uuid)'),
  ('public.is_team_member(uuid)'), ('public.configurar_conta_padrao()'), ('public.criar_perfil_e_conta()'),
  ('public.criar_tema(uuid,text,uuid,text,text[],uuid,text)'), ('public.aprovar_peca(uuid,uuid)'),
  ('public.marcar_publicada(uuid,text)'), ('public.pedir_ajuste_peca(uuid,text)'), ('public.recusar_peca(uuid,text)')) v(sig)
where has_function_privilege('anon', v.sig, 'EXECUTE');

insert into _r
select 2, 'authenticated executa as 11 funções', '11', count(*)::text, count(*) = 11
from (values ('public.can_access_account(uuid)'), ('public.can_approve(uuid)'), ('public.is_account_admin(uuid)'),
  ('public.is_team_member(uuid)'), ('public.configurar_conta_padrao()'), ('public.criar_perfil_e_conta()'),
  ('public.criar_tema(uuid,text,uuid,text,text[],uuid,text)'), ('public.aprovar_peca(uuid,uuid)'),
  ('public.marcar_publicada(uuid,text)'), ('public.pedir_ajuste_peca(uuid,text)'), ('public.recusar_peca(uuid,text)')) v(sig)
where has_function_privilege('authenticated', v.sig, 'EXECUTE');

insert into _r
select 3, 'trigger de versão tem search_path fixo', '1', count(*)::text, count(*) = 1
from pg_proc where proname = 'bloquear_edicao_versao_aprovada'
  and 'search_path=public' = any(coalesce(proconfig, '{}'));

set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';

do $$
declare v_n int;
begin
  update public.pecas set estado = 'recusada' where id = (select pa from _c);
  get diagnostics v_n = row_count;
  insert into _r values (4, 'UPDATE direto em pecas', '0', v_n::text, v_n = 0);
  delete from public.pecas where id = (select pa from _c);
  get diagnostics v_n = row_count;
  insert into _r values (5, 'DELETE direto em pecas', '0', v_n::text, v_n = 0);
  begin
    insert into public.pecas (account_id, formato_id) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'ig_imagem_unica');
    insert into _r values (6, 'INSERT direto em pecas', 'recusado', 'permitido', false);
  exception when insufficient_privilege then
    insert into _r values (6, 'INSERT direto em pecas', 'recusado', 'recusado', true);
  when others then
    insert into _r values (6, 'INSERT direto em pecas', 'recusado', sqlerrm, false);
  end;
  update public.peca_versoes set legenda = 'x' where id = (select va from _c);
  get diagnostics v_n = row_count;
  insert into _r values (7, 'UPDATE direto em peca_versoes', '0', v_n::text, v_n = 0);
  delete from public.peca_versoes where id = (select va from _c);
  get diagnostics v_n = row_count;
  insert into _r values (8, 'DELETE direto em peca_versoes', '0', v_n::text, v_n = 0);
  begin
    insert into public.peca_versoes (peca_id, n, autor) values ((select pa from _c), 9, 'x');
    insert into _r values (9, 'INSERT direto em peca_versoes', 'recusado', 'permitido', false);
  exception when insufficient_privilege then
    insert into _r values (9, 'INSERT direto em peca_versoes', 'recusado', 'recusado', true);
  when others then
    insert into _r values (9, 'INSERT direto em peca_versoes', 'recusado', sqlerrm, false);
  end;
end $$;

do $$
declare v_n int;
begin
  begin
    insert into public.lotes (account_id, tema) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'x');
    insert into _r values (10, 'INSERT direto em lotes', 'recusado', 'permitido', false);
  exception when insufficient_privilege then
    insert into _r values (10, 'INSERT direto em lotes', 'recusado', 'recusado', true);
  when others then
    insert into _r values (10, 'INSERT direto em lotes', 'recusado', sqlerrm, false);
  end;
  begin
    insert into public.jobs (account_id, tipo) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'gerar_peca');
    insert into _r values (11, 'INSERT direto em jobs', 'recusado', 'permitido', false);
  exception when insufficient_privilege then
    insert into _r values (11, 'INSERT direto em jobs', 'recusado', 'recusado', true);
  when others then
    insert into _r values (11, 'INSERT direto em jobs', 'recusado', sqlerrm, false);
  end;
  update public.jobs set status = 'ok' where id = 'f2222222-2222-2222-2222-222222222222';
  get diagnostics v_n = row_count;
  insert into _r values (12, 'UPDATE direto em jobs', '0', v_n::text, v_n = 0);
  begin
    insert into public.uso_eventos (account_id, etapa) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'x');
    insert into _r values (13, 'INSERT direto em uso_eventos', 'recusado', 'permitido', false);
  exception when insufficient_privilege then
    insert into _r values (13, 'INSERT direto em uso_eventos', 'recusado', 'recusado', true);
  when others then
    insert into _r values (13, 'INSERT direto em uso_eventos', 'recusado', sqlerrm, false);
  end;
  delete from public.uso_eventos where id = 'f4444444-4444-4444-4444-444444444444';
  get diagnostics v_n = row_count;
  insert into _r values (14, 'DELETE direto em uso_eventos', '0', v_n::text, v_n = 0);
  begin
    insert into public.aprovacoes (versao_id, user_id, resumo, conteudo_hash)
    values ((select va from _c), '22222222-2222-2222-2222-222222222222', 'x', 'x');
    insert into _r values (15, 'INSERT direto em aprovacoes', 'recusado', 'permitido', false);
  exception when insufficient_privilege then
    insert into _r values (15, 'INSERT direto em aprovacoes', 'recusado', 'recusado', true);
  when others then
    insert into _r values (15, 'INSERT direto em aprovacoes', 'recusado', sqlerrm, false);
  end;
  begin
    insert into public.publicacoes (peca_id, versao_id, marcada_por)
    values ((select pa from _c), (select va from _c), '22222222-2222-2222-2222-222222222222');
    insert into _r values (16, 'INSERT direto em publicacoes', 'recusado', 'permitido', false);
  exception when insufficient_privilege then
    insert into _r values (16, 'INSERT direto em publicacoes', 'recusado', 'recusado', true);
  when others then
    insert into _r values (16, 'INSERT direto em publicacoes', 'recusado', sqlerrm, false);
  end;
end $$;

set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select public.criar_tema('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Tema novo', null, 'personalizado',
  array['ig_imagem_unica']::text[], null, 'ia');
insert into _r values (17, 'criar_tema ainda funciona', '1',
  (select count(*)::text from lotes where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and tema = 'Tema novo'),
  (select count(*) = 1 from lotes where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and tema = 'Tema novo'));

set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
select public.aprovar_peca((select pa from _c), null);
insert into _r values (18, 'operador aprova em quem_opera', 'aprovada',
  (select estado from pecas where id = (select pa from _c)),
  (select estado = 'aprovada' from pecas where id = (select pa from _c)));

do $$ begin
  begin
    perform public.aprovar_peca((select pc from _c), null);
    insert into _r values (19, 'operador não aprova em so_admin', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (19, 'operador não aprova em so_admin', 'bloqueado', sqlerrm,
      position('permissão de aprovar' in sqlerrm) > 0);
  end;
end $$;

set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select public.aprovar_peca((select pc from _c), null);
insert into _r values (20, 'admin aprova em so_admin', 'aprovada',
  (select estado from pecas where id = (select pc from _c)),
  (select estado = 'aprovada' from pecas where id = (select pc from _c)));

set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
do $$ begin
  begin
    perform public.aprovar_peca((select pb from _c), null);
    insert into _r values (21, 'conta B não aprova peça da conta A', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (21, 'conta B não aprova peça da conta A', 'bloqueado', sqlerrm,
      position('acesso a esta conta' in sqlerrm) > 0);
  end;
  begin
    perform public.pedir_ajuste_peca((select pb from _c), 'x');
    insert into _r values (22, 'conta B não pede ajuste na conta A', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (22, 'conta B não pede ajuste na conta A', 'bloqueado', sqlerrm,
      position('acesso a esta conta' in sqlerrm) > 0);
  end;
  begin
    perform public.recusar_peca((select pb from _c), 'x');
    insert into _r values (23, 'conta B não recusa peça da conta A', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (23, 'conta B não recusa peça da conta A', 'bloqueado', sqlerrm,
      position('acesso a esta conta' in sqlerrm) > 0);
  end;
  begin
    perform public.marcar_publicada((select pb from _c), null);
    insert into _r values (24, 'conta B não publica peça da conta A', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (24, 'conta B não publica peça da conta A', 'bloqueado', sqlerrm,
      position('acesso a esta conta' in sqlerrm) > 0);
  end;
end $$;

insert into _r values
  (26, 'conta B não lê dados da conta A', '0',
    ((select count(*) from pecas where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') +
     (select count(*) from jobs where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') +
     (select count(*) from uso_eventos where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'))::text,
    ((select count(*) from pecas where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') +
     (select count(*) from jobs where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') +
     (select count(*) from uso_eventos where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')) = 0);

set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
do $$ declare v_n int; begin
  update public.limites set max_versoes_por_peca = 4 where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  get diagnostics v_n = row_count;
  insert into _r values (27, 'admin ainda edita limites', '1', v_n::text, v_n = 1);
end $$;

set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
do $$ declare v_n int; begin
  update public.limites set max_versoes_por_peca = 9 where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  get diagnostics v_n = row_count;
  insert into _r values (28, 'operador não edita limites', '0', v_n::text, v_n = 0);
  insert into public.pautas (account_id, titulo, origem) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Pauta do operador', 'manual');
  insert into _r values (29, 'operador ainda cria pauta', '1',
    (select count(*)::text from pautas where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and titulo = 'Pauta do operador'),
    (select count(*) = 1 from pautas where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and titulo = 'Pauta do operador'));
  update public.personas set nome = 'x' where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  get diagnostics v_n = row_count;
  insert into _r values (30, 'operador não edita personas', '0', v_n::text, v_n = 0);
  insert into _r values (25, 'operador lê peças da conta A', 'maior que 0',
    (select count(*)::text from pecas where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
    (select count(*) > 0 from pecas where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'));
end $$;

insert into _r
select 31, 'sem policies permissivas duplicadas', '0', count(*)::text, count(*) = 0
from (
  select tablename, c from (
    select tablename, unnest(case cmd when 'ALL' then array['SELECT','INSERT','UPDATE','DELETE'] else array[cmd] end) c
    from pg_policies where schemaname = 'public' and permissive = 'PERMISSIVE'
  ) q group by tablename, c having count(*) > 1
) p;

insert into _r
select 32, 'auth.uid e auth.role sempre em select', '0', count(*)::text, count(*) = 0
from pg_policies
where schemaname = 'public'
  and (
    regexp_count(coalesce(qual,''), 'auth\.(uid|role)\(\)')
      <> regexp_count(coalesce(qual,''), 'select auth\.(uid|role)\(\)', 1, 'i')
    or regexp_count(coalesce(with_check,''), 'auth\.(uid|role)\(\)')
      <> regexp_count(coalesce(with_check,''), 'select auth\.(uid|role)\(\)', 1, 'i')
  );

insert into _r
select 33, '30 chaves estrangeiras com índice', '0', count(*)::text, count(*) = 0
from (
  values ('account_formatos','formato_id'), ('aprovacoes','user_id'), ('auditoria','account_id'),
    ('auditoria','user_id'), ('avisos','account_id'), ('avisos','pauta_id'), ('avisos','peca_id'),
    ('fontes','account_id'), ('jobs','account_id'), ('jobs','criado_por'), ('lotes','criado_por'),
    ('lotes','pauta_id'), ('matriz_linhas','account_id'), ('matriz_linhas','formato_id'),
    ('matriz_linhas','pauta_id'), ('matriz_linhas','persona_id'), ('matriz_meses','aprovada_por'),
    ('pautas','decidida_por'), ('pecas','criada_por'), ('pecas','formato_id'), ('pecas','linha_id'),
    ('pecas','pauta_id'), ('pecas','pedido_por'), ('pecas','persona_id'), ('publicacoes','marcada_por'),
    ('publicacoes','versao_id'), ('team_members','user_id'), ('uso_eventos','pauta_id'),
    ('uso_eventos','peca_id'), ('uso_eventos','versao_id')
) x(t,c)
where not exists (
  select 1 from pg_index i
  join pg_class tc on tc.oid = i.indrelid
  join pg_namespace tn on tn.oid = tc.relnamespace
  join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
  where tn.nspname = 'public' and tc.relname = x.t and a.attname = x.c
    and i.indisvalid and i.indisready and i.indpred is null
);

insert into _r
select 34, 'índices sem uso continuam existindo', '3', count(*)::text, count(*) = 3
from pg_indexes where schemaname = 'public'
  and indexname in ('accounts_team_id_idx','matriz_linhas_matriz_id_idx','avisos_user_id_idx');

reset role;
select teste, esperado, obtido, case when ok then 'ok' else 'falhou' end as resultado
from _r order by ordem;
rollback;
