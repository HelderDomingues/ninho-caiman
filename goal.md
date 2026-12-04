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
