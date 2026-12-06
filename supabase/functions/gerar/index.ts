import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import { corsHeaders as supabaseCorsHeaders } from "npm:@supabase/supabase-js@2.120.0/cors";
import { ConfiguracaoError, processarFila } from "./worker.ts";
import type {
  ConceitoDaFonte,
  ConceitoLido,
  ConfiguracaoGeracao,
  ConfigUsada,
  IdentidadeGeracao,
  WorkerLog,
  WorkerPort,
} from "./worker.ts";

const ORIGENS = new Set([
  "https://ninho-caiman.netlify.app",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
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

function strings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function identidadeDaLinha(data: Record<string, unknown>): IdentidadeGeracao {
  return {
    cor_primaria: typeof data.cor_primaria === "string"
      ? data.cor_primaria
      : "",
    cor_secundaria: typeof data.cor_secundaria === "string"
      ? data.cor_secundaria
      : "",
    fonte_titulo: typeof data.fonte_titulo === "string"
      ? data.fonte_titulo
      : "",
    fonte_texto: typeof data.fonte_texto === "string" ? data.fonte_texto : "",
    regras: typeof data.regras === "string" ? data.regras : "",
    logo_path: typeof data.logo_path === "string" ? data.logo_path : "",
    imagem_path: typeof data.imagem_path === "string" ? data.imagem_path : "",
    atualizado_em: typeof data.atualizado_em === "string"
      ? data.atualizado_em
      : null,
  };
}

function codigoDeErro(error: unknown): string {
  if (object(error) && typeof error.code === "string" && error.code.length > 0) {
    return error.code.slice(0, 40);
  }
  return "desconhecido";
}

function conceitoDaLinha(linha: Record<string, unknown>): ConceitoLido {
  let saida: unknown = linha.saida;
  if (typeof saida === "string") {
    try {
      saida = JSON.parse(saida);
    } catch {
      return { conceito: null, motivo: "saida_invalida" };
    }
  }
  if (!object(saida)) return { conceito: null, motivo: "saida_invalida" };
  const visual = saida.visual_conceito;
  if (!object(visual)) return { conceito: null, motivo: "saida_invalida" };
  for (const campo of ["cena", "clima", "cores_da_marca"]) {
    if (typeof visual[campo] !== "string") {
      return { conceito: null, motivo: `campo_faltando:${campo}` };
    }
  }
  const conceito: ConceitoDaFonte = {
    cena: visual.cena as string,
    clima: visual.clima as string,
    cores_da_marca: visual.cores_da_marca as string,
  };
  if (object(saida.config_usada)) {
    const usada = saida.config_usada;
    const configUsada: ConfigUsada = {
      campos: strings(usada.campos),
      identidade_visual_atualizado_em:
        typeof usada.identidade_visual_atualizado_em === "string"
          ? usada.identidade_visual_atualizado_em
          : null,
      persona: typeof usada.persona === "string"
        ? usada.persona
        : typeof saida.persona === "string"
        ? saida.persona
        : null,
      avisos: strings(usada.avisos),
    };
    conceito.config_usada = configUsada;
  } else if (typeof saida.persona === "string") {
    conceito.config_usada = {
      campos: [],
      identidade_visual_atualizado_em: null,
      persona: saida.persona,
      avisos: [],
    };
  }
  return { conceito };
}

export function criarWorkerPort(
  url: string,
  secretKey: string,
  fetcher: typeof fetch,
): Omit<WorkerPort, "lerConceito"> & {
  lerConceito(pecaId: string, versaoId: string): Promise<ConceitoLido>;
} {
  const client = createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    global: { fetch: fetcher },
  }) as SupabaseClient;

  async function lerIdentidadeVisual(
    accountId: string,
  ): Promise<IdentidadeGeracao | null> {
    const { data, error } = await client.from("identidade_visual")
      .select(
        "cor_primaria,cor_secundaria,fonte_titulo,fonte_texto,regras,logo_path,imagem_path,atualizado_em",
      )
      .eq("account_id", accountId).maybeSingle();
    if (error) {
      throw new ConfiguracaoError(
        "Não foi possível ler a identidade visual da conta.",
        false,
      );
    }
    return data ? identidadeDaLinha(data as Record<string, unknown>) : null;
  }

  async function lerConfiguracao(
    accountId: string,
    pecaId: string,
    canal: string,
  ): Promise<ConfiguracaoGeracao> {
    const conta = await client.from("accounts")
      .select("publico_geral,tom_de_voz").eq("id", accountId).maybeSingle();
    if (conta.error) {
      throw new ConfiguracaoError(
        "Não foi possível ler a configuração da conta.",
        false,
      );
    }
    if (!conta.data) {
      throw new ConfiguracaoError("Conta não encontrada para o job.", true);
    }

    const peca = await client.from("pecas").select("persona_id")
      .eq("id", pecaId).eq("account_id", accountId).maybeSingle();
    if (peca.error) {
      throw new ConfiguracaoError(
        "Não foi possível ler a configuração da peça.",
        false,
      );
    }
    if (!peca.data) {
      throw new ConfiguracaoError("Peça não encontrada nesta conta.", true);
    }

    const personaId = typeof peca.data.persona_id === "string"
      ? peca.data.persona_id
      : null;
    let persona: ConfiguracaoGeracao["persona"] = null;
    let personasRede: ConfiguracaoGeracao["personas_rede"] = [];
    if (personaId) {
      const selecionada = await client.from("personas")
        .select("id,nome,descricao").eq("id", personaId)
        .eq("account_id", accountId).maybeSingle();
      if (selecionada.error) {
        throw new ConfiguracaoError(
          "Não foi possível ler a persona da peça.",
          false,
        );
      }
      if (!selecionada.data) {
        throw new ConfiguracaoError(
          "Persona da peça não encontrada nesta conta.",
          true,
        );
      }
      persona = {
        id: selecionada.data.id,
        nome: selecionada.data.nome,
        descricao: selecionada.data.descricao,
      };
    } else {
      const rede = await client.from("personas")
        .select("id,nome,descricao,redes").eq("account_id", accountId)
        .contains("redes", [canal]);
      if (rede.error) {
        throw new ConfiguracaoError(
          "Não foi possível ler as personas da rede.",
          false,
        );
      }
      personasRede = (rede.data ?? []).map((item) => ({
        id: item.id,
        nome: item.nome,
        descricao: item.descricao,
      }));
    }

    return {
      publico_geral: typeof conta.data.publico_geral === "string"
        ? conta.data.publico_geral
        : "",
      tom_de_voz: typeof conta.data.tom_de_voz === "string"
        ? conta.data.tom_de_voz
        : "",
      persona_id: personaId,
      persona,
      personas_rede: personasRede,
      identidade: await lerIdentidadeVisual(accountId),
    };
  }

  return {
    async rpc(name, args = {}) {
      const result = await client.rpc(name, args);
      return { data: result.data, error: result.error };
    },
    async lerStatusJob(jobId) {
      const { data, error } = await client.from("jobs").select("status")
        .eq("id", jobId).maybeSingle();
      if (error || !data || typeof data.status !== "string") return null;
      return data.status;
    },
    async lerVersao(versaoId) {
      const { data, error } = await client.from("peca_versoes")
        .select("n,asset_paths").eq("id", versaoId).maybeSingle();
      if (error || !data) return null;
      return { n: data.n, asset_paths: data.asset_paths ?? [] };
    },
    async lerConceito(pecaId, versaoId): Promise<ConceitoLido> {
      const consulta = () => client.from("jobs").select("saida")
        .eq("peca_id", pecaId);
      const { data, error } = await consulta().eq("versao_id", versaoId)
        .eq("tipo", "gerar_texto").eq("status", "ok")
        .order("criado_em", { ascending: false }).limit(1);
      if (error) {
        return {
          conceito: null,
          motivo: `erro_consulta:${codigoDeErro(error)}`,
        };
      }
      let linha = Array.isArray(data) ? data[0] : data;
      if (!object(linha)) {
        const anterior = await consulta().eq("tipo", "gerar_texto")
          .eq("status", "ok").order("criado_em", { ascending: false }).limit(1);
        if (anterior.error) {
          return {
            conceito: null,
            motivo: `erro_consulta:${codigoDeErro(anterior.error)}`,
          };
        }
        linha = Array.isArray(anterior.data) ? anterior.data[0] : anterior.data;
      }
      if (!object(linha)) return { conceito: null, motivo: "sem_job_texto_ok" };
      return conceitoDaLinha(linha);
    },
    lerConfiguracao,
    lerIdentidadeVisual,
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
    async baixarImagemApoio(path, timeoutMs) {
      if (timeoutMs <= 0) return null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        // shortcut: o timeout vence a corrida, mas não aborta o download em segundo plano.
        const download = client.storage.from("marca").download(path)
          .catch(() => null);
        const resultado = await Promise.race([
          download,
          new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), timeoutMs);
          }),
        ]);
        if (!resultado || resultado.error || !resultado.data) return null;
        if (resultado.data.size > 2 * 1024 * 1024) return null;
        return {
          bytes: new Uint8Array(await resultado.data.arrayBuffer()),
          mimeType: resultado.data.type,
        };
      } catch {
        return null;
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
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
