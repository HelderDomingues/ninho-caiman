-- Teste do passo 3: configurações, permissões e padrões por conta.
-- Rode no SQL Editor do Supabase de teste, depois da 0003.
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

-- Usuários, times e contas. O trigger da 0002 cria perfil e conta pessoal.
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'admin@teste.local', '{"nome":"Admin Um"}'),
  ('22222222-2222-2222-2222-222222222222', 'operador@teste.local', '{"nome":"Operador Um"}'),
  ('33333333-3333-3333-3333-333333333333', 'outro@teste.local', '{"nome":"Admin Dois"}');

insert into teams (id, nome) values
  ('44444444-4444-4444-4444-444444444444', 'Time Um'),
  ('55555555-5555-5555-5555-555555555555', 'Time Dois');

insert into team_members (team_id, user_id, papel) values
  ('44444444-4444-4444-4444-444444444444', '11111111-1111-1111-1111-111111111111', 'admin'),
  ('44444444-4444-4444-4444-444444444444', '22222222-2222-2222-2222-222222222222', 'operador'),
  ('55555555-5555-5555-5555-555555555555', '33333333-3333-3333-3333-333333333333', 'admin');

insert into accounts (id, nome, escopo, team_id) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Conta Um', 'time', '44444444-4444-4444-4444-444444444444'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Conta Dois', 'time', '55555555-5555-5555-5555-555555555555');

-- Conta nova já nasce configurada
insert into _resultado values
  (1, 'conta nova nasce com 7 formatos ativos', '7',
      (select count(*)::text from account_formatos where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and ativo),
      (select count(*) = 7 from account_formatos where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and ativo)),
  (2, 'conta nova nasce com limites padrão', '3 e vazio',
      (select max_versoes_por_peca || ' e ' || coalesce(teto_gasto_por_pauta_centavos::text, 'vazio') from limites where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
      (select max_versoes_por_peca = 3 and teto_gasto_por_pauta_centavos is null from limites where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  (3, 'conta nova nasce com rotina padrão', '1',
      (select count(*)::text from rotina_pesquisa where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
      (select count(*) = 1 from rotina_pesquisa where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'));

-- Admin da conta 1
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

insert into _resultado values
  (4, 'admin lê a própria conta', '1',
      (select count(*)::text from accounts where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
      (select count(*) = 1 from accounts where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  (5, 'admin não lê a conta 2', '0',
      (select count(*)::text from accounts where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),
      (select count(*) = 0 from accounts where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'));

with upd as (
  update public.accounts
  set publico_geral = 'Público novo da conta um', tom_de_voz = 'Tom novo da conta um'
  where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  returning 1
)
insert into _resultado
select 6, 'admin edita Marca', '1', count(*)::text, count(*) = 1 from upd;

insert into _resultado values
  (7, 'Marca ficou salva', '1',
      (select count(*)::text from accounts where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and publico_geral = 'Público novo da conta um'),
      (select count(*) = 1 from accounts where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and publico_geral = 'Público novo da conta um'));

with upd as (
  update public.limites set max_versoes_por_peca = 5
  where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  returning 1
)
insert into _resultado
select 8, 'admin edita limites', '1', count(*)::text, count(*) = 1 from upd;

insert into _resultado values
  (9, 'limite ficou salvo', '5',
      (select max_versoes_por_peca::text from limites where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
      (select max_versoes_por_peca = 5 from limites where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'));

with ins as (
  insert into public.fontes (account_id, nome, url)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Fonte temporária', 'https://exemplo.com')
  returning 1
)
insert into _resultado
select 10, 'admin cria fonte', '1', count(*)::text, count(*) = 1 from ins;

with del as (
  delete from public.fontes
  where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and nome = 'Fonte temporária'
  returning 1
)
insert into _resultado
select 11, 'admin apaga fonte', '1', count(*)::text, count(*) = 1 from del;

with ins as (
  insert into public.personas (account_id, nome, descricao)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Persona temporária', 'Descrição temporária')
  returning 1
)
insert into _resultado
select 12, 'admin cria persona', '1', count(*)::text, count(*) = 1 from ins;

with del as (
  delete from public.personas
  where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and nome = 'Persona temporária'
  returning 1
)
insert into _resultado
select 13, 'admin apaga persona', '1', count(*)::text, count(*) = 1 from del;

with upd as (
  update public.account_formatos set ativo = false
  where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and formato_id = 'ig_stories'
  returning 1
)
insert into _resultado
select 14, 'admin desliga formato', '1', count(*)::text, count(*) = 1 from upd;

insert into _resultado values
  (15, 'formato ficou inativo', '1',
      (select count(*)::text from account_formatos where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and formato_id = 'ig_stories' and not ativo),
      (select count(*) = 1 from account_formatos where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and formato_id = 'ig_stories' and not ativo)),
  (16, 'catálogo de formatos pode ser lido', '7',
      (select count(*)::text from formatos),
      (select count(*) = 7 from formatos));

with upd as (
  update public.formatos set nota = nota where id = 'ig_carrossel'
  returning 1
)
insert into _resultado
select 17, 'catálogo não aceita escrita', '0', count(*)::text, count(*) = 0 from upd;

-- Deixa uma fonte e uma persona para os testes do operador
with ins as (
  insert into public.fontes (account_id, nome)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Fonte do admin')
  returning 1
)
insert into _resultado
select 18, 'admin cria fonte que fica', '1', count(*)::text, count(*) = 1 from ins;

with ins as (
  insert into public.personas (account_id, nome)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Persona do admin')
  returning 1
)
insert into _resultado
select 19, 'admin cria persona que fica', '1', count(*)::text, count(*) = 1 from ins;

-- Operador da conta 1
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';

insert into _resultado values
  (20, 'operador lê a conta', '1',
      (select count(*)::text from accounts where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
      (select count(*) = 1 from accounts where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  (21, 'operador lê os limites', '1',
      (select count(*)::text from limites where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
      (select count(*) = 1 from limites where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'));

with upd as (
  update public.limites set max_versoes_por_peca = 9
  where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  returning 1
)
insert into _resultado
select 22, 'operador não edita limites', '0', count(*)::text, count(*) = 0 from upd;

insert into _resultado values
  (23, 'limite do admin não mudou', '5',
      (select max_versoes_por_peca::text from limites where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
      (select max_versoes_por_peca = 5 from limites where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'));

with upd as (
  update public.accounts set tom_de_voz = 'Tom do operador'
  where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  returning 1
)
insert into _resultado
select 24, 'operador não edita Marca', '0', count(*)::text, count(*) = 0 from upd;

do $$
begin
  begin
    insert into public.fontes (account_id, nome)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Fonte do operador');
    insert into _resultado values (25, 'operador não cria fonte', 'bloqueado', 'permitido', false);
  exception when insufficient_privilege then
    insert into _resultado values (25, 'operador não cria fonte', 'bloqueado', 'bloqueado', true);
  end;
end $$;

with del as (
  delete from public.fontes
  where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and nome = 'Fonte do admin'
  returning 1
)
insert into _resultado
select 26, 'operador não apaga fonte', '0', count(*)::text, count(*) = 0 from del;

insert into _resultado values
  (27, 'fonte do admin continua', '1',
      (select count(*)::text from fontes where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and nome = 'Fonte do admin'),
      (select count(*) = 1 from fontes where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and nome = 'Fonte do admin'));

with del as (
  delete from public.personas
  where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and nome = 'Persona do admin'
  returning 1
)
insert into _resultado
select 28, 'operador não apaga persona', '0', count(*)::text, count(*) = 0 from del;

-- Admin da conta 2
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';

insert into _resultado values
  (29, 'usuário da conta 2 não lê a conta 1', '0',
      (select count(*)::text from accounts where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
      (select count(*) = 0 from accounts where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  (30, 'usuário da conta 2 não lê fontes da conta 1', '0',
      (select count(*)::text from fontes where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
      (select count(*) = 0 from fontes where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'));

with upd as (
  update public.accounts set tom_de_voz = 'Tom da conta 2'
  where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  returning 1
)
insert into _resultado
select 31, 'usuário da conta 2 não edita a conta 1', '0', count(*)::text, count(*) = 0 from upd;

do $$
begin
  begin
    insert into public.fontes (account_id, nome)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Fonte da conta 2');
    insert into _resultado values (32, 'usuário da conta 2 não cria fonte na conta 1', 'bloqueado', 'permitido', false);
  exception when insufficient_privilege then
    insert into _resultado values (32, 'usuário da conta 2 não cria fonte na conta 1', 'bloqueado', 'bloqueado', true);
  end;
end $$;

-- Admin volta para editar uma fonte e uma persona
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

with upd as (
  update public.fontes set url = 'https://editado.com'
  where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and nome = 'Fonte do admin'
  returning 1
)
insert into _resultado
select 33, 'admin edita fonte', '1', count(*)::text, count(*) = 1 from upd;

with upd as (
  update public.personas set descricao = 'Descrição editada'
  where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and nome = 'Persona do admin'
  returning 1
)
insert into _resultado
select 34, 'admin edita persona', '1', count(*)::text, count(*) = 1 from upd;

reset role;

select teste, esperado, obtido, case when ok then 'ok' else 'falhou' end as resultado
from _resultado order by ordem;

rollback;
