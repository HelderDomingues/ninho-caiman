# Trabalhador Edge Function `gerar` Implementation Plan

> **For agentic workers:** Use inline execution task by task. Subagents and commits are not authorized.

**Goal:** Implement an authenticated, budget-aware Edge Function that executes text and image jobs from the 0010 queue without exposing job content or secrets.

**Architecture:** A small Deno HTTP entrypoint handles CORS, JWT validation, time budget and queue RPCs. Pure prompt, sanitation and cost modules are tested independently; a Gemini adapter uses injected `fetch` for tests. Migration 0011 adds the terminal-failure RPC and narrows authenticated reads of `jobs` to the metadata required by progress views.

**Tech Stack:** Supabase Edge Functions, Deno 2.9, `@supabase/supabase-js`, Gemini REST APIs, Deno.test.

**Spec:** `docs/superpowers/specs/2026-12-04-gerar-edge-worker-design.md`

## Global Constraints

- Never place or log the `GEMINI_API_KEY`; read only `Deno.env.get('GEMINI_API_KEY')`.
- Use injected `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEYS` and `SUPABASE_SECRET_KEYS`, using the `default` key from each JSON dictionary.
- No direct writes to `jobs`, `pecas` or `peca_versoes` from the Edge Function; use RPCs.
- Tests must inject `fetch`; no real Gemini calls.
- Only allow `https://ninho-caiman.netlify.app` and `http://localhost:5173`.
- Start no new job after 40 seconds; Gemini timeout is at most 60 seconds and is shortened when needed to reserve finalization time inside the 100-second request budget.
- Process no more than three jobs; do not return job content in HTTP responses or logs.
- Do not change 0001–0010, frontend files, payment configuration or deployment secrets. No commit.

---

## File Map

- Create `0011_geracao_falha_terminal.sql`: service-role-only `falhar_job_final` plus narrow `jobs` SELECT grants.
- Create `0011_geracao_falha_terminal_test.sql`: rollback test for terminal failure, job-output privacy and progress-view compatibility.
- Create `supabase/config.toml`: local project identifier and `functions.gerar.verify_jwt = true`.
- Create `supabase/functions/gerar/deno.json` and a function-local lockfile for the pinned npm dependency.
- Create `supabase/functions/gerar/index.ts`: HTTP entrypoint, auth, CORS, job loop, time budget and safe summary.
- Create `supabase/functions/gerar/worker.ts`: testable one-job dispatch and job lifecycle.
- Create `supabase/functions/gerar/gemini.ts`: text/image REST calls, model constants, 60-second AbortController timeout and safe response parsing.
- Create `supabase/functions/gerar/prompts.ts`: JSON Schema and text/image prompts.
- Create `supabase/functions/gerar/limpeza.ts`: dash replacement, length limits, output validation and generated checks.
- Create `supabase/functions/gerar/custo.ts`: USD-to-cent calculations and conservative preflight estimate.
- Create `supabase/functions/gerar/worker_test.ts`, `gemini_test.ts`, `limpeza_test.ts`, `custo_test.ts`: deterministic tests using fake fetch and fake RPC/storage clients.
- Create `supabase/functions/gerar/README.md`: secrets by name only, deploy, test and first-piece procedure.
- Update `AGENTS.md` and `goal.md`: worker status, 0011 prerequisite, no-real-call restriction and accepted budget race.

## Task 1: Prove and close the 0011 database gaps

**Files:** Create the 0011 migration and test.

- [ ] Add a test case that, as `authenticated`, attempts to select `jobs.saida` for an accessible account and records the current permission result.
- [ ] Add a test case that `service_role` retains server-side read access to `jobs.saida`.
- [ ] Add a test case that the allowed progress columns and `v_lote_progresso` remain readable.
- [ ] Add a failing test for service-role-only `falhar_job_final`, including status `erro`, `terminado_em`, and the 500-character error limit.
- [ ] Run the SQL test against the local PGlite harness; confirm the new assertions fail before the migration.
- [ ] Add `falhar_job_final(uuid,text)` as `SECURITY DEFINER`, revoke EXECUTE from `PUBLIC`, `anon`, and `authenticated`, grant only `service_role`.
- [ ] Revoke broad SELECT on `jobs` from `PUBLIC`, `anon`, and `authenticated`; re-grant every existing column except `saida` to authenticated so the current SQL tests keep working. Keep the existing `jobs_ler` RLS policy and service-role access.
- [ ] Re-run the 0011 SQL test and existing tests 0004, 0005, 0006, 0007, 0009, and 0010; expect all checks to pass. Do not apply the migration to the hosted project.

## Task 2: Add pure prompt, sanitation and cost modules with failing tests

**Files:** Create `prompts.ts`, `limpeza.ts`, `custo.ts` and their Deno tests.

- [ ] Write tests for replacing em/en dashes, trimming all text fields to limits, validating the JSON shape, and appending the no-external-source check.
- [ ] Write tests for a stable prompt containing account, persona, network, identity, format, theme, adjustment and prior version, without any secret value or API-key field.
- [ ] Write cost tests for input/output token counts, `thoughtsTokenCount`, image 1K cost, ceiling rounding, missing usage metadata, and the conservative text preflight estimate with a 4096-token output cap.
- [ ] Run `cd supabase/functions/gerar && deno test`; confirm the new tests fail against empty module stubs.
- [ ] Implement the smallest pure functions to pass the tests. Keep constants for prices, USD_BRL and max output tokens in `custo.ts`.
- [ ] Re-run these tests; expect all tests to pass.

## Task 3: Build the Gemini adapter with fetch simulation

**Files:** Create `gemini.ts` and `gemini_test.ts`.

- [ ] Write tests asserting the exact text URL, `x-goog-api-key` header, JSON Schema request and `usageMetadata` extraction.
- [ ] Write image request tests for `/v1beta/interactions`, `Api-Revision: 2026-05-20`, model ID, `store:false`, 1K `response_format`, and base64 reference input for family mode.
- [ ] Simulate HTTP 429, HTTP 402, HTTP 400, 5xx, blocked response, missing image output and timeout. Assert error categories contain no raw response body or key.
- [ ] Run `cd supabase/functions/gerar && deno test`; confirm the tests fail before adapter implementation.
- [ ] Implement injected `fetch`, `AbortController`, response parsing and byte-signature detection for PNG/JPEG/WebP. Do not log request/response bodies.
- [ ] Re-run tests; expect all cases to pass without network access.

## Task 4: Integrate the worker and request handler

**Files:** Create `index.ts`, `worker.ts`, and `worker_test.ts`; create `supabase/config.toml`.

- [ ] Write fake-client/fake-fetch tests for auth rejection, CORS, startup recovery, no-job response, one-job dispatch, the three-job cap, the 40-second job-start cutoff, and the 100-second budget.
- [ ] Test allowed Netlify/localhost origins and that any other origin receives no allow-origin response header.
- [ ] Test that text budget denial calls no Gemini fetch, that image budget denial calls no Gemini fetch, and that a null image ratio fails before provider invocation.
- [ ] Test concept mode sends only text and appends the optional comment; test family mode sends the reference plus the same-scene/style/palette prompt.
- [ ] Test text success writes `gravar_texto_versao`, `registrar_uso` and `concluir_job`; ensure `visual_conceito` remains only in internal `jobs.saida`.
- [ ] Test image success downloads family reference only in family mode, uploads to the exact `arte-{job_id}.{ext}` path, records usage and calls `gravar_arte_versao` plus `concluir_job`.
- [ ] Test that upload/attach failure after an image response records `descartada:true`; transient errors use `falhar_job`; final errors use `falhar_job_final`.
- [ ] Implement the request loop: validate user, call `recuperar_presos`, claim jobs, dispatch one step each, stop claiming after 40 seconds, and return a summary only.
- [ ] Add `supabase/config.toml` with `project_id = "ninho-caiman"` and `[functions.gerar] verify_jwt = true`.
- [ ] Run `cd supabase/functions/gerar && deno test`, `deno check index.ts`, and `supabase functions serve --help`/`supabase functions deploy --help` as read-only CLI checks. Do not deploy or call Gemini.

## Task 5: Documentation and final verification

**Files:** Create `supabase/functions/gerar/README.md`; update `AGENTS.md` and `goal.md`.

- [ ] Document `GEMINI_API_KEY` by name only, Supabase-provided environment variable names, CLI and Dashboard deployment, local tests, and the user's first manual piece test.
- [ ] State the exact model IDs and official source links: `gemini-3.5-flash-lite` and `gemini-nano-banana-2.1`.
- [ ] Cite the Standard text prices as listed: input `$0.30` and output `$2.50` per million tokens in USD, plus `US$ 0.0336` per 1K image; date the source comment 04/12/2026.
- [ ] Report the source grep result: no reads of `jobs` found in `web/`.
- [ ] Run `cd supabase/functions/gerar && deno test`, `deno check index.ts`, the 0011 SQL test locally, and `git diff --check`.
- [ ] Confirm no tests invoke real Gemini and no logs/errors/responses contain prompts, job output, images or key material.
- [ ] Leave every change uncommitted.
