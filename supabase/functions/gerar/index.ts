import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import { corsHeaders as supabaseCorsHeaders } from "npm:@supabase/supabase-js@2.120.0/cors";
import { processarFila } from "./worker.ts";
import type { WorkerLog, WorkerPort } from "./worker.ts";

const ORIGENS = new Set([
  "https://ninho-caiman.netlify.app",
  "http://localhost:5173",
]);
const REQUEST_BUDGET_MS = 100_000;

type AuthClient = {
  auth: {
    getUser(
      token: string,
    ): Promise<{ data: { user: unknown | null }; error: unknown | null }>;
  };
};
type HandlerDependencies = {
  readEnv?: (name: string) => string | undefined;
  createAuthClient?: (
    url: string,
    publishableKey: string,
    token: string,
    fetcher: typeof fetch,
  ) => AuthClient;
  createWorkerPort?: (
    url: string,
    secretKey: string,
    fetcher: typeof fetch,
  ) => WorkerPort;
  fetcher?: typeof fetch;
  now?: () => number;
  log?: (event: WorkerLog) => void;
};

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function defaultKey(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      object(parsed) && typeof parsed.default === "string" &&
      parsed.default.length > 0
    ) {
      return parsed.default;
    }
  } catch {
    return null;
  }
  return null;
}

function makeDeadlineFetch(
  fetcher: typeof fetch,
  startedAt: number,
  now: () => number,
): typeof fetch {
  return async (input, init = {}) => {
    const timeoutMs = REQUEST_BUDGET_MS - (now() - startedAt);
    if (timeoutMs <= 0) {
      throw new DOMException("Request budget elapsed", "AbortError");
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const signal = init.signal
      ? AbortSignal.any([init.signal, controller.signal])
      : controller.signal;
    try {
      return await fetcher(input, { ...init, signal });
    } finally {
      clearTimeout(timer);
    }
  };
}

function response(
  body: unknown,
  status: number,
  headers?: Headers,
): Response {
  const outputHeaders = headers ?? new Headers();
  outputHeaders.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(body), { status, headers: outputHeaders });
}

function headersForOrigin(origin: string | null): Headers | null {
  if (!origin || !ORIGENS.has(origin)) return null;
  const headers = new Headers(supabaseCorsHeaders);
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  headers.append("Vary", "Origin");
  return headers;
}

function criarAuthClient(
  url: string,
  publishableKey: string,
  token: string,
  fetcher: typeof fetch,
): AuthClient {
  const client = createClient(url, publishableKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    global: { headers: { Authorization: `Bearer ${token}` }, fetch: fetcher },
  });
  return client as unknown as AuthClient;
}

function criarWorkerPort(
  url: string,
  secretKey: string,
  fetcher: typeof fetch,
): WorkerPort {
  const client = createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    global: { fetch: fetcher },
  }) as SupabaseClient;

  return {
    async rpc(name, args = {}) {
      const result = await client.rpc(name, args);
      return { data: result.data, error: result.error };
    },
    async lerVersao(versaoId) {
      const { data, error } = await client.from("peca_versoes")
        .select("n,asset_paths").eq("id", versaoId).maybeSingle();
      if (error || !data) return null;
      return { n: data.n, asset_paths: data.asset_paths ?? [] };
    },
    async lerConceito(pecaId, versaoId) {
      const { data, error } = await client.from("jobs").select("saida")
        .eq("peca_id", pecaId).eq("versao_id", versaoId)
        .eq("tipo", "gerar_texto").eq("status", "ok")
        .order("criado_em", { ascending: false }).limit(1).maybeSingle();
      if (
        error || !object(data?.saida) || !object(data.saida.visual_conceito)
      ) return null;
      const value = data.saida.visual_conceito;
      if (
        typeof value.cena !== "string" || typeof value.clima !== "string" ||
        typeof value.cores_da_marca !== "string"
      ) return null;
      return {
        cena: value.cena,
        clima: value.clima,
        cores_da_marca: value.cores_da_marca,
      };
    },
    async lerAncora(loteId) {
      const { data: lote, error } = await client.from("lotes")
        .select("peca_ancora_id").eq("id", loteId).maybeSingle();
      if (error || !lote?.peca_ancora_id) return null;
      const { data: version, error: versionError } = await client.from(
        "peca_versoes",
      )
        .select("id").eq("peca_id", lote.peca_ancora_id)
        .order("n", { ascending: false }).limit(1).maybeSingle();
      if (versionError || !version) return null;
      return { peca_id: lote.peca_ancora_id, versao_id: version.id };
    },
    async baixarReferencia(path) {
      const { data, error } = await client.storage.from("pecas").download(path);
      if (error || !data) return null;
      return {
        bytes: new Uint8Array(await data.arrayBuffer()),
        mimeType: data.type,
      };
    },
    async enviarImagem(path, bytes, mimeType) {
      const { error } = await client.storage.from("pecas").upload(path, bytes, {
        upsert: true,
        contentType: mimeType,
      });
      if (error) throw new Error("storage");
    },
  };
}

function bearer(request: Request): string | null {
  const match = /^Bearer\s+(.+)$/i.exec(
    request.headers.get("authorization") ?? "",
  );
  return match?.[1] ?? null;
}

export function createGenerateHandler(deps: HandlerDependencies = {}) {
  const readEnv = deps.readEnv ?? ((name: string) => Deno.env.get(name));
  const makeAuth = deps.createAuthClient ?? criarAuthClient;
  const makePort = deps.createWorkerPort ?? criarWorkerPort;
  const baseFetch = deps.fetcher ?? fetch;
  const now = deps.now ?? (() => performance.now());
  const log = deps.log ??
    ((event: WorkerLog) => console.log(JSON.stringify(event)));

  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get("origin");
    const cors = headersForOrigin(origin);
    if (origin && !cors) {
      return response({ error: "Origem não autorizada." }, 403);
    }
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: cors ?? new Headers(),
      });
    }
    if (request.method !== "POST") {
      return response(
        { error: "Método não permitido." },
        405,
        cors ?? undefined,
      );
    }

    const token = bearer(request);
    if (!token) {
      return response({ error: "Não autorizado." }, 401, cors ?? undefined);
    }

    const url = readEnv("SUPABASE_URL");
    const publishableKey = defaultKey(readEnv("SUPABASE_PUBLISHABLE_KEYS"));
    if (!url || !publishableKey) {
      return response(
        { error: "Trabalhador não configurado." },
        503,
        cors ?? undefined,
      );
    }

    const startedAt = now();
    const supabaseFetch = makeDeadlineFetch(baseFetch, startedAt, now);
    let authClient: AuthClient;
    try {
      authClient = makeAuth(url, publishableKey, token, supabaseFetch);
      const { data, error } = await authClient.auth.getUser(token);
      if (error || !data.user) {
        return response({ error: "Não autorizado." }, 401, cors ?? undefined);
      }
    } catch {
      return response({ error: "Não autorizado." }, 401, cors ?? undefined);
    }

    const secretKey = defaultKey(readEnv("SUPABASE_SECRET_KEYS"));
    if (!secretKey) {
      return response(
        { error: "Trabalhador não configurado." },
        503,
        cors ?? undefined,
      );
    }
    const geminiKey = readEnv("GEMINI_API_KEY") ?? "";

    try {
      const port = makePort(url, secretKey, supabaseFetch);
      const summary = await processarFila(port, {
        apiKey: geminiKey,
        fetcher: makeDeadlineFetch(baseFetch, startedAt, now),
        startedAt,
        now,
        log,
      });
      return response(summary, 200, cors ?? undefined);
    } catch {
      return response(
        { error: "Não foi possível processar os jobs." },
        500,
        cors ?? undefined,
      );
    }
  };
}

if (import.meta.main) Deno.serve(createGenerateHandler());
