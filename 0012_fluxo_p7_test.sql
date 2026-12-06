-- Teste local da 0012. Executar após 0011; todas as alterações terminam em rollback.
begin;
do $$
begin
  create temp table _p7_resultado (ordem int, teste text, esperado text, obtido text, ok boolean) on commit drop;
  create temp table _p7_ids (lote uuid, peca uuid, versao uuid, job uuid) on commit drop;
end $$;
grant insert, select, update on _p7_resultado to authenticated, service_role;
grant insert, select, update on _p7_ids to authenticated, service_role;
insert into _p7_ids values (null, null, null, null);

insert into auth.users (id, email, raw_user_meta_data)
values ('11111111-1111-1111-1111-111111111111', 'p7@teste.local', '{"nome":"P7"}'),
       ('22222222-2222-2222-2222-222222222222', 'operador@teste.local', '{"nome":"Operador P7"}');
insert into teams (id, nome) values ('44444444-4444-4444-4444-444444444444', 'Time P7');
insert into team_members (team_id, user_id, papel)
values ('44444444-4444-4444-4444-444444444444', '11111111-1111-1111-1111-111111111111', 'admin'),
       ('44444444-4444-4444-4444-444444444444', '22222222-2222-2222-2222-222222222222', 'operador');
insert into accounts (id, nome, escopo, team_id)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Conta P7', 'time', '44444444-4444-4444-4444-444444444444');
update limites set teto_gasto_por_pauta_centavos = 300, teto_gasto_dia_centavos = 800
 where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
update _p7_ids set lote = (public.criar_tema_manual(
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Tema manual', null, 'uma_peca',
  array['ig_imagem_unica']::text[], null, 'manual', 'Chamada manual', 'Legenda manual'
)->>'lote_id')::uuid;
update _p7_ids set peca = (select peca_ancora_id from lotes where id = (select lote from _p7_ids));
update _p7_ids set versao = (select id from peca_versoes where peca_id = (select peca from _p7_ids) order by n desc limit 1);

insert into _p7_resultado values
  (1, 'limite de versões começa desligado', 'false',
    (select limite_versoes_ativo::text from limites where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
    (select not limite_versoes_ativo from limites where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  (2, 'texto manual salva chamada e legenda sem job de texto', 'Chamada manual|Legenda manual|0',
    (select chamada || '|' || legenda || '|' || (select count(*) from jobs where peca_id = v.peca_id and tipo = 'gerar_texto')
       from peca_versoes v where v.id = (select versao from _p7_ids)),
    (select chamada = 'Chamada manual' and legenda = 'Legenda manual'
       and (select count(*) from jobs where peca_id = v.peca_id and tipo = 'gerar_texto') = 0
       from peca_versoes v where v.id = (select versao from _p7_ids)));

update _p7_ids set job = (public.aprovar_conceito(lote, peca, versao)->>'versao_id')::uuid;
update _p7_ids set job = (select id from jobs where peca_id = (select peca from _p7_ids)
  and versao_id = (select versao from _p7_ids) and tipo = 'gerar_imagem' order by criado_em desc limit 1);
insert into _p7_resultado values
  (3, 'gerar imagem cria só job para a versão escolhida', '1|0',
    ((select count(*) from jobs where versao_id = (select versao from _p7_ids) and tipo = 'gerar_imagem')::text || '|' ||
      (select count(*) from jobs where versao_id = (select versao from _p7_ids) and tipo = 'gerar_texto')::text),
    (select count(*) = 1 from jobs where versao_id = (select versao from _p7_ids) and tipo = 'gerar_imagem') and
      (select count(*) = 0 from jobs where versao_id = (select versao from _p7_ids) and tipo = 'gerar_texto'));
select public.cancelar_job((select job from _p7_ids));
insert into _p7_resultado values
  (4, 'parar geração grava estado cancelado', 'cancelado',
    (select status from jobs where id = (select job from _p7_ids)),
    (select status = 'cancelado' from jobs where id = (select job from _p7_ids)));
reset role;
update accounts set modo_aprovacao = 'so_admin' where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
do $$
begin
  begin
    perform public.repetir_etapa((select job from _p7_ids));
    insert into _p7_resultado values (5, 'operador não refaz geração em conta só admin', 'permissão', 'permitido', false);
  exception when others then
    insert into _p7_resultado values (5, 'operador não refaz geração em conta só admin', 'permissão', sqlerrm, position('permissão de aprovar' in sqlerrm) > 0);
  end;
end $$;
do $$
begin
  begin
    perform public.outro_conceito_visual((select lote from _p7_ids), 'Ajuste não autorizado', (select peca from _p7_ids), 'imagem');
    insert into _p7_resultado values (6, 'operador não cria ajuste de imagem em conta só admin', 'permissão', 'permitido', false);
  exception when others then
    insert into _p7_resultado values (6, 'operador não cria ajuste de imagem em conta só admin', 'permissão', sqlerrm, position('permissão de aprovar' in sqlerrm) > 0);
  end;
end $$;
do $$
begin
  begin
    perform public.reabrir_conceito((select lote from _p7_ids), (select peca from _p7_ids));
    insert into _p7_resultado values (7, 'operador não reabre conceito em conta só admin', 'permissão', 'permitido', false);
  exception when others then
    insert into _p7_resultado values (7, 'operador não reabre conceito em conta só admin', 'permissão', sqlerrm, position('permissão de aprovar' in sqlerrm) > 0);
  end;
end $$;

reset role;
update accounts set modo_aprovacao = 'quem_opera' where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select public.repetir_etapa((select job from _p7_ids));
insert into _p7_resultado values
  (8, 'refazer etapa retoma somente o job escolhido', 'pendente',
    (select status from jobs where id = (select job from _p7_ids)),
    (select status = 'pendente' from jobs where id = (select job from _p7_ids)));
select public.cancelar_job((select job from _p7_ids));

reset role;
set local role service_role;
select public.gravar_arte_versao((select versao from _p7_ids),
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/peca/v1/arte.jpg');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select public.pedir_ajuste_peca((select peca from _p7_ids), 'Ajuste só na chamada');
insert into _p7_resultado values
  (9, 'ajuste de texto preserva imagem e cria só job de texto', '1|Texto|1',
    (select cardinality(asset_paths)::text || '|' || array_to_string(mudou, ',') || '|' ||
      (select count(*) from jobs where versao_id = v.id and tipo = 'gerar_texto')
      from peca_versoes v where peca_id = (select peca from _p7_ids) and n = 2),
    (select cardinality(asset_paths) = 1 and mudou = array['Texto'] and
      (select count(*) from jobs where versao_id = v.id and tipo = 'gerar_texto') = 1
      from peca_versoes v where peca_id = (select peca from _p7_ids) and n = 2));

select public.outro_conceito_visual((select lote from _p7_ids), 'Paredes mais bem acabadas',
  (select peca from _p7_ids), 'imagem');
insert into _p7_resultado values
  (10, 'ajuste de imagem preserva texto e cria só job de imagem', 'Chamada manual|Legenda manual|0|1',
    (select chamada || '|' || legenda || '|' || cardinality(asset_paths) || '|' ||
      (select count(*) from jobs where versao_id = v.id and tipo = 'gerar_imagem')
      from peca_versoes v where peca_id = (select peca from _p7_ids) and n = 3),
    (select chamada = 'Chamada manual' and legenda = 'Legenda manual' and cardinality(asset_paths) = 0 and
      (select count(*) from jobs where versao_id = v.id and tipo = 'gerar_imagem') = 1
      from peca_versoes v where peca_id = (select peca from _p7_ids) and n = 3));

reset role;
set local role service_role;
select public.gravar_arte_versao(
  (select id from peca_versoes where peca_id = (select peca from _p7_ids) and n = 3),
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/peca/v3/arte.jpg');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select public.reabrir_conceito((select lote from _p7_ids), (select peca from _p7_ids));
insert into _p7_resultado values
  (11, 'reabrir conceito não cria job de texto nem imagem', '0',
    (select count(*)::text from jobs where peca_id = (select peca from _p7_ids)
      and versao_id = (select id from peca_versoes where peca_id = (select peca from _p7_ids) and n = 4)
      and tipo in ('gerar_texto', 'gerar_imagem')),
    (select count(*) = 0 from jobs where peca_id = (select peca from _p7_ids)
      and versao_id = (select id from peca_versoes where peca_id = (select peca from _p7_ids) and n = 4)
      and tipo in ('gerar_texto', 'gerar_imagem')));
insert into _p7_resultado values
  (12, 'reabrir conceito mantém o texto e limpa a imagem anterior', 'Chamada manual|Legenda manual|0',
    (select chamada || '|' || legenda || '|' || cardinality(asset_paths)::text
      from peca_versoes where peca_id = (select peca from _p7_ids) and n = 4),
    (select chamada = 'Chamada manual' and legenda = 'Legenda manual' and cardinality(asset_paths) = 0
      from peca_versoes where peca_id = (select peca from _p7_ids) and n = 4));
select public.aprovar_conceito((select lote from _p7_ids));
insert into _p7_resultado values
  (13, 'conceito reaberto pode aprovar e gera imagem para nova versão', '1|4',
    ((select count(*) from jobs where peca_id = (select peca from _p7_ids) and tipo = 'gerar_imagem' and versao_id =
      (select id from peca_versoes where peca_id = (select peca from _p7_ids) and n = 4))::text || '|4'),
    exists (select 1 from jobs where peca_id = (select peca from _p7_ids) and tipo = 'gerar_imagem' and versao_id =
      (select id from peca_versoes where peca_id = (select peca from _p7_ids) and n = 4)));

reset role;
update limites set limite_versoes_ativo = true, max_versoes_por_peca = 3
 where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
do $$
begin
  begin
    perform public.reabrir_conceito((select lote from _p7_ids), (select peca from _p7_ids));
    insert into _p7_resultado values (14, 'limite ativo bloqueia versão extra com mensagem clara', 'limite', 'permitido', false);
  exception when others then
    insert into _p7_resultado values (14, 'limite ativo bloqueia versão extra com mensagem clara', 'limite', sqlerrm, position('Limite de 3 versões' in sqlerrm) > 0);
  end;
end $$;

reset role;
select teste, esperado, obtido, case when ok then 'ok' else 'falhou' end as resultado
from _p7_resultado order by ordem;
rollback;
