-- Teste da 0007 (Galeria). Rode no SQL Editor do Supabase de teste, depois da 0007_galeria.sql.
-- Não grava nada: termina em rollback. Devolve 16 linhas, todas com "ok".
-- Se o SQL Editor avisar de operação destrutiva, clique em "Run query".
begin;

-- As tabelas temporárias ficam dentro de um bloco para o editor do Supabase
-- não oferecer "Run and enable RLS", que põe um ALTER TABLE depois do rollback.
do $$
begin
  create temp table _r (ordem int, teste text, esperado text, obtido text, ok boolean) on commit drop;
  create temp table _u0 (n int) on commit drop;
end $$;
grant insert, select, update on _r to authenticated;
grant insert, select, update on _r to anon;

-- Base de custos antes de qualquer coisa: se o teste gravar uso_eventos, a conta muda.
insert into _u0 select count(*) from uso_eventos;

-- =========================================================
-- Fixtures: dois usuários, duas contas, peças nos estados da galeria
-- =========================================================
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'um@teste.local', '{"nome":"Um"}'),
  ('33333333-3333-3333-3333-333333333333', 'tres@teste.local', '{"nome":"Três"}');

insert into teams (id, nome) values
  ('44444444-4444-4444-4444-444444444444', 'Time Um'),
  ('55555555-5555-5555-5555-555555555555', 'Time Dois');
insert into team_members (team_id, user_id, papel) values
  ('44444444-4444-4444-4444-444444444444', '11111111-1111-1111-1111-111111111111', 'admin'),
  ('55555555-5555-5555-5555-555555555555', '33333333-3333-3333-3333-333333333333', 'admin');

insert into accounts (id, nome, escopo, team_id, modo_aprovacao) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Conta A', 'time', '44444444-4444-4444-4444-444444444444', 'quem_opera'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Conta B', 'time', '55555555-5555-5555-5555-555555555555', 'quem_opera');

insert into lotes (id, account_id, tema) values
  ('f1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Tema Galeria A'),
  ('f2222222-2222-2222-2222-222222222222', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Tema Galeria B');

insert into pecas (id, account_id, lote_id, formato_id, estado) values
  ('d1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f1111111-1111-1111-1111-111111111111', 'ig_imagem_unica', 'criada'),
  ('d2222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f1111111-1111-1111-1111-111111111111', 'ig_imagem_unica', 'em_revisao'),
  ('d3333333-3333-3333-3333-333333333333', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f1111111-1111-1111-1111-111111111111', 'ig_carrossel', 'aprovada'),
  ('d4444444-4444-4444-4444-444444444444', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f1111111-1111-1111-1111-111111111111', 'ig_imagem_unica', 'publicada'),
  ('d5555555-5555-5555-5555-555555555555', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f1111111-1111-1111-1111-111111111111', 'ig_imagem_unica', 'recusada'),
  ('d6666666-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f1111111-1111-1111-1111-111111111111', 'ig_imagem_unica', 'em_revisao'),
  ('d7777777-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f1111111-1111-1111-1111-111111111111', 'ig_imagem_unica', 'em_revisao'),
  ('d8888888-2222-2222-2222-222222222222', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'f2222222-2222-2222-2222-222222222222', 'ig_imagem_unica', 'em_revisao');

-- d6 tem duas versões com arquivos diferentes: vale a da maior versão.
-- d7 tem versão sem arquivo: a capa fica nula.
insert into peca_versoes (id, peca_id, n, status, autor, asset_paths) values
  ('66666661-6666-6666-6666-666666666666', 'd6666666-1111-1111-1111-111111111111', 1, 'substituida', 'IA (simulado)',
    array['aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/d6666666-1111-1111-1111-111111111111/v1/antigo.png']),
  ('66666662-6666-6666-6666-666666666666', 'd6666666-1111-1111-1111-111111111111', 2, 'aguardando', 'IA (simulado)',
    array['aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/d6666666-1111-1111-1111-111111111111/v2/nova.png']),
  ('77777771-7777-7777-7777-777777777777', 'd7777777-1111-1111-1111-111111111111', 1, 'aguardando', 'IA (simulado)', '{}');

-- Objeto de teste no bucket, no caminho certo da conta A. Só entra se a 0007 rodou.
insert into storage.objects (bucket_id, name)
select 'pecas', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/d6666666-1111-1111-1111-111111111111/v1/teste.png'
where exists (select 1 from storage.buckets where id = 'pecas');

-- =========================================================
-- 1 a 5: bucket e policies de storage
-- =========================================================
insert into _r values (1, 'bucket pecas existe e é privado', 'false',
  coalesce((select b.public::text from storage.buckets b where b.id = 'pecas'), 'não existe'),
  exists (select 1 from storage.buckets b where b.id = 'pecas' and b.public = false));

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

insert into _r values (2, 'membro da conta A lê objeto da conta A', '1',
  (select count(*)::text from storage.objects
    where bucket_id = 'pecas'
      and name = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/d6666666-1111-1111-1111-111111111111/v1/teste.png'),
  (select count(*) = 1 from storage.objects
    where bucket_id = 'pecas'
      and name = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/d6666666-1111-1111-1111-111111111111/v1/teste.png'));

set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';

insert into _r values (3, 'conta B não lê objeto da conta A', '0',
  (select count(*)::text from storage.objects
    where bucket_id = 'pecas'
      and name = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/d6666666-1111-1111-1111-111111111111/v1/teste.png'),
  (select count(*) = 0 from storage.objects
    where bucket_id = 'pecas'
      and name = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/d6666666-1111-1111-1111-111111111111/v1/teste.png'));

set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

do $$
begin
  begin
    insert into storage.objects (bucket_id, name)
    values ('pecas', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/d1111111-1111-1111-1111-111111111111/v1/nao-deve.png');
    insert into _r values (4, 'conta A não insere no bucket pecas', 'recusado', 'permitido', false);
  exception when insufficient_privilege then
    insert into _r values (4, 'conta A não insere no bucket pecas', 'recusado', 'recusado', true);
  when others then
    insert into _r values (4, 'conta A não insere no bucket pecas', 'recusado', sqlerrm, false);
  end;
end $$;

reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';

do $$
declare v_n int;
begin
  select count(*) into v_n from storage.objects
    where bucket_id = 'pecas'
      and name = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/d6666666-1111-1111-1111-111111111111/v1/teste.png';
  insert into _r values (5, 'anon não lê objeto do bucket pecas', '0', v_n::text, v_n = 0);
exception when insufficient_privilege then
  insert into _r values (5, 'anon não lê objeto do bucket pecas', '0', '0', true);
end $$;

-- =========================================================
-- 6 a 13: rótulos, capa e isolamento na v_galeria_pecas (conta A)
-- =========================================================
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

insert into _r values (6, 'peça criada tem rótulo Em revisão', 'Em revisão',
  coalesce((select rotulo from v_galeria_pecas where id = 'd1111111-1111-1111-1111-111111111111'), 'sem peça'),
  (select rotulo = 'Em revisão' from v_galeria_pecas where id = 'd1111111-1111-1111-1111-111111111111'));

insert into _r values (7, 'em_revisao tem rótulo Em revisão', 'Em revisão',
  coalesce((select rotulo from v_galeria_pecas where id = 'd2222222-2222-2222-2222-222222222222'), 'sem peça'),
  (select rotulo = 'Em revisão' from v_galeria_pecas where id = 'd2222222-2222-2222-2222-222222222222'));

insert into _r values (8, 'aprovada tem rótulo Aguardando publicação', 'Aguardando publicação',
  coalesce((select rotulo from v_galeria_pecas where id = 'd3333333-3333-3333-3333-333333333333'), 'sem peça'),
  (select rotulo = 'Aguardando publicação' from v_galeria_pecas where id = 'd3333333-3333-3333-3333-333333333333'));

insert into _r values (9, 'publicada tem rótulo Publicada', 'Publicada',
  coalesce((select rotulo from v_galeria_pecas where id = 'd4444444-4444-4444-4444-444444444444'), 'sem peça'),
  (select rotulo = 'Publicada' from v_galeria_pecas where id = 'd4444444-4444-4444-4444-444444444444'));

insert into _r values (10, 'recusada tem rótulo Recusada', 'Recusada',
  coalesce((select rotulo from v_galeria_pecas where id = 'd5555555-5555-5555-5555-555555555555'), 'sem peça'),
  (select rotulo = 'Recusada' from v_galeria_pecas where id = 'd5555555-5555-5555-5555-555555555555'));

insert into _r values (11, 'capa é o primeiro arquivo da maior versão',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/d6666666-1111-1111-1111-111111111111/v2/nova.png',
  coalesce((select capa from v_galeria_pecas where id = 'd6666666-1111-1111-1111-111111111111'), 'sem peça'),
  (select capa = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/d6666666-1111-1111-1111-111111111111/v2/nova.png'
     from v_galeria_pecas where id = 'd6666666-1111-1111-1111-111111111111'));

insert into _r values (12, 'capa nula quando não há arquivo', 'nula',
  coalesce((select capa from v_galeria_pecas where id = 'd7777777-1111-1111-1111-111111111111'), 'sem peça'),
  (select capa is null from v_galeria_pecas where id = 'd7777777-1111-1111-1111-111111111111'));

insert into _r values (13, 'conta A vê só as peças da conta A', '7',
  (select count(*)::text from v_galeria_pecas),
  (select count(*) = 7 from v_galeria_pecas));

-- 14: conta B não vê nenhuma peça da conta A
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';

insert into _r values (14, 'conta B vê 0 peças da conta A', '0',
  (select count(*)::text from v_galeria_pecas where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  (select count(*) = 0 from v_galeria_pecas where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'));

-- 15: anon não lê a view
reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';

do $$
declare v_n int;
begin
  select count(*) into v_n from v_galeria_pecas;
  insert into _r values (15, 'anon não lê v_galeria_pecas', 'recusado ou 0',
    case when v_n = 0 then '0' else v_n::text end, v_n = 0);
exception when insufficient_privilege then
  insert into _r values (15, 'anon não lê v_galeria_pecas', 'recusado ou 0', 'recusado', true);
end $$;

-- 16: nenhum custo gravado em uso_eventos durante o teste
reset role;
insert into _r values (16, 'nenhum custo em uso_eventos',
  (select n::text from _u0),
  (select count(*)::text from uso_eventos),
  (select count(*) = (select n from _u0) from uso_eventos));

select teste, esperado, obtido, case when ok then 'ok' else 'falhou' end as resultado
from _r order by ordem;
rollback;
