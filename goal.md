# Goal — Passo 6.5: configurações por rede, identidade visual e galeria em escala

Data: 04/12/2026.

## Objetivo
Trocar o ajuste de tom e público por formato pelo ajuste por rede, dar à conta identidade
visual e redes próprias, e deixar a Galeria navegável com 100 peças ou mais.

## Escopo (inclui)
- `0009_configuracoes_modelo.sql`: `personas.redes`, `account_redes`, `identidade_visual`,
  migração de `account_formatos.ajuste_canal` para o ajuste da rede, bucket privado
  `marca` com leitura por conta e escrita só de admin, e `rede` + `formato_nome` na
  `v_galeria_pecas`, mais o índice `idx_pecas_conta_criada`.
- `0009_configuracoes_modelo_test.sql`: 23 checagens, três usuários / dois times, rollback.
- `web/`: Configurações em sete seções com salvar por seção, identidade visual e uploads,
  redes, personas com redes, formatos só ligar/desligar, calendário com navegação de mês,
  topo sem estouro em 390 px, galeria com filtros, busca, paginação no servidor e título
  de duas linhas.
- `teste_100_pecas.sql`: script manual para conferir a galeria com 100 peças.
- Docs: `AGENTS.md`, `web/README.md` e este `goal.md`.

## Escopo (não inclui)
Pautas, matriz e calendário como produto (passo 7), geração real de texto ou arte, tokens
ou APIs de redes sociais, admin de usuários, publicação automática. Não altera 0001–0008
nem os testes delas.

## Comportamentos que não podem quebrar
Login, listagem e detalhe de Peças, RPCs de aprovação/ajuste/recusa/publicação, leitura da
Galeria pela conta, HashRouter, seletor de conta e "Ver como", protótipo em `App.tsx`,
`hx-gthumb` da galeria antiga, e o bloqueio de geração paga quando o teto está vazio.

## Critérios de aceite
1. `0009_configuracoes_modelo_test.sql` devolve 23 linhas, todas `ok`, no Supabase de teste
   (rodado pelo Helder). Em Postgres local (PGlite) já deu 23 de 23.
2. Testes 0004 (16), 0005 (21), 0006 (34) e 0007 (16) continuam passando depois da 0009.
3. `npx tsc --noEmit` e `npm run build` em `web/` sem erro.
4. Os ajustes antigos de `ig_imagem_unica` e `ig_carrossel` aparecem em `account_redes`
   da rede Instagram, sem perder texto.
5. Nenhum custo novo em `uso_eventos` e nenhuma chave secreta no repositório.

## Rollback
- Banco: `drop view` não; recriar a `v_galeria_pecas` como na 0001 (sem `rede` e
  `formato_nome`), `drop table account_redes; drop table identidade_visual;`
  `drop policy` das policies `marca_*` e `delete from storage.buckets where id = 'marca';`
  `alter table personas drop column redes;` e recriar `account_formatos.ajuste_canal`.
  Faça backup dos textos de `account_redes` antes.
- Front: `git checkout -- web/src AGENTS.md web/README.md`; os arquivos novos
  `0009_*.sql`, `teste_100_pecas.sql` e `web/src/saida.ts` podem ser apagados.
