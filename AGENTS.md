# AGENTS.md: instruções para o OpenCode (Ninho Caiman)

## Contexto
Produto: Ninho Caiman, plataforma de marketing do Helder Domingues. Um tema vira peças estáticas por rede, a equipe aprova, publica manualmente. Leia `01-PRD.md` primeiro, depois `02-modelo-de-dados.md`, `03-migracao-inicial.sql` e `04-telas-e-componentes.md`.

## Estado atual
- Passo 1 feito (03/12/2026): `03-migracao-inicial.sql` aplicada no Supabase de teste, sem erro. 22 tabelas, a view `v_galeria_pecas` (23 objetos no painel) e 7 formatos. Não rode a migração de novo nesse banco.
- Passo 2 feito (03/12/2026): login por e-mail e senha com Supabase Auth e `0002_auth_rls.sql` aplicada. O teste com dois usuários passou.
- Passo 3 feito (03/12/2026): `0003_configuracoes.sql` aplicada no Supabase de teste e teste 34 de 34 ok. Configurações lê e salva Marca, formatos, fontes, personas, limites e rotina.
- Passo 4 feito (03/12/2026): `0004_novo_tema.sql` aplicada no Supabase, teste 16 de 16 ok. Novo tema cria lote, peças e jobs simulados.
- Passo 5 entregue (03/12/2026): `0005_peca_detalhe.sql` aplicada no Supabase de teste e testada em Postgres local. Detalhe, versões, aprovação, recusa e publicação manual. Hoje, Pautas e Calendário leem o banco. O teste da 0006 cobre as RPCs no Supabase.
- Passo 5.1 entregue (03/12/2026): `0006_endurecimento.sql` criada e testada em Postgres local e no Supabase de teste, 34 de 34 ok. Fecha EXECUTE de public e anon nas 11 funções, remove escrita direta nas tabelas de peças e jobs, troca policies FOR ALL por inserir, editar e apagar, e cria os 30 índices de chave estrangeira. O `0005_peca_detalhe_test.sql` e o `0004_novo_tema_test.sql` continuam passando depois dela.
- Passo 6 entregue (03/12/2026): `0007_galeria.sql` cria o bucket privado `pecas` e a policy de leitura (`pecas_ler`, só `select` para `authenticated`, validando o primeiro segmento do caminho). Teste `0007_galeria_test.sql` com 16 checagens, 16 de 16 ok em Postgres local (PGlite), junto com 0004 (16), 0005 (21) e 0006 (34). Aplicada e testada no Supabase de teste em 04/12/2026. Nenhuma função nova; nada foi gravado em `uso_eventos`.
- Passo 6.5 entregue (04/12/2026): `0009_configuracoes_modelo.sql` põe tom de voz e público por rede (não por formato), cria `account_redes` e `identidade_visual`, migra `account_formatos.ajuste_canal` para o ajuste da rede, cria o bucket privado `marca` e acrescenta `rede` e `formato_nome` na `v_galeria_pecas`. Personas ganham a coluna `redes`. Teste `0009_configuracoes_modelo_test.sql` com 23 checagens, 23 de 23 ok em Postgres local (PGlite), junto com 0004 (16), 0005 (21), 0006 (34) e 0007 (16). Front: Configurações em seções, calendário com navegação de mês e galeria com filtros e paginação no servidor.
- Passo 8.1 entregue (04/12/2026): `0010_geracao_fila.sql` prepara a geração real. `jobs` ganha `peca_id`, `versao_id`, `lote_id`, `tentativas`, `max_tentativas`, `executar_apos` e `iniciado_em`, e os tipos `gerar_texto` e `gerar_imagem`; jobs simulados pendentes viram `cancelado`. Fila com `pegar_job`, `concluir_job`, `falhar_job` (backoff de 30 s x tentativas), `recuperar_presos` e `repetir_job` (a única aberta para `authenticated`). Custo com `pode_gastar`: teto por tema = `limites.teto_gasto_por_pauta_centavos` aplicado ao lote, teto do dia em `America/Campo_Grande`, e `limites.custo_estimado_imagem_centavos` (default 19). Portões `aprovar_conceito`, `aprovar_visual`, `outro_conceito_visual` (máximo 3 imagens-conceito) e `recusar_conceito` são os únicos caminhos que criam job de imagem. `criar_tema_ia` não substitui `criar_tema`; `pedir_ajuste_peca` respeita `max_versoes_por_peca` e cria `gerar_texto`; `aprovar_peca` exige arte quando `pecas.exige_arte`. Trabalhador só por `service_role`: `gravar_texto_versao`, `gravar_arte_versao`, `registrar_uso` e `contexto_geracao`. View `v_lote_progresso` calcula a etapa. Teste `0010_geracao_fila_test.sql` com 46 checagens, 46 de 46 ok em Postgres local (PGlite), junto com 0004 (16), 0005 (21), 0006 (34), 0007 (16) e 0009 (23). O Helder confirmou que a 0010 foi aplicada e testada no Supabase de teste; nenhum valor de teto foi gravado na migração.
- Auditoria de 04/12/2026: o topo não tem mais "Ver como"; o selo do menu Peças conta peças em revisão da conta, lidas do banco. O teto de gasto por pauta aceita vírgula ou ponto, com `web/src/dinheiro.ts`.
- Passo P4: Logo, Logo clara e imagem de apoio validam PNG, WebP e JPG pelo conteúdo, até 2 MB, com prévia; SVG não é aceito. A imagem de apoio vai para `{account_id}/imagem_path.{extensão detectada}` e toda troca marca a seção Identidade como suja, mesmo quando o caminho se repete. O arquivo da fonte valida TTF, OTF ou WOFF2 até 2 MB. Prévia usa `storage.list` e URL assinada.
- Passo P2: Edge Function `gerar` criada com testes sem chamadas reais ao Gemini. O adendo de configuração da conta lê `accounts`, `pecas.persona_id`, `personas` e `identidade_visual` com o cliente `service_role`, somente leitura, sempre escopado pelo `account_id`; `contexto_geracao` não muda. Texto usa público/tom gerais, ajuste/perfil da rede e persona (fixa ou escolhida entre as da rede). Imagem aceita no máximo duas referências: arte aprovada e imagem de apoio de até 2 MiB do bucket `marca`, baixada até 40 s; ausência/invalidade não bloqueia, gera aviso. `config_usada` guarda só nomes de campos, `atualizado_em`, nome da persona e avisos. Antes de publicar, o Helder precisa aplicar e testar `0011_geracao_falha_terminal.sql`, configurar o secret `GEMINI_API_KEY` e, depois do merge, redeployar `gerar`. `authenticated` não lê `jobs.saida`; o trabalhador só expõe um resumo ao navegador.
- A `0008_equipe_membros.sql` (funções de time, aplicada pelo Helder) entrou depois da 0007. Mudanças no banco entram como novas migrações (`0011_...` em diante), nunca editando as anteriores.

## Próximo passo
1. A pasta `ninho-caiman` já tem estes 5 arquivos e a subpasta `web/` com o protótipo navegável (React + Vite + TypeScript), pronto para rodar com `npm install` e `npm run dev`. Use o `web/` como referência visual e ponto de partida do front do produto.
2. Passos 1 a 8.1 entregues e trabalhador P2 escrito, com o adendo de configuração da conta. Falta aplicar e testar `0011_geracao_falha_terminal.sql` no SQL Editor do Supabase de teste antes de publicar `gerar`; depois configurar `GEMINI_API_KEY` e redeployar a função após o merge. O passo 7 (Pautas, matriz, calendário) só começa quando o Helder pedir.
3. Chaves: a URL do projeto e a chave publishable ficam em `web/.env.local`, nas variáveis `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY`, fora do Git (confira o `.gitignore`). Nunca use nem grave a `service_role` ou a secret key no front, no repositório ou em prompts.
4. A 0006 passou no Supabase em 03/12/2026 e a 0007 em 04/12/2026. O teste da 0009 passou em Postgres local (PGlite) em 04/12/2026; no Supabase ele roda quando o Helder aplicar a migração.

## Stack (recomendação, confirme com o Helder)
- Front: React + Vite + TypeScript, como no protótipo.
- Domínio de produção previsto: ninho.caimantech.com.br (subdomínio do domínio existente da Caiman Tech). Configurar DNS e HTTPS na VPS só depois do passo 5.
- Banco e auth: Supabase Free. Jobs: Trigger.dev Free. Hospedagem: VPS existente.

## Regras duras
- Não gaste com geração de imagem ou vídeo. Sem valor em `limites.teto_gasto_por_pauta_centavos`, geração paga fica bloqueada.
- Versão aprovada é imutável. Aprovação só da última versão.
- Avisos só na plataforma. Sem WhatsApp no MVP.
- Publicação é manual.
- Texto sempre PT-BR simples. Sem travessão nos textos.
- Não remova funcionalidade combinada (matriz, personas, calendário, Marca, limites).
- Toda função `security definer` em `public` fecha EXECUTE para `public` e `anon` e abre só para `authenticated` e `service_role`.
- Tabelas de peças e jobs só escrevem por função (RPC). Nada de escrita direta pelo front.
- Só `aprovar_conceito`, `aprovar_visual` e `outro_conceito_visual` criam job de imagem. Nenhuma outra função insere `gerar_imagem`.
- Teto por tema é por lote (`limites.teto_gasto_por_pauta_centavos`); o teto do dia conta em `America/Campo_Grande`. Sem os dois valores, geração paga fica bloqueada.
- Funções do trabalhador (`pegar_job`, `concluir_job`, `falhar_job`, `recuperar_presos`, `pode_gastar`, `gravar_texto_versao`, `gravar_arte_versao`, `registrar_uso`, `contexto_geracao`) são só `service_role`.
- `falhar_job_final` também é só `service_role`; depois da 0011, `authenticated` lê metadados seguros de `jobs`, mas não `jobs.saida`.

## Ordem de construção
1. FEITO (03/12/2026): migração inicial aplicada no Supabase de teste.
2. FEITO (03/12/2026): auth, contas e RLS, com teste de dois usuários.
3. FEITO (03/12/2026): configurações (Marca, formatos, fontes, personas, limites e rotina).
4. FEITO (03/12/2026): novo tema > lote > peças, com geração simulada e sem custo.
5. FEITO (03/12/2026): peças, detalhe, versões, aprovação e publicação manual. Hoje, Pautas e Calendário no banco.
6. FEITO (04/12/2026): Galeria. Alternador Lista | Galeria, resumo por estado, grade de cards, detalhe com "Voltar à galeria", filtros por rede/estado/tema, busca por tema e paginação no servidor. Banco: bucket privado `pecas` e leitura por conta em `0007_galeria.sql`; `rede` e `formato_nome` na view pela `0009`.
7. Pautas, matriz, calendário. PRÓXIMO.
8. Geração real de texto, depois arte, com `uso_eventos` por passo. FEITO em 04/12/2026 na parte de banco (passo 8.1, `0010_geracao_fila.sql`); falta o trabalhador (Edge Function `gerar`).

## Método
TDD nas regras do banco e nas RPCs (aprovar, pedir ajuste, publicar, limite de versões). Teste o fluxo de primeira vez em 390 px e em 1280 px. Commits pequenos.

## Pendências abertas
Proporções "a confirmar" nos formatos; observações 3 em diante do Helder; decisões 3 a 5 ainda sem confirmação dele.
