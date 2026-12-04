-- Teste da 0009 (Configurações por rede, identidade visual e Galeria paginada).
-- Rode no SQL Editor do Supabase de teste, depois da 0009_configuracoes_modelo.sql.
-- Não grava nada: termina em rollback. Devolve 23 linhas, todas com "ok".
-- Se o SQL Editor avisar de operação destrutiva, clique em "Run query".
begin;

-- As tabelas temporárias ficam dentro de um bloco para o editor do Supabase
-- não oferecer "Run and enable RLS", que põe um ALTER TABLE depois do rollback.
do $$
begin
  create temp table _r (ordem int, teste text, esperado text, obtido text, ok boolean) on commit drop;
end $$;
grant insert, select, update on _r to authenticated;
grant insert, select, update on _r to anon;

-- =========================================================
-- Fixtures: dois times, três usuários, duas contas e 30 peças
-- =========================================================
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
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Conta B', 'time', '55555555-5555-5555-5555-555555555555', 'quem_opera');

insert into lotes (id, account_id, tema) values
  ('f1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Tema A'),
  ('f2222222-2222-2222-2222-222222222222', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Tema B');

-- 30 peças na conta A: 20 de Instagram e 10 de YouTube, para paginar em 24 + 6.
insert into pecas (account_id, lote_id, formato_id, estado)
select 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f1111111-1111-1111-1111-111111111111',
  case when g % 3 = 0 then 'yt_post_comunidade' else 'ig_imagem_unica' end,
  (array['publicada','aprovada','em_revisao','recusada'])[1 + (g % 4)]
from generate_series(1, 30) g;

insert into pecas (account_id, lote_id, formato_id, estado) values
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'f2222222-2222-2222-2222-222222222222', 'ig_imagem_unica', 'em_revisao');

-- Ajustes de rede já existentes na conta A (o teste 8 cria e apaga o LinkedIn).
insert into account_redes (account_id, rede, perfil, ajuste) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Instagram', '@contaa', 'Ajuste da conta A no Instagram');

-- =========================================================
-- 1 a 3: personas com redes
-- =========================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

do $$
declare v_redes text[];
begin
  insert into personas (id, account_id, nome)
  values ('e1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Persona nova')
  returning redes into v_redes;
  insert into _r values (1, 'persona sem redes ganha as 5 redes', '5 ligadas',
    coalesce(array_length(v_redes, 1), 0)::text,
    v_redes = array['Instagram','Facebook','LinkedIn','YouTube','Site e blog']);
end $$;

do $$
begin
  begin
    insert into personas (account_id, nome, redes)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Persona TikTok', '{TikTok}');
    insert into _r values (2, 'check rejeita rede fora da lista', 'recusado', 'permitido', false);
  exception when check_violation then
    insert into _r values (2, 'check rejeita rede fora da lista', 'recusado', 'recusado', true);
  end;
end $$;

do $$
begin
  begin
    insert into personas (account_id, nome, redes)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Persona sem rede', '{}');
    insert into _r values (3, 'check rejeita lista de redes vazia', 'recusado', 'permitido', false);
  exception when check_violation then
    insert into _r values (3, 'check rejeita lista de redes vazia', 'recusado', 'recusado', true);
  end;
end $$;

-- 4: a coluna antiga saiu
insert into _r values (4, 'account_formatos sem ajuste_canal', '0',
  (select count(*)::text from information_schema.columns
    where table_schema = 'public' and table_name = 'account_formatos' and column_name = 'ajuste_canal'),
  (select count(*) = 0 from information_schema.columns
    where table_schema = 'public' and table_name = 'account_formatos' and column_name = 'ajuste_canal'));

-- =========================================================
-- 5 a 10: account_redes e personas
-- =========================================================
-- 5: operador (membro do time) lê
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';

insert into _r values (5, 'membro do time lê account_redes', '1',
  (select count(*)::text from account_redes where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  (select count(*) = 1 from account_redes where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'));

-- 6 e 7: usuário de fora e operador não escrevem
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';

insert into _r values (6, 'usuário de fora lê 0 redes da conta A', '0',
  (select count(*)::text from account_redes where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  (select count(*) = 0 from account_redes where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'));

set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';

do $$
declare v_n int;
begin
  update account_redes set ajuste = 'mudou'
  where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  get diagnostics v_n = row_count;
  insert into _r values (7, 'operador não escreve em account_redes', '0', v_n::text, v_n = 0);
end $$;

-- 8: admin insere, edita e apaga
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

do $$
declare v_i int; v_u int; v_d int; v_f int;
begin
  insert into account_redes (account_id, rede, perfil, ajuste)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'LinkedIn', '@contaa', 'Ajuste LinkedIn');
  get diagnostics v_i = row_count;
  update account_redes set ajuste = 'Ajuste LinkedIn editado'
  where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and rede = 'LinkedIn';
  get diagnostics v_u = row_count;
  delete from account_redes
  where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and rede = 'LinkedIn';
  get diagnostics v_d = row_count;
  select count(*) into v_f from account_redes
  where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and rede = 'LinkedIn';
  insert into _r values (8, 'admin escreve, edita e apaga em account_redes', '1/1/1/0',
    v_i || '/' || v_u || '/' || v_d || '/' || v_f,
    v_i = 1 and v_u = 1 and v_d = 1 and v_f = 0);
end $$;

-- 9: admin muda as redes de uma persona
do $$
declare v_n int; v_redes text[];
begin
  update personas set redes = '{Instagram,YouTube}'
  where id = 'e1111111-1111-1111-1111-111111111111';
  get diagnostics v_n = row_count;
  select redes into v_redes from personas where id = 'e1111111-1111-1111-1111-111111111111';
  insert into _r values (9, 'admin atualiza redes da persona', '1 e 2',
    v_n || ' e ' || coalesce(array_length(v_redes, 1), 0),
    v_n = 1 and v_redes = array['Instagram','YouTube']);
end $$;

-- 10: usuário de fora não lê personas da conta
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';

insert into _r values (10, 'usuário de fora lê 0 personas da conta A', '0',
  (select count(*)::text from personas where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  (select count(*) = 0 from personas where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'));

-- =========================================================
-- 11 a 13: identidade visual
-- =========================================================
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

do $$
declare v_i int; v_u int;
begin
  insert into identidade_visual (account_id, cor_primaria, regras)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '#112233', 'Regras da marca')
  on conflict (account_id) do update set cor_primaria = excluded.cor_primaria;
  get diagnostics v_i = row_count;
  update identidade_visual set cor_secundaria = '#445566'
  where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  get diagnostics v_u = row_count;
  insert into _r values (11, 'admin grava identidade_visual (upsert)', '1/1',
    v_i || '/' || v_u, v_i = 1 and v_u = 1);
end $$;

set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';

insert into _r values (12, 'membro do time lê identidade_visual', '1',
  (select count(*)::text from identidade_visual where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  (select count(*) = 1 from identidade_visual where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'));

do $$
declare v_n int;
begin
  update identidade_visual set regras = 'tentou mudar'
  where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  get diagnostics v_n = row_count;
  insert into _r values (13, 'operador não escreve em identidade_visual', '0', v_n::text, v_n = 0);
end $$;

-- =========================================================
-- 14 e 15: bucket 'marca'
-- =========================================================
reset role;
insert into _r values (14, 'bucket marca existe e é privado', 'false',
  coalesce((select b.public::text from storage.buckets b where b.id = 'marca'), 'não existe'),
  exists (select 1 from storage.buckets b where b.id = 'marca' and b.public = false));

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

do $$
declare v_a int := 0; v_b int := 0;
begin
  insert into storage.objects (bucket_id, name)
  values ('marca', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/logo.png');
  get diagnostics v_a = row_count;

  perform set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);

  begin
    insert into storage.objects (bucket_id, name)
    values ('marca', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/invasor.png');
    get diagnostics v_b = row_count;
  exception when insufficient_privilege then
    v_b := 0;
  end;

  insert into _r values (15, 'admin insere na pasta da conta, de fora não insere', '1 e 0',
    v_a || ' e ' || v_b, v_a = 1 and v_b = 0);
end $$;

-- =========================================================
-- 16 a 23: view da Galeria
-- =========================================================
-- Volta para o admin da conta A (o teste 15 terminou como usuário de fora).
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

insert into _r values (16, 'view tem rede, formato_nome e security_invoker', '2 e true',
  (select count(*)::text from information_schema.columns
    where table_schema = 'public' and table_name = 'v_galeria_pecas'
      and column_name in ('rede','formato_nome'))
  || ' e ' ||
  coalesce((select ('security_invoker=true' = any(reloptions))::text
    from pg_class where oid = 'public.v_galeria_pecas'::regclass), 'false'),
  (select count(*) = 2 from information_schema.columns
    where table_schema = 'public' and table_name = 'v_galeria_pecas'
      and column_name in ('rede','formato_nome'))
  and coalesce((select 'security_invoker=true' = any(reloptions)
    from pg_class where oid = 'public.v_galeria_pecas'::regclass), false));

-- 17: rede bate com formatos.canal em uma peça de Instagram e uma de YouTube
insert into _r values (17, 'rede da view é o canal do formato', 'Instagram e YouTube',
  coalesce((select rede from v_galeria_pecas where formato_id = 'ig_imagem_unica' limit 1), 'sem IG')
  || ' e ' ||
  coalesce((select rede from v_galeria_pecas where formato_id = 'yt_post_comunidade' limit 1), 'sem YT'),
  (select rede = 'Instagram' from v_galeria_pecas where formato_id = 'ig_imagem_unica' limit 1)
  and (select rede = 'YouTube' from v_galeria_pecas where formato_id = 'yt_post_comunidade' limit 1));

-- 18: filtro por rede bate com a contagem direta
insert into _r values (18, 'filtro Instagram bate com pecas + formatos', '20 e 20',
  (select count(*)::text from v_galeria_pecas where rede = 'Instagram')
  || ' e ' ||
  (select count(*)::text from pecas p join formatos f on f.id = p.formato_id
    where p.account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and f.canal = 'Instagram'),
  (select count(*) from v_galeria_pecas where rede = 'Instagram')
  = (select count(*) from pecas p join formatos f on f.id = p.formato_id
    where p.account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and f.canal = 'Instagram'));

-- 19: paginação por keyset, 24 + 6, sem repetir
do $$
declare v_p1 int; v_p2 int; v_rep int; v_ts timestamptz; v_id uuid;
begin
  select count(*) into v_p1
  from (select id from v_galeria_pecas order by criada_em desc, id desc limit 24) x;

  select criada_em, id into v_ts, v_id
  from v_galeria_pecas order by criada_em desc, id desc limit 1 offset 23;

  select count(*) into v_p2
  from (select id from v_galeria_pecas
    where (criada_em, id) < (v_ts, v_id)
    order by criada_em desc, id desc limit 24) x;

  select count(*) into v_rep
  from (
    (select id from v_galeria_pecas order by criada_em desc, id desc limit 24)
    intersect
    (select id from v_galeria_pecas
      where (criada_em, id) < (v_ts, v_id)
      order by criada_em desc, id desc limit 24)
  ) y;

  insert into _r values (19, 'paginação devolve 24 + 6 sem repetir', '24 e 6 e 0',
    v_p1 || ' e ' || v_p2 || ' e ' || v_rep,
    v_p1 = 24 and v_p2 = 6 and v_rep = 0);
end $$;

-- 20: contagem por estado na view bate com pecas
insert into _r values (20, 'contagem por estado bate com pecas', '0 diferenças',
  ((select count(*) from (
      select estado, count(*) as n from v_galeria_pecas group by estado
      except
      select estado, count(*) from pecas
        where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' group by estado) d)
   + (select count(*) from (
      select estado, count(*) from pecas
        where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' group by estado
      except
      select estado, count(*) as n from v_galeria_pecas group by estado) d))::text,
  ((select count(*) from (
      select estado, count(*) as n from v_galeria_pecas group by estado
      except
      select estado, count(*) from pecas
        where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' group by estado) d)
   + (select count(*) from (
      select estado, count(*) from pecas
        where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' group by estado
      except
      select estado, count(*) as n from v_galeria_pecas group by estado) d)) = 0);

-- 21: conta B não vê peças da conta A
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';

insert into _r values (21, 'conta B vê 0 peças da conta A na view', '0',
  (select count(*)::text from v_galeria_pecas where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  (select count(*) = 0 from v_galeria_pecas where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'));

-- 22: anon não lê a view
reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';

do $$
declare v_n int;
begin
  select count(*) into v_n from v_galeria_pecas;
  insert into _r values (22, 'anon não lê v_galeria_pecas', 'recusado ou 0',
    case when v_n = 0 then '0' else v_n::text end, v_n = 0);
exception when insufficient_privilege then
  insert into _r values (22, 'anon não lê v_galeria_pecas', 'recusado ou 0', 'recusado', true);
end $$;

-- 23: índice de paginação
reset role;
insert into _r values (23, 'índice idx_pecas_conta_criada existe', '1',
  (select count(*)::text from pg_indexes
    where schemaname = 'public' and indexname = 'idx_pecas_conta_criada'),
  (select count(*) = 1 from pg_indexes
    where schemaname = 'public' and indexname = 'idx_pecas_conta_criada'));

select teste, esperado, obtido, case when ok then 'ok' else 'falhou' end as resultado
from _r order by ordem;
rollback;
