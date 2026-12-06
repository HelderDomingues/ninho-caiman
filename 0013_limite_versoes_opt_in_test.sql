-- Teste da 0013. Executar depois da migração 0013; todas as alterações terminam em rollback.
begin;

create temp table _p13_resultado (
  ordem int, teste text, esperado text, obtido text, ok boolean
) on commit drop;
create temp table _p13_ids (lote_sem_limite uuid, peca_sem_limite uuid, lote_com_limite uuid, peca_com_limite uuid)
  on commit drop;
grant insert, select, update on _p13_resultado to authenticated, service_role;
grant insert, select, update on _p13_ids to authenticated, service_role;
insert into _p13_ids values (null, null, null, null);

insert into auth.users (id, email, raw_user_meta_data)
values ('13131313-1313-1313-1313-131313131313', 'p13@teste.local', '{"nome":"P13"}');
insert into teams (id, nome) values ('14141414-1414-1414-1414-141414141414', 'Time P13');
insert into team_members (team_id, user_id, papel)
values ('14141414-1414-1414-1414-141414141414', '13131313-1313-1313-1313-131313131313', 'admin');
insert into accounts (id, nome, escopo, team_id)
values ('15151515-1515-1515-1515-151515151515', 'Conta P13', 'time', '14141414-1414-1414-1414-141414141414');

set local role authenticated;
set local request.jwt.claims = '{"sub":"13131313-1313-1313-1313-131313131313","role":"authenticated"}';
update _p13_ids set lote_sem_limite = (public.criar_tema_manual(
  '15151515-1515-1515-1515-151515151515', 'Tema sem limite', null, 'uma_peca',
  array['ig_imagem_unica']::text[], null, 'manual', 'Chamada', 'Legenda'
)->>'lote_id')::uuid;
update _p13_ids set peca_sem_limite = (select peca_ancora_id from lotes where id = (select lote_sem_limite from _p13_ids));
update _p13_ids set lote_com_limite = (public.criar_tema_manual(
  '15151515-1515-1515-1515-151515151515', 'Tema com limite', null, 'uma_peca',
  array['ig_imagem_unica']::text[], null, 'manual', 'Chamada', 'Legenda'
)->>'lote_id')::uuid;
update _p13_ids set peca_com_limite = (select peca_ancora_id from lotes where id = (select lote_com_limite from _p13_ids));

insert into _p13_resultado values
  (1, 'padrão do limite é desligado', 'false',
    (select limite_versoes_ativo::text from limites where account_id = '15151515-1515-1515-1515-151515151515'),
    (select not limite_versoes_ativo from limites where account_id = '15151515-1515-1515-1515-151515151515'));

select public.pedir_ajuste_peca((select peca_sem_limite from _p13_ids), 'Ajuste 2');
select public.pedir_ajuste_peca((select peca_sem_limite from _p13_ids), 'Ajuste 3');
select public.pedir_ajuste_peca((select peca_sem_limite from _p13_ids), 'Ajuste 4');
insert into _p13_resultado values
  (2, 'limite desligado permite criar a 4ª versão', '4',
    (select max(n)::text from peca_versoes where peca_id = (select peca_sem_limite from _p13_ids)),
    (select max(n) = 4 from peca_versoes where peca_id = (select peca_sem_limite from _p13_ids)));

select public.pedir_ajuste_peca((select peca_com_limite from _p13_ids), 'Ajuste 2');
select public.pedir_ajuste_peca((select peca_com_limite from _p13_ids), 'Ajuste 3');
reset role;
update limites set limite_versoes_ativo = true, max_versoes_por_peca = 3
where account_id = '15151515-1515-1515-1515-151515151515';
set local role authenticated;
set local request.jwt.claims = '{"sub":"13131313-1313-1313-1313-131313131313","role":"authenticated"}';
do $$
begin
  begin
    perform public.pedir_ajuste_peca((select peca_com_limite from _p13_ids), 'Ajuste 4');
    insert into _p13_resultado values (3, 'limite ativo bloqueia a 4ª versão com mensagem', 'limite de 3', 'permitido', false);
  exception when others then
    insert into _p13_resultado values (3, 'limite ativo bloqueia a 4ª versão com mensagem', 'limite de 3', sqlerrm,
      position('Limite de 3 versões por peça atingido.' in sqlerrm) > 0);
  end;
end $$;

reset role;
select teste, esperado, obtido, case when ok then 'ok' else 'falhou' end as resultado
from _p13_resultado order by ordem;
rollback;
