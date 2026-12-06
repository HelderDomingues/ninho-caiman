-- Teste da 0010 (fila, portões e limites). Rode depois da 0010. Termina em rollback.
-- Se o SQL Editor avisar de operação destrutiva, clique em "Run query".
begin;
-- Temp tables dentro de um bloco para o editor do Supabase não oferecer "Run and enable RLS".
do $$
begin
  create temp table _r (ordem int, teste text, esperado text, obtido text, ok boolean) on commit drop;
  create temp table _c (
    lote1 uuid, pa uuid, va uuid, pb uuid, vb uuid, ja uuid, jt uuid, q1 uuid, q2 uuid,
    lote2 uuid, p2 uuid, v2 uuid, j2 uuid,
    lote3 uuid, lote4 uuid, p4 uuid, lote5 uuid, p5 uuid, v5 uuid,
    lote6 uuid, jsim uuid, jr1 uuid, jr2 uuid, jcanc uuid, jpreso uuid, qtd int,
    loteB uuid, pecaB uuid, jobB uuid, uso1 uuid
  ) on commit drop;
end $$;
grant insert, select, update on _r to authenticated, service_role;
grant insert, select, update on _c to authenticated, service_role;

-- ---------------------------------------------------------
-- Dados: duas contas, dois times. A com persona, rede e identidade.
-- ---------------------------------------------------------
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
insert into accounts (id, nome, escopo, team_id) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Conta A', 'time', '44444444-4444-4444-4444-444444444444'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Conta B', 'time', '55555555-5555-5555-5555-555555555555');
insert into limites (account_id, teto_gasto_por_pauta_centavos, teto_gasto_dia_centavos)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 300, 800)
  on conflict (account_id) do update
    set teto_gasto_por_pauta_centavos = 300, teto_gasto_dia_centavos = 800;
insert into personas (id, account_id, nome, descricao)
  values ('f5555555-5555-5555-5555-555555555555', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    'Persona A', 'Descrição da persona A');
insert into account_redes (account_id, rede, perfil, ajuste)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Instagram', 'perfil A', 'ajuste A');
insert into identidade_visual (account_id, cor_primaria, cor_secundaria, fonte_titulo, fonte_texto,
  regras, logo_path, logo_clara_path)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '#111111', '#eeeeee', 'Fonte T', 'Fonte X',
    'Regras da marca', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/logo.png',
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/logo-clara.png');
insert into _c values (null, null, null, null, null, null, null, null, null, null, null,
  null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);

-- =========================================================
-- 1. criar_tema_ia
-- =========================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

update _c set lote1 = (public.criar_tema_ia(
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Tema do teste', null, 'personalizado',
  array['ig_carrossel','ig_imagem_unica']::text[],
  'f5555555-5555-5555-5555-555555555555', 'ia')->>'lote_id')::uuid;

update _c set pa = (select id from pecas where lote_id = (select lote1 from _c) and formato_id = 'ig_carrossel');
update _c set va = (select id from peca_versoes where peca_id = (select pa from _c) order by n desc limit 1);
update _c set pb = (select id from pecas where lote_id = (select lote1 from _c) and formato_id = 'ig_imagem_unica');
update _c set vb = (select id from peca_versoes where peca_id = (select pb from _c) order by n desc limit 1);
update _c set ja = (select id from jobs where peca_id = (select pa from _c) and tipo = 'gerar_texto');
update _c set jt = (select id from jobs where peca_id = (select pb from _c) and tipo = 'gerar_texto');

insert into _r values
  (1, 'criar_tema_ia cria 2 peças', '2',
    (select count(*)::text from pecas where lote_id = (select lote1 from _c)),
    (select count(*) = 2 from pecas where lote_id = (select lote1 from _c))),
  (2, 'criar_tema_ia cria 2 jobs de texto', '2',
    (select count(*)::text from jobs where lote_id = (select lote1 from _c) and tipo = 'gerar_texto'),
    (select count(*) = 2 from jobs where lote_id = (select lote1 from _c) and tipo = 'gerar_texto')),
  (3, 'criar_tema_ia não cria job de imagem', '0',
    (select count(*)::text from jobs where lote_id = (select lote1 from _c) and tipo = 'gerar_imagem'),
    (select count(*) = 0 from jobs where lote_id = (select lote1 from _c) and tipo = 'gerar_imagem')),
  (4, 'âncora é a imagem única', (select pb::text from _c),
    (select peca_ancora_id::text from lotes where id = (select lote1 from _c)),
    (select peca_ancora_id = pb from lotes, _c where lotes.id = _c.lote1)),
  (5, 'peças nascem com exige_arte', '2',
    (select count(*)::text from pecas where lote_id = (select lote1 from _c) and exige_arte),
    (select count(*) = 2 from pecas where lote_id = (select lote1 from _c) and exige_arte)),
  (6, 'versão 1 nasce vazia e aguardando IA', 'aguardando|IA (aguardando)|',
    (select status || '|' || autor || '|' || chamada from peca_versoes where id = (select vb from _c)),
    (select status = 'aguardando' and autor = 'IA (aguardando)' and chamada = ''
       from peca_versoes where id = (select vb from _c))),
  (7, 'progresso começa em texto', 'texto',
    (select etapa from v_lote_progresso where lote_id = (select lote1 from _c)),
    (select etapa = 'texto' from v_lote_progresso where lote_id = (select lote1 from _c)));

-- =========================================================
-- 2. Fila
-- =========================================================
reset role;
insert into jobs (id, account_id, tipo, status, entrada, peca_id, criado_em) values
  ('c1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
   'revisao_automatica', 'pendente', '{"simulado":true}', (select pa from _c), now() - interval '3 minutes'),
  ('c2222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
   'revisao_automatica', 'pendente', '{}', (select pa from _c), now() - interval '2 minutes'),
  ('c3333333-3333-3333-3333-333333333333', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
   'revisao_automatica', 'pendente', '{}', (select pa from _c), now() - interval '1 minute'),
  ('c4444444-4444-4444-4444-444444444444', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
   'revisao_automatica', 'cancelado', '{}', (select pa from _c), now());
update _c set jsim = 'c1111111-1111-1111-1111-111111111111',
  jr1 = 'c2222222-2222-2222-2222-222222222222',
  jr2 = 'c3333333-3333-3333-3333-333333333333',
  jcanc = 'c4444444-4444-4444-4444-444444444444',
  qtd = 0;

set local role service_role;
update _c set q1 = (public.pegar_job(array['revisao_automatica'])->>'id')::uuid;
update _c set q2 = (public.pegar_job(array['revisao_automatica'])->>'id')::uuid;

insert into _r values
  (8, 'pegar_job ignora simulado e cancelado', (select jr1::text from _c),
    (select q1::text from _c),
    (select q1 = jr1 from _c)),
  (9, 'pegar_job devolve jobs distintos em chamadas seguidas', 'diferentes',
    (select q1::text || ' / ' || q2::text from _c),
    (select q1 is not null and q2 is not null and q1 <> q2 from _c));

select public.concluir_job((select q1 from _c), '{"etapa":"ok"}'::jsonb);
insert into _r values
  (10, 'concluir_job marca ok e guarda a saída', 'ok|{"etapa": "ok"}',
    (select status || '|' || saida::text from jobs where id = (select q1 from _c)),
    (select status = 'ok' and saida = '{"etapa":"ok"}'::jsonb from jobs where id = (select q1 from _c)));

-- q2 foi pego (tentativas = 1). Primeira falha: volta para pendente com backoff.
select public.falhar_job((select q2 from _c), repeat('z', 600));
insert into _r values
  (11, 'falhar_job faz backoff na primeira falha', 'pendente|1|futuro',
    (select status || '|' || tentativas || '|' ||
       case when executar_apos > now() then 'futuro' else 'agora' end
       from jobs where id = (select q2 from _c)),
    (select status = 'pendente' and tentativas = 1 and executar_apos > now()
       from jobs where id = (select q2 from _c))),
  (12, 'erro guardado é truncado em 500 caracteres', '500',
    (select length(erro)::text from jobs where id = (select q2 from _c)),
    (select length(erro) = 500 from jobs where id = (select q2 from _c)));

reset role;
update jobs set executar_apos = now() - interval '1 second' where id = (select q2 from _c);
set local role service_role;
update _c set q2 = (public.pegar_job(array['revisao_automatica'])->>'id')::uuid;
select public.falhar_job((select q2 from _c), 'segunda falha');

reset role;
update jobs set executar_apos = now() - interval '1 second' where id = (select q2 from _c);
set local role service_role;
update _c set q2 = (public.pegar_job(array['revisao_automatica'])->>'id')::uuid;
select public.falhar_job((select q2 from _c), 'terceira falha');
insert into _r values
  (13, 'terceira falha termina em erro', 'erro|3',
    (select status || '|' || tentativas from jobs where id = (select q2 from _c)),
    (select status = 'erro' and tentativas = 3 and terminado_em is not null
       from jobs where id = (select q2 from _c)));

reset role;
insert into jobs (id, account_id, tipo, status, entrada, peca_id, iniciado_em)
  values ('c5555555-5555-5555-5555-555555555555', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    'revisao_automatica', 'rodando', '{}', (select pa from _c), now() - interval '10 minutes');
update _c set jpreso = 'c5555555-5555-5555-5555-555555555555';
set local role service_role;
update _c set qtd = public.recuperar_presos();
insert into _r values
  (14, 'recuperar_presos devolve o job preso para a fila', '1|pendente',
    (select qtd::text || '|' || status from _c, jobs where jobs.id = _c.jpreso),
    (select qtd = 1 and status = 'pendente' from _c, jobs where jobs.id = _c.jpreso));

-- repetir_job
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
do $$ begin
  begin
    perform public.repetir_job((select pa from _c));
    insert into _r values (15, 'conta B não repete job da conta A', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (15, 'conta B não repete job da conta A', 'bloqueado', sqlerrm,
      position('acesso a esta conta' in sqlerrm) > 0);
  end;
end $$;

set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select public.repetir_job((select pa from _c));
insert into _r values
  (16, 'repetir_job volta o erro para pendente e zera tentativas', 'pendente|0',
    (select status || '|' || tentativas from jobs where id = (select jr2 from _c)),
    (select status = 'pendente' and tentativas = 0 and erro is null
       from jobs where id = (select jr2 from _c)));

-- =========================================================
-- 3. Trabalhador: texto, contexto
-- =========================================================
set local role service_role;
select public.gravar_texto_versao((select va from _c), 'Chamada A', 'Legenda A', 'Alt A',
  '[{"texto":"slide"}]'::jsonb, '[{"item":"ok"}]'::jsonb, 'IA');
select public.concluir_job((select ja from _c), '{"texto":"ok"}'::jsonb);
select public.gravar_texto_versao((select vb from _c), 'Chamada B', 'Legenda B', 'Alt B',
  '[]'::jsonb, '[]'::jsonb, 'IA');
select public.concluir_job((select jt from _c), '{"texto":"ok"}'::jsonb);

insert into _r values
  (17, 'contexto_geracao traz conta, persona, rede e identidade', 'Conta A|Persona A|perfil A|#111111',
    (select (ctx->'conta'->>'nome') || '|' || (ctx->'persona'->>'nome') || '|' ||
            (ctx->'rede'->>'perfil') || '|' || (ctx->'identidade'->>'cor_primaria')
       from (select public.contexto_geracao((select ja from _c)) as ctx) q),
    (select (public.contexto_geracao((select ja from _c))->'conta'->>'nome') = 'Conta A'
        and (public.contexto_geracao((select ja from _c))->'persona'->>'nome') = 'Persona A'
        and (public.contexto_geracao((select ja from _c))->'rede'->>'perfil') = 'perfil A'
        and (public.contexto_geracao((select ja from _c))->'identidade'->>'cor_primaria') = '#111111')),
  (18, 'contexto_geracao não devolve outros caminhos de arquivo', 'falso',
    (select (public.contexto_geracao((select ja from _c))->'identidade' ? 'logo_clara_path')::text),
    (select not (public.contexto_geracao((select ja from _c))->'identidade' ? 'logo_clara_path')));

-- =========================================================
-- 4. Portões
-- =========================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

reset role;
update limites set teto_gasto_dia_centavos = null where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
do $$ begin
  begin
    perform public.aprovar_conceito((select lote1 from _c));
    insert into _r values (19, 'aprovar_conceito bloqueia sem teto do dia', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (19, 'aprovar_conceito bloqueia sem teto do dia', 'bloqueado', sqlerrm,
      position('teto' in sqlerrm) > 0);
  end;
end $$;

reset role;
update limites set teto_gasto_dia_centavos = 800, teto_gasto_por_pauta_centavos = 10
  where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
do $$ begin
  begin
    perform public.aprovar_conceito((select lote1 from _c));
    insert into _r values (20, 'aprovar_conceito bloqueia acima do teto por tema', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (20, 'aprovar_conceito bloqueia acima do teto por tema', 'bloqueado', sqlerrm,
      position('tema' in sqlerrm) > 0);
  end;
end $$;

reset role;
update limites set teto_gasto_por_pauta_centavos = 300 where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
insert into uso_eventos (account_id, etapa, custo_centavos)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'imagem', 790);
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
do $$ begin
  begin
    perform public.aprovar_conceito((select lote1 from _c));
    insert into _r values (21, 'aprovar_conceito bloqueia acima do teto do dia', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (21, 'aprovar_conceito bloqueia acima do teto do dia', 'bloqueado', sqlerrm,
      position('dia' in sqlerrm) > 0);
  end;
end $$;

reset role;
delete from uso_eventos where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  and peca_id is null and custo_centavos = 790;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select public.aprovar_conceito((select lote1 from _c));

insert into _r values
  (22, 'aprovar_conceito cria exatamente 1 job de imagem', '1',
    (select count(*)::text from jobs where lote_id = (select lote1 from _c) and tipo = 'gerar_imagem'),
    (select count(*) = 1 from jobs where lote_id = (select lote1 from _c) and tipo = 'gerar_imagem')),
  (23, 'aprovar_conceito grava quem, quando e tentativas_visual', 'ok',
    (select case when conceito_aprovado_por = '11111111-1111-1111-1111-111111111111'
              and conceito_aprovado_em is not null and tentativas_visual = 1 then 'ok' else 'falhou' end
       from lotes where id = (select lote1 from _c)),
    (select conceito_aprovado_por = '11111111-1111-1111-1111-111111111111'
        and conceito_aprovado_em is not null and tentativas_visual = 1
       from lotes where id = (select lote1 from _c)));

set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
do $$ begin
  begin
    perform public.aprovar_conceito((select lote1 from _c));
    insert into _r values (24, 'conta B não aprova conceito da conta A', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (24, 'conta B não aprova conceito da conta A', 'bloqueado', sqlerrm,
      position('acesso a esta conta' in sqlerrm) > 0);
  end;
end $$;

set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
do $$ begin
  begin
    insert into jobs (account_id, tipo, status) values
      ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'gerar_imagem', 'pendente');
    insert into _r values (25, 'authenticated não insere job de imagem direto', 'recusado', 'permitido', false);
  exception when insufficient_privilege then
    insert into _r values (25, 'authenticated não insere job de imagem direto', 'recusado', 'recusado', true);
  when others then
    insert into _r values (25, 'authenticated não insere job de imagem direto', 'recusado', sqlerrm, false);
  end;
end $$;

insert into _r values
  (26, 'progresso em imagem_conceito depois do conceito', 'imagem_conceito',
    (select etapa from v_lote_progresso where lote_id = (select lote1 from _c)),
    (select etapa = 'imagem_conceito' from v_lote_progresso where lote_id = (select lote1 from _c)));

do $$ begin
  begin
    perform public.aprovar_visual((select lote1 from _c));
    insert into _r values (27, 'aprovar_visual bloqueia sem imagem-conceito', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (27, 'aprovar_visual bloqueia sem imagem-conceito', 'bloqueado', sqlerrm,
      position('imagem-conceito' in sqlerrm) > 0);
  end;
end $$;

set local role service_role;
select public.gravar_arte_versao((select vb from _c),
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/' || (select pb::text from _c) || '/v1/conceito.png');
select public.concluir_job(
  (select id from jobs where lote_id = (select lote1 from _c) and tipo = 'gerar_imagem' limit 1),
  '{"arte":"ok"}'::jsonb);
update _c set uso1 = public.registrar_uso('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  (select pb from _c), (select vb from _c), 'imagem', 'provedor', 'modelo', null, null, 19, false);

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
insert into _r values
  (28, 'progresso em visual_para_aprovar com imagem pronta', 'visual_para_aprovar',
    (select etapa from v_lote_progresso where lote_id = (select lote1 from _c)),
    (select etapa = 'visual_para_aprovar' from v_lote_progresso where lote_id = (select lote1 from _c)));

reset role;
update limites set teto_gasto_por_pauta_centavos = 30 where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
do $$ begin
  begin
    perform public.aprovar_visual((select lote1 from _c));
    insert into _r values (29, 'aprovar_visual bloqueia quando a estimativa passa do teto', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (29, 'aprovar_visual bloqueia quando a estimativa passa do teto', 'bloqueado', sqlerrm,
      position('tema' in sqlerrm) > 0);
  end;
end $$;

reset role;
update limites set teto_gasto_por_pauta_centavos = 300 where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select public.aprovar_visual((select lote1 from _c));

insert into _r values
  (30, 'aprovar_visual cria 1 job por outra peça, com referência', '1|ok',
    (select count(*)::text || '|' ||
       case when bool_and(entrada->>'referencia' =
         'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/' || (select pb::text from _c) || '/v1/conceito.png')
         then 'ok' else 'falhou' end
       from jobs where lote_id = (select lote1 from _c) and tipo = 'gerar_imagem'
         and peca_id = (select pa from _c)),
    (select count(*) = 1 and bool_and(entrada->>'referencia' =
         'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/' || (select pb::text from _c) || '/v1/conceito.png')
       from jobs where lote_id = (select lote1 from _c) and tipo = 'gerar_imagem'
         and peca_id = (select pa from _c))),
  (31, 'progresso em formatos depois do visual', 'formatos',
    (select etapa from v_lote_progresso where lote_id = (select lote1 from _c)),
    (select etapa = 'formatos' from v_lote_progresso where lote_id = (select lote1 from _c)));

set local role service_role;
select public.gravar_arte_versao((select va from _c),
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/' || (select pa::text from _c) || '/v1/arte.png');
select public.concluir_job(
  (select id from jobs where lote_id = (select lote1 from _c) and tipo = 'gerar_imagem'
     and peca_id = (select pa from _c) limit 1),
  '{"arte":"ok"}'::jsonb);

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
insert into _r values
  (32, 'progresso em revisao_final com todas as artes', 'revisao_final',
    (select etapa from v_lote_progresso where lote_id = (select lote1 from _c)),
    (select etapa = 'revisao_final' from v_lote_progresso where lote_id = (select lote1 from _c)));

-- =========================================================
-- 5. Outro conceito visual e recusa
-- =========================================================
update _c set lote2 = (public.criar_tema_ia(
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Outro conceito', null, 'uma_peca',
  array['ig_imagem_unica']::text[], null, 'ia')->>'lote_id')::uuid;
update _c set p2 = (select id from pecas where lote_id = (select lote2 from _c));
update _c set v2 = (select id from peca_versoes where peca_id = (select p2 from _c) order by n desc limit 1);
update _c set j2 = (select id from jobs where peca_id = (select p2 from _c) and tipo = 'gerar_texto');

set local role service_role;
select public.gravar_texto_versao((select v2 from _c), 'Chamada', 'Legenda', 'Alt',
  '[]'::jsonb, '[]'::jsonb, 'IA');
select public.concluir_job((select j2 from _c), '{}'::jsonb);

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
insert into _r values
  (33, 'progresso em conceito_para_aprovar com texto pronto', 'conceito_para_aprovar',
    (select etapa from v_lote_progresso where lote_id = (select lote2 from _c)),
    (select etapa = 'conceito_para_aprovar' from v_lote_progresso where lote_id = (select lote2 from _c)));
select public.aprovar_conceito((select lote2 from _c));
select public.outro_conceito_visual((select lote2 from _c), 'Mais claro');
select public.outro_conceito_visual((select lote2 from _c), '');
insert into _r values
  (34, 'outro_conceito_visual chega a 3 tentativas', '3',
    (select tentativas_visual::text from lotes where id = (select lote2 from _c)),
    (select tentativas_visual = 3 from lotes where id = (select lote2 from _c)));
do $$ begin
  begin
    perform public.outro_conceito_visual((select lote2 from _c), 'Quarta');
    insert into _r values (35, 'outro_conceito_visual para na terceira', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (35, 'outro_conceito_visual para na terceira', 'bloqueado', sqlerrm,
      position('3 imagens-conceito' in sqlerrm) > 0);
  end;
end $$;

update _c set lote3 = (public.criar_tema_ia(
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Para recusar', null, 'personalizado',
  array['ig_carrossel','ig_imagem_unica']::text[], null, 'ia')->>'lote_id')::uuid;
select public.recusar_conceito((select lote3 from _c), 'Fora do tom da marca');
insert into _r values
  (36, 'recusar_conceito recusa todas as peças e cancela jobs', '2|2|0',
    (select count(*)::text from pecas where lote_id = (select lote3 from _c) and estado = 'recusada')
      || '|' ||
    (select count(*)::text from jobs where lote_id = (select lote3 from _c) and status = 'cancelado')
      || '|' ||
    (select count(*)::text from jobs where lote_id = (select lote3 from _c)
       and status in ('pendente','rodando')),
    (select count(*) = 2 from pecas where lote_id = (select lote3 from _c) and estado = 'recusada')
      and (select count(*) = 2 from jobs where lote_id = (select lote3 from _c) and status = 'cancelado')
      and (select count(*) = 0 from jobs where lote_id = (select lote3 from _c)
             and status in ('pendente','rodando'))),
  (37, 'progresso em recusado', 'recusado',
    (select etapa from v_lote_progresso where lote_id = (select lote3 from _c)),
    (select etapa = 'recusado' from v_lote_progresso where lote_id = (select lote3 from _c)));

-- =========================================================
-- 6. Limite de versões e aprovação com arte
-- =========================================================
update _c set lote4 = (public.criar_tema_ia(
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Versões', null, 'uma_peca',
  array['ig_carrossel']::text[], null, 'ia')->>'lote_id')::uuid;
update _c set p4 = (select id from pecas where lote_id = (select lote4 from _c));
-- Quando a chave existir, testa o limite ligado; antes da 0012 vale o comportamento legado.
do $$
begin
  if exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'limites' and column_name = 'limite_versoes_ativo') then
    execute 'update public.limites set limite_versoes_ativo = true where account_id = $1'
      using 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid;
  end if;
end $$;
select public.pedir_ajuste_peca((select p4 from _c), 'Primeiro ajuste');
select public.pedir_ajuste_peca((select p4 from _c), 'Segundo ajuste');
do $$ begin
  begin
    perform public.pedir_ajuste_peca((select p4 from _c), 'Terceiro ajuste');
    insert into _r values (38, 'limite de versões bloqueia a quarta versão', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (38, 'limite de versões bloqueia a quarta versão', 'bloqueado', sqlerrm,
      position('Limite de 3' in sqlerrm) > 0);
  end;
end $$;
insert into _r values
  (39, 'pedir_ajuste respeita o limite e mantém 3 versões', '3|3',
    (select count(*)::text from peca_versoes where peca_id = (select p4 from _c))
      || '|' || (select max(n)::text from peca_versoes where peca_id = (select p4 from _c)),
    (select count(*) = 3 and max(n) = 3 from peca_versoes where peca_id = (select p4 from _c)));

update _c set lote5 = (public.criar_tema_ia(
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Arte obrigatória', null, 'uma_peca',
  array['ig_imagem_unica']::text[], null, 'ia')->>'lote_id')::uuid;
update _c set p5 = (select id from pecas where lote_id = (select lote5 from _c));
update _c set v5 = (select id from peca_versoes where peca_id = (select p5 from _c) order by n desc limit 1);
do $$ begin
  begin
    perform public.aprovar_peca((select p5 from _c), null);
    insert into _r values (40, 'aprovar_peca bloqueia sem arte quando exige_arte', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (40, 'aprovar_peca bloqueia sem arte quando exige_arte', 'bloqueado', sqlerrm,
      position('exige arte' in sqlerrm) > 0);
  end;
end $$;

set local role service_role;
select public.gravar_arte_versao((select v5 from _c),
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/' || (select p5::text from _c) || '/v1/arte.png');
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select public.aprovar_peca((select p5 from _c), null);
insert into _r values
  (41, 'aprovar_peca passa quando há arte', 'aprovada',
    (select estado from pecas where id = (select p5 from _c)),
    (select estado = 'aprovada' from pecas where id = (select p5 from _c)));

-- =========================================================
-- 7. Grants e isolamento
-- =========================================================
insert into _r
select 41, 'anon não executa funções do trabalhador', '0', count(*)::text, count(*) = 0
from (values
  ('public.pegar_job(text[])'), ('public.concluir_job(uuid,jsonb)'),
  ('public.falhar_job(uuid,text)'), ('public.recuperar_presos()'),
  ('public.pode_gastar(uuid,int)'),
  ('public.gravar_texto_versao(uuid,text,text,text,jsonb,jsonb,text)'),
  ('public.gravar_arte_versao(uuid,text)'),
  ('public.registrar_uso(uuid,uuid,uuid,text,text,text,int,int,int,boolean)'),
  ('public.contexto_geracao(uuid)')
) v(sig)
where has_function_privilege('anon', v.sig, 'EXECUTE');

insert into _r
select 42, 'authenticated não executa funções do trabalhador', '0', count(*)::text, count(*) = 0
from (values
  ('public.pegar_job(text[])'), ('public.concluir_job(uuid,jsonb)'),
  ('public.falhar_job(uuid,text)'), ('public.recuperar_presos()'),
  ('public.pode_gastar(uuid,int)'),
  ('public.gravar_texto_versao(uuid,text,text,text,jsonb,jsonb,text)'),
  ('public.gravar_arte_versao(uuid,text)'),
  ('public.registrar_uso(uuid,uuid,uuid,text,text,text,int,int,int,boolean)'),
  ('public.contexto_geracao(uuid)')
) v(sig)
where has_function_privilege('authenticated', v.sig, 'EXECUTE');

reset role;
insert into lotes (id, account_id, tema) values
  ('f9999999-9999-9999-9999-999999999999', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Lote B');
insert into pecas (id, account_id, lote_id, formato_id, exige_arte) values
  ('d9999999-9999-9999-9999-999999999999', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
   'f9999999-9999-9999-9999-999999999999', 'ig_imagem_unica', true);
insert into jobs (id, account_id, tipo, status, peca_id, lote_id) values
  ('e9999999-9999-9999-9999-999999999999', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
   'gerar_texto', 'pendente', 'd9999999-9999-9999-9999-999999999999',
   'f9999999-9999-9999-9999-999999999999');
update _c set loteB = 'f9999999-9999-9999-9999-999999999999',
  pecaB = 'd9999999-9999-9999-9999-999999999999',
  jobB = 'e9999999-9999-9999-9999-999999999999';

set local role service_role;
insert into _r values
  (44, 'contexto_geracao não vaza outra conta', 'Conta B|null|null|null',
    (select (ctx->'conta'->>'nome') || '|' || (ctx->'persona')::text || '|' ||
            (ctx->'rede')::text || '|' || (ctx->'identidade')::text
       from (select public.contexto_geracao((select jobB from _c)) as ctx) q),
    (select (public.contexto_geracao((select jobB from _c))->'conta'->>'nome') = 'Conta B'
        and (public.contexto_geracao((select jobB from _c))->'persona') = 'null'::jsonb
        and (public.contexto_geracao((select jobB from _c))->'rede') = 'null'::jsonb
        and (public.contexto_geracao((select jobB from _c))->'identidade') = 'null'::jsonb));

-- =========================================================
-- 8. Progresso em erro
-- =========================================================
reset role;
update _c set lote6 = (select lote_id from jobs where id = (select jr2 from _c));
update jobs set status = 'erro', lote_id = (select lote1 from _c) where id = (select jr2 from _c);
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
insert into _r values
  (45, 'progresso mostra erro quando um job falha', 'erro',
    (select etapa from v_lote_progresso where lote_id = (select lote1 from _c)),
    (select etapa = 'erro' from v_lote_progresso where lote_id = (select lote1 from _c)));

reset role;
with fks as (
  select c.conname, c.conrelid, c.confrelid, c.conkey, a.attname
  from pg_constraint c
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
  where c.contype = 'f'
    and (
      (c.conrelid = 'public.pecas'::regclass and c.confrelid = 'public.lotes'::regclass)
      or (c.conrelid = 'public.lotes'::regclass and c.confrelid = 'public.pecas'::regclass)
    )
)
insert into _r
select 46, 'duas FKs entre lotes e pecas são as esperadas',
  '2: pecas.lote_id -> lotes; lotes.peca_ancora_id -> pecas',
  coalesce(count(*)::text || ': ' || string_agg(
    format('%s.%s -> %s (%s)', conrelid::regclass, attname, confrelid::regclass, conname),
    '; ' order by conrelid::regclass::text, attname
  ), count(*)::text || ': nenhuma'),
  count(*) = 2
    and count(*) filter (where conrelid = 'public.pecas'::regclass
      and confrelid = 'public.lotes'::regclass and attname = 'lote_id'
      and array_length(conkey, 1) = 1) = 1
    and count(*) filter (where conrelid = 'public.lotes'::regclass
      and confrelid = 'public.pecas'::regclass and attname = 'peca_ancora_id'
      and array_length(conkey, 1) = 1) = 1
from fks;

select teste, esperado, obtido, case when ok then 'ok' else 'falhou' end as resultado
from _r order by ordem;

rollback;
