-- Teste do passo 4: criar tema, lote, peças e jobs simulados.
-- Rode no SQL Editor do Supabase de teste, depois da 0004.
-- Não grava nada: termina com rollback.

begin;

create temp table _resultado (
  ordem int, teste text, esperado text, obtido text, ok boolean
) on commit drop;
create temp table _ultimo (lote_id uuid) on commit drop;
grant insert, select, update on _resultado to authenticated;
grant insert, select, update on _ultimo to authenticated;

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

update account_formatos set ativo = false
where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and formato_id = 'ig_stories';

insert into _ultimo values (null);

-- Admin da conta 1 cria com todos os estáticos (5 formatos)
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

update _ultimo set lote_id = (
  public.criar_tema(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    'Tema com todos os estáticos',
    null,
    'todos_estaticos',
    array['ig_carrossel','ig_imagem_unica','li_capa_artigo','yt_post_comunidade','site_artigo']::text[],
    null,
    'ia'
  )->>'lote_id'
)::uuid;

insert into _resultado values
  (1, 'tema estático gera 1 lote', '1',
      (select count(*)::text from lotes where id = (select lote_id from _ultimo)),
      (select count(*) = 1 from lotes where id = (select lote_id from _ultimo))),
  (2, 'tema estático gera 5 peças', '5',
      (select count(*)::text from pecas where lote_id = (select lote_id from _ultimo)),
      (select count(*) = 5 from pecas where lote_id = (select lote_id from _ultimo))),
  (3, 'cada peça tem a primeira versão', '5',
      (select count(*)::text from peca_versoes v join pecas p on p.id = v.peca_id where p.lote_id = (select lote_id from _ultimo)),
      (select count(*) = 5 from peca_versoes v join pecas p on p.id = v.peca_id where p.lote_id = (select lote_id from _ultimo)));

insert into _resultado values
  (4, 'um job pendente por peça', '5',
      (select count(*)::text from jobs where entrada->>'lote_id' = (select lote_id::text from _ultimo) and status = 'pendente'),
      (select count(*) = 5 from jobs where entrada->>'lote_id' = (select lote_id::text from _ultimo) and status = 'pendente')),
  (5, 'jobs apontam peças diferentes', '5',
      (select count(distinct entrada->>'peca_id')::text from jobs where entrada->>'lote_id' = (select lote_id::text from _ultimo)),
      (select count(distinct entrada->>'peca_id') = 5 from jobs where entrada->>'lote_id' = (select lote_id::text from _ultimo))),
  (6, 'nada de custo registrado', '0',
      (select count(*)::text from uso_eventos where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
      (select count(*) = 0 from uso_eventos where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  (7, 'versão marcada como simulada', '5',
      (select count(*)::text from peca_versoes v join pecas p on p.id = v.peca_id where p.lote_id = (select lote_id from _ultimo) and v.legenda ilike '%simulado%'),
      (select count(*) = 5 from peca_versoes v join pecas p on p.id = v.peca_id where p.lote_id = (select lote_id from _ultimo) and v.legenda ilike '%simulado%'));

-- Uma peça
update _ultimo set lote_id = (
  public.criar_tema(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Tema de uma peça', null, 'uma_peca',
    array['ig_imagem_unica']::text[], null, 'ia'
  )->>'lote_id'
)::uuid;

insert into _resultado values
  (8, 'atalho uma_peca gera 1 peça', '1',
      (select count(*)::text from pecas where lote_id = (select lote_id from _ultimo)),
      (select count(*) = 1 from pecas where lote_id = (select lote_id from _ultimo))),
  (9, 'uma_peca gera 1 job', '1',
      (select count(*)::text from jobs where entrada->>'lote_id' = (select lote_id::text from _ultimo)),
      (select count(*) = 1 from jobs where entrada->>'lote_id' = (select lote_id::text from _ultimo)));

-- Operador da mesma conta também pode criar
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';

update _ultimo set lote_id = (
  public.criar_tema(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Tema do operador', null, 'personalizado',
    array['li_capa_artigo']::text[], null, 'manual'
  )->>'lote_id'
)::uuid;

insert into _resultado values
  (10, 'operador cria tema na própria conta', '1',
      (select count(*)::text from pecas where lote_id = (select lote_id from _ultimo) and criada_por = '22222222-2222-2222-2222-222222222222'),
      (select count(*) = 1 from pecas where lote_id = (select lote_id from _ultimo) and criada_por = '22222222-2222-2222-2222-222222222222')),
  (11, 'origem manual registrada', 'manual',
      (select texto_origem from pecas where lote_id = (select lote_id from _ultimo)),
      (select texto_origem = 'manual' from pecas where lote_id = (select lote_id from _ultimo)));

-- Admin volta para os testes de recusa
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

do $$
declare v_msg text;
begin
  begin
    perform public.criar_tema(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Tema com formato inativo', null, 'personalizado',
      array['ig_stories']::text[], null, 'ia');
    insert into _resultado values (12, 'formato inativo é recusado', 'bloqueado', 'permitido', false);
  exception when others then
    v_msg := sqlerrm;
    insert into _resultado values (12, 'formato inativo é recusado', 'bloqueado', v_msg, position('ativos' in v_msg) > 0);
  end;
end $$;

do $$
declare v_msg text;
begin
  begin
    perform public.criar_tema(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '   ', null, 'todos_estaticos',
      array['ig_imagem_unica']::text[], null, 'ia');
    insert into _resultado values (13, 'tema vazio é recusado', 'bloqueado', 'permitido', false);
  exception when others then
    v_msg := sqlerrm;
    insert into _resultado values (13, 'tema vazio é recusado', 'bloqueado', v_msg, position('tema' in lower(v_msg)) > 0);
  end;
end $$;

-- Usuário da conta 2
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';

do $$
declare v_msg text;
begin
  begin
    perform public.criar_tema(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Tema na conta alheia', null, 'todos_estaticos',
      array['ig_imagem_unica']::text[], null, 'ia');
    insert into _resultado values (14, 'conta B não cria tema na conta A', 'bloqueado', 'permitido', false);
  exception when others then
    v_msg := sqlerrm;
    insert into _resultado values (14, 'conta B não cria tema na conta A', 'bloqueado', v_msg, position('acesso' in lower(v_msg)) > 0);
  end;
end $$;

insert into _resultado values
  (15, 'conta B não vê lotes da conta A', '0',
      (select count(*)::text from lotes where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
      (select count(*) = 0 from lotes where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  (16, 'conta B não vê peças da conta A', '0',
      (select count(*)::text from pecas where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
      (select count(*) = 0 from pecas where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'));

reset role;

select teste, esperado, obtido, case when ok then 'ok' else 'falhou' end as resultado
from _resultado order by ordem;

rollback;







