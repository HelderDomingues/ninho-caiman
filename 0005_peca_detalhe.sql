-- Ninho Caiman. Migração 0005: detalhe, versões, aprovação e publicação manual.
-- Rode uma vez no SQL Editor, como postgres, depois da 0004.
-- Não edita nem repete as migrações anteriores.

alter table public.pecas add column if not exists data_publicacao date;
alter table public.pecas add column if not exists hora_publicacao time;

create or replace view public.v_lote_contadores with (security_invoker = true) as
select l.id as lote_id, l.account_id, l.tema,
  count(p.id)::int as total,
  count(*) filter (where p.estado = 'aprovada')::int as aprovadas,
  count(*) filter (where p.estado = 'publicada')::int as publicadas
from public.lotes l
left join public.pecas p on p.lote_id = l.id
group by l.id, l.account_id, l.tema;

grant select on public.v_lote_contadores to authenticated;

create or replace function public.aprovar_peca(p_peca_id uuid, p_versao_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_conta uuid;
  v_estado text;
  v_versao peca_versoes%rowtype;
  v_ultima int;
begin
  select account_id, estado into v_conta, v_estado from pecas where id = p_peca_id;
  if not found then raise exception 'Peça não encontrada.'; end if;
  if not public.can_access_account(v_conta) then raise exception 'Você não tem acesso a esta conta.'; end if;
  if v_estado <> 'em_revisao' then raise exception 'Só é possível aprovar peça em revisão.'; end if;

  select max(n) into v_ultima from peca_versoes where peca_id = p_peca_id;
  if p_versao_id is null then
    select * into v_versao from peca_versoes where peca_id = p_peca_id order by n desc limit 1;
  else
    select * into v_versao from peca_versoes where id = p_versao_id and peca_id = p_peca_id;
  end if;
  if v_versao.id is null then raise exception 'Versão não encontrada.'; end if;
  if v_versao.n <> v_ultima then raise exception 'Só a última versão pode ser aprovada.'; end if;
  if v_versao.status <> 'aguardando' then raise exception 'Esta versão não está aguardando aprovação.'; end if;

  update peca_versoes set status = 'aprovada' where id = v_versao.id;
  update pecas set estado = 'aprovada' where id = p_peca_id;
  insert into aprovacoes (versao_id, user_id, resumo, conteudo_hash)
  values (v_versao.id, auth.uid(), 'Aprovação da versão ' || v_versao.n,
    md5(coalesce(v_versao.chamada,'') || '|' || coalesce(v_versao.legenda,'') || '|' ||
        coalesce(v_versao.texto_alternativo,'') || '|' || v_versao.slides::text || '|' ||
        array_to_string(v_versao.asset_paths, '|')));
  insert into auditoria (account_id, user_id, acao, entidade, entidade_id, detalhe)
  values (v_conta, auth.uid(), 'aprovou_peca', 'pecas', p_peca_id,
    jsonb_build_object('versao_id', v_versao.id, 'versao_n', v_versao.n));
  return jsonb_build_object('peca_id', p_peca_id, 'versao_id', v_versao.id, 'estado', 'aprovada');
end;
$$;

create or replace function public.pedir_ajuste_peca(p_peca_id uuid, p_comentario text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_conta uuid;
  v_estado text;
  v_base peca_versoes%rowtype;
  v_nova peca_versoes%rowtype;
  v_n int;
  v_comentario text := btrim(coalesce(p_comentario, ''));
begin
  if v_comentario = '' then raise exception 'Informe o comentário do ajuste.'; end if;
  select account_id, estado into v_conta, v_estado from pecas where id = p_peca_id;
  if not found then raise exception 'Peça não encontrada.'; end if;
  if not public.can_access_account(v_conta) then raise exception 'Você não tem acesso a esta conta.'; end if;
  if v_estado = 'publicada' then raise exception 'Peça publicada não pode receber ajuste.'; end if;

  select * into v_base from peca_versoes where peca_id = p_peca_id order by n desc limit 1;
  if v_base.id is null then raise exception 'Esta peça não tem versão para ajustar.'; end if;
  select coalesce(max(n), 0) + 1 into v_n from peca_versoes where peca_id = p_peca_id;

  update peca_versoes set status = 'substituida'
  where peca_id = p_peca_id and status in ('aguardando', 'aprovada');

  insert into peca_versoes (peca_id, n, status, autor, chamada, legenda, texto_alternativo,
    slides, asset_paths, mudou, checagem, motivo_ajuste)
  values (p_peca_id, v_n, 'aguardando', 'IA (simulado)', v_base.chamada,
    'Texto simulado nesta etapa após pedido de ajuste. ' || v_base.legenda,
    v_base.texto_alternativo, v_base.slides, '{}', array['Ajuste simulado nesta etapa'],
    '[]'::jsonb, v_comentario)
  returning * into v_nova;

  update pecas set estado = 'em_revisao' where id = p_peca_id;

  insert into jobs (account_id, tipo, status, entrada, criado_por)
  values (v_conta, 'gerar_peca', 'pendente',
    jsonb_build_object('peca_id', p_peca_id, 'versao_id', v_nova.id, 'simulado', true), auth.uid());

  insert into auditoria (account_id, user_id, acao, entidade, entidade_id, detalhe)
  values (v_conta, auth.uid(), 'pediu_ajuste', 'pecas', p_peca_id,
    jsonb_build_object('versao_id', v_nova.id, 'versao_n', v_nova.n, 'comentario', v_comentario));

  return jsonb_build_object('peca_id', p_peca_id, 'versao_id', v_nova.id, 'versao_n', v_nova.n, 'estado', 'em_revisao');
end;
$$;

create or replace function public.recusar_peca(p_peca_id uuid, p_motivo text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_conta uuid;
  v_estado text;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if v_motivo = '' then raise exception 'Informe o motivo da recusa.'; end if;
  select account_id, estado into v_conta, v_estado from pecas where id = p_peca_id;
  if not found then raise exception 'Peça não encontrada.'; end if;
  if not public.can_access_account(v_conta) then raise exception 'Você não tem acesso a esta conta.'; end if;
  if v_estado = 'publicada' then raise exception 'Peça publicada não pode ser recusada.'; end if;

  update pecas set estado = 'recusada' where id = p_peca_id;
  update peca_versoes set status = 'recusada'
  where peca_id = p_peca_id and status = 'aguardando';
  insert into auditoria (account_id, user_id, acao, entidade, entidade_id, detalhe)
  values (v_conta, auth.uid(), 'recusou_peca', 'pecas', p_peca_id,
    jsonb_build_object('motivo', v_motivo));
  return jsonb_build_object('peca_id', p_peca_id, 'estado', 'recusada');
end;
$$;

create or replace function public.marcar_publicada(p_peca_id uuid, p_link text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_conta uuid;
  v_estado text;
  v_versao_id uuid;
begin
  select account_id, estado into v_conta, v_estado from pecas where id = p_peca_id;
  if not found then raise exception 'Peça não encontrada.'; end if;
  if not public.can_access_account(v_conta) then raise exception 'Você não tem acesso a esta conta.'; end if;
  if v_estado <> 'aprovada' then raise exception 'Só é possível publicar peça aprovada.'; end if;

  select id into v_versao_id from peca_versoes
  where peca_id = p_peca_id and status = 'aprovada'
  order by n desc limit 1;
  if v_versao_id is null then raise exception 'Não há versão aprovada para publicar.'; end if;

  insert into publicacoes (peca_id, versao_id, marcada_por, url_publicada)
  values (p_peca_id, v_versao_id, auth.uid(), nullif(btrim(coalesce(p_link, '')), ''));
  update pecas set estado = 'publicada' where id = p_peca_id;
  insert into auditoria (account_id, user_id, acao, entidade, entidade_id, detalhe)
  values (v_conta, auth.uid(), 'marcou_publicada', 'pecas', p_peca_id,
    jsonb_build_object('versao_id', v_versao_id));
  return jsonb_build_object('peca_id', p_peca_id, 'versao_id', v_versao_id, 'estado', 'publicada');
end;
$$;

drop policy if exists lotes_escrever on public.lotes;
drop policy if exists pecas_escrever on public.pecas;
drop policy if exists versoes_escrever on public.peca_versoes;
drop policy if exists aprovacoes_criar on public.aprovacoes;
drop policy if exists publicacoes_criar on public.publicacoes;

revoke all on function public.aprovar_peca(uuid, uuid) from public, anon;
revoke all on function public.pedir_ajuste_peca(uuid, text) from public, anon;
revoke all on function public.recusar_peca(uuid, text) from public, anon;
revoke all on function public.marcar_publicada(uuid, text) from public, anon;
grant execute on function public.aprovar_peca(uuid, uuid) to authenticated, service_role;
grant execute on function public.pedir_ajuste_peca(uuid, text) to authenticated, service_role;
grant execute on function public.recusar_peca(uuid, text) to authenticated, service_role;
grant execute on function public.marcar_publicada(uuid, text) to authenticated, service_role;


