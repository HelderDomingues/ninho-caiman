# Goal — Passo 8.1: fila de geração, portões de conceito e limites de custo

Data: 04/12/2026.

## Objetivo
Preparar o banco para geração real de texto e imagem com fila de jobs, dois portões de
aprovação antes de gastar (conceito e visual) e limites de custo por tema e por dia.
O trabalhador será uma Edge Function chamada `gerar`, que só fala com o banco por função.

## Escopo (inclui)
- `0010_geracao_fila.sql`:
  - `jobs` com `peca_id`, `versao_id`, `lote_id`, `tentativas`, `max_tentativas`,
    `executar_apos`, `iniciado_em` e os tipos `gerar_texto` e `gerar_imagem`; jobs
    simulados pendentes viram `cancelado`.
  - Fila: `pegar_job`, `concluir_job`, `falhar_job` (backoff), `recuperar_presos` e
    `repetir_job` (a única de `authenticated`).
  - Custo: `limites.teto_gasto_dia_centavos` e `custo_estimado_imagem_centavos`,
    `pode_gastar` (teto por tema aplicado ao lote, dia em `America/Campo_Grande`).
  - Portões: `aprovar_conceito`, `aprovar_visual`, `outro_conceito_visual` e
    `recusar_conceito`. Só eles criam job de imagem.
  - `criar_tema_ia` (não altera `criar_tema`), `pecas.exige_arte`, campos de aprovação
    em `lotes` e `peca_ancora_id`.
  - Trabalhador: `gravar_texto_versao`, `gravar_arte_versao`, `registrar_uso` e
    `contexto_geracao` (só `service_role`).
  - `pedir_ajuste_peca` respeita `max_versoes_por_peca` e cria job `gerar_texto`;
    `aprovar_peca` exige arte quando `exige_arte`.
  - View `v_lote_progresso` com a etapa calculada.
- `0010_geracao_fila_test.sql`: 44 checagens, rollback.
- Docs: `AGENTS.md`, `web/README.md` e este `goal.md`.

## Escopo (não inclui)
A Edge Function `gerar`, chamadas a provedores de IA, tela nova no front, Pautas/matriz
como produto, publicação automática. Não altera 0001 a 0009 nem os testes antigos.

## Comportamentos que não podem quebrar
Login, lista, galeria e detalhe de Peças, RPCs de aprovação/ajuste/recusa/publicação,
`criar_tema` (testes 0004 e 0005), RLS por conta, bloqueio de geração paga sem teto,
e nenhum custo novo em `uso_eventos`.

## Critérios de aceite
1. `0010_geracao_fila_test.sql` devolve 45 linhas, todas `ok`, em Postgres local (PGlite)
   e depois no Supabase de teste, rodado pelo Helder.
2. Testes 0004 (16), 0005 (21), 0006 (34), 0007 (16) e 0009 (23) continuam passando
   depois da 0010.
3. Rodar a 0010 duas vezes seguidas não muda o resultado.
4. Nenhum usuário comum insere job de imagem; só as três RPCs de portão criam.
5. `anon` e `authenticated` não executam as funções do trabalhador.
6. Nenhuma chave secreta no repositório e nenhum valor de teto gravado na migração.

## Rollback
- Banco: `drop view v_lote_progresso;` `drop function` das funções novas; recriar
  `aprovar_peca` e `pedir_ajuste_peca` como na 0006/0005; `alter table jobs drop column`
  das colunas novas; `alter table lotes drop column` das colunas novas;
  `alter table pecas drop column exige_arte;` `alter table limites drop column` das duas
  novas; restaurar o check antigo de `jobs.tipo`. Jobs cancelados pela migração ficam
  cancelados (não há como saber quais eram simulados sem a coluna `entrada`).
- Arquivos novos (`0010_*.sql`) podem ser apagados.

---

# Goal atual: Passo P2, Edge Function `gerar`

Data: 04/12/2026.

## Objetivo
Processar jobs de texto e imagem por uma Edge Function autenticada, usando a fila
0010, contexto e RPCs de service role, sem expor conteúdo de job ou secrets.

## Escopo
- `supabase/functions/gerar/`: CORS limitado ao Netlify e localhost, validação do
  JWT, recuperação e processamento de até 3 jobs em orçamento de 100 s, sem
  iniciar job novo a partir de 40 s, Gemini por REST, validação/limpeza, custos
  e logs sem conteúdo sensível.
- `0011_geracao_falha_terminal.sql` e teste: falha terminal por RPC service-role
  e negar leitura de `jobs.saida` a `authenticated`, preservando a view de progresso.
- `supabase/config.toml`, README da função e atualizações em `AGENTS.md`.

## Fora do escopo
Chamadas Gemini reais, pagamento, deploy, mudanças no frontend, nas migrações
0001 a 0010 e publicação em redes sociais. Nenhum commit.

## Comportamentos que não podem quebrar
RLS por conta, fila `pegar_job`/`concluir_job`/`falhar_job`, gates de imagem,
limites de gasto, `v_lote_progresso`, leitura de metadados seguros de jobs e
`jobs.saida` inacessível pelo Data API a usuários autenticados.

## Critérios de aceite
1. `0011_geracao_falha_terminal_test.sql` passa em PGlite; testes 0004, 0005,
   0006, 0007, 0009 e 0010 continuam passando.
2. `deno test` e `deno check index.ts` passam em
   `supabase/functions/gerar/`.
3. Todos os cenários Gemini usam `fetch` simulado. Nenhum teste faz chamada real.
4. `verify_jwt = true`; CORS só autoriza
   `https://ninho-caiman.netlify.app` e `http://localhost:5173`.
5. IDs e preços são os confirmados na documentação atual do Google, com link
   no código e no README; a tarifa de saída é citada exatamente como `$2.50`.
6. Aplicar e testar a 0011 no Supabase de teste, configurar o secret e confirmar
   pagamento são ações do Helder antes da primeira chamada real.

## Rollback
Não aplique a função antes da 0011. Se o deploy precisar ser interrompido,
despublique/desative `gerar`; se 0011 já tiver sido aplicada, faça eventual
rollback apenas com nova migração revisada. Não restaure SELECT amplo em `jobs`
sem decisão explícita, pois isso torna `jobs.saida` visível pela API.
