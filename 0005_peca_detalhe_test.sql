-- Teste do passo 5. Rode depois da 0005. Termina em rollback.
begin;

create temp table _r (ordem int, teste text, esperado text, obtido text, ok boolean) on commit drop;
create temp table _c (lote_id uuid, p1 uuid, p2 uuid, v1 uuid) on commit drop;
grant insert, select, update on _r to authenticated;
grant insert, select, update on _c to authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'um@teste.local', '{"nome":"Usuário Um"}'),
  ('22222222-2222-2222-2222-222222222222', 'dois@teste.local', '{"nome":"Usuário Dois"}'),
  ('33333333-3333-3333-3333-333333333333', 'tres@teste.local', '{"nome":"Usuário Três"}');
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
insert into _c values (null, null, null, null);

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

update _c set lote_id = (
  public.criar_tema('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Tema do teste', null,
    'personalizado', array['ig_carrossel','ig_imagem_unica']::text[], null, 'ia')->>'lote_id'
)::uuid;

update _c set p1 = (select id from pecas where lote_id = _c.lote_id order by formato_id limit 1);
update _c set p2 = (select id from pecas where lote_id = _c.lote_id order by formato_id offset 1 limit 1);
update _c set v1 = (select id from peca_versoes where peca_id = _c.p1 order by n desc limit 1);

insert into pautas (account_id, titulo, origem) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Pauta real da conta um', 'manual');

select public.aprovar_peca((select p1 from _c), null);

insert into _r values
  (1, 'aprovar peça em revisão funciona', 'aprovada',
    (select estado from pecas where id = (select p1 from _c)),
    (select estado = 'aprovada' from pecas where id = (select p1 from _c))),
  (2, 'aprovação registra quem e quando', '1',
    (select count(*)::text from aprovacoes where versao_id = (select v1 from _c)
      and user_id = '11111111-1111-1111-1111-111111111111' and criada_em is not null),
    (select count(*) = 1 from aprovacoes where versao_id = (select v1 from _c)
      and user_id = '11111111-1111-1111-1111-111111111111' and criada_em is not null));

do $$ begin
  begin
    perform public.aprovar_peca((select p1 from _c), null);
    insert into _r values (3, 'aprovar peça já aprovada é recusado', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (3, 'aprovar peça já aprovada é recusado', 'bloqueado', sqlerrm, true);
  end;
end $$;

set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
select public.aprovar_peca((select p2 from _c), null);

do $$ begin
  begin
    perform public.pedir_ajuste_peca((select p2 from _c), '   ');
    insert into _r values (4, 'ajuste sem comentário é recusado', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (4, 'ajuste sem comentário é recusado', 'bloqueado', sqlerrm, true);
  end;
end $$;

select public.pedir_ajuste_peca((select p2 from _c), 'Troque a chamada, por favor.');

insert into _r values
  (5, 'ajuste cria a versão 2', '2',
    (select count(*)::text from peca_versoes where peca_id = (select p2 from _c)),
    (select count(*) = 2 from peca_versoes where peca_id = (select p2 from _c))),
  (6, 'versão anterior foi preservada', 'substituida',
    (select status from peca_versoes where peca_id = (select p2 from _c) and n = 1),
    (select status = 'substituida' from peca_versoes where peca_id = (select p2 from _c) and n = 1)),
  (7, 'nova versão é simulada e está em revisão', 'aguardando',
    (select status || ' ' || autor from peca_versoes where peca_id = (select p2 from _c) and n = 2),
    (select status = 'aguardando' and autor like '%simulado%' from peca_versoes where peca_id = (select p2 from _c) and n = 2)),
  (8, 'ajuste gera 1 job pendente', '2',
    (select count(*)::text from jobs where entrada->>'peca_id' = (select p2::text from _c) and status = 'pendente'),
    (select count(*) = 2 from jobs where entrada->>'peca_id' = (select p2::text from _c) and status = 'pendente'));

do $$ begin
  begin
    perform public.marcar_publicada((select p2 from _c), null);
    insert into _r values (9, 'publicar antes de aprovar é recusado', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (9, 'publicar antes de aprovar é recusado', 'bloqueado', sqlerrm, true);
  end;
end $$;

select public.aprovar_peca((select p2 from _c), null);
select public.marcar_publicada((select p2 from _c), 'https://exemplo.com/post');

insert into _r values
  (10, 'publicação manual registrada', 'publicada',
    (select estado from pecas where id = (select p2 from _c)),
    (select estado = 'publicada' from pecas where id = (select p2 from _c))),
  (11, 'publicação guarda quem marcou', '1',
    (select count(*)::text from publicacoes where peca_id = (select p2 from _c)
      and marcada_por = '22222222-2222-2222-2222-222222222222'),
    (select count(*) = 1 from publicacoes where peca_id = (select p2 from _c)
      and marcada_por = '22222222-2222-2222-2222-222222222222'));

do $$ begin
  begin
    perform public.recusar_peca((select p1 from _c), '');
    insert into _r values (12, 'recusar sem motivo é recusado', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (12, 'recusar sem motivo é recusado', 'bloqueado', sqlerrm, true);
  end;
end $$;

select public.recusar_peca((select p1 from _c), 'Fora do tom da marca.');

insert into _r values
  (13, 'recusar peça em revisão funciona', 'recusada',
    (select estado from pecas where id = (select p1 from _c)),
    (select estado = 'recusada' from pecas where id = (select p1 from _c))),
  (14, 'contador do lote bate', '2,0,1',
    (select total || ',' || aprovadas || ',' || publicadas from v_lote_contadores
      where lote_id = (select lote_id from _c)),
    (select total = 2 and aprovadas = 0 and publicadas = 1 from v_lote_contadores
      where lote_id = (select lote_id from _c))),
  (15, 'nenhum custo registrado', '0',
    (select count(*)::text from uso_eventos where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
    (select count(*) = 0 from uso_eventos where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'));

set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';

do $$ begin
  begin
    perform public.aprovar_peca((select p1 from _c), null);
    insert into _r values (16, 'conta B não aprova peça da conta A', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (16, 'conta B não aprova peça da conta A', 'bloqueado', sqlerrm, true);
  end;
end $$;

do $$ begin
  begin
    perform public.pedir_ajuste_peca((select p2 from _c), 'Tentativa');
    insert into _r values (17, 'conta B não pede ajuste na conta A', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (17, 'conta B não pede ajuste na conta A', 'bloqueado', sqlerrm, true);
  end;
end $$;

do $$ begin
  begin
    perform public.recusar_peca((select p1 from _c), 'Tentativa');
    insert into _r values (18, 'conta B não recusa peça da conta A', 'bloqueado', 'permitido', false);
  exception when others then
    insert into _r values (18, 'conta B não recusa peça da conta A', 'bloqueado', sqlerrm, true);
  end;
end $$;

insert into _r values
  (19, 'conta B não lê peças da conta A', '0',
    (select count(*)::text from pecas where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
    (select count(*) = 0 from pecas where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  (20, 'conta B não lê versões da conta A', '0',
    (select count(*)::text from peca_versoes v join pecas p on p.id = v.peca_id
      where p.account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
    (select count(*) = 0 from peca_versoes v join pecas p on p.id = v.peca_id
      where p.account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  (21, 'conta B não lê pautas da conta A', '0',
    (select count(*)::text from pautas where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
    (select count(*) = 0 from pautas where account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'));

reset role;

select teste, esperado, obtido, case when ok then 'ok' else 'falhou' end as resultado
from _r order by ordem;

rollback;







