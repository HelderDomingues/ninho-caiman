-- Ninho Caiman. Migração 0009: configurações por rede, identidade visual e galeria paginada.
-- Rode no SQL Editor do Supabase de teste, como postgres, depois da 0008.
-- Idempotente: rodar duas vezes não muda o resultado. Não edita as anteriores.
--
-- Modelo decidido em 03/12/2026: tom de voz e público são por REDE, não por formato.
-- Formatos ficam só ligar e desligar. O ajuste antigo de account_formatos.ajuste_canal
-- migra para account_redes.ajuste, agrupado pelo canal do formato.

-- =========================================================
-- 1. Personas ganham redes
-- =========================================================
alter table public.personas
  add column if not exists redes text[] not null
  default '{Instagram,Facebook,LinkedIn,YouTube,Site e blog}';

-- Check em bloco para não falhar se rodar duas vezes (add constraint não tem if not exists).
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.personas'::regclass
      and conname = 'personas_redes_check'
  ) then
    alter table public.personas add constraint personas_redes_check check (
      cardinality(redes) >= 1
      and redes <@ array['Instagram','Facebook','LinkedIn','YouTube','Site e blog']::text[]
    );
  end if;
end $$;

-- =========================================================
-- 2. Ajuste e perfil por rede
-- =========================================================
create table if not exists public.account_redes (
  account_id uuid not null references public.accounts(id) on delete cascade,
  rede text not null check (rede in ('Instagram','Facebook','LinkedIn','YouTube','Site e blog')),
  perfil text not null default '',
  ajuste text not null default '',
  primary key (account_id, rede)
);

-- =========================================================
-- 3. Ajustes por formato migram para o ajuste da rede
-- =========================================================
-- Só roda se a coluna ainda existir. Junta os textos do mesmo canal na ordem
-- dos formatos (string_agg com order by) para não perder nenhum.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'account_formatos'
      and column_name = 'ajuste_canal'
  ) then
    insert into public.account_redes (account_id, rede, ajuste)
    select af.account_id, f.canal,
      string_agg(btrim(af.ajuste_canal), E'\n' order by f.ordem)
    from public.account_formatos af
    join public.formatos f on f.id = af.formato_id
    where btrim(af.ajuste_canal) <> ''
    group by af.account_id, f.canal
    on conflict (account_id, rede) do nothing;

    alter table public.account_formatos drop column ajuste_canal;
  end if;
end $$;

-- =========================================================
-- 4. Identidade visual
-- =========================================================
create table if not exists public.identidade_visual (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  cor_primaria text not null default '',
  cor_secundaria text not null default '',
  fonte_titulo text not null default '',
  fonte_texto text not null default '',
  regras text not null default '',
  logo_path text not null default '',
  logo_clara_path text not null default '',
  imagem_path text not null default '',
  fonte_arquivo_path text not null default '',
  atualizado_em timestamptz not null default now()
);

-- =========================================================
-- 5. RLS das tabelas novas: quem acessa lê, só admin escreve
-- Mesmo formato da 0006 (inserir, editar e apagar separados).
-- =========================================================
alter table public.account_redes enable row level security;
alter table public.identidade_visual enable row level security;

drop policy if exists account_redes_ler on public.account_redes;
create policy account_redes_ler on public.account_redes for select
  using (can_access_account(account_id));
drop policy if exists account_redes_escrever on public.account_redes;
drop policy if exists account_redes_inserir on public.account_redes;
create policy account_redes_inserir on public.account_redes for insert
  with check (is_account_admin(account_id));
drop policy if exists account_redes_editar on public.account_redes;
create policy account_redes_editar on public.account_redes for update
  using (is_account_admin(account_id)) with check (is_account_admin(account_id));
drop policy if exists account_redes_apagar on public.account_redes;
create policy account_redes_apagar on public.account_redes for delete
  using (is_account_admin(account_id));

drop policy if exists identidade_visual_ler on public.identidade_visual;
create policy identidade_visual_ler on public.identidade_visual for select
  using (can_access_account(account_id));
drop policy if exists identidade_visual_escrever on public.identidade_visual;
drop policy if exists identidade_visual_inserir on public.identidade_visual;
create policy identidade_visual_inserir on public.identidade_visual for insert
  with check (is_account_admin(account_id));
drop policy if exists identidade_visual_editar on public.identidade_visual;
create policy identidade_visual_editar on public.identidade_visual for update
  using (is_account_admin(account_id)) with check (is_account_admin(account_id));
drop policy if exists identidade_visual_apagar on public.identidade_visual;
create policy identidade_visual_apagar on public.identidade_visual for delete
  using (is_account_admin(account_id));

-- =========================================================
-- 6. Storage: bucket privado 'marca', caminho {account_id}/arquivo
-- Leitura para quem acessa a conta; escrita só para admin. O bucket 'pecas'
-- é da 0007 e fica como está.
-- =========================================================
insert into storage.buckets (id, name, public)
values ('marca', 'marca', false)
on conflict (id) do update set public = false;

drop policy if exists marca_ler on storage.objects;
create policy marca_ler on storage.objects for select to authenticated
using (
  bucket_id = 'marca'
  and case
    when split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.can_access_account(split_part(name, '/', 1)::uuid)
    else false
  end
);

drop policy if exists marca_inserir on storage.objects;
create policy marca_inserir on storage.objects for insert to authenticated
with check (
  bucket_id = 'marca'
  and case
    when split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.is_account_admin(split_part(name, '/', 1)::uuid)
    else false
  end
);

drop policy if exists marca_editar on storage.objects;
create policy marca_editar on storage.objects for update to authenticated
using (
  bucket_id = 'marca'
  and case
    when split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.is_account_admin(split_part(name, '/', 1)::uuid)
    else false
  end
)
with check (
  bucket_id = 'marca'
  and case
    when split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.is_account_admin(split_part(name, '/', 1)::uuid)
    else false
  end
);

drop policy if exists marca_apagar on storage.objects;
create policy marca_apagar on storage.objects for delete to authenticated
using (
  bucket_id = 'marca'
  and case
    when split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.is_account_admin(split_part(name, '/', 1)::uuid)
    else false
  end
);

-- =========================================================
-- 7. Galeria: rede e nome do formato na view, e índice para paginar
-- =========================================================
-- Mesmas colunas e mesma ordem da 0001, com rede e formato_nome no fim.
create or replace view public.v_galeria_pecas with (security_invoker = true) as
select p.id, p.account_id, p.lote_id, l.tema, p.formato_id, p.estado,
  case p.estado when 'publicada' then 'Publicada' when 'aprovada' then 'Aguardando publicação'
    when 'recusada' then 'Recusada' else 'Em revisão' end as rotulo,
  (select v.asset_paths[1] from peca_versoes v where v.peca_id = p.id order by v.n desc limit 1) as capa,
  p.criada_em,
  f.canal as rede,
  f.formato as formato_nome
from pecas p
left join lotes l on l.id = p.lote_id
left join formatos f on f.id = p.formato_id;

grant select on public.v_galeria_pecas to authenticated;

create index if not exists idx_pecas_conta_criada on public.pecas (account_id, criada_em desc, id desc);
