# AGENTS.md: instruções para o OpenCode (Ninho Caiman)

## Contexto
Produto: Ninho Caiman, plataforma de marketing do Helder Domingues. Um tema vira peças estáticas por rede, a equipe aprova, publica manualmente. Leia `01-PRD.md` primeiro, depois `02-modelo-de-dados.md`, `03-migracao-inicial.sql` e `04-telas-e-componentes.md`.

## Estado atual
- Passo 1 feito (03/12/2026): `03-migracao-inicial.sql` aplicada no Supabase de teste, sem erro. 22 tabelas, a view `v_galeria_pecas` (23 objetos no painel) e 7 formatos. Não rode a migração de novo nesse banco.
- Passo 2 feito (03/12/2026): login por e-mail e senha com Supabase Auth e `0002_auth_rls.sql` aplicada. O teste com dois usuários passou.
- Passo 3 feito (03/12/2026): `0003_configuracoes.sql` aplicada no Supabase de teste e teste 34 de 34 ok. Configurações lê e salva Marca, formatos, fontes, personas, limites e rotina.
- Passo 4 feito (03/12/2026): `0004_novo_tema.sql` aplicada no Supabase, teste 16 de 16 ok. Novo tema cria lote, peças e jobs simulados.
- Passo 5 entregue (03/12/2026): `0005_peca_detalhe.sql` criada e testada em Postgres local. Detalhe, versões, aprovação, recusa e publicação manual. Hoje, Pautas e Calendário leem o banco. Aplicar a 0005 e rodar `0005_peca_detalhe_test.sql`.
- Mudanças no banco entram como novas migrações (`0006_...`), nunca editando as anteriores.

## Próximo passo
1. A pasta `ninho-caiman` já tem estes 5 arquivos e a subpasta `web/` com o protótipo navegável (React + Vite + TypeScript), pronto para rodar com `npm install` e `npm run dev`. Use o `web/` como referência visual e ponto de partida do front do produto.
2. Passos 2, 3, 4 e 5 entregues. O próximo é o passo 6, quando o Helder pedir.
3. Chaves: a URL do projeto e a chave publishable ficam em `web/.env.local`, nas variáveis `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY`, fora do Git (confira o `.gitignore`). Nunca use nem grave a `service_role` ou a secret key no front, no repositório ou em prompts.
4. Só avance para o passo 6 depois que o passo 5 passar no teste no Supabase.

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

## Ordem de construção
1. FEITO (03/12/2026): migração inicial aplicada no Supabase de teste.
2. FEITO (03/12/2026): auth, contas e RLS, com teste de dois usuários.
3. FEITO (03/12/2026): configurações (Marca, formatos, fontes, personas, limites e rotina).
4. FEITO (03/12/2026): novo tema > lote > peças, com geração simulada e sem custo.
5. FEITO (03/12/2026): peças, detalhe, versões, aprovação e publicação manual. Hoje, Pautas e Calendário no banco.
6. Galeria. PRÓXIMO.
7. Pautas, matriz, calendário.
8. Geração real de texto, depois arte, com `uso_eventos` por passo.

## Método
TDD nas regras do banco e nas RPCs (aprovar, pedir ajuste, publicar, limite de versões). Teste o fluxo de primeira vez em 390 px e em 1280 px. Commits pequenos.

## Pendências abertas
Proporções "a confirmar" nos formatos; observações 3 em diante do Helder; decisões 3 a 5 ainda sem confirmação dele.
