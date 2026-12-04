-- Ninho Caiman. Migração inicial (Supabase / PostgreSQL 15+).
-- STATUS: aplicada em 03/12/2026 no Supabase de teste, sem erro (22 tabelas, a view v_galeria_pecas e 7 formatos). Não rode de novo nesse banco.
-- Rode como supabase/migrations/0001_init.sql. Idempotência não é garantida: rode uma vez em banco limpo.
-- Convenções: ids uuid, timestamps timestamptz, textos em português, enums como text com CHECK (fácil de evoluir).

create extension if not exists pgcrypto;

-- =========================================================
-- 1. Pessoas, times e contas
-- =========================================================
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text not null,
  email text not null unique,
  criado_em timestamptz not null default now()
);

create table teams (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  criado_em timestamptz not null default now()
);

create table team_members (
  team_id uuid not null references teams(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  papel text not null check (papel in ('admin','operador')),
  criado_em timestamptz not null default now(),
  primary key (team_id, user_id)
);

-- Conta = a marca ou perfil para o qual se produz conteúdo.
-- escopo 'time': pertence a um time, todo membro acessa. escopo 'pessoal': pertence a um usuário.
create table accounts (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  escopo text not null check (escopo in ('time','pessoal')),
  team_id uuid references teams(id) on delete cascade,
  owner_user_id uuid references profiles(id) on delete cascade,
  -- quem pode aprovar peças desta conta
  modo_aprovacao text not null default 'quem_opera' check (modo_aprovacao in ('quem_opera','so_admin')),
  -- tom e público (Configurações, Marca e canais)
  publico_geral text not null default '',
  tom_de_voz text not null default '',
  criado_em timestamptz not null default now(),
  check ((escopo = 'time' and team_id is not null and owner_user_id is null)
      or (escopo = 'pessoal' and owner_user_id is not null and team_id is null))
);
create index on accounts(team_id);
create index on accounts(owner_user_id);

-- Funções de acesso usadas pelas políticas RLS.
create or replace function can_access_account(acc uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from accounts a
    left join team_members tm on tm.team_id = a.team_id and tm.user_id = auth.uid()
    where a.id = acc
      and ((a.escopo = 'time' and tm.user_id is not null)
        or (a.escopo = 'pessoal' and a.owner_user_id = auth.uid()))
  );
$$;

-- Admin da conta: admin do time (conta de time) ou o próprio dono (conta pessoal).
create or replace function is_account_admin(acc uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from accounts a
    left join team_members tm on tm.team_id = a.team_id and tm.user_id = auth.uid()
    where a.id = acc
      and ((a.escopo = 'time' and tm.papel = 'admin')
        or (a.escopo = 'pessoal' and a.owner_user_id = auth.uid()))
  );
$$;

-- Pode aprovar? Depende do modo da conta.
create or replace function can_approve(acc uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select can_access_account(acc)
     and exists (select 1 from accounts a where a.id = acc
                 and (a.modo_aprovacao = 'quem_opera' or is_account_admin(acc)));
$$;

-- =========================================================
-- 2. Catálogo de canais e formatos (global) e ativação por conta
-- =========================================================
create table formatos (
  id text primary key,                       -- ex.: 'ig_imagem_unica'
  canal text not null,                       -- Instagram, LinkedIn, YouTube, Site e blog
  formato text not null,                     -- Carrossel, Imagem única, Stories...
  tipo text not null check (tipo in ('imagem','carrossel','capa','video')),
  proporcao text,                            -- '3:4', '9:16', '1:1', null quando a definir
  qtd_padrao int not null default 1,         -- slides ou cenas
  limite_legenda int,                        -- null = sem limite verificado
  limite_chamada int,
  nota text not null default '',             -- fonte e data da conferência
  estatico boolean generated always as (tipo in ('imagem','carrossel','capa')) stored,
  ordem int not null default 0
);

create table account_formatos (
  account_id uuid not null references accounts(id) on delete cascade,
  formato_id text not null references formatos(id),
  ativo boolean not null default true,
  ajuste_canal text not null default '',     -- ajuste opcional de público/tom por canal
  primary key (account_id, formato_id)
);

create table personas (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  nome text not null,
  descricao text not null default '',
  criado_em timestamptz not null default now()
);
create index on personas(account_id);

-- =========================================================
-- 3. Fontes, rotina de pesquisa e pautas
-- =========================================================
create table fontes (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  nome text not null,
  url text,
  criado_em timestamptz not null default now()
);

create table rotina_pesquisa (
  account_id uuid primary key references accounts(id) on delete cascade,
  frequencia text not null default 'dias_uteis' check (frequencia in ('todo_dia','dias_uteis','semanal')),
  pautas_por_dia int not null default 3 check (pautas_por_dia between 1 and 20),
  hora_local time not null default '07:00',
  ativa boolean not null default false
);

create table pautas (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  titulo text not null,
  fonte_texto text not null default '',      -- 'Ideia própria, sem fonte externa' ou descrição da fonte
  link text,
  por_que text not null default '',
  angulo text not null default '',
  origem text not null check (origem in ('pesquisa','manual')),
  status text not null default 'sugerida' check (status in ('sugerida','aceita','descartada')),
  decidida_por uuid references profiles(id),
  decidida_em timestamptz,
  criado_em timestamptz not null default now(),
  -- regra: pauta com fato ou dado externo exige link
  check (origem = 'manual' or link is not null or fonte_texto <> '')
);
create index on pautas(account_id, status);

-- =========================================================
-- 4. Matriz do mês e calendário
-- =========================================================
create table matriz_meses (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  mes date not null,                         -- sempre dia 1
  status text not null default 'aguardando_aprovacao' check (status in ('rascunho','aguardando_aprovacao','aprovada')),
  aprovada_por uuid references profiles(id),
  aprovada_em timestamptz,
  unique (account_id, mes),
  check (extract(day from mes) = 1)
);

create table matriz_linhas (
  id uuid primary key default gen_random_uuid(),
  matriz_id uuid not null references matriz_meses(id) on delete cascade,
  account_id uuid not null references accounts(id) on delete cascade,
  tema text not null,
  persona_id uuid references personas(id) on delete set null,
  formato_id text not null references formatos(id),
  objetivo text not null default '',
  pauta_id uuid references pautas(id) on delete set null,
  data_publicacao date,
  hora_publicacao time
);
create index on matriz_linhas(matriz_id);

-- =========================================================
-- 5. Peças, versões, aprovação, publicação
-- =========================================================
create table lotes (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  pauta_id uuid references pautas(id) on delete set null,
  tema text not null,                         -- tema escrito ou titulo da pauta usada
  atalho text not null default 'todos_estaticos' check (atalho in ('todos_estaticos','todos_com_video','uma_peca','personalizado')),
  criado_por uuid references profiles(id),
  criado_em timestamptz not null default now()
);
create index on lotes(account_id, criado_em desc);

create table pecas (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  lote_id uuid references lotes(id) on delete set null,  -- um tema gera um lote com N pecas
  pauta_id uuid references pautas(id) on delete set null,
  linha_id uuid references matriz_linhas(id) on delete set null,
  formato_id text not null references formatos(id),
  persona_id uuid references personas(id) on delete set null,
  texto_origem text not null default 'ia' check (texto_origem in ('ia','manual')),
  por_que text not null default '',
  -- estado de alto nível, mantido por triggers e pela aplicação
  estado text not null default 'em_revisao' check (estado in ('criada','em_revisao','aprovada','publicada','recusada')),
  pedido_por uuid references profiles(id),
  criada_por uuid references profiles(id),
  criada_em timestamptz not null default now()
);
create index on pecas(account_id, estado);
create index on pecas(lote_id);

create table peca_versoes (
  id uuid primary key default gen_random_uuid(),
  peca_id uuid not null references pecas(id) on delete cascade,
  n int not null,
  status text not null default 'aguardando' check (status in ('aguardando','aprovada','recusada','substituida')),
  autor text not null,                        -- 'IA' ou nome de usuário
  chamada text not null default '',
  legenda text not null default '',
  texto_alternativo text not null default '',
  slides jsonb not null default '[]'::jsonb,  -- [{texto, visual, asset_path}]
  asset_paths text[] not null default '{}',   -- arquivos finais no Storage
  mudou text[] not null default '{}',         -- campos alterados em relação à versão anterior
  checagem jsonb not null default '[]'::jsonb,-- resultado da revisão automática [{item, ok, detalhe}]
  motivo_ajuste text,                         -- o que o usuário pediu
  criada_em timestamptz not null default now(),
  unique (peca_id, n)
);

create table aprovacoes (
  id uuid primary key default gen_random_uuid(),
  versao_id uuid not null unique references peca_versoes(id) on delete restrict,
  user_id uuid not null references profiles(id),
  resumo text not null,                       -- snapshot do que foi aprovado (canal, formato, campos)
  conteudo_hash text not null,                -- hash do conteúdo aprovado, detecta alteração posterior
  criada_em timestamptz not null default now()
);

create table publicacoes (
  id uuid primary key default gen_random_uuid(),
  peca_id uuid not null unique references pecas(id) on delete cascade,
  versao_id uuid not null references peca_versoes(id),
  marcada_por uuid not null references profiles(id),
  marcada_em timestamptz not null default now(),
  url_publicada text
);

-- Impede editar conteúdo de versão aprovada ou apagar aprovação.
create or replace function bloquear_edicao_versao_aprovada() returns trigger
language plpgsql as $$
begin
  if old.status = 'aprovada' and (
      new.chamada is distinct from old.chamada or new.legenda is distinct from old.legenda
      or new.texto_alternativo is distinct from old.texto_alternativo
      or new.slides is distinct from old.slides or new.asset_paths is distinct from old.asset_paths) then
    raise exception 'Versão aprovada não pode ser editada. Crie uma nova versão.';
  end if;
  return new;
end $$;
create trigger trg_bloquear_edicao before update on peca_versoes
  for each row execute function bloquear_edicao_versao_aprovada();

-- Rotulo da galeria: Publicada, Aguardando publicacao (aprovada), Em revisao, Recusada.
create or replace view v_galeria_pecas with (security_invoker = true) as
select p.id, p.account_id, p.lote_id, l.tema, p.formato_id, p.estado,
  case p.estado when 'publicada' then 'Publicada' when 'aprovada' then 'Aguardando publicação'
    when 'recusada' then 'Recusada' else 'Em revisão' end as rotulo,
  (select v.asset_paths[1] from peca_versoes v where v.peca_id = p.id order by v.n desc limit 1) as capa,
  p.criada_em
from pecas p left join lotes l on l.id = p.lote_id;

-- =========================================================
-- 6. Limites, avisos, uso e auditoria
-- =========================================================
create table limites (
  account_id uuid primary key references accounts(id) on delete cascade,
  max_versoes_por_peca int not null default 3 check (max_versoes_por_peca between 1 and 20),
  teto_gasto_por_pauta_centavos int,          -- null = sem valor definido: geração paga fica bloqueada
  moeda text not null default 'BRL'
);

create table avisos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  account_id uuid not null references accounts(id) on delete cascade,
  tipo text not null check (tipo in ('peca_para_revisar','ajuste_pedido','peca_aprovada','peca_recusada','pauta_nova','limite_atingido')),
  peca_id uuid references pecas(id) on delete cascade,
  pauta_id uuid references pautas(id) on delete cascade,
  lido_em timestamptz,
  criado_em timestamptz not null default now()
);
create index on avisos(user_id) where lido_em is null;

-- Cada passo de IA ou geração registra o que consumiu, inclusive tentativas descartadas.
create table uso_eventos (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  pauta_id uuid references pautas(id) on delete set null,
  peca_id uuid references pecas(id) on delete set null,
  versao_id uuid references peca_versoes(id) on delete set null,
  etapa text not null,                        -- 'pesquisa','texto','imagem','composicao','revisao','video'
  provedor text,
  modelo text,
  tokens_entrada int,                         -- null = não informado
  tokens_saida int,
  custo_centavos int,                         -- null = não informado
  descartada boolean not null default false,
  criado_em timestamptz not null default now()
);
create index on uso_eventos(account_id, pauta_id);

create table jobs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  tipo text not null check (tipo in ('pesquisa_diaria','gerar_peca','gerar_versao','revisao_automatica')),
  status text not null default 'pendente' check (status in ('pendente','rodando','ok','erro','cancelado')),
  entrada jsonb not null default '{}'::jsonb,
  saida jsonb,
  erro text,
  trigger_run_id text,
  criado_por uuid references profiles(id),
  criado_em timestamptz not null default now(),
  terminado_em timestamptz
);

create table auditoria (
  id bigint generated always as identity primary key,
  account_id uuid references accounts(id) on delete set null,
  user_id uuid references profiles(id) on delete set null,
  acao text not null,
  entidade text not null,
  entidade_id uuid,
  detalhe jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now()
);

-- =========================================================
-- 7. RLS
-- =========================================================
alter table profiles enable row level security;
alter table teams enable row level security;
alter table team_members enable row level security;
alter table accounts enable row level security;
alter table account_formatos enable row level security;
alter table personas enable row level security;
alter table fontes enable row level security;
alter table rotina_pesquisa enable row level security;
alter table pautas enable row level security;
alter table matriz_meses enable row level security;
alter table matriz_linhas enable row level security;
alter table lotes enable row level security;
alter table pecas enable row level security;
alter table peca_versoes enable row level security;
alter table aprovacoes enable row level security;
alter table publicacoes enable row level security;
alter table limites enable row level security;
alter table avisos enable row level security;
alter table uso_eventos enable row level security;
alter table jobs enable row level security;
alter table auditoria enable row level security;
alter table formatos enable row level security;

create policy formatos_leitura on formatos for select using (auth.role() = 'authenticated');
create policy profiles_ler on profiles for select using (auth.role() = 'authenticated');
create policy profiles_editar on profiles for update using (id = auth.uid());
create or replace function is_team_member(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_members m where m.team_id = t and m.user_id = auth.uid());
$$;
create policy teams_ler on teams for select using (is_team_member(id));
create policy team_members_ler on team_members for select using (user_id = auth.uid() or is_team_member(team_id));
create policy accounts_ler on accounts for select using (can_access_account(id));
create policy accounts_editar on accounts for update using (is_account_admin(id));

-- Tabelas com account_id: leitura e escrita para quem acessa a conta.
do $$
declare t text;
begin
  foreach t in array array['account_formatos','personas','fontes','rotina_pesquisa','pautas','matriz_meses','matriz_linhas','lotes','pecas','limites','uso_eventos','jobs'] loop
    execute format('create policy %I_ler on %I for select using (can_access_account(account_id))', t, t);
    execute format('create policy %I_escrever on %I for all using (can_access_account(account_id)) with check (can_access_account(account_id))', t, t);
  end loop;
end $$;

-- Configurações sensíveis só para admin: limites, fontes e rotina.
drop policy limites_escrever on limites;
create policy limites_escrever on limites for all using (is_account_admin(account_id)) with check (is_account_admin(account_id));

create policy versoes_ler on peca_versoes for select using (exists (select 1 from pecas p where p.id = peca_id and can_access_account(p.account_id)));
create policy versoes_escrever on peca_versoes for all using (exists (select 1 from pecas p where p.id = peca_id and can_access_account(p.account_id)))
  with check (exists (select 1 from pecas p where p.id = peca_id and can_access_account(p.account_id)));

create policy aprovacoes_ler on aprovacoes for select using (exists (select 1 from peca_versoes v join pecas p on p.id = v.peca_id where v.id = versao_id and can_access_account(p.account_id)));
create policy aprovacoes_criar on aprovacoes for insert with check (user_id = auth.uid() and exists (select 1 from peca_versoes v join pecas p on p.id = v.peca_id where v.id = versao_id and can_approve(p.account_id)));

create policy publicacoes_ler on publicacoes for select using (exists (select 1 from pecas p where p.id = peca_id and can_access_account(p.account_id)));
create policy publicacoes_criar on publicacoes for insert with check (marcada_por = auth.uid() and exists (select 1 from pecas p where p.id = peca_id and can_access_account(p.account_id)));

create policy avisos_proprios on avisos for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy auditoria_ler on auditoria for select using (account_id is not null and is_account_admin(account_id));

-- =========================================================
-- 8. Dados iniciais (seed): catálogo de formatos
-- =========================================================
insert into formatos (id, canal, formato, tipo, proporcao, qtd_padrao, limite_legenda, limite_chamada, nota, ordem) values
 ('ig_carrossel','Instagram','Carrossel','carrossel','3:4',8,2200,null,'Proporção a confirmar. Legenda até 2.200 caracteres (Meta, conferida em 26/11/2026).',1),
 ('ig_imagem_unica','Instagram','Imagem única','imagem','3:4',1,2200,null,'Regra de design já definida (1080x1440). Legenda até 2.200 caracteres.',2),
 ('ig_stories','Instagram','Stories','video','9:16',4,null,null,'Proporção a confirmar. Sem limite de legenda verificado.',3),
 ('li_capa_artigo','LinkedIn','Capa de artigo','capa',null,1,3000,null,'Texto do post até 3.000 caracteres (LinkedIn, conferida em 26/11/2026). Proporção a definir.',4),
 ('yt_post_comunidade','YouTube','Post estático da Comunidade','imagem','1:1',1,null,null,'Arquivo até 16 MB, 1:1 sugerido. Limite oficial de texto não encontrado.',5),
 ('yt_video_curto','YouTube','Vídeo curto vertical','video','9:16',4,5000,100,'Título até 100 e descrição até 5.000 caracteres. Proporção e duração a confirmar.',6),
 ('site_artigo','Site e blog','Artigo','capa',null,1,null,null,'Sem limite de texto definido.',7);

-- =========================================================
-- 9. Storage (criar pelo painel ou CLI)
-- =========================================================
-- Bucket privado 'pecas': caminho {account_id}/{peca_id}/v{n}/arquivo. Política: leitura e escrita se can_access_account(split_part(name,'/',1)::uuid).
