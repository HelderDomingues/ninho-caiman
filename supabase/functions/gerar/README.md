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
- CORS aceita `https://ninho-caiman.netlify.app` e `http://localhost:5173`.
- Usuários autenticados não têm permissão para ler `jobs.saida`. A 0011 mantém
  os metadados necessários à view `v_lote_progresso`.

## Modelos e preços confirmados

- Texto: ID `gemini-3.5-flash-lite`, endpoint `generateContent`, JSON Schema e
  `usageMetadata`. Na tabela Standard da página de preços, “Input price” é
  **$0.30** e “Output price (including thinking tokens)” é **$2.50**, por milhão
  de tokens em USD. Modelo:
  https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite
- Imagem: ID `gemini-nano-banana-2.1`, Interactions API, 1K. A tarifa Standard
  documentada é **US$ 0.0336** por imagem 1K. Com `USD_BRL = 5.5`, o custo
  registrado é 19 centavos, arredondado para cima. Fonte:
  https://ai.google.dev/gemini-api/docs/models/gemini-nano-banana-2.1
- Fonte dos preços Standard, consultada em 04/12/2026:
  https://ai.google.dev/gemini-api/docs/pricing#gemini-3.5-flash-lite

## Testes

Os testes Deno simulam `fetch`; não usam rede Gemini nem precisam de
`GEMINI_API_KEY`:

```bash
cd supabase/functions/gerar
deno test
deno check index.ts
```

## Publicar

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

O primeiro teste só deve ocorrer depois de configurar pagamento,
`GEMINI_API_KEY` e os tetos de gasto por tema e por dia. Depois que a integração
do frontend estiver disponível, crie um tema IA com uma peça e execute apenas um
job. Confira o estado da peça, o resultado e `uso_eventos` antes de acionar
outro job. Se o resultado de uma chamada estiver incerto, confira o job antes de
tentar de novo.
