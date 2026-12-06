# Edge Function `gerar`

Trabalhador autenticado que processa até três jobs de texto ou imagem da fila.
Cada chamada devolve somente contagens resumidas. O cliente não recebe texto,
imagem ou dados internos de jobs.

## Secrets e configuração

- O Gemini usa somente o secret `GEMINI_API_KEY`, lido com `Deno.env.get`.
  Configure-o em Supabase Dashboard → Edge Functions → Secrets. Nunca grave o
  valor no repositório, em `.env` do frontend, nos logs ou em mensagens.
- Supabase injeta `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEYS` e
  `SUPABASE_SECRET_KEYS`; a função usa a entrada `default`.
- `supabase/config.toml` mantém `verify_jwt = true`.
- CORS aceita `https://ninho-caiman.netlify.app`, `http://localhost:5173` e `http://127.0.0.1:5173`.
- Usuários autenticados não têm permissão para ler `jobs.saida`. A 0011 mantém
  os metadados necessários à view `v_lote_progresso`.

## Modelos e preços confirmados

- Texto: ID `gemini-3.5-flash-lite`, endpoint `generateContent`, JSON Schema e
  `usageMetadata`. Na tabela Standard da página de preços, “Input price” é
  **$0.30** e “Output price (including thinking tokens)” é **$2.50**, por milhão
  de tokens em USD. Modelo:
  https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite
- Imagem: ID `gemini-nano-banana-2.1`, Interactions API, 1K. A tarifa Standard
  documentada é **US$ 0.0336** por imagem 1K e **US$ 1.50** por milhão de tokens
  de entrada. O preflight usa o limite de entrada de `131072` tokens mais a
  saída 1K: com `USD_BRL = 5.5`, o teto arredondado é **127 centavos**. O uso
  real (`usage.total_input_tokens`) substitui o teto quando a resposta traz
  usage. Fonte:
  https://ai.google.dev/gemini-api/docs/models/gemini-nano-banana-2.1
- A documentação oficial do modelo aceita até 14 imagens de referência. Este
  worker envia no máximo duas: arte aprovada (família) e imagem de apoio.
  https://ai.google.dev/gemini-api/docs/image-generation
- Tokens e usage metadata: https://ai.google.dev/gemini-api/docs/tokens e
  https://ai.google.dev/api/interactions-api
- Fonte dos preços Standard, consultada em 04/12/2026:
  https://ai.google.dev/gemini-api/docs/pricing#gemini-3.5-flash-lite

## Configuração da conta usada na geração

O worker mantém `contexto_geracao` intacto e lê o restante com o cliente
`service_role`, somente leitura, sempre filtrado pelo `account_id` do job:

- `accounts.publico_geral` e `accounts.tom_de_voz`, base do texto;
- `account_redes.perfil` e `account_redes.ajuste`, que refinam a rede e vencem o
  geral em caso de conflito;
- `pecas.persona_id` e personas da mesma conta. Sem persona fixa, entram as
  personas cuja coluna `redes` contém o canal do formato; o modelo escolhe uma e
  o worker valida o nome. Uma persona fixa inexistente ou de outra conta falha o
  job, sem fallback;
- `identidade_visual`: cores, fontes, regras, `imagem_path` e `atualizado_em`.

Cores hex válidas são enviadas como estão. Texto livre de cor com até 40 letras
Unicode, espaços e hífen vira descrição curta; o resto é omitido com aviso. As
fontes são apenas clima tipográfico: a arte continua proibida de ter texto,
letras, logo ou marca d'água. O logo nunca é baixado nem enviado ao Gemini.

A imagem de apoio vem do bucket privado `marca`, exige path iniciado pelo
`account_id`, no máximo 2 MiB, tipo PNG/JPEG/WebP conferido pelos bytes e
download concluído até 40 segundos do início da requisição. Ausência, erro,
timeout, tamanho ou tipo inválido não bloqueiam a geração: a referência é
omitida e o motivo fica em `config_usada.avisos`, sem path ou bytes.

Cada `concluir_job` guarda `config_usada` somente com nomes de campos,
`identidade_visual_atualizado_em`, nome da persona e avisos. Não guarda valores
da configuração, paths, prompt nem bytes. No job de imagem, a configuração do
texto que gerou o conceito é mesclada com os campos usados na imagem; em família
ela vem da âncora. Arte reaproveitada registra `campos: []` e o aviso de
reaproveitamento.

Não entram no prompt hoje: `fontes` (links de pesquisa), a rotina de pesquisa,
`account_formatos.ativo`, `modo_aprovacao`, os limites de gasto (aplicados pelo
banco) e `identidade_visual.fonte_arquivo_path`. Os nomes das fontes continuam
como referência de clima tipográfico.

## Testes

Os testes Deno simulam `fetch`; não usam rede Gemini nem precisam de
`GEMINI_API_KEY`:

```bash
cd supabase/functions/gerar
deno test
deno check index.ts
```

## Publicar

Depois do merge deste código, a Edge Function `gerar` precisa de um novo deploy.

Antes de publicar, aplique `0011_geracao_falha_terminal.sql` depois da 0010 e
rode `0011_geracao_falha_terminal_test.sql` no Supabase de teste. Para o CLI,
vincule o projeto e publique somente `gerar`:

```bash
supabase link --project-ref <project-ref>
supabase functions deploy gerar
```

Também é possível usar Dashboard → Edge Functions → Deploy a new function. Como
`gerar` usa módulos separados, o CLI é o caminho recomendado para manter todo o
código versionado. Não desative a verificação JWT ao servir ou publicar.

## Primeiro teste real

Depois do deploy, crie um tema IA com uma peça e execute apenas um job. Confira
o estado da peça, o resultado e `uso_eventos` antes de acionar outro job. Se o
resultado de uma chamada estiver incerto, confira o job antes de tentar de novo.

Sem `GEMINI_API_KEY`, o job falha terminalmente com mensagem de secret ausente.
Sem os dois limites de gasto configurados, `pode_gastar` bloqueia a geração paga
com falha terminal. O gate não é uma reserva atômica: invocações concorrentes
podem passar juntas pelo mesmo teto, dívida técnica já aceita no P2.
