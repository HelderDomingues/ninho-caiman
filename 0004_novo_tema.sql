-- Ninho Caiman. Migração 0004: criar tema, lote e peças com geração simulada.
-- Rode uma vez no SQL Editor do Supabase de teste, como postgres, depois da 0003.
-- Não edita nem repete a 0001, a 0002 ou a 0003.

create or replace function public.criar_tema(
  p_account_id uuid,
  p_tema text,
  p_pauta_id uuid default null,
  p_atalho text default 'todos_estaticos',
  p_formatos text[] default '{}',
  p_persona_id uuid default null,
  p_texto_origem text default 'ia'
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tema text;
  v_atalho text;
  v_origem text;
  v_formatos text[];
  v_lote_id uuid;
  v_peca_id uuid;
  v_formato_id text;
  v_canal text;
  v_formato text;
  v_pecas jsonb := '[]'::jsonb;
  v_ativos int;
  v_autor text;
begin
  v_tema := btrim(coalesce(p_tema, ''));
  if v_tema = '' then
    raise exception 'Informe um tema.';
  end if;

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
    select 1 from public.pautas
    where id = p_pauta_id and account_id = p_account_id
  ) then
    raise exception 'A pauta não pertence a esta conta.';
  end if;

  if p_persona_id is not null and not exists (
    select 1 from public.personas
    where id = p_persona_id and account_id = p_account_id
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

  v_autor := case when v_origem = 'manual' then 'Você (simulado)' else 'IA (simulado)' end;

  foreach v_formato_id in array v_formatos loop
    select canal, formato into v_canal, v_formato
    from public.formatos
    where id = v_formato_id;

    insert into public.pecas (
      account_id, lote_id, pauta_id, formato_id, persona_id,
      texto_origem, estado, pedido_por, criada_por
    ) values (
      p_account_id, v_lote_id, p_pauta_id, v_formato_id, p_persona_id,
      v_origem, 'em_revisao', auth.uid(), auth.uid()
    ) returning id into v_peca_id;

    insert into public.peca_versoes (
      peca_id, n, status, autor, chamada, legenda, texto_alternativo,
      slides, mudou, checagem
    ) values (
      v_peca_id, 1, 'aguardando', v_autor,
      v_tema,
      'Texto simulado nesta etapa para ' || v_canal || ', ' || v_formato || '. Revise antes de publicar.',
      'Texto simulado nesta etapa.',
      jsonb_build_array(jsonb_build_object(
        'texto', v_tema,
        'visual', 'Simulado nesta etapa. Nenhuma imagem foi gerada.'
      )),
      '{}',
      '[]'::jsonb
    );

    insert into public.jobs (account_id, tipo, status, entrada, criado_por)
    values (
      p_account_id, 'gerar_peca', 'pendente',
      jsonb_build_object(
        'peca_id', v_peca_id,
        'lote_id', v_lote_id,
        'formato_id', v_formato_id,
        'simulado', true
      ),
      auth.uid()
    );

    v_pecas := v_pecas || jsonb_build_object('id', v_peca_id, 'formato_id', v_formato_id);
  end loop;

  return jsonb_build_object('lote_id', v_lote_id, 'pecas', v_pecas);
end;
$$;

-- A função roda como definer, mas valida o acesso antes de gravar.
revoke all on function public.criar_tema(uuid, text, uuid, text, text[], uuid, text) from public;
revoke all on function public.criar_tema(uuid, text, uuid, text, text[], uuid, text) from anon;
grant execute on function public.criar_tema(uuid, text, uuid, text, text[], uuid, text) to authenticated, service_role;

-- RLS de leitura de lotes e pecas já vem da 0001 (can_access_account).
-- Nenhuma policy nova é necessária para esta etapa.
