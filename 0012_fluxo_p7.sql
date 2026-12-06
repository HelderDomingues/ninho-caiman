-- Ninho Caiman. Migração 0012: ajustes independentes, texto manual, cancelamento e limite configurável.
-- Aplicar depois da 0011. Não aplicar no Supabase sem autorização do Helder.

alter table public.limites
  add column if not exists limite_versoes_ativo boolean not null default false;

create or replace function public.texto_pronto(p_peca_id uuid) returns boolean
language sql stable set search_path = public as $$
  select exists (
    select 1
      from public.pecas p
      join lateral (
        select v.id, v.n, v.chamada, v.mudou
          from public.peca_versoes v
         where v.peca_id = p.id
         order by v.n desc limit 1
      ) v on true
     where p.id = p_peca_id
       and btrim(v.chamada) <> ''
       and (
         p.texto_origem = 'manual'
         or exists (
           select 1 from public.jobs j
            where j.peca_id = p.id and j.tipo = 'gerar_texto' and j.status = 'ok'
              and (j.versao_id = v.id or not ('Texto' = any(coalesce(v.mudou, '{}'::text[]))))
         )
       )
  );
$$;
revoke all on function public.texto_pronto(uuid) from public, anon;
grant execute on function public.texto_pronto(uuid) to authenticated, service_role;

create or replace function public.criar_tema_manual(
  p_account_id uuid,
  p_tema text,
  p_pauta_id uuid,
  p_atalho text,
  p_formatos text[],
  p_persona_id uuid,
  p_texto_origem text,
  p_chamada text,
  p_legenda text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tema text := btrim(coalesce(p_tema, ''));
  v_chamada text := btrim(coalesce(p_chamada, ''));
  v_legenda text := btrim(coalesce(p_legenda, ''));
  v_formatos text[] := array(select distinct unnest(p_formatos));
  v_lote uuid;
  v_peca uuid;
  v_versao uuid;
  v_formato text;
  v_ativos int;
  v_pecas jsonb := '[]'::jsonb;
begin
  if p_texto_origem is distinct from 'manual' then raise exception 'Esta função cria apenas texto manual.'; end if;
  if v_tema = '' then raise exception 'Informe um tema.'; end if;
  if v_chamada = '' then raise exception 'Informe a chamada.'; end if;
  if v_legenda = '' then raise exception 'Informe a legenda.'; end if;
  if coalesce(array_length(v_formatos, 1), 0) = 0 then raise exception 'Escolha ao menos um formato.'; end if;
  if coalesce(p_atalho, '') = 'uma_peca' and array_length(v_formatos, 1) <> 1 then
    raise exception 'O atalho de uma peça exige exatamente um formato.';
  end if;
  if not public.can_access_account(p_account_id) then raise exception 'Você não tem acesso a esta conta.'; end if;
  if p_pauta_id is not null and not exists (
    select 1 from public.pautas where id = p_pauta_id and account_id = p_account_id
  ) then raise exception 'A pauta não pertence a esta conta.'; end if;
  if p_persona_id is not null and not exists (
    select 1 from public.personas where id = p_persona_id and account_id = p_account_id
  ) then raise exception 'A persona não pertence a esta conta.'; end if;

  select count(*) into v_ativos
    from public.account_formatos af
    join public.formatos f on f.id = af.formato_id
   where af.account_id = p_account_id and af.ativo and af.formato_id = any(v_formatos);
  if v_ativos <> array_length(v_formatos, 1) then raise exception 'Um ou mais formatos não estão ativos nesta conta.'; end if;

  insert into public.lotes (account_id, pauta_id, tema, atalho, criado_por)
  values (p_account_id, p_pauta_id, v_tema, coalesce(p_atalho, 'uma_peca'), auth.uid())
  returning id into v_lote;

  foreach v_formato in array v_formatos loop
    insert into public.pecas (account_id, lote_id, pauta_id, formato_id, persona_id,
      texto_origem, estado, exige_arte, pedido_por, criada_por)
    values (p_account_id, v_lote, p_pauta_id, v_formato, p_persona_id,
      'manual', 'em_revisao', true, auth.uid(), auth.uid())
    returning id into v_peca;

    insert into public.peca_versoes (peca_id, n, status, autor, chamada, legenda,
      texto_alternativo, slides, mudou, checagem)
    values (v_peca, 1, 'aguardando', 'Você', v_chamada, v_legenda, '',
      jsonb_build_array(jsonb_build_object('texto', v_chamada, 'visual', v_tema)), '{}', '[]'::jsonb)
    returning id into v_versao;

    if v_formato = 'ig_imagem_unica' then
      update public.lotes set peca_ancora_id = v_peca where id = v_lote;
    elsif not exists (select 1 from public.lotes where id = v_lote and peca_ancora_id is not null) then
      update public.lotes set peca_ancora_id = v_peca where id = v_lote;
    end if;
    v_pecas := v_pecas || jsonb_build_object('id', v_peca, 'formato_id', v_formato, 'versao_id', v_versao);
  end loop;

  insert into public.auditoria (account_id, user_id, acao, entidade, entidade_id, detalhe)
  values (p_account_id, auth.uid(), 'criou_tema_manual', 'lotes', v_lote,
    jsonb_build_object('peca_ancora_id', (select peca_ancora_id from public.lotes where id = v_lote)));

  return jsonb_build_object('lote_id', v_lote,
    'peca_ancora_id', (select peca_ancora_id from public.lotes where id = v_lote), 'pecas', v_pecas);
end;
$$;
revoke all on function public.criar_tema_manual(uuid, text, uuid, text, text[], uuid, text, text, text) from public, anon;
grant execute on function public.criar_tema_manual(uuid, text, uuid, text, text[], uuid, text, text, text) to authenticated, service_role;

create or replace function public.pedir_ajuste_peca(p_peca_id uuid, p_comentario text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_conta uuid;
  v_lote uuid;
  v_estado text;
  v_base public.peca_versoes%rowtype;
  v_nova public.peca_versoes%rowtype;
  v_n int;
  v_max int;
  v_limite_ativo boolean;
  v_conceito_versao_id uuid;
  v_comentario text := btrim(coalesce(p_comentario, ''));
begin
  if v_comentario = '' then raise exception 'Informe o comentário do ajuste.'; end if;
  select account_id, lote_id, estado into v_conta, v_lote, v_estado from public.pecas where id = p_peca_id;
  if not found then raise exception 'Peça não encontrada.'; end if;
  if not public.can_access_account(v_conta) then raise exception 'Você não tem acesso a esta conta.'; end if;
  if v_estado = 'publicada' then raise exception 'Peça publicada não pode receber ajuste.'; end if;

  select max_versoes_por_peca, limite_versoes_ativo into v_max, v_limite_ativo
    from public.limites where account_id = v_conta;
  select * into v_base from public.peca_versoes where peca_id = p_peca_id order by n desc limit 1;
  if v_base.id is null then raise exception 'Esta peça não tem versão para ajustar.'; end if;
  select coalesce(max(n), 0) + 1 into v_n from public.peca_versoes where peca_id = p_peca_id;
  if coalesce(v_limite_ativo, false) and v_n > coalesce(v_max, 3) then
    raise exception 'Limite de % versões por peça atingido. Desative o limite em Configurações para continuar.', coalesce(v_max, 3);
  end if;
  select versao_id into v_conceito_versao_id from public.jobs
   where peca_id = p_peca_id and tipo = 'gerar_texto' and status = 'ok'
   order by criado_em desc limit 1;

  update public.peca_versoes set status = 'substituida'
   where peca_id = p_peca_id and status in ('aguardando', 'aprovada');
  insert into public.peca_versoes (peca_id, n, status, autor, chamada, legenda,
    texto_alternativo, slides, asset_paths, mudou, checagem, motivo_ajuste)
  values (p_peca_id, v_n, 'aguardando', 'IA (simulado)', v_base.chamada,
    v_base.legenda, v_base.texto_alternativo, v_base.slides, v_base.asset_paths,
    array['Texto'], '[]'::jsonb, v_comentario)
  returning * into v_nova;

  update public.pecas set estado = 'em_revisao' where id = p_peca_id;
  insert into public.jobs (account_id, tipo, status, peca_id, versao_id, lote_id, entrada, criado_por)
  values (v_conta, 'gerar_texto', 'pendente', p_peca_id, v_nova.id, v_lote,
    jsonb_build_object('modo', 'ajuste', 'alvo', 'texto', 'comentario', v_comentario,
      'versao_id', v_nova.id, 'peca_id', p_peca_id,
      'conceito_versao_id', v_conceito_versao_id), auth.uid());
  insert into public.auditoria (account_id, user_id, acao, entidade, entidade_id, detalhe)
  values (v_conta, auth.uid(), 'pediu_ajuste_texto', 'pecas', p_peca_id,
    jsonb_build_object('versao_id', v_nova.id, 'versao_n', v_nova.n, 'comentario', v_comentario));
  return jsonb_build_object('peca_id', p_peca_id, 'versao_id', v_nova.id, 'versao_n', v_nova.n, 'estado', 'em_revisao');
end;
$$;
revoke all on function public.pedir_ajuste_peca(uuid, text) from public, anon;
grant execute on function public.pedir_ajuste_peca(uuid, text) to authenticated, service_role;

create or replace function public.outro_conceito_visual(
  p_lote_id uuid, p_comentario text, p_peca_id uuid, p_alvo text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_conta uuid;
  v_estado text;
  v_base public.peca_versoes%rowtype;
  v_nova public.peca_versoes%rowtype;
  v_n int;
  v_max int;
  v_limite_ativo boolean;
  v_custo int;
  v_gasto jsonb;
  v_comentario text := btrim(coalesce(p_comentario, ''));
begin
  if p_alvo <> 'imagem' then raise exception 'Alvo de ajuste inválido.'; end if;
  if v_comentario = '' then raise exception 'Descreva o ajuste da imagem.'; end if;
  select p.account_id, p.estado into v_conta, v_estado
    from public.pecas p where p.id = p_peca_id and p.lote_id = p_lote_id;
  if not found then raise exception 'Peça não pertence a este lote.'; end if;
  if not public.can_access_account(v_conta) then raise exception 'Você não tem acesso a esta conta.'; end if;
  if not public.can_approve(v_conta) then raise exception 'Só quem tem permissão de aprovar pode pedir ajuste de imagem.'; end if;
  if v_estado = 'publicada' then raise exception 'Peça publicada não pode receber ajuste.'; end if;

  select max_versoes_por_peca, limite_versoes_ativo, custo_estimado_imagem_centavos
    into v_max, v_limite_ativo, v_custo from public.limites where account_id = v_conta;
  select * into v_base from public.peca_versoes where peca_id = p_peca_id order by n desc limit 1;
  if v_base.id is null then raise exception 'Esta peça não tem versão para ajustar.'; end if;
  select coalesce(max(n), 0) + 1 into v_n from public.peca_versoes where peca_id = p_peca_id;
  if coalesce(v_limite_ativo, false) and v_n > coalesce(v_max, 3) then
    raise exception 'Limite de % versões por peça atingido. Desative o limite em Configurações para continuar.', coalesce(v_max, 3);
  end if;
  v_gasto := public.pode_gastar(p_lote_id, coalesce(v_custo, 0));
  if not coalesce((v_gasto->>'ok')::boolean, false) then raise exception '%', v_gasto->>'motivo'; end if;

  update public.peca_versoes set status = 'substituida'
   where peca_id = p_peca_id and status in ('aguardando', 'aprovada');
  insert into public.peca_versoes (peca_id, n, status, autor, chamada, legenda,
    texto_alternativo, slides, asset_paths, mudou, checagem, motivo_ajuste)
  values (p_peca_id, v_n, 'aguardando', 'IA (ajuste de imagem)', v_base.chamada,
    v_base.legenda, v_base.texto_alternativo, v_base.slides, '{}', array['Imagem'],
    '[]'::jsonb, v_comentario)
  returning * into v_nova;

  update public.pecas set estado = 'em_revisao' where id = p_peca_id;
  update public.lotes set visual_aprovado_por = null, visual_aprovado_em = null, visual_ref_path = null
   where id = p_lote_id;
  insert into public.jobs (account_id, tipo, status, peca_id, versao_id, lote_id, entrada, criado_por)
  values (v_conta, 'gerar_imagem', 'pendente', p_peca_id, v_nova.id, p_lote_id,
    jsonb_build_object('modo', 'conceito', 'alvo', 'imagem', 'comentario', v_comentario), auth.uid());
  insert into public.auditoria (account_id, user_id, acao, entidade, entidade_id, detalhe)
  values (v_conta, auth.uid(), 'pediu_ajuste_imagem', 'pecas', p_peca_id,
    jsonb_build_object('versao_id', v_nova.id, 'versao_n', v_nova.n, 'comentario', v_comentario));
  return jsonb_build_object('peca_id', p_peca_id, 'versao_id', v_nova.id, 'versao_n', v_nova.n, 'estado', 'em_revisao');
end;
$$;
revoke all on function public.outro_conceito_visual(uuid, text, uuid, text) from public, anon;
grant execute on function public.outro_conceito_visual(uuid, text, uuid, text) to authenticated, service_role;

create or replace function public.reabrir_conceito(p_lote_id uuid, p_peca_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_conta uuid;
  v_estado text;
  v_base public.peca_versoes%rowtype;
  v_nova public.peca_versoes%rowtype;
  v_n int;
  v_max int;
  v_limite_ativo boolean;
begin
  select p.account_id, p.estado into v_conta, v_estado
    from public.pecas p where p.id = p_peca_id and p.lote_id = p_lote_id;
  if not found then raise exception 'Peça não pertence a este lote.'; end if;
  if not public.can_access_account(v_conta) then raise exception 'Você não tem acesso a esta conta.'; end if;
  if not public.can_approve(v_conta) then raise exception 'Só quem tem permissão de aprovar pode reabrir o conceito.'; end if;
  if v_estado = 'publicada' then raise exception 'Peça publicada não pode reabrir o conceito.'; end if;
  if not exists (select 1 from public.lotes where id = p_lote_id and peca_ancora_id = p_peca_id) then
    raise exception 'O conceito pertence à peça principal do lote.';
  end if;

  select max_versoes_por_peca, limite_versoes_ativo into v_max, v_limite_ativo
    from public.limites where account_id = v_conta;
  select * into v_base from public.peca_versoes where peca_id = p_peca_id order by n desc limit 1;
  if v_base.id is null then raise exception 'Esta peça não tem versão para reabrir.'; end if;
  select coalesce(max(n), 0) + 1 into v_n from public.peca_versoes where peca_id = p_peca_id;
  if coalesce(v_limite_ativo, false) and v_n > coalesce(v_max, 3) then
    raise exception 'Limite de % versões por peça atingido. Desative o limite em Configurações para continuar.', coalesce(v_max, 3);
  end if;

  update public.peca_versoes set status = 'substituida'
   where peca_id = p_peca_id and status in ('aguardando', 'aprovada');
  insert into public.peca_versoes (peca_id, n, status, autor, chamada, legenda,
    texto_alternativo, slides, asset_paths, mudou, checagem, motivo_ajuste)
  values (p_peca_id, v_n, 'aguardando', 'Você', v_base.chamada, v_base.legenda,
    v_base.texto_alternativo, v_base.slides, '{}', array['Conceito'],
    '[]'::jsonb, 'Conceito reaberto para aprovação')
  returning * into v_nova;

  update public.lotes set conceito_aprovado_por = null, conceito_aprovado_em = null,
    visual_aprovado_por = null, visual_aprovado_em = null, visual_ref_path = null,
    tentativas_visual = 0 where id = p_lote_id;
  insert into public.auditoria (account_id, user_id, acao, entidade, entidade_id, detalhe)
  values (v_conta, auth.uid(), 'reabriu_conceito', 'pecas', p_peca_id,
    jsonb_build_object('versao_id', v_nova.id, 'versao_n', v_nova.n));
  return jsonb_build_object('peca_id', p_peca_id, 'versao_id', v_nova.id, 'versao_n', v_nova.n, 'estado', 'em_revisao');
end;
$$;
revoke all on function public.reabrir_conceito(uuid, uuid) from public, anon;
grant execute on function public.reabrir_conceito(uuid, uuid) to authenticated, service_role;

create or replace function public.aprovar_conceito(p_lote_id uuid, p_peca_id uuid, p_versao_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_conta uuid;
  v_conceito_em timestamptz;
  v_texto_origem text;
  v_custo int;
  v_gasto jsonb;
  v_versao public.peca_versoes%rowtype;
begin
  select l.account_id, l.conceito_aprovado_em, p.texto_origem
    into v_conta, v_conceito_em, v_texto_origem
    from public.lotes l left join public.pecas p
      on p.id = p_peca_id and p.lote_id = l.id and p.account_id = l.account_id
   where l.id = p_lote_id;
  if v_conta is null then raise exception 'Lote não encontrado.'; end if;
  if not public.can_access_account(v_conta) then raise exception 'Você não tem acesso a esta conta.'; end if;
  if not public.can_approve(v_conta) then raise exception 'Só quem tem permissão de aprovar pode gerar imagem.'; end if;
  if v_texto_origem is null then raise exception 'Peça não pertence a este lote.'; end if;
  if v_conceito_em is null and v_texto_origem <> 'manual' then
    raise exception 'Aprove o conceito antes de gerar a imagem.';
  end if;
  if not exists (select 1 from public.pecas where id = p_peca_id and lote_id = p_lote_id and account_id = v_conta) then
    raise exception 'Peça não pertence a este lote.';
  end if;
  select * into v_versao from public.peca_versoes where id = p_versao_id and peca_id = p_peca_id;
  if v_versao.id is null then raise exception 'Versão não encontrada.'; end if;
  if v_versao.n <> (select max(n) from public.peca_versoes where peca_id = p_peca_id) then
    raise exception 'Só é possível gerar imagem para a última versão.';
  end if;
  if cardinality(v_versao.asset_paths) > 0 then raise exception 'Esta versão já tem imagem.'; end if;
  if exists (select 1 from public.jobs where versao_id = p_versao_id and tipo = 'gerar_imagem' and status in ('pendente', 'rodando')) then
    raise exception 'A imagem desta versão já está na fila.';
  end if;

  select custo_estimado_imagem_centavos into v_custo from public.limites where account_id = v_conta;
  v_gasto := public.pode_gastar(p_lote_id, coalesce(v_custo, 0));
  if not coalesce((v_gasto->>'ok')::boolean, false) then raise exception '%', v_gasto->>'motivo'; end if;

  if v_conceito_em is null then
    update public.lotes set conceito_aprovado_por = auth.uid(), conceito_aprovado_em = now()
     where id = p_lote_id;
  end if;

  insert into public.jobs (account_id, tipo, status, peca_id, versao_id, lote_id, entrada, criado_por)
  values (v_conta, 'gerar_imagem', 'pendente', p_peca_id, p_versao_id, p_lote_id,
    jsonb_build_object('modo', 'conceito', 'alvo', 'imagem'), auth.uid());
  insert into public.auditoria (account_id, user_id, acao, entidade, entidade_id, detalhe)
  values (v_conta, auth.uid(), 'pediu_imagem', 'pecas', p_peca_id,
    jsonb_build_object('versao_id', p_versao_id));
  return jsonb_build_object('lote_id', p_lote_id, 'peca_id', p_peca_id, 'versao_id', p_versao_id, 'etapa', 'imagem');
end;
$$;
revoke all on function public.aprovar_conceito(uuid, uuid, uuid) from public, anon;
grant execute on function public.aprovar_conceito(uuid, uuid, uuid) to authenticated, service_role;

create or replace function public.cancelar_job(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_conta uuid;
  v_status text;
begin
  select account_id, status into v_conta, v_status from public.jobs where id = p_id for update;
  if not found then raise exception 'Geração não encontrada.'; end if;
  if not public.can_access_account(v_conta) then raise exception 'Você não tem acesso a esta conta.'; end if;
  if v_status not in ('pendente', 'rodando') then raise exception 'Esta geração não pode mais ser parada.'; end if;
  update public.jobs set status = 'cancelado', terminado_em = now(), erro = 'Interrompido pela pessoa usuária'
   where id = p_id;
  insert into public.auditoria (account_id, user_id, acao, entidade, entidade_id, detalhe)
  values (v_conta, auth.uid(), 'parou_geracao', 'jobs', p_id, jsonb_build_object('status_anterior', v_status));
  return jsonb_build_object('job_id', p_id, 'estado', 'cancelado');
end;
$$;
revoke all on function public.cancelar_job(uuid) from public, anon;
grant execute on function public.cancelar_job(uuid) to authenticated, service_role;

create or replace function public.repetir_etapa(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_job public.jobs%rowtype;
  v_max_n int;
begin
  select * into v_job from public.jobs where id = p_id for update;
  if not found then raise exception 'Etapa não encontrada.'; end if;
  if not public.can_access_account(v_job.account_id) then raise exception 'Você não tem acesso a esta conta.'; end if;
  if not public.can_approve(v_job.account_id) then raise exception 'Só quem tem permissão de aprovar pode refazer esta etapa.'; end if;
  if v_job.tipo not in ('gerar_texto', 'gerar_imagem') then raise exception 'Esta etapa não pode ser repetida.'; end if;
  if v_job.status not in ('erro', 'cancelado') then raise exception 'Só é possível repetir uma etapa parada ou com falha.'; end if;
  if v_job.peca_id is not null then
    select max(n) into v_max_n from public.peca_versoes where peca_id = v_job.peca_id;
    if v_job.versao_id <> (select id from public.peca_versoes where peca_id = v_job.peca_id and n = v_max_n) then
      raise exception 'Só é possível repetir a etapa da versão mais recente.';
    end if;
    if exists (select 1 from public.pecas where id = v_job.peca_id and estado in ('aprovada', 'publicada', 'recusada')) then
      raise exception 'Esta peça não pode gerar uma etapa agora.';
    end if;
  end if;
  update public.jobs set status = 'pendente', tentativas = 0, erro = null,
    executar_apos = now(), iniciado_em = null, terminado_em = null
   where id = p_id;
  insert into public.auditoria (account_id, user_id, acao, entidade, entidade_id, detalhe)
  values (v_job.account_id, auth.uid(), 'repetiu_etapa', 'jobs', p_id,
    jsonb_build_object('tipo', v_job.tipo, 'peca_id', v_job.peca_id));
  return jsonb_build_object('job_id', p_id, 'estado', 'pendente', 'tipo', v_job.tipo);
end;
$$;
revoke all on function public.repetir_etapa(uuid) from public, anon;
grant execute on function public.repetir_etapa(uuid) to authenticated, service_role;

create or replace view public.v_lote_progresso with (security_invoker = true) as
with base as (
  select l.id as lote_id, l.account_id, l.tema, l.conceito_aprovado_em, l.visual_aprovado_em,
         count(p.id)::int as pecas_total,
         count(*) filter (where p.id is not null and public.texto_pronto(p.id))::int as pecas_com_texto,
         count(*) filter (where p.id is not null and p.exige_arte and coalesce((
           select cardinality(v.asset_paths) > 0 from public.peca_versoes v
            where v.peca_id = p.id order by v.n desc limit 1), false))::int as pecas_com_imagem,
         count(*) filter (where p.id is not null and p.exige_arte)::int as pecas_com_arte,
         count(*) filter (where p.id is not null and p.estado = 'recusada')::int as recusadas,
         (select count(*) from public.jobs j where j.lote_id = l.id and j.status = 'pendente')::int as jobs_pendentes,
         (select count(*) from public.jobs j where j.lote_id = l.id and j.status = 'rodando')::int as jobs_rodando,
         (select count(*) from public.jobs j where j.lote_id = l.id and j.status = 'erro')::int as jobs_erro,
         (select coalesce(sum(u.custo_centavos), 0) from public.uso_eventos u
           join public.pecas pp on pp.id = u.peca_id where pp.lote_id = l.id)::int as gasto_centavos,
         (select cardinality(v.asset_paths) > 0 from public.peca_versoes v
           where v.peca_id = l.peca_ancora_id order by v.n desc limit 1) as ancora_tem_imagem
    from public.lotes l left join public.pecas p on p.lote_id = l.id
   group by l.id, l.account_id, l.tema, l.conceito_aprovado_em, l.visual_aprovado_em
)
select lote_id, account_id, tema, pecas_total, pecas_com_texto, pecas_com_imagem,
       jobs_pendentes, jobs_rodando, jobs_erro, gasto_centavos,
  case
    when pecas_total > 0 and recusadas = pecas_total then 'recusado'
    when jobs_erro > 0 then 'erro'
    when pecas_com_texto < pecas_total then 'texto'
    when conceito_aprovado_em is null then 'conceito_para_aprovar'
    when not coalesce(ancora_tem_imagem, false) then 'imagem_conceito'
    when visual_aprovado_em is null then 'visual_para_aprovar'
    when pecas_com_imagem < pecas_com_arte then 'formatos'
    else 'revisao_final'
  end as etapa
from base;
grant select on public.v_lote_progresso to authenticated;
