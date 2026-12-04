-- Ninho Caiman. Migração 0010: fila de geração, portões de conceito/visual e limites de custo.
-- Rode no SQL Editor do Supabase de teste, como postgres, depois da 0009.
-- Não edita nem repete as anteriores. Funções antigas que mudam vêm como create or replace.
--
-- Teto por tema: limites.teto_gasto_por_pauta_centavos é aplicado ao LOTE (um tema = um lote).
-- Teto por dia: limites.teto_gasto_dia_centavos, contando o dia em America/Campo_Grande.
-- Nenhum dos dois é gravado aqui. O Helder roda à mão, na conta de teste:
--
--   update public.limites
--      set teto_gasto_por_pauta_centavos = 300,
--          teto_gasto_dia_centavos = 800
--    where account_id = (select id from public.accounts where nome = 'Conta de teste');
--
-- R$ 3,00 por tema e R$ 8,00 por dia, em centavos.

-- =========================================================
-- 1. jobs: vínculo com peça/versão/lote, tentativas e agendamento
-- =========================================================
alter table public.jobs
  add column if not exists peca_id uuid references public.pecas(id) on delete cascade,
  add column if not exists versao_id uuid references public.peca_versoes(id) on delete cascade,
  add column if not exists lote_id uuid references public.lotes(id) on delete cascade,
  add column if not exists tentativas int not null default 0,
  add column if not exists max_tentativas int not null default 3,
  add column if not exists executar_apos timestamptz not null default now(),
  add column if not exists iniciado_em timestamptz;

-- O check antigo só aceitava os 4 tipos simulados. Mantém os antigos e aceita os reais.
do $$
begin
  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.jobs'::regclass and conname = 'jobs_tipo_check'
  ) then
    alter table public.jobs drop constraint jobs_tipo_check;
  end if;
  alter table public.jobs add constraint jobs_tipo_check check (
    tipo in ('pesquisa_diaria','gerar_peca','gerar_versao','revisao_automatica','gerar_texto','gerar_imagem')
  );
end $$;

create index if not exists idx_jobs_fila on public.jobs (executar_apos) where status = 'pendente';
create index if not exists idx_jobs_peca_id on public.jobs (peca_id);
create index if not exists idx_jobs_versao_id on public.jobs (versao_id);
create index if not exists idx_jobs_lote_id on public.jobs (lote_id);

-- Jobs simulados antigos nunca podem ser processados pelo trabalhador.
update public.jobs
   set status = 'cancelado',
       erro = 'simulado, ignorado',
       terminado_em = now()
 where status = 'pendente'
   and entrada->>'simulado' = 'true';

-- =========================================================
-- 2. Estrutura dos portões (lote e peça)
-- =========================================================
alter table public.lotes
  add column if not exists peca_ancora_id uuid references public.pecas(id) on delete set null,
  add column if not exists conceito_aprovado_por uuid references public.profiles(id) on delete set null,
  add column if not exists conceito_aprovado_em timestamptz,
  add column if not exists visual_aprovado_por uuid references public.profiles(id) on delete set null,
  add column if not exists visual_aprovado_em timestamptz,
  add column if not exists visual_ref_path text,
  add column if not exists tentativas_visual int not null default 0;

alter table public.pecas
  add column if not exists exige_arte boolean not null default false;

create index if not exists idx_lotes_peca_ancora_id on public.lotes (peca_ancora_id);
create index if not exists idx_lotes_conceito_aprovado_por on public.lotes (conceito_aprovado_por);
create index if not exists idx_lotes_visual_aprovado_por on public.lotes (visual_aprovado_por);

-- =========================================================
-- 3. Limites de custo
-- =========================================================
alter table public.limites
  add column if not exists teto_gasto_dia_centavos int,
  add column if not exists custo_estimado_imagem_centavos int not null default 19;

-- =========================================================
-- 4. Ajudante interno: a peça tem texto pronto?
-- Texto pronto = existe versão com chamada não vazia E job gerar_texto 'ok'.
-- Invoker de propósito: dentro da view respeita a RLS de quem lê.
-- =========================================================
create or replace function public.texto_pronto(p_peca_id uuid) returns boolean
language sql stable as $$
  select exists (
    select 1 from public.peca_versoes v
    where v.peca_id = p_peca_id and btrim(v.chamada) <> ''
  ) and exists (
    select 1 from public.jobs j
    where j.peca_id = p_peca_id and j.tipo = 'gerar_texto' and j.status = 'ok'
  );
$$;
revoke all on function public.texto_pronto(uuid) from public, anon;
grant execute on function public.texto_pronto(uuid) to authenticated, service_role;

-- =========================================================
-- 5. Fila (service_role). repetir_job é a única para authenticated.
-- =========================================================
create or replace function public.pegar_job(p_tipos text[] default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_job public.jobs%rowtype;
begin
  update public.jobs j
     set status = 'rodando',
         iniciado_em = now(),
         tentativas = j.tentativas + 1
   where j.id = (
     select id from public.jobs
      where status = 'pendente'
        and executar_apos <= now()
        and coalesce(entrada->>'simulado', 'false') <> 'true'
        and (p_tipos is null or tipo = any(p_tipos))
      order by criado_em, id
      for update skip locked
      limit 1
   )
  returning * into v_job;

  if v_job.id is null then return null; end if;
  return to_jsonb(v_job);
end $$;

create or replace function public.concluir_job(p_id uuid, p_saida jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.jobs
     set status = 'ok', saida = p_saida, terminado_em = now()
   where id = p_id and status in ('pendente', 'rodando');
  if not found then raise exception 'Job não está em execução.'; end if;
end $$;

create or replace function public.falhar_job(p_id uuid, p_erro text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_job public.jobs%rowtype;
begin
  select * into v_job from public.jobs where id = p_id and status = 'rodando' for update;
  if v_job.id is null then raise exception 'Job não está em execução.'; end if;

  if v_job.tentativas < v_job.max_tentativas then
    update public.jobs
       set status = 'pendente',
           erro = left(coalesce(p_erro, ''), 500),
           executar_apos = now() + (30 * v_job.tentativas) * interval '1 second',
           iniciado_em = null
     where id = p_id;
  else
    update public.jobs
       set status = 'erro',
           erro = left(coalesce(p_erro, ''), 500),
           terminado_em = now()
     where id = p_id;
  end if;
end $$;

create or replace function public.recuperar_presos() returns int
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  with r as (
    update public.jobs
       set status = 'pendente', iniciado_em = null, executar_apos = now()
     where status = 'rodando'
       and iniciado_em is not null
       and iniciado_em < now() - interval '5 minutes'
    returning 1
  )
  select count(*)::int into v_n from r;
  return v_n;
end $$;

create or replace function public.repetir_job(p_peca_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_conta uuid;
  v_n int := 0;
begin
  select account_id into v_conta from public.pecas where id = p_peca_id;
  if v_conta is null then raise exception 'Peça não encontrada.'; end if;
  if not public.can_access_account(v_conta) then
    raise exception 'Você não tem acesso a esta conta.';
  end if;

  -- Um job por tipo: o erro mais recente de cada tipo.
  with alvo as (
    select distinct on (tipo) id
      from public.jobs
     where peca_id = p_peca_id and status = 'erro'
     order by tipo, criado_em desc, id desc
  )
  update public.jobs j
     set status = 'pendente',
         tentativas = 0,
         erro = null,
         executar_apos = now(),
         iniciado_em = null,
         terminado_em = null
    from alvo
   where j.id = alvo.id;

  get diagnostics v_n = row_count;

  insert into public.auditoria (account_id, user_id, acao, entidade, entidade_id, detalhe)
  values (v_conta, auth.uid(), 'repetiu_job', 'pecas', p_peca_id,
    jsonb_build_object('jobs', v_n));

  return jsonb_build_object('peca_id', p_peca_id, 'jobs', v_n);
end $$;

revoke all on function public.pegar_job(text[]) from public, anon, authenticated;
revoke all on function public.concluir_job(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.falhar_job(uuid, text) from public, anon, authenticated;
revoke all on function public.recuperar_presos() from public, anon, authenticated;
grant execute on function public.pegar_job(text[]) to service_role;
grant execute on function public.concluir_job(uuid, jsonb) to service_role;
grant execute on function public.falhar_job(uuid, text) to service_role;
grant execute on function public.recuperar_presos() to service_role;

revoke all on function public.repetir_job(uuid) from public, anon;
grant execute on function public.repetir_job(uuid) to authenticated, service_role;

-- =========================================================
-- 6. pode_gastar (service_role)
-- =========================================================
create or replace function public.pode_gastar(p_lote_id uuid, p_custo_centavos int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_conta uuid;
  v_teto_lote int;
  v_teto_dia int;
  v_gasto_lote int := 0;
  v_gasto_dia int := 0;
  v_custo int := greatest(coalesce(p_custo_centavos, 0), 0);
  v_inicio_dia timestamptz;
begin
  select account_id into v_conta from public.lotes where id = p_lote_id;
  if v_conta is null then
    return jsonb_build_object('ok', false, 'motivo', 'Lote não encontrado.',
      'gasto_lote', 0, 'gasto_dia', 0);
  end if;

  select teto_gasto_por_pauta_centavos, teto_gasto_dia_centavos
    into v_teto_lote, v_teto_dia
    from public.limites where account_id = v_conta;

  select coalesce(sum(u.custo_centavos), 0) into v_gasto_lote
    from public.uso_eventos u
    join public.pecas p on p.id = u.peca_id
   where p.lote_id = p_lote_id and u.account_id = v_conta;

  v_inicio_dia := date_trunc('day', now() at time zone 'America/Campo_Grande')
    at time zone 'America/Campo_Grande';
  select coalesce(sum(u.custo_centavos), 0) into v_gasto_dia
    from public.uso_eventos u
   where u.account_id = v_conta and u.criado_em >= v_inicio_dia;

  if v_teto_lote is null or v_teto_dia is null then
    return jsonb_build_object('ok', false,
      'motivo', 'Geração paga bloqueada. Defina o teto do tema e o teto do dia em Limites.',
      'gasto_lote', v_gasto_lote, 'gasto_dia', v_gasto_dia);
  end if;

  if v_gasto_lote + v_custo > v_teto_lote then
    return jsonb_build_object('ok', false,
      'motivo', 'O gasto estimado passaria do teto por tema. Ajuste em Limites ou recuse a peça.',
      'gasto_lote', v_gasto_lote, 'gasto_dia', v_gasto_dia);
  end if;

  if v_gasto_dia + v_custo > v_teto_dia then
    return jsonb_build_object('ok', false,
      'motivo', 'O gasto estimado passaria do teto do dia. Tente amanhã ou ajuste em Limites.',
      'gasto_lote', v_gasto_lote, 'gasto_dia', v_gasto_dia);
  end if;

  return jsonb_build_object('ok', true, 'motivo', '',
    'gasto_lote', v_gasto_lote, 'gasto_dia', v_gasto_dia);
end $$;
revoke all on function public.pode_gastar(uuid, int) from public, anon, authenticated;
grant execute on function public.pode_gastar(uuid, int) to service_role;

-- =========================================================
-- 7. Criar tema com IA (não altera criar_tema; os testes antigos dependem dela)
-- =========================================================
create or replace function public.criar_tema_ia(
  p_account_id uuid,
  p_tema text,
  p_pauta_id uuid default null,
  p_atalho text default 'todos_estaticos',
  p_formatos text[] default '{}',
  p_persona_id uuid default null,
  p_texto_origem text default 'ia'
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tema text;
  v_atalho text;
  v_origem text;
  v_formatos text[];
  v_lote_id uuid;
  v_peca_id uuid;
  v_versao_id uuid;
  v_formato_id text;
  v_pecas jsonb := '[]'::jsonb;
  v_ativos int;
  v_ancora uuid;
begin
  v_tema := btrim(coalesce(p_tema, ''));
  if v_tema = '' then raise exception 'Informe um tema.'; end if;

  v_atalho := coalesce(p_atalho, 'todos_estaticos');
  if v_atalho not in ('todos_estaticos', 'todos_com_video', 'uma_peca', 'personalizado') then
    raise exception 'Atalho inválido.';
  end if;

  v_origem := coalesce(p_texto_origem, 'ia');
  if v_origem not in ('ia', 'manual') then
    raise exception 'Origem do texto inválida.';
  end if;

  v_formatos := array(select distinct unnest(p_formatos));
  if coalesce(array_length(v_formatos, 1), 0) = 0 then
    raise exception 'Escolha ao menos um formato.';
  end if;

  if v_atalho = 'uma_peca' and array_length(v_formatos, 1) <> 1 then
    raise exception 'O atalho de uma peça exige exatamente um formato.';
  end if;

  if not public.can_access_account(p_account_id) then
    raise exception 'Você não tem acesso a esta conta.';
  end if;

  if p_pauta_id is not null and not exists (
    select 1 from public.pautas where id = p_pauta_id and account_id = p_account_id
  ) then
    raise exception 'A pauta não pertence a esta conta.';
  end if;

  if p_persona_id is not null and not exists (
    select 1 from public.personas where id = p_persona_id and account_id = p_account_id
  ) then
    raise exception 'A persona não pertence a esta conta.';
  end if;

  select count(*) into v_ativos
    from public.account_formatos af
    join public.formatos f on f.id = af.formato_id
   where af.account_id = p_account_id
     and af.ativo
     and af.formato_id = any(v_formatos);
  if v_ativos <> array_length(v_formatos, 1) then
    raise exception 'Um ou mais formatos não estão ativos nesta conta.';
  end if;

  insert into public.lotes (account_id, pauta_id, tema, atalho, criado_por)
  values (p_account_id, p_pauta_id, v_tema, v_atalho, auth.uid())
  returning id into v_lote_id;

  foreach v_formato_id in array v_formatos loop
    insert into public.pecas (
      account_id, lote_id, pauta_id, formato_id, persona_id,
      texto_origem, estado, exige_arte, pedido_por, criada_por
    ) values (
      p_account_id, v_lote_id, p_pauta_id, v_formato_id, p_persona_id,
      v_origem, 'em_revisao', true, auth.uid(), auth.uid()
    ) returning id into v_peca_id;

    -- Versão 1 vazia: o trabalhador preenche. Nada simulado.
    insert into public.peca_versoes (peca_id, n, status, autor)
    values (v_peca_id, 1, 'aguardando', 'IA (aguardando)')
    returning id into v_versao_id;

    if v_origem = 'ia' then
      insert into public.jobs (account_id, tipo, status, peca_id, versao_id, lote_id, entrada, criado_por)
      values (p_account_id, 'gerar_texto', 'pendente', v_peca_id, v_versao_id, v_lote_id,
        jsonb_build_object('formato_id', v_formato_id), auth.uid());
    end if;

    v_pecas := v_pecas || jsonb_build_object('id', v_peca_id, 'formato_id', v_formato_id);
  end loop;

  -- Âncora: a imagem única do Instagram se existir; senão a primeira peça estática.
  select p.id into v_ancora
    from public.pecas p
    join public.formatos f on f.id = p.formato_id
   where p.lote_id = v_lote_id
     and (p.formato_id = 'ig_imagem_unica' or f.estatico)
   order by (p.formato_id = 'ig_imagem_unica') desc, f.ordem
   limit 1;

  update public.lotes set peca_ancora_id = v_ancora where id = v_lote_id;

  return jsonb_build_object('lote_id', v_lote_id, 'peca_ancora_id', v_ancora, 'pecas', v_pecas);
end $$;
revoke all on function public.criar_tema_ia(uuid, text, uuid, text, text[], uuid, text) from public, anon;
grant execute on function public.criar_tema_ia(uuid, text, uuid, text, text[], uuid, text) to authenticated, service_role;

-- =========================================================
-- 8. Portões. Só estas RPCs criam job de imagem.
-- =========================================================
create or replace function public.aprovar_conceito(p_lote_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_conta uuid;
  v_ancora uuid;
  v_aprovado_em timestamptz;
  v_custo int;
  v_gasto jsonb;
  v_versao_id uuid;
begin
  select account_id, peca_ancora_id, conceito_aprovado_em
    into v_conta, v_ancora, v_aprovado_em
    from public.lotes where id = p_lote_id;
  if v_conta is null then raise exception 'Lote não encontrado.'; end if;
  if not public.can_access_account(v_conta) then raise exception 'Você não tem acesso a esta conta.'; end if;
  if not public.can_approve(v_conta) then raise exception 'Só quem tem permissão de aprovar pode aprovar nesta conta.'; end if;
  if v_aprovado_em is not null then raise exception 'O conceito já foi aprovado.'; end if;
  if v_ancora is null then raise exception 'O lote não tem peça âncora para o conceito.'; end if;
  if not public.texto_pronto(v_ancora) then
    raise exception 'O texto da peça âncora ainda não está pronto.';
  end if;

  select custo_estimado_imagem_centavos into v_custo from public.limites where account_id = v_conta;
  v_gasto := public.pode_gastar(p_lote_id, coalesce(v_custo, 0));
  if not coalesce((v_gasto->>'ok')::boolean, false) then
    raise exception '%', v_gasto->>'motivo';
  end if;

  select id into v_versao_id from public.peca_versoes
   where peca_id = v_ancora order by n desc limit 1;

  update public.lotes
     set conceito_aprovado_por = auth.uid(),
         conceito_aprovado_em = now(),
         tentativas_visual = 1
   where id = p_lote_id;

  insert into public.jobs (account_id, tipo, status, peca_id, versao_id, lote_id, entrada, criado_por)
  values (v_conta, 'gerar_imagem', 'pendente', v_ancora, v_versao_id, p_lote_id,
    jsonb_build_object('modo', 'conceito'), auth.uid());

  insert into public.auditoria (account_id, user_id, acao, entidade, entidade_id, detalhe)
  values (v_conta, auth.uid(), 'aprovou_conceito', 'lotes', p_lote_id,
    jsonb_build_object('peca_ancora_id', v_ancora));

  return jsonb_build_object('lote_id', p_lote_id, 'peca_ancora_id', v_ancora, 'etapa', 'imagem_conceito');
end $$;

create or replace function public.aprovar_visual(p_lote_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_conta uuid;
  v_ancora uuid;
  v_conceito_em timestamptz;
  v_visual_em timestamptz;
  v_ref text;
  v_custo int;
  v_qtd int;
  v_gasto jsonb;
  v_peca record;
  v_versao_id uuid;
begin
  select account_id, peca_ancora_id, conceito_aprovado_em, visual_aprovado_em
    into v_conta, v_ancora, v_conceito_em, v_visual_em
    from public.lotes where id = p_lote_id;
  if v_conta is null then raise exception 'Lote não encontrado.'; end if;
  if not public.can_access_account(v_conta) then raise exception 'Você não tem acesso a esta conta.'; end if;
  if not public.can_approve(v_conta) then raise exception 'Só quem tem permissão de aprovar pode aprovar nesta conta.'; end if;
  if v_conceito_em is null then raise exception 'Aprove o conceito antes do visual.'; end if;
  if v_visual_em is not null then raise exception 'O visual já foi aprovado.'; end if;
  if v_ancora is null then raise exception 'O lote não tem peça âncora.'; end if;

  select asset_paths[1] into v_ref from public.peca_versoes
   where peca_id = v_ancora order by n desc limit 1;
  if v_ref is null or btrim(v_ref) = '' then
    raise exception 'A imagem-conceito da âncora ainda não está pronta.';
  end if;
  if not exists (
    select 1 from public.jobs
    where lote_id = p_lote_id and peca_id = v_ancora
      and tipo = 'gerar_imagem' and status = 'ok'
  ) then
    raise exception 'A imagem-conceito da âncora ainda não está pronta.';
  end if;

  select count(*) into v_qtd
    from public.pecas p
   where p.lote_id = p_lote_id
     and p.id <> v_ancora
     and p.exige_arte
     and public.texto_pronto(p.id);

  select custo_estimado_imagem_centavos into v_custo from public.limites where account_id = v_conta;
  if v_qtd > 0 then
    v_gasto := public.pode_gastar(p_lote_id, coalesce(v_custo, 0) * v_qtd);
    if not coalesce((v_gasto->>'ok')::boolean, false) then
      raise exception '%', v_gasto->>'motivo';
    end if;
  end if;

  update public.lotes
     set visual_aprovado_por = auth.uid(),
         visual_aprovado_em = now(),
         visual_ref_path = v_ref
   where id = p_lote_id;

  for v_peca in
    select p.id from public.pecas p
     where p.lote_id = p_lote_id
       and p.id <> v_ancora
       and p.exige_arte
       and public.texto_pronto(p.id)
  loop
    select id into v_versao_id from public.peca_versoes
     where peca_id = v_peca.id order by n desc limit 1;
    insert into public.jobs (account_id, tipo, status, peca_id, versao_id, lote_id, entrada, criado_por)
    values (v_conta, 'gerar_imagem', 'pendente', v_peca.id, v_versao_id, p_lote_id,
      jsonb_build_object('modo', 'familia', 'referencia', v_ref), auth.uid());
  end loop;

  insert into public.auditoria (account_id, user_id, acao, entidade, entidade_id, detalhe)
  values (v_conta, auth.uid(), 'aprovou_visual', 'lotes', p_lote_id,
    jsonb_build_object('visual_ref_path', v_ref, 'jobs_imagem', v_qtd));

  return jsonb_build_object('lote_id', p_lote_id, 'visual_ref_path', v_ref,
    'jobs_imagem', v_qtd, 'etapa', 'formatos');
end $$;

create or replace function public.outro_conceito_visual(p_lote_id uuid, p_comentario text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_conta uuid;
  v_ancora uuid;
  v_conceito_em timestamptz;
  v_visual_em timestamptz;
  v_tentativas int;
  v_comentario text := btrim(coalesce(p_comentario, ''));
  v_custo int;
  v_gasto jsonb;
  v_versao_id uuid;
begin
  select account_id, peca_ancora_id, conceito_aprovado_em, visual_aprovado_em, tentativas_visual
    into v_conta, v_ancora, v_conceito_em, v_visual_em, v_tentativas
    from public.lotes where id = p_lote_id;
  if v_conta is null then raise exception 'Lote não encontrado.'; end if;
  if not public.can_access_account(v_conta) then raise exception 'Você não tem acesso a esta conta.'; end if;
  if not public.can_approve(v_conta) then raise exception 'Só quem tem permissão de aprovar pode aprovar nesta conta.'; end if;
  if v_visual_em is not null then raise exception 'O visual já foi aprovado. Não dá para pedir outro conceito.'; end if;
  if v_conceito_em is null then raise exception 'Aprove o conceito antes de pedir outro visual.'; end if;
  if v_ancora is null then raise exception 'O lote não tem peça âncora.'; end if;
  if v_tentativas >= 3 then
    raise exception 'Limite de 3 imagens-conceito atingido. Aprove o visual ou recuse o conceito.';
  end if;

  select custo_estimado_imagem_centavos into v_custo from public.limites where account_id = v_conta;
  v_gasto := public.pode_gastar(p_lote_id, coalesce(v_custo, 0));
  if not coalesce((v_gasto->>'ok')::boolean, false) then
    raise exception '%', v_gasto->>'motivo';
  end if;

  update public.lotes set tentativas_visual = tentativas_visual + 1 where id = p_lote_id;

  update public.uso_eventos set descartada = true
   where id = (
     select id from public.uso_eventos
      where account_id = v_conta and peca_id = v_ancora and etapa = 'imagem'
      order by criado_em desc limit 1
   );

  select id into v_versao_id from public.peca_versoes
   where peca_id = v_ancora order by n desc limit 1;

  insert into public.jobs (account_id, tipo, status, peca_id, versao_id, lote_id, entrada, criado_por)
  values (v_conta, 'gerar_imagem', 'pendente', v_ancora, v_versao_id, p_lote_id,
    jsonb_build_object('modo', 'conceito', 'comentario', v_comentario), auth.uid());

  insert into public.auditoria (account_id, user_id, acao, entidade, entidade_id, detalhe)
  values (v_conta, auth.uid(), 'pediu_outro_conceito', 'lotes', p_lote_id,
    jsonb_build_object('comentario', v_comentario, 'tentativa', v_tentativas + 1));

  return jsonb_build_object('lote_id', p_lote_id, 'tentativa', v_tentativas + 1, 'etapa', 'imagem_conceito');
end $$;

create or replace function public.recusar_conceito(p_lote_id uuid, p_motivo text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_conta uuid;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_peca record;
  v_n int := 0;
begin
  if v_motivo = '' then raise exception 'Informe o motivo da recusa.'; end if;
  select account_id into v_conta from public.lotes where id = p_lote_id;
  if v_conta is null then raise exception 'Lote não encontrado.'; end if;
  if not public.can_access_account(v_conta) then raise exception 'Você não tem acesso a esta conta.'; end if;

  for v_peca in
    select id from public.pecas
     where lote_id = p_lote_id
       and estado not in ('aprovada', 'publicada', 'recusada')
  loop
    update public.pecas set estado = 'recusada' where id = v_peca.id;
    update public.peca_versoes set status = 'recusada'
     where peca_id = v_peca.id and status = 'aguardando';
    v_n := v_n + 1;
  end loop;

  -- Nada mais roda para um lote recusado.
  update public.jobs set status = 'cancelado', terminado_em = now()
   where lote_id = p_lote_id and status in ('pendente', 'rodando');

  insert into public.auditoria (account_id, user_id, acao, entidade, entidade_id, detalhe)
  values (v_conta, auth.uid(), 'recusou_conceito', 'lotes', p_lote_id,
    jsonb_build_object('motivo', v_motivo, 'pecas', v_n));

  return jsonb_build_object('lote_id', p_lote_id, 'pecas_recusadas', v_n, 'etapa', 'recusado');
end $$;

revoke all on function public.aprovar_conceito(uuid) from public, anon;
revoke all on function public.aprovar_visual(uuid) from public, anon;
revoke all on function public.outro_conceito_visual(uuid, text) from public, anon;
revoke all on function public.recusar_conceito(uuid, text) from public, anon;
grant execute on function public.aprovar_conceito(uuid) to authenticated, service_role;
grant execute on function public.aprovar_visual(uuid) to authenticated, service_role;
grant execute on function public.outro_conceito_visual(uuid, text) to authenticated, service_role;
grant execute on function public.recusar_conceito(uuid, text) to authenticated, service_role;

-- Nenhum caminho para usuário comum inserir job: policies de escrita de jobs já
-- foram removidas na 0006. Reforça aqui.
drop policy if exists jobs_escrever on public.jobs;
drop policy if exists jobs_inserir on public.jobs;
drop policy if exists jobs_editar on public.jobs;
drop policy if exists jobs_apagar on public.jobs;

-- =========================================================
-- 9. Funções antigas que mudam (create or replace)
-- =========================================================
-- aprovar_peca: passa a exigir arte quando a peça tem exige_arte.
create or replace function public.aprovar_peca(p_peca_id uuid, p_versao_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_conta uuid;
  v_estado text;
  v_exige_arte boolean;
  v_versao peca_versoes%rowtype;
  v_ultima int;
begin
  select account_id, estado, exige_arte into v_conta, v_estado, v_exige_arte
    from pecas where id = p_peca_id;
  if not found then raise exception 'Peça não encontrada.'; end if;
  if not public.can_access_account(v_conta) then raise exception 'Você não tem acesso a esta conta.'; end if;
  if not public.can_approve(v_conta) then raise exception 'Só quem tem permissão de aprovar pode aprovar nesta conta.'; end if;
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
  if v_exige_arte and coalesce(cardinality(v_versao.asset_paths), 0) = 0 then
    raise exception 'Esta peça exige arte. Gere a imagem antes de aprovar.';
  end if;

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

-- pedir_ajuste_peca: respeita limites.max_versoes_por_peca e cria job gerar_texto.
create or replace function public.pedir_ajuste_peca(p_peca_id uuid, p_comentario text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_conta uuid;
  v_lote uuid;
  v_estado text;
  v_base peca_versoes%rowtype;
  v_nova peca_versoes%rowtype;
  v_n int;
  v_max int;
  v_comentario text := btrim(coalesce(p_comentario, ''));
begin
  if v_comentario = '' then raise exception 'Informe o comentário do ajuste.'; end if;
  select account_id, lote_id, estado into v_conta, v_lote, v_estado from pecas where id = p_peca_id;
  if not found then raise exception 'Peça não encontrada.'; end if;
  if not public.can_access_account(v_conta) then raise exception 'Você não tem acesso a esta conta.'; end if;
  if v_estado = 'publicada' then raise exception 'Peça publicada não pode receber ajuste.'; end if;

  select coalesce(max_versoes_por_peca, 3) into v_max
    from limites where account_id = v_conta;
  v_max := coalesce(v_max, 3);

  select * into v_base from peca_versoes where peca_id = p_peca_id order by n desc limit 1;
  if v_base.id is null then raise exception 'Esta peça não tem versão para ajustar.'; end if;
  select coalesce(max(n), 0) + 1 into v_n from peca_versoes where peca_id = p_peca_id;
  if v_n > v_max then
    raise exception 'Limite de % versões por peça atingido. Recuse a peça ou edite o texto à mão.', v_max;
  end if;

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

  insert into jobs (account_id, tipo, status, peca_id, versao_id, lote_id, entrada, criado_por)
  values (v_conta, 'gerar_texto', 'pendente', p_peca_id, v_nova.id, v_lote,
    jsonb_build_object('modo', 'ajuste', 'comentario', v_comentario,
      'versao_id', v_nova.id, 'peca_id', p_peca_id), auth.uid());

  insert into auditoria (account_id, user_id, acao, entidade, entidade_id, detalhe)
  values (v_conta, auth.uid(), 'pediu_ajuste', 'pecas', p_peca_id,
    jsonb_build_object('versao_id', v_nova.id, 'versao_n', v_nova.n, 'comentario', v_comentario));

  return jsonb_build_object('peca_id', p_peca_id, 'versao_id', v_nova.id, 'versao_n', v_nova.n, 'estado', 'em_revisao');
end;
$$;

-- =========================================================
-- 10. Funções do trabalhador (service_role). Tabelas de peças só por função.
-- =========================================================
create or replace function public.gravar_texto_versao(
  p_versao_id uuid,
  p_chamada text,
  p_legenda text,
  p_texto_alt text,
  p_slides jsonb,
  p_checagem jsonb,
  p_autor text default 'IA'
) returns void language plpgsql security definer set search_path = public as $$
begin
  update public.peca_versoes
     set chamada = coalesce(p_chamada, ''),
         legenda = coalesce(p_legenda, ''),
         texto_alternativo = coalesce(p_texto_alt, ''),
         slides = coalesce(p_slides, '[]'::jsonb),
         checagem = coalesce(p_checagem, '[]'::jsonb),
         autor = coalesce(p_autor, 'IA')
   where id = p_versao_id and status <> 'aprovada';
  if not found then raise exception 'Versão não encontrada ou já aprovada.'; end if;
end $$;

create or replace function public.gravar_arte_versao(p_versao_id uuid, p_path text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_conta uuid;
  v_path text := btrim(coalesce(p_path, ''));
begin
  select p.account_id into v_conta
    from public.peca_versoes v join public.pecas p on p.id = v.peca_id
   where v.id = p_versao_id;
  if v_conta is null then raise exception 'Versão não encontrada.'; end if;
  if v_path = '' then raise exception 'Informe o caminho da arte.'; end if;
  if lower(split_part(v_path, '/', 1)) <> v_conta::text then
    raise exception 'O caminho da arte precisa começar com o id da conta.';
  end if;

  update public.peca_versoes
     set asset_paths = asset_paths || v_path
   where id = p_versao_id and status <> 'aprovada';
  if not found then raise exception 'Versão aprovada não pode receber arte.'; end if;
end $$;

create or replace function public.registrar_uso(
  p_account_id uuid,
  p_peca_id uuid default null,
  p_versao_id uuid default null,
  p_etapa text default 'texto',
  p_provedor text default null,
  p_modelo text default null,
  p_tokens_entrada int default null,
  p_tokens_saida int default null,
  p_custo_centavos int default null,
  p_descartada boolean default false
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if p_etapa not in ('texto', 'imagem', 'revisao') then
    raise exception 'Etapa inválida. Use texto, imagem ou revisao.';
  end if;
  insert into public.uso_eventos (account_id, peca_id, versao_id, etapa, provedor, modelo,
    tokens_entrada, tokens_saida, custo_centavos, descartada)
  values (p_account_id, p_peca_id, p_versao_id, p_etapa, p_provedor, p_modelo,
    p_tokens_entrada, p_tokens_saida, p_custo_centavos, coalesce(p_descartada, false))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.contexto_geracao(p_job_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_job public.jobs%rowtype;
  v_peca public.pecas%rowtype;
  v_fmt public.formatos%rowtype;
  v_lote public.lotes%rowtype;
  v_versao public.peca_versoes%rowtype;
  v_anterior public.peca_versoes%rowtype;
  v_conta text;
  v_persona jsonb;
  v_rede jsonb;
  v_ident jsonb;
  v_conceito text;
begin
  select * into v_job from public.jobs where id = p_job_id;
  if v_job.id is null then raise exception 'Job não encontrado.'; end if;
  if v_job.peca_id is null then raise exception 'Job sem peça.'; end if;

  select * into v_peca from public.pecas where id = v_job.peca_id;
  if v_peca.id is null then raise exception 'Peça não encontrada.'; end if;

  select nome into v_conta from public.accounts where id = v_peca.account_id;
  select * into v_fmt from public.formatos where id = v_peca.formato_id;
  select * into v_lote from public.lotes where id = v_peca.lote_id;

  select jsonb_build_object('nome', pe.nome, 'descricao', pe.descricao) into v_persona
    from public.personas pe
   where pe.id = v_peca.persona_id and pe.account_id = v_peca.account_id;

  select jsonb_build_object('perfil', r.perfil, 'ajuste', r.ajuste) into v_rede
    from public.account_redes r
   where r.account_id = v_peca.account_id and r.rede = v_fmt.canal;

  select jsonb_build_object(
      'cor_primaria', i.cor_primaria, 'cor_secundaria', i.cor_secundaria,
      'fonte_titulo', i.fonte_titulo, 'fonte_texto', i.fonte_texto,
      'regras', i.regras, 'logo_path', i.logo_path) into v_ident
    from public.identidade_visual i
   where i.account_id = v_peca.account_id;

  select * into v_versao from public.peca_versoes where id = v_job.versao_id;
  if v_versao.id is not null then
    select * into v_anterior from public.peca_versoes
     where peca_id = v_versao.peca_id and n < v_versao.n
     order by n desc limit 1;
  end if;

  if v_lote.peca_ancora_id is not null then
    select v.chamada into v_conceito from public.peca_versoes v
     where v.peca_id = v_lote.peca_ancora_id order by v.n desc limit 1;
  end if;

  return jsonb_build_object(
    'job', jsonb_build_object('id', v_job.id, 'tipo', v_job.tipo, 'entrada', v_job.entrada),
    'conta', jsonb_build_object('nome', v_conta),
    'peca', jsonb_build_object('id', v_peca.id, 'formato_id', v_peca.formato_id,
      'texto_origem', v_peca.texto_origem, 'exige_arte', v_peca.exige_arte),
    'formato', jsonb_build_object('id', v_fmt.id, 'canal', v_fmt.canal, 'formato', v_fmt.formato,
      'proporcao', v_fmt.proporcao, 'limite_legenda', v_fmt.limite_legenda,
      'limite_chamada', v_fmt.limite_chamada),
    'tema', coalesce(v_lote.tema, ''),
    'persona', v_persona,
    'rede', v_rede,
    'identidade', v_ident,
    'comentario', v_job.entrada->>'comentario',
    'versao_anterior', case when v_anterior.id is null then null else
      jsonb_build_object('n', v_anterior.n, 'chamada', v_anterior.chamada,
        'legenda', v_anterior.legenda, 'texto_alternativo', v_anterior.texto_alternativo,
        'slides', v_anterior.slides) end,
    'visual_ref_path', coalesce(v_lote.visual_ref_path, ''),
    'conceito', coalesce(v_conceito, '')
  );
end $$;

revoke all on function public.gravar_texto_versao(uuid, text, text, text, jsonb, jsonb, text) from public, anon, authenticated;
revoke all on function public.gravar_arte_versao(uuid, text) from public, anon, authenticated;
revoke all on function public.registrar_uso(uuid, uuid, uuid, text, text, text, int, int, int, boolean) from public, anon, authenticated;
revoke all on function public.contexto_geracao(uuid) from public, anon, authenticated;
grant execute on function public.gravar_texto_versao(uuid, text, text, text, jsonb, jsonb, text) to service_role;
grant execute on function public.gravar_arte_versao(uuid, text) to service_role;
grant execute on function public.registrar_uso(uuid, uuid, uuid, text, text, text, int, int, int, boolean) to service_role;
grant execute on function public.contexto_geracao(uuid) to service_role;

-- =========================================================
-- 11. Progresso por lote (a tela lê isto; não há coluna de estado)
-- =========================================================
create or replace view public.v_lote_progresso with (security_invoker = true) as
with base as (
  select l.id as lote_id,
         l.account_id,
         l.tema,
         l.conceito_aprovado_em,
         l.visual_aprovado_em,
         count(p.id)::int as pecas_total,
         count(*) filter (where p.id is not null and public.texto_pronto(p.id))::int as pecas_com_texto,
         count(*) filter (where p.id is not null and p.exige_arte
           and exists (select 1 from public.peca_versoes v
                        where v.peca_id = p.id and cardinality(v.asset_paths) > 0))::int as pecas_com_imagem,
         count(*) filter (where p.id is not null and p.exige_arte)::int as pecas_com_arte,
         count(*) filter (where p.id is not null and p.estado = 'recusada')::int as recusadas,
         (select count(*) from public.jobs j where j.lote_id = l.id and j.status = 'pendente')::int as jobs_pendentes,
         (select count(*) from public.jobs j where j.lote_id = l.id and j.status = 'rodando')::int as jobs_rodando,
         (select count(*) from public.jobs j where j.lote_id = l.id and j.status = 'erro')::int as jobs_erro,
         (select coalesce(sum(u.custo_centavos), 0) from public.uso_eventos u
            join public.pecas pp on pp.id = u.peca_id
           where pp.lote_id = l.id)::int as gasto_centavos,
         (select cardinality(v.asset_paths) > 0 from public.peca_versoes v
           where v.peca_id = l.peca_ancora_id order by v.n desc limit 1) as ancora_tem_imagem
    from public.lotes l
    left join public.pecas p on p.lote_id = l.id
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
