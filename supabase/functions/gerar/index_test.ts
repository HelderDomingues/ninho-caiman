import { createGenerateHandler } from "./index.ts";
import type { WorkerPort } from "./worker.ts";

function assert(condicao: unknown, nome: string): asserts condicao {
  if (!condicao) throw new Error(nome);
}

const envs: Record<string, string> = {
  SUPABASE_URL: "https://supabase.test.invalid",
  SUPABASE_PUBLISHABLE_KEYS: '{"default":"publishable-test"}',
  SUPABASE_SECRET_KEYS: '{"default":"service-test"}',
};

function makeHandler(userExists = true) {
  const calls: string[] = [];
  const port = {
    async rpc(name: string) {
      calls.push(name);
      if (name === "recuperar_presos") return { data: 0, error: null };
      if (name === "pegar_job") return { data: null, error: null };
      return { data: null, error: null };
    },
    async lerVersao() {
      return null;
    },
    async lerConceito() {
      return null;
    },
    async lerAncora() {
      return null;
    },
    async baixarReferencia() {
      return null;
    },
    async enviarImagem() {},
  } as unknown as WorkerPort;
  const handler = createGenerateHandler({
    readEnv: (name: string) => envs[name],
    createAuthClient: () => ({
      auth: {
        getUser: async (token: string) => ({
          data: {
            user: userExists && token === "jwt-test-only"
              ? { id: "user-test" }
              : null,
          },
          error: userExists && token === "jwt-test-only"
            ? null
            : new Error("invalid"),
        }),
      },
    }),
    createWorkerPort: () => port,
    now: () => 0,
  });
  return { handler, calls };
}

Deno.test("OPTIONS usa CORS apenas da origem pública e localhost", async () => {
  const { handler } = makeHandler();
  const allowed = await handler(
    new Request("https://function.test.invalid", {
      method: "OPTIONS",
      headers: { origin: "https://ninho-caiman.netlify.app" },
    }),
  );
  assert(allowed.status === 204, "preflight permitido");
  assert(
    allowed.headers.get("access-control-allow-origin") ===
      "https://ninho-caiman.netlify.app",
    "origem exata Netlify",
  );

  const local = await handler(
    new Request("https://function.test.invalid", {
      method: "OPTIONS",
      headers: { origin: "http://localhost:5173" },
    }),
  );
  assert(local.status === 204, "preflight localhost permitido");
  assert(
    local.headers.get("access-control-allow-origin") ===
      "http://localhost:5173",
    "origem exata local",
  );

  const denied = await handler(
    new Request("https://function.test.invalid", {
      method: "OPTIONS",
      headers: { origin: "https://evil.example" },
    }),
  );
  assert(denied.status === 403, "origem não autorizada recusada");
  assert(
    denied.headers.get("access-control-allow-origin") === null,
    "origem não autorizada não recebe CORS",
  );
});

Deno.test("POST valida o bearer e sem job não expõe segredo nem conteúdo", async () => {
  const { handler, calls } = makeHandler();
  const response = await handler(
    new Request("https://function.test.invalid", {
      method: "POST",
      headers: {
        origin: "https://ninho-caiman.netlify.app",
        authorization: "Bearer jwt-test-only",
      },
    }),
  );
  assert(response.status === 200, "POST autenticado");
  assert(
    JSON.stringify(await response.json()) === '{"processados":0}',
    "resposta exata sem job",
  );
  assert(calls[0] === "recuperar_presos", "recupera presos antes da fila");
});

Deno.test("POST inválido não chama worker nem devolve token", async () => {
  const { handler, calls } = makeHandler(false);
  const response = await handler(
    new Request("https://function.test.invalid", {
      method: "POST",
      headers: {
        origin: "https://ninho-caiman.netlify.app",
        authorization: "Bearer jwt-test-only",
      },
    }),
  );
  const body = await response.text();
  assert(response.status === 401, "token inválido");
  assert(!body.includes("jwt-test-only"), "token não vaza na resposta");
  assertIgual(calls.length, 0, "worker não inicia sem usuário");
});

Deno.test("service config adapter scopes every read to the job account", async () => {
  type ConfigPort = WorkerPort & {
    lerConfiguracao(
      accountId: string,
      pecaId: string,
      canal: string,
    ): Promise<{
      publico_geral: string;
      tom_de_voz: string;
      persona_id: string | null;
      personas_rede: Array<{ id: string; nome: string; descricao: string }>;
      identidade: { atualizado_em: string } | null;
    }>;
  };
  const module = await import("./index.ts") as unknown as {
    criarWorkerPort?: (
      url: string,
      secretKey: string,
      fetcher: typeof fetch,
    ) => ConfigPort;
  };
  assert(
    typeof module.criarWorkerPort === "function",
    "service port factory must be exportable for adapter tests",
  );

  const requests: Array<{ url: URL; method: string }> = [];
  const fakeFetch: typeof fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    requests.push({ url, method: init.method ?? "GET" });
    if (url.pathname.endsWith("/accounts")) {
      return Response.json({
        publico_geral: "Público A",
        tom_de_voz: "Tom A",
      });
    }
    if (url.pathname.endsWith("/pecas")) {
      return Response.json({ persona_id: null });
    }
    if (url.pathname.endsWith("/personas")) {
      return Response.json([{
        id: "persona-a",
        nome: "Gestor",
        descricao: "Decide com pouco tempo",
        redes: ["Instagram"],
      }]);
    }
    if (url.pathname.endsWith("/identidade_visual")) {
      return Response.json({
        cor_primaria: "#123456",
        cor_secundaria: "#abcdef",
        fonte_titulo: "Inter",
        fonte_texto: "Inter",
        regras: "",
        logo_path: "account-1/logo.png",
        imagem_path: "account-1/imagem_path.webp",
        atualizado_em: "2026-12-04T00:00:00Z",
      });
    }
    return Response.json({});
  };

  const port = module.criarWorkerPort!(
    "https://supabase.test.invalid",
    "service-key-test",
    fakeFetch,
  );
  const config = await port.lerConfiguracao(
    "account-1",
    "piece-1",
    "Instagram",
  );
  assert(config.publico_geral === "Público A", "lê público da conta");
  assert(config.personas_rede[0]?.nome === "Gestor", "lê persona da rede");
  assert(
    config.identidade?.atualizado_em === "2026-12-04T00:00:00Z",
    "lê timestamp da identidade visual",
  );
  assert(
    requests.every((request) => request.method === "GET"),
    "config reads do not write",
  );
  const accountUrl = requests.find((request) =>
    request.url.pathname.endsWith("/accounts")
  )?.url;
  const pecaUrl = requests.find((request) =>
    request.url.pathname.endsWith("/pecas")
  )?.url;
  const personaUrl = requests.find((request) =>
    request.url.pathname.endsWith("/personas")
  )?.url;
  const identityUrl = requests.find((request) =>
    request.url.pathname.endsWith("/identidade_visual")
  )?.url;
  assert(
    accountUrl?.searchParams.get("id") === "eq.account-1",
    "account id filter",
  );
  assert(pecaUrl?.searchParams.get("id") === "eq.piece-1", "piece id filter");
  assert(
    pecaUrl?.searchParams.get("account_id") === "eq.account-1",
    "piece account filter",
  );
  assert(
    personaUrl?.searchParams.get("account_id") === "eq.account-1",
    "persona account filter",
  );
  assert(
    personaUrl?.searchParams.get("redes")?.includes("Instagram"),
    "persona network filter",
  );
  assert(
    identityUrl?.searchParams.get("account_id") === "eq.account-1",
    "identity account filter",
  );
});

Deno.test("persona de outra conta falha terminal sem fallback de rede", async () => {
  const requests: URL[] = [];
  const fakeFetch: typeof fetch = async (input) => {
    const url = new URL(String(input));
    requests.push(url);
    if (url.pathname.endsWith("/accounts")) {
      return Response.json({ publico_geral: "Público A", tom_de_voz: "Tom A" });
    }
    if (url.pathname.endsWith("/pecas")) {
      return Response.json({ persona_id: "persona-other" });
    }
    if (url.pathname.endsWith("/personas")) return Response.json(null);
    if (url.pathname.endsWith("/identidade_visual")) return Response.json(null);
    return Response.json({});
  };
  const module = await import("./index.ts") as unknown as {
    criarWorkerPort: (
      url: string,
      secretKey: string,
      fetcher: typeof fetch,
    ) => WorkerPort;
  };
  const port = module.criarWorkerPort(
    "https://supabase.test.invalid",
    "service-key-test",
    fakeFetch,
  );
  try {
    await port.lerConfiguracao("account-1", "piece-1", "Instagram");
    throw new Error("persona de outra conta deveria falhar");
  } catch (error) {
    assert(error instanceof Error, "erro esperado");
    assert(
      error.constructor.name === "ConfiguracaoError" &&
        (error as unknown as { final: boolean }).final === true,
      "falha terminal",
    );
  }
  const personaUrl = requests.find((url) => url.pathname.endsWith("/personas"));
  assert(
    personaUrl?.searchParams.get("id") === "eq.persona-other" &&
      personaUrl.searchParams.get("account_id") === "eq.account-1",
    "busca a persona somente na conta do job",
  );
  assert(
    !personaUrl.searchParams.has("redes"),
    "não tenta fallback de persona da rede",
  );
});

function assertIgual<T>(obtido: T, esperado: T, nome: string) {
  if (obtido !== esperado) {
    throw new Error(`${nome}: esperado ${esperado}, obtido ${obtido}`);
  }
}
