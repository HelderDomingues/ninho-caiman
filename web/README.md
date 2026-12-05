# Protótipo navegável do Ninho Caiman

Referência visual e de textos para a implementação. Rode:

```
npm install
npm run dev
```

`npm run build` gera a versão estática em `dist/`.

## Login

O login e o cadastro usam o Supabase Auth. Crie `web/.env.local` a partir de `web/.env.example` e preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` (chave publishable, nunca a secret). Sem sessão, o app mostra a tela de login.

## Notas

- Real no banco: login, Configurações em seções (Marca, Identidade visual, Redes, Personas, Formatos, Fontes, Limites e rotina), Novo tema, lista, galeria e detalhe de Peças, versões, aprovação, recusa, publicação manual, Hoje, Pautas e Calendário. O calendário navega entre meses.
- Configurações: cada seção salva sozinha, com barra "Você tem alterações não salvas". Identidade visual usa o bucket privado `marca` (caminho `{account_id}/arquivo`). O ajuste de tom e público fica por rede em `account_redes`, não mais por formato. Operador só lê.
- Logo e Logo clara aceitam PNG, WebP ou JPG de até 2 MB, validados pelo conteúdo. JPG avisa que não tem transparência; SVG não é aceito. As prévias mostram tamanho e dimensões.
- Galeria: consulta a view `v_galeria_pecas` com filtros de rede, estado e tema, busca por tema e paginação de 24 em 24. Arte por URL assinada do bucket privado `pecas` quando a versão tem `asset_paths`; sem arquivo, placeholder na proporção do formato. O bucket e a policy de leitura entram com `0007_galeria.sql`.
- Ainda simulado: edição da matriz, personas dentro da matriz, avisos e a arte final com texto e logo (P5). Os dados de exemplo ficam em `src/data.ts`.
- Primeiro teste real (P3): Novo tema usa `criar_tema_ia` com um formato só, `ig_imagem_unica`, e o atalho `uma_peca` (constante em `src/formatoPrimeiroTeste.ts`; remover para liberar os outros formatos). Depois do RPC o front invoca a Edge Function `gerar` e acompanha o lote no detalhe da peça âncora: texto, portão do conceito, imagem do conceito e visual. O front não lê `jobs.saida`.
- A Edge Function `gerar` só aceita CORS de `https://ninho-caiman.netlify.app` e `http://localhost:5173`. Servindo o front em outra origem, a invocação falha com "Não consegui falar com o servidor de geração.".
- Banco da geração real: fila em `jobs` (`pegar_job`, `concluir_job`, `falhar_job`, `recuperar_presos`, `repetir_job`), portões `aprovar_conceito` e `aprovar_visual`, `outro_conceito_visual` (até 3 imagens-conceito), `recusar_conceito`, `criar_tema_ia` e a view `v_lote_progresso` com a etapa do lote. As funções do trabalhador (`gravar_texto_versao`, `gravar_arte_versao`, `registrar_uso`, `contexto_geracao`) são só `service_role` e ficam na Edge Function `gerar`.
- Custo: `limites.teto_gasto_por_pauta_centavos` vale para o lote e `limites.teto_gasto_dia_centavos` para o dia em `America/Campo_Grande`. Sem os dois valores, `pode_gastar` bloqueia a geração paga. Nenhum valor padrão é gravado pela migração.
- O cadastro público está desligado no front (`CADASTRO_ABERTO = false` em `src/auth.tsx`). Para fechar de verdade, desligue "Allow new users to sign up" no painel do Supabase.
- O protótipo original rodava numa plataforma interna. Nesta versão o roteamento usa `react-router-dom` (HashRouter) e o botão de copiar legenda é um componente local em `src/ui.tsx`. Layout, textos e fluxo são os mesmos do original publicado.
- Versão online (somente leitura): https://files.instinct.com/vezq54qgrcqk-prototipo-do-harness-com-o-fluxo
- Topo sem "Ver como": o selo do menu Peças conta peças em revisão da conta vindas do banco, e o teto de gasto aceita vírgula ou ponto (`web/src/dinheiro.ts`).
- Testado em 04/12/2026: `npm install`, `npm run build` e montagem das telas principais sem erro.
