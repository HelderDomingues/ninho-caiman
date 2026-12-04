-- Ninho Caiman. Migração 0007: Galeria (passo 6).
-- Rode no SQL Editor do Supabase de teste, como postgres, depois da 0006.
-- Idempotente: rodar duas vezes não muda o resultado. Não edita nem repete a 0001 a 0006.
--
-- 1) Bucket privado 'pecas'. Caminho dos objetos: {account_id}/{peca_id}/v{n}/arquivo
--    (02-modelo-de-dados.md). Sem limite de tamanho e sem tipos aceitos: nenhum valor
--    foi decidido ainda, então fica em branco de propósito.
-- 2) Só LEITURA (select) para authenticated. A 0001 dizia "leitura e escrita"; aqui fica
--    só leitura de propósito: quem grava arte no futuro é a geração (service_role, passo 8)
--    e nada de escrita direta pelo front. Não existe policy de insert, update ou delete.
-- 3) O primeiro segmento do caminho é um uuid. Validar o formato antes do cast para que um
--    nome estranho nunca derrube a consulta.

insert into storage.buckets (id, name, public)
values ('pecas', 'pecas', false)
on conflict (id) do update set public = false;

drop policy if exists pecas_ler on storage.objects;
create policy pecas_ler on storage.objects
  for select to authenticated
  using (
    bucket_id = 'pecas'
    and case
      when split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then public.can_access_account(split_part(name, '/', 1)::uuid)
      else false
    end
  );
