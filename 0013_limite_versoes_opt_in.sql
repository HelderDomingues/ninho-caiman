-- Ninho Caiman. Migração 0013: limite de versões só bloqueia por opção.
-- 0012 já foi aplicada; false é o padrão e mantém qualquer escolha explícita existente.

alter table public.limites
  alter column limite_versoes_ativo set default false;

comment on column public.limites.limite_versoes_ativo is
  'false não bloqueia versões. true aplica max_versoes_por_peca.';
