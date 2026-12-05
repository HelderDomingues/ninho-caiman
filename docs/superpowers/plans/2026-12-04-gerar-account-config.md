# P2 Account Configuration Propagation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:executing-plans` to implement inline, task by task. Steps use checkbox (`- [ ]`) syntax for tracking. No subagents, commits, or deployment are authorized.

**Goal:** Make text and image jobs use the relevant account and brand configuration and record safe proof of what was used.

**Architecture:** Keep `contexto_geracao` and all migrations unchanged. The worker uses its existing service-role client for narrow, read-only queries scoped by job `account_id`; prompts return both text and the field names/warnings used, while `concluir_job` stores only safe metadata. The image adapter accepts up to two references and passes actual usage into the existing cost ledger.

**Tech Stack:** Supabase Edge Functions, Deno, `@supabase/supabase-js`, Gemini Interactions API, `Deno.test`.

**Spec:** `docs/superpowers/specs/2026-12-04-gerar-edge-worker-design.md` (approved P2 account-configuration addendum).

## Global Constraints

- Do not alter `0010`, `0011`, schema, RLS, policies, frontend, payment settings, or `supabase/.temp/*`.
- Use service-role reads only; every `accounts`, `pecas`, `personas`, and `identidade_visual` query must be scoped to the job's `account_id`.
- Keep the existing `contexto_geracao` RPC unchanged.
- Keep the 40-second job-start cutoff, 100-second request budget, 60-second Gemini timeout, current CORS/JWT rules, and existing `pode_gastar` check.
- Never put `GEMINI_API_KEY`, prompt text, file paths, or image bytes in prompts, logs, HTTP responses, or `jobs.saida`.
- All Gemini, Supabase Data API, and Storage tests use injected fake `fetch`; no live calls, deploy, commit, or push.
- Use at most two reference images, below the current model limit of 14. The support image is at most 2 MiB and its download must finish before the 40-second request cutoff.
- Preserve the accepted non-atomic `pode_gastar` race; do not claim atomic reservation.

---

## Interfaces

`WorkerPort.lerConfiguracao(accountId, pecaId, canal)` returns:

```ts
type PersonaGeracao = { id: string; nome: string; descricao: string };
type ConfigUsada = {
  campos: string[];
  identidade_visual_atualizado_em: string | null;
  persona: string | null;
  avisos: string[];
};
type ConceitoDaFonte = {
  visual: ConceitoVisual;
  persona: string | null;
  config_usada: ConfigUsada | null;
};
type IdentidadeGeracao = {
  cor_primaria: string;
  cor_secundaria: string;
  fonte_titulo: string;
  fonte_texto: string;
  regras: string;
  logo_path: string;
  imagem_path: string;
  atualizado_em: string;
};
type ConfiguracaoGeracao = {
  publico_geral: string;
  tom_de_voz: string;
  persona_id: string | null;
  persona: PersonaGeracao | null;
  personas_rede: PersonaGeracao[];
  identidade: IdentidadeGeracao | null;
};
```

`WorkerPort.baixarImagemApoio(path, timeoutMs)` returns `{ bytes, mimeType }` or `null`; the adapter aborts when `timeoutMs` expires and rejects files over 2 MiB before converting the Blob to bytes.

`PromptMontado` is `{ texto: string; campos: string[]; avisos: string[] }`.

`WorkerPort.lerConceito(pecaId, versaoId)` returns `ConceitoDaFonte | null`; image `config_usada` merges that source metadata with the fields sent to the image model.

---

## Task 1: Make brand and persona prompt behavior explicit

**Files:** Modify `supabase/functions/gerar/prompts.ts` and the existing call sites in `worker.ts`; test in `prompts_test.ts`.

- [x] Add a failing test with account public `"Donos de pequenas empresas"`, tone `"Direto e acolhedor"`, network adjustment `"Use linguagem consultiva"`, profile `"@marca"`, and persona `"Gestor"`; assert the prompt contains all values and explicitly says network adjustment wins on conflict.
- [x] Add a failing test with two network personas `"Gestor"` and `"Operador"`; assert both names/descriptions appear and the prompt instructs the model to choose one for the topic and return its exact name.
- [x] Add a failing test with no personas; assert the prompt asks for an empty persona output and says to follow audience/tone only.
- [x] Add a failing image-prompt test asserting both valid hex colors, rules, title/body font names as typographic mood only, and explicit prohibition on text, letters, logo, and watermark. Assert neither `logo_path` nor its value is included.
- [x] Add color tests: `#112233` remains unchanged; `"azul petróleo"` (letters and space) and `"azul-claro"` (letters and hyphen) are rendered as short descriptions; a 41-character value and `"azul/rosa"` are omitted with a field-name-only warning.
- [x] Run `cd supabase/functions/gerar && deno test prompts_test.ts`; observed expected RED before prompt implementation.
- [x] Implement `PromptMontado` and the minimal prompt builders. Include only the configuration field names actually used in `campos`; do not include their values in metadata.
- [x] Re-run targeted prompt tests; 8 passed.

## Task 2: Resolve and validate the text persona and brand checks

**Files:** Modify `supabase/functions/gerar/limpeza.ts`; test in `limpeza_test.ts`.

- [x] Add a failing test where the model returns persona `"Gestor"` and the allowed list is `["Gestor", "Operador"]`; assert the parsed output keeps `"Gestor"`.
- [x] Add a failing test where the model returns a persona outside the allowed list; assert parsing rejects the response rather than silently selecting a different persona.
- [x] Add a failing test with no persona candidates and no brand rules; assert deterministic checks are appended with `ok: true` and exact details `"sem persona cadastrada"` and `"sem regras cadastradas"`.
- [x] Add a failing test with configured rules; assert the returned checklist retains separate items for brand rules, general audience/tone, network adjustment, and persona.
- [x] Run `cd supabase/functions/gerar && deno test limpeza_test.ts`; observed expected RED before parser implementation.
- [x] Extend the parsed text output with `persona: string | null`; validate selection against allowed names, force persona null when no candidates exist, and ensure all four required checks exist.
- [x] Re-run targeted sanitation tests; 6 passed.

## Task 3: Add account-scoped service-role configuration reads

**Files:** Modify `supabase/functions/gerar/worker.ts` and `index.ts`; test adapter reads in `index_test.ts` and worker isolation in `worker_test.ts`.

- [x] Export the existing `criarWorkerPort` factory for the Deno test module; do not add a new HTTP route or a second database-client abstraction.
- [x] Add a failing adapter test using an injected fake `fetch` and that factory: calls to `accounts`, `pecas`, `personas`, and `identidade_visual` must be GETs and include the exact job `account_id`; the piece read must include `peca_id`.
- [x] Add a failing persona isolation test: a missing explicit persona becomes `ConfiguracaoError(final: true)`, and the worker calls `falhar_job_final` without network fallback or Gemini.
- [x] Run `cd supabase/functions/gerar && deno test index_test.ts worker_test.ts`; observed RED before the adapter.
- [x] Implement `WorkerPort.lerConfiguracao(accountId, pecaId, canal)` with explicit selected columns. Query the explicitly selected persona by both persona id and account id; only when persona id is null, query personas in that account whose `redes` contains the format channel.
- [x] Return identity `atualizado_em`, `imagem_path`, colors, font names, rules and `logo_path`. If the identity row is absent, return null; never widen a query to another account.
- [x] Re-run the targeted adapter/worker tests; same-account selection and cross-account terminal failure pass.

## Task 4: Integrate text output, checks, and safe configuration metadata

**Files:** Modify `supabase/functions/gerar/worker.ts` and `prompts.ts`; test in `worker_test.ts` and `prompts_test.ts`.

- [x] Add a failing worker test where `persona_id` is null and two network personas are present; assert the generated prompt includes both and `concluir_job.p_saida.persona` matches one of them.
- [x] Add a failing test with one network persona and assert the worker uses it without exposing other account personas.
- [x] Add a failing `config_usada` assertion for exact field names, `identidade_visual_atualizado_em`, persona name and warning array; assert serialized output contains no brand values, paths, prompt, or image bytes.
- [x] Add a failing test using `"fake-gemini-key-sentinel"`; assert it is absent from every prompt and `config_usada`.
- [x] Run the targeted prompt/worker tests and confirm RED.
- [x] Merge the direct read result into the context before prompt construction. Keep network `perfil`/`ajuste` from the existing service-only `contexto_geracao`.
- [x] Store `visual_conceito`, `persona`, and `config_usada` in the text job's `concluir_job` output; do not change `gravar_texto_versao` or any SQL function.
- [x] Re-run the targeted tests; all pass.

## Task 5: Send optional support imagery and account for reference costs

**Files:** Modify `supabase/functions/gerar/gemini.ts`, `worker.ts`, `index.ts`, `custo.ts`; tests in `gemini_test.ts`, `worker_test.ts`, and `custo_test.ts`.

- [x] Add failing Gemini tests for zero, one, and two reference inputs; two references preserve the sent order.
- [x] Add failing worker tests for missing support, invalid path, support file exactly 2 MiB, support file 2 MiB + 1 byte, the 40-second download cutoff, valid support in concept mode, and family ordering. Invalid/missing/late/oversize support does not block generation and creates a safe warning.
- [x] Add a failing test that no logo bytes/path are sent as an image reference.
- [x] Extend the existing image-idempotency test: when an existing artifact is reused without a Gemini call, `config_usada.campos` is empty and its warning says the artifact was reused.
- [x] Add a failing family-mode assertion that image `config_usada` merges the text configuration attached to the anchor concept with the image-request fields, while storing no prompt, path, or bytes.
- [x] Add failing cost tests: upper-bound image preflight is 127 cents; a `pode_gastar` denial prevents Gemini; `usage.total_input_tokens` contributes to recorded cost; absent usage records the upper-bound estimate.
- [x] Run `cd supabase/functions/gerar && deno test gemini_test.ts worker_test.ts custo_test.ts`; observed RED before implementation.
- [x] Change `chamarGeminiImagem` to accept up to two typed references and return Interactions usage metadata. Keep the request stateless with `store:false`; use only the already-documented `input` array of text/image blocks.
- [x] Change `lerConceito` to return `ConceitoDaFonte`, preserving the source text job's selected persona and safe configuration metadata for the image job.
- [x] Extend `lerConceito` to return the concept and its safe `config_usada`/persona metadata from the source text job; in family mode use the anchor's metadata, then merge it with the current image request's fields.
- [x] Bound support-image download by the remaining time until 40 s. The adapter races the download, rejects files over 2 MiB before reading bytes, and the worker validates PNG/JPEG/WebP by content. On unavailable/invalid/late support, omit it and record a warning; preserve approved art in family mode.
- [x] Implement the image cost preflight from the maximum input-token limit plus fixed 1K output. Pass the estimate to existing `pode_gastar`; record actual input tokens and cost after the Interactions response when usage is present, otherwise record the estimate. Do not add reservations or schema changes.
- [x] Re-run targeted tests; all pass without real network access.

## Task 6: Update README and project status

**Files:** Modify `supabase/functions/gerar/README.md`, `AGENTS.md`, and `goal.md`.

- [x] Add the list of settings not consumed by prompts today: `fontes`, research routine, `account_formatos.ativo`, `modo_aprovacao`, limits (enforced by the database), and `identidade_visual.fonte_arquivo_path` (font names remain prompt cues).
- [x] Cite official model documentation stating up to 14 reference images; say this worker sends at most two and link the model page, image generation guide, pricing, and token guide.
- [x] Replace the old “first real test after payment setup” section with the post-merge operational step: redeploy Edge Function `gerar` after merging this code. Document the missing-secret and missing-limit rejection behavior separately.
- [x] Update `AGENTS.md` and `goal.md` to describe the read-only service-role path, 2 MiB support limit, 40-second download deadline, $3 configured topic cap behavior and accepted non-atomic race.
- [x] Confirm neither documentation nor code says that any logo or file contents are sent to the model.

## Task 7: Full verification

**Files:** No additional files; inspect only.

- [x] Run `cd supabase/functions/gerar && deno test`; 65 passed, 0 failed, no network calls.
- [x] Run `cd supabase/functions/gerar && deno check index.ts` and `deno fmt --check`; both clean. `deno lint` still reports the pre-existing test-double `require-await` warnings and the `npm:` import prefix in `index.ts`; no new source lint errors remain.
- [x] Run the local PGlite runner `/private/var/folders/hd/mgf63cxs09vd_prvkdlzwd700000gn/T/opencode/ninho-sqlcheck/runner-p2.mjs`; 0004 16/16, 0005 21/21, 0006 34/34, 0007 16/16, 0009 23/23, 0010 46/46, 0011 7/7.
- [x] Run `cd web && npm test` (9/9) and `npm run build`; no frontend source changed.
- [x] Run `git diff --check`; the diff contains no migrations, frontend files, or `supabase/.temp/*` (those remain untracked and untouched).
- [x] Did not deploy, call Gemini, commit, or push. `0011` must be applied/tested before deploy, and `gerar` must be redeployed after merge.
