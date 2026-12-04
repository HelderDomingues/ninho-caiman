# Goal — Passo 6: Galeria (item 6 da ordem de construção)

Data: 03/12/2026.

## Objetivo
Galeria real em Peças (alternador Lista | Galeria, resumo por estado, grade de cards,
detalhe com "Voltar à galeria"), mais o bucket privado `pecas` com política só de
leitura, com teste de 16 checagens.

## Escopo (inclui)
- `0007_galeria.sql`: bucket `pecas` privado (idempotente) + policy SELECT só para
  authenticated, validando o primeiro segmento do caminho antes do cast.
- `0007_galeria_test.sql`: 16 checagens, dois usuários / duas contas, rollback.
- `web/`: alternador em Peças, resumo, grade de cards com arte (URL assinada ou
  placeholder na proporção do formato), botão voltar, estados de carga/erro/vazio.
- Docs: `AGENTS.md` e `web/README.md`.

## Escopo (não inclui)
Pautas, matriz, calendário, Configurações, Admin, geração real de arte/texto com IA,
upload pela tela, publicação automática, integração com redes, filtros por rede/tema
(v1.1), "aprovar todas as prontas" (v1.1). Não altera 0001–0006 nem os testes delas.

## Comportamentos que não podem quebrar
Lista de Peças (abas, agrupamento por tema), detalhe da peça e suas RPCs, HashRouter,
build e roteamento do Netlify, o seletor "Ver como" do cabeçalho e o da matriz,
protótipo em `App.tsx`, sem service_role/secret no front.

## Critérios de aceite
1. `0007_galeria_test.sql` devolve 16 linhas, todas `ok` (no Supabase de teste, rodado
   pelo Helder).
2. Testes 0004, 0005 e 0006 continuam passando depois da 0007 (digo se rodei).
3. `npx tsc --noEmit` e `npm run build` em `web/` sem erro.
4. Galeria usa só dados reais da conta (sem ENTREGAS0/PAUTAS0/SLIDES8).
5. Nenhum custo gravado em uso_eventos neste passo.

## Rollback
- Banco: `drop policy if exists pecas_ler on storage.objects;` e
  `delete from storage.buckets where id = 'pecas';` (bucket novo, sem uso ainda).
  Não toca em 0001–0006.
- Front: `git checkout -- web/src AGENTS.md web/README.md` (os arquivos novos
  `0007_galeria*.sql` e `goal.md` podem ser apagados).
