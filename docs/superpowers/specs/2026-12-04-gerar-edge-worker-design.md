# P2: Trabalhador Edge Function `gerar`

Data: 04/12/2026.

## Objetivo e contrato de sucesso

Implementar uma Edge Function que autentica quem a aciona, recupera jobs
presos e processa até três jobs de geração em até 100 segundos por requisição.
Cada job executa uma etapa, grava o resultado e o custo por RPC e nunca devolve
conteúdo de job ao navegador.

Critérios de aceite:

1. `verify_jwt = true`; além da verificação do gateway, a função valida o
   usuário com `auth.getUser`.
2. Só `POST`; CORS permite `https://ninho-caiman.netlify.app` e
   `http://localhost:5173`.
3. No início chama `recuperar_presos()`. Sem job, responde
   `{ "processados": 0 }`. Processa no máximo três jobs, em série, dentro do
   orçamento de 100 segundos e não inicia job depois de 40 segundos decorridos.
4. Erros temporários usam `falhar_job`; erros finais usam
   `falhar_job_final` da migração 0011.
5. Testes Deno simulam `fetch` e não chamam Gemini. Nenhuma chave real em
   arquivo, teste, log, erro ou resposta.
6. Sem deploy nem chamada real ao Gemini. O primeiro teste real fica para o
   Helder depois da configuração de pagamento.

## Escopo

Inclui:

- `supabase/functions/gerar/`: `index.ts`, módulos pequenos para Gemini,
  prompts, limpeza, custo e processamento de jobs, testes Deno e README.
- `supabase/config.toml`: `verify_jwt = true` para `gerar`. O identificador
  local do projeto é `ninho-caiman`.
- `0011_geracao_falha_terminal.sql` e teste: falha terminal somente por RPC,
  além de restrição de leitura direta das colunas de conteúdo em `jobs`.
- Atualização de `AGENTS.md` e `goal.md`.

Não altera `0010` nem migrações anteriores; não modifica frontend, outras
funções, tabelas de peças diretamente, pagamentos, serviços externos além do
Gemini ou chamadas reais durante os testes.

## Segurança, autenticação e `jobs.saida`

A documentação atual do Supabase lista as variáveis injetadas
`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEYS` e `SUPABASE_SECRET_KEYS`; as duas
últimas são dicionários JSON e a função usa a entrada `default`. Para a
autenticação do usuário usa o cliente publishable com o bearer recebido e
`auth.getUser`. Para RPCs e Storage usa o cliente com a chave secret injetada.
O Gemini lê somente `GEMINI_API_KEY` com `Deno.env.get`.

Foi verificado no código: a migração inicial cria `jobs_ler` para membros da
conta e a 0006 remove apenas policies de escrita. Assim, o RLS atual permite
que um membro da conta leia `jobs.saida` pela Data API. A saída do job de texto
armazenará `visual_conceito`, então isso precisa ser fechado antes de usá-la.

A 0011 revoga o `SELECT` amplo em `jobs` de `public`, `anon` e `authenticated`
e re-concede leitura das colunas existentes exceto `saida`. Isso preserva os
testes antigos e metadados usados por `texto_pronto` e `v_lote_progresso`, mas
impede a leitura direta do resultado do modelo. A policy `jobs_ler` mantém o
isolamento por conta e `service_role` mantém acesso de trabalhador.

O teste 0011 confirma que `authenticated` não pode consultar `jobs.saida`,
`service_role` ainda pode lê-la, e membros da conta leem `status` e consultam
`v_lote_progresso`.

A função `falhar_job_final(p_id uuid, p_erro text)` da 0011 é
`security definer`, limita o erro a 500 caracteres, atualiza somente job
`rodando`, fecha EXECUTE para `public`, `anon` e `authenticated` e concede
EXECUTE somente a `service_role`. Isso cobre 402, conteúdo bloqueado e
orçamento/proporção que impede a chamada, sem depender de três tentativas.

## Contratos Gemini e custo

### Texto

Modelo confirmado na documentação: `gemini-3.5-flash-lite`.

REST:

```text
POST https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent
x-goog-api-key: <valor somente em runtime, nunca literal>
```

O pedido usa `contents` e JSON Schema em
`generationConfig.responseFormat.text.schema`. A resposta é lida de
`candidates[0].content.parts[].text`; o uso vem de `usageMetadata`.
`visual_conceito` não tem coluna em `peca_versoes`, então fica no `saida` do
job de texto. O job de imagem busca essa saída internamente por RPC/cliente de
serviço; a resposta HTTP não a inclui.

O JSON exige:

- `chamada`, `legenda`, `texto_alternativo`: strings.
- `slides`: array de `{ texto, visual }`.
- `visual_conceito`: `{ cena, clima, cores_da_marca }`, em palavras e sem
  texto escrito para inserir na imagem.
- `checagem`: array de `{ item, ok, detalhe }`.

O prompt usa contexto da conta, persona, rede, identidade, formato, limites,
tema e, no ajuste, comentário e versão anterior. Sem pesquisa web, pede uma
ideia própria em PT-BR simples, sem fatos externos não fornecidos e sem
travessão. A checagem inclui “Ideia própria, sem fonte externa”. A limpeza
substitui travessões por pontuação, corta campos aos limites disponíveis e
valida os campos e slides antes de gravar.

O preflight textual usa `pode_gastar` antes do Gemini com estimativa
conservadora baseada nos bytes UTF-8 do pedido e em `maxOutputTokens = 4096`.
O custo final usa tokens de entrada, candidatos e pensamentos de
`usageMetadata`, Standard: US$ 0,30 por milhão de tokens de entrada e US$ 2,50
por milhão de tokens de saída, convertido com `USD_BRL = 5.5`, arredondado para
cima em centavos. Se a metadata necessária faltar, o custo e os contadores
correspondentes ficam `null`.

### Imagem

Modelo confirmado: `gemini-nano-banana-2.1`, Nano Banana 2.1.

REST:

```text
POST https://generativelanguage.googleapis.com/v1beta/interactions
x-goog-api-key: <valor somente em runtime, nunca literal>
Api-Revision: 2026-05-20
```

O pedido usa `response_format` com `type: "image"`, `image_size: "1K"` e a
proporção de `formatos.proporcao`; usa `store: false`. No modo `conceito`, a
entrada contém somente texto e o comentário, se existir, é acrescentado como
ajuste pedido. No modo `familia`, a função baixa `visual_ref_path` com cliente
de serviço, valida que o caminho começa pelo `account_id` do job e envia texto
e imagem de referência com o MIME real. O prompt pede a mesma cena, estilo,
paleta e assunto, recompostos para a proporção alvo, e proíbe texto, letras,
logotipos e marcas d'água visíveis. Não há promessa de igualdade entre
referência e resultado. Proporção nula falha com “defina a proporção do
formato”, antes da chamada.

O preço Standard consultado em 04/12/2026 é US$ 0,0336 por imagem 1K. Com
`USD_BRL = 5.5`, o custo é `ceil(0.0336 * 5.5 * 100) = 19` centavos.
O comentário de preço no código aponta para
https://ai.google.dev/gemini-api/docs/pricing.

O retorno é decodificado e seu tipo real validado por assinatura de bytes; o
MIME declarado não define a extensão. O caminho é
`{account_id}/{peca_id}/v{n}/arte-{job_id}.{ext}`. Se `asset_paths` da versão
já contiver um caminho de arte com o mesmo `job_id`, a função não chama Gemini
novamente. Uma imagem retornada pela API sempre gera `registrar_uso`; falha de
upload ou de gravação na versão marca `descartada = true`.

## Fluxo, tempo e erros

1. Processar CORS somente para as duas origens listadas; rejeitar outros
   métodos. Reutilizar a lista de headers do SDK Supabase atual e substituir
   `Access-Control-Allow-Origin` por uma origem exata permitida.
2. O gateway exige JWT e a função valida o usuário. Só depois cria/usa o
   cliente de serviço e chama `recuperar_presos()`.
3. Repetir `pegar_job` para `gerar_texto` e `gerar_imagem` até não haver jobs,
   chegar a três jobs ou passar 40 segundos desde o início da requisição. Cada
   Gemini usa `AbortController` com timeout máximo de 60 segundos; se o tempo
   restante exigir, o timeout é menor para reservar até 10 segundos a gravação
   e resposta final e manter a execução dentro do orçamento de 100 segundos.
4. `429`, `5xx` e timeout usam `falhar_job`. `402`, `400` bloqueado e falhas
   finais de validação usam `falhar_job_final`. Erros externos são convertidos
   em mensagens curtas; nunca se copia o corpo bruto do Gemini para `jobs.erro`.
5. Cada job termina com `concluir_job` ou um RPC de falha. A resposta à chamada
   do usuário contém somente resumo numérico. Logs contêm ids, tipo, duração e
   status, sem prompt, resposta, chave ou imagem.

## Testes

`Deno.test` cobre:

- limpeza de travessão, limites e validação do JSON/schema;
- cálculo de custo de texto e imagem;
- montagem do prompt sem chave;
- fluxos simulados com `fetch` injetado: sucesso, 429, 402, bloqueio de
  conteúdo, proporção nula e teto recusando antes de chamar Gemini;
- RPC final, privilégio de `jobs.saida`, leitura segura para progresso.

Não há fetch real para `generativelanguage.googleapis.com` nos testes.

## Dívida técnica aceita e rollback

`pode_gastar` é uma checagem, não uma reserva atômica. Duas invocações
simultâneas podem passar antes de registrar custos. O risco fica aceito por
enquanto; reserva atômica é dívida técnica.

Rollback da 0011: remover `falhar_job_final` e restaurar os grants originais de
`jobs` somente se necessário. Restaurar o `SELECT` amplo reabre a leitura de
`entrada`, `saida` e `erro`, portanto isso não deve ser feito sem decisão
explícita.

Rollback da função: não publicar ou retirar `gerar`; não há geração em testes.
Nenhum secret é criado nem removido pelo código.

## Fontes oficiais consultadas

- Supabase secrets: https://supabase.com/docs/guides/functions/secrets
- Supabase limits: https://supabase.com/docs/guides/functions/limits
- Supabase function config: https://supabase.com/docs/guides/functions/function-configuration
- Gemini Interactions API: https://ai.google.dev/gemini-api/docs/interactions
- Gemini Generate Content: https://ai.google.dev/gemini-api/docs/text-generation
- Gemini structured output: https://ai.google.dev/gemini-api/docs/structured-output
- Gemini image generation: https://ai.google.dev/gemini-api/docs/image-generation
- Text model ID: `gemini-3.5-flash-lite`, https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite
- Image model ID: `gemini-nano-banana-2.1`, https://ai.google.dev/gemini-api/docs/models/gemini-nano-banana-2.1
- API key header: https://ai.google.dev/gemini-api/docs/api-key
- Pricing, read 04/12/2026: https://ai.google.dev/gemini-api/docs/pricing
