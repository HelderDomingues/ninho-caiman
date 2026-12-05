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

---

## Adendo aprovado: configuração da conta na geração

Decisão: 04/12/2026, 14h18. Este adendo amplia o P2 sem alterar o banco.

### Leitura e isolamento

O worker manterá `contexto_geracao(uuid)` como está e buscará os campos ausentes
diretamente com o cliente `service_role`, somente para leitura. Essa opção evita
uma nova migration sobre a RPC da 0010, que já está aplicada no Supabase de
teste.

As consultas extras selecionam colunas explícitas e são limitadas por
`account_id` do job; a leitura de `pecas.persona_id` também exige
`pecas.account_id = jobs.account_id`. A seleção de personas usa o mesmo
`account_id`. Nenhum valor de uma conta pode ser reaproveitado para outra.

Campos a carregar:

- `accounts.publico_geral` e `accounts.tom_de_voz`;
- `pecas.persona_id`;
- campos selecionados de `personas`;
- `identidade_visual` com cores, fontes, regras, paths e `atualizado_em`.

Erro de transporte ao ler a conta ou peça não permite gerar com contexto parcial:
o job usa `falhar_job` para tentar novamente. Conta/peça ausente ou vínculo entre
contas inválido usa `falhar_job_final`. Uma linha de identidade visual ausente
equivale a configuração visual vazia; a imagem de apoio pode ser omitida.

### Texto e persona

O prompt de texto usa `publico_geral` e `tom_de_voz` como base. `perfil` e
`ajuste` de `account_redes` refinam a rede; o prompt declara que o ajuste da rede
vence público/tom gerais quando houver conflito.

Se `pecas.persona_id` existir, só essa persona é usada. Caso contrário, são
carregadas as personas da mesma conta cuja coluna `redes` contém
`formatos.canal`. Uma persona elegível é usada diretamente; várias são incluídas
no prompt para o modelo escolher a mais adequada ao tema. O resultado estruturado
inclui a persona escolhida e o worker valida que o nome escolhido pertence às
opções fornecidas. A saída do job de texto registra `saida.persona`.

Quando não há persona elegível, o prompt segue sem persona e a checagem inclui
`{ item: "Persona adequada", ok: true, detalhe: "sem persona cadastrada" }`.
Uma persona explicitamente referenciada mas inexistente ou de outra conta causa
falha terminal; não há fallback para outra persona.

A checagem do texto inclui itens separados para regras de marca, público/tom
gerais, ajuste da rede e persona adequada, além das verificações já existentes.
Quando `identidade_visual.regras` está vazio, o item de regras tem `ok: true` e
detalhe exatamente `sem regras cadastradas`.

### Identidade visual e imagem de apoio

O prompt de imagem recebe `cor_primaria`, `cor_secundaria`, `regras`,
`fonte_titulo` e `fonte_texto`. Cores hex válidas são passadas sem alteração;
texto livre de cor contendo somente letras Unicode, espaços e hífen, com até 40
caracteres Unicode, é passado apenas como descrição curta. Qualquer outro valor
não vazio é omitido e anotado em `config_usada.avisos`.

As fontes são apenas referência de clima tipográfico, nunca instrução para
desenhar letras. O prompt e o payload continuam proibindo texto, letras,
logotipo e marca d'água. `logo_path` permanece disponível como configuração
para o fluxo atual do front, mas o logo nunca é baixado nem enviado ao Gemini.

O worker baixa `identidade_visual.imagem_path` do bucket privado `marca` com o
cliente `service_role`. Confere que o path começa pelo `account_id`, que o
arquivo não excede 2 MiB e que os bytes são PNG, JPEG ou WebP. A chamada de
download só pode continuar até o instante de 40 segundos contado do início da
requisição; dá a ela somente o tempo restante até esse instante. Path ausente,
erro/timeout, tamanho acima de 2 MiB ou tipo inválido não falham o job: a
referência de apoio é omitida e um aviso sem path/bytes é guardado em
`config_usada.avisos`.

Quando enviada, a imagem de apoio é acompanhada pela instrução
`use esta imagem como referência de estilo e assunto da marca`.

No modo `conceito`, a referência válida de apoio é a única imagem de entrada. No
modo `familia`, a arte aprovada continua como referência principal e a imagem de
apoio entra como segunda referência. A documentação atual permite até 14 imagens
de referência para `gemini-nano-banana-2.1`; o worker envia no máximo duas.
Referências são ordenadas como texto, imagem principal (quando houver), imagem
de apoio (quando houver).

### Prova segura e custos

Cada `concluir_job` registra `config_usada` como metadados, sem valores da
configuração além do timestamp e nome da persona, e sem paths, prompt ou
conteúdo de arquivos:

```json
{
  "campos": ["accounts.publico_geral", "identidade_visual.cor_primaria"],
  "identidade_visual_atualizado_em": "timestamp-or-null",
  "persona": "nome-ou-null",
  "avisos": []
}
```

`campos` lista somente as configurações efetivamente enviadas na requisição
multimodal; quando a imagem de apoio é enviada, lista o nome do campo
`identidade_visual.imagem_path`, nunca seu valor. O nome da persona também fica
em `saida.persona` no job de texto.
`identidade_visual_atualizado_em` vem da coluna real `identidade_visual.atualizado_em`.
No job de imagem, `config_usada` inclui a configuração do job de texto que gerou
o conceito visual mais os campos usados na requisição de imagem. Em família, a
configuração do conceito vem da âncora. Reaproveitamento idempotente de arte não
cria um novo prompt: registra `campos: []` e um aviso de reaproveitamento.
Quando a arte já existe e não há nova chamada ao modelo, `campos` fica vazio e
`avisos` indica que a arte foi reaproveitada, sem afirmar que uma configuração
entrou em um prompt novo.

Para o preflight da imagem, o worker usa o limite de entrada do modelo
(`131072` tokens) como estimativa superior de todo o pedido, incluindo texto e
as referências, mais a saída 1K. Com Standard input a `$1.50` por milhão de
tokens, output 1K a `$0.0336` por imagem e `USD_BRL = 5.5`, o preflight máximo
arredondado é 127 centavos por geração. O valor é enviado a `pode_gastar`; o
uso real de entrada (`usage.total_input_tokens`) é gravado em `uso_eventos` junto
com o custo da imagem. Se a resposta não trouxer uso, o registro usa a estimativa
superior.

O teto continua vindo de `limites.teto_gasto_por_pauta_centavos`; o código não
fixa o teto em 300 centavos. Quando a conta está configurada para R$3 (300
centavos), o preflight de até 127 centavos é comparado com esse teto e o custo
real de input mais imagem é registrado para as próximas verificações. O gate
`pode_gastar` continua sendo uma checagem, não uma reserva atômica: a corrida
entre invocações concorrentes já aceita no P2 permanece como dívida técnica.

### Campos fora da geração

README deve esclarecer que `fontes` (links para pesquisa), rotina de pesquisa,
`account_formatos.ativo`, `modo_aprovacao`, limites e `identidade_visual.fonte_arquivo_path`
não entram no prompt hoje. Os tetos continuam aplicados pelo banco; formatos
ativos e modo de aprovação continuam aplicados pelas RPCs. README também deve
dizer que `gerar` precisa ser redeployada depois do merge. Remover a orientação
de adiar o primeiro teste especificamente até configurar pagamento; manter os
nomes dos secrets e o comportamento de bloqueio quando faltam limites.

### Testes e rollback

Todos os testes Deno usam `fetch` e service port simulados, sem Gemini real. Os
testes novos cobrem:

- que consultas do cliente de serviço filtram por `account_id`/`peca_id` e são
  somente leitura;
- prompt de texto com público/tom geral, ajuste e perfil da rede, escolha
  explícita de persona e fallback por rede quando `persona_id` é nulo;
- prioridade do ajuste de rede, escolha de uma persona permitida quando há
  várias, `saida.persona`, checagens sem regras/sem persona, e persona
  explicitamente referenciada que pertence a outra conta falhando terminalmente
  sem fallback;
- cores hex e descrições curtas válidas, cores longas inválidas omitidas com
  aviso; fontes como clima tipográfico, regras presentes e logo ausente do
  prompt/payload de imagem;
- modo `conceito` com imagem de apoio só quando válida; modo `familia` com arte
  aprovada primeiro e apoio válido depois; ausência/tipo/tamanho inválido/timeout
  não falham a geração e deixam aviso;
- download de apoio concluído antes do limite de 40 s, tamanho 2 MiB aceito e
  2 MiB + 1 byte rejeitado;
- `config_usada.campos`, timestamp `atualizado_em`, persona e avisos sem valores
  de configuração, paths, prompt ou bytes;
- preflight de 127 centavos incluindo referências, bloqueio por `pode_gastar`,
  custo real com `usage.total_input_tokens`, e uso da estimativa superior se a
  resposta não trouxer usage;
- ausência do sentinel de API key em todos os prompts montados.

O prompt de imagem nunca pede texto para a arte.

Não há mudança de schema, RLS, policies ou Storage. Rollback é somente reverter
os arquivos da função/documentação; `0010` e `0011` não são alteradas. Não
commitar `supabase/.temp/*`.

Fontes oficiais consultadas em 04/12/2026:

- Modelo e limite de entrada: https://ai.google.dev/gemini-api/docs/models/gemini-nano-banana-2.1
- Até 14 referências e multimodal image input: https://ai.google.dev/gemini-api/docs/image-generation
- Tokens por dimensão e usage metadata: https://ai.google.dev/gemini-api/docs/tokens
- Campos REST de usage: https://ai.google.dev/api/interactions-api
