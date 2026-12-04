-- Ninho Caiman. Migração 0011: falha terminal e proteção do conteúdo de jobs.
-- Aplicar depois da 0010. Nenhum job é criado ou processado por esta migração.

create or replace function public.falhar_job_final(p_id uuid, p_erro text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.jobs
     set max_tentativas = tentativas
   where id = p_id and status = 'rodando';
  if not found then raise exception 'Job não está em execução.'; end if;

  -- Reutiliza a validação e a finalização da fila, sem voltar o job à pendência.
  perform public.falhar_job(p_id, p_erro);
end;
$$;

revoke all on function public.falhar_job_final(uuid, text) from public, anon, authenticated;
grant execute on function public.falhar_job_final(uuid, text) to service_role;

-- A saída contém texto/conceito gerado e não deve ser consultável pelo front.
-- Preserve grants de escrita: a RLS da 0006 já bloqueia DML direto e mantém os
-- testes antigos com UPDATE/DELETE retornando zero linhas.
revoke select on table public.jobs from public, anon, authenticated;
revoke select (
  id, account_id, tipo, status, entrada, erro, trigger_run_id, criado_por,
  criado_em, terminado_em, peca_id, versao_id, lote_id, tentativas,
  max_tentativas, executar_apos, iniciado_em, saida
) on table public.jobs from public, anon, authenticated;
grant select (
  id, account_id, tipo, status, entrada, erro, trigger_run_id, criado_por,
  criado_em, terminado_em, peca_id, versao_id, lote_id, tentativas,
  max_tentativas, executar_apos, iniciado_em
)
  on table public.jobs to authenticated;
