-- Teste do passo 2: dois usuários, duas contas, com RLS ligada.
-- Rode no SQL Editor do Supabase de teste, depois da 0002.
-- Não grava nada: termina com rollback.

begin;

create temp table _resultado (
  ordem int,
  teste text,
  esperado text,
  obtido text,
  ok boolean
) on commit drop;
grant insert, select on _resultado to authenticated;

-- Usuários de teste. O trigger da 0002 cria perfil e conta pessoal.
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'um@teste.local', '{"nome":"Usuário Um"}'),
  ('22222222-2222-2222-2222-222222222222', 'dois@teste.local', '{"nome":"Usuário Dois"}');

update accounts set id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
 where owner_user_id = '11111111-1111-1111-1111-111111111111';
update accounts set id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
 where owner_user_id = '22222222-2222-2222-2222-222222222222';

-- Usuário 1
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

insert into _resultado values
  (1, 'u1 vê só a própria conta', '1', (select count(*)::text from accounts), (select count(*) = 1 from accounts)),
  (2, 'u1 vê só o próprio perfil', '1', (select count(*)::text from profiles), (select count(*) = 1 from profiles));

insert into public.pautas (account_id, titulo, origem)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Pauta do usuário um', 'manual');

insert into _resultado values
  (3, 'u1 lê a própria pauta', '1', (select count(*)::text from pautas), (select count(*) = 1 from pautas)),
  (4, 'u1 não lê pauta da conta 2', '0',
      (select count(*)::text from pautas where account_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),
      (select count(*) = 0 from pautas where account_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'));

do $$
begin
  begin
    insert into public.pautas (account_id, titulo, origem)
    values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Invasão', 'manual');
    insert into _resultado values (5, 'u1 não escreve na conta 2', 'bloqueado', 'permitido', false);
  exception when insufficient_privilege then
    insert into _resultado values (5, 'u1 não escreve na conta 2', 'bloqueado', 'bloqueado', true);
  end;
end $$;

insert into public.lotes (id, account_id, tema)
values ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Tema do um');

insert into public.pecas (id, account_id, lote_id, formato_id, estado)
values ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        'cccccccc-cccc-cccc-cccc-cccccccccccc', 'ig_imagem_unica', 'em_revisao');

insert into _resultado values
  (6, 'u1 vê a própria peça na galeria', '1',
      (select count(*)::text from v_galeria_pecas), (select count(*) = 1 from v_galeria_pecas));

-- Usuário 2
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';

insert into _resultado values
  (7, 'u2 vê só a própria conta', '1', (select count(*)::text from accounts), (select count(*) = 1 from accounts)),
  (8, 'u2 não vê pauta do u1', '0', (select count(*)::text from pautas), (select count(*) = 0 from pautas)),
  (9, 'u2 não vê peça do u1 na galeria', '0',
      (select count(*)::text from v_galeria_pecas), (select count(*) = 0 from v_galeria_pecas));

reset role;

select teste, esperado, obtido, case when ok then 'ok' else 'FALHOU' end as resultado
from _resultado order by ordem;

rollback;
