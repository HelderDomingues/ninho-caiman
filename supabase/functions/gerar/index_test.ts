import { createGenerateHandler, criarWorkerPort } from "./index.ts";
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

Deno.test("OPTIONS permite a origem pública e os endereços locais previstos", async () => {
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

  const localLoopback = await handler(
    new Request("https://function.test.invalid", {
      method: "OPTIONS",
      headers: { origin: "http://127.0.0.1:5173" },
    }),
  );
  assert(localLoopback.status === 204, "preflight loopback permitido");
  assert(
    localLoopback.headers.get("access-control-allow-origin") ===
      "http://127.0.0.1:5173",
    "origem exata loopback local",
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

const conceitoCompleto = {
  cena: "Pessoa revisa uma pauta",
  clima: "consultivo",
  cores_da_marca: "azul e branco",
};

function portComJobs(
  responder: (url: URL) => Response | Promise<Response>,
) {
  const urls: URL[] = [];
  const fetcher: typeof fetch = async (input) => {
    const url = new URL(String(input));
    urls.push(url);
    return await responder(url);
  };
  return {
    port: criarWorkerPort(
      "https://supabase.test.invalid",
      "service-key-test",
      fetcher,
    ),
    urls,
  };
}

Deno.test("lerConceito aceita a linha devolvida como objeto unico", async () => {
  const { port } = portComJobs(() =>
    Response.json({ saida: { visual_conceito: conceitoCompleto } })
  );
  const lido = await port.lerConceito("peca-1", "versao-1");
  assert(lido.conceito?.cena === conceitoCompleto.cena, "cena lida");
  assert(lido.conceito?.clima === conceitoCompleto.clima, "clima lido");
  assert(
    lido.conceito?.cores_da_marca === conceitoCompleto.cores_da_marca,
    "cores lidas",
  );
});

Deno.test("lerConceito aceita a linha devolvida como array", async () => {
  const { port } = portComJobs(() =>
    Response.json([{ saida: { visual_conceito: conceitoCompleto } }])
  );
  const lido = await port.lerConceito("peca-1", "versao-1");
  assert(lido.conceito?.cena === conceitoCompleto.cena, "cena do array");
});

Deno.test("lerConceito aceita saida gravada como string JSON", async () => {
  const { port } = portComJobs(() =>
    Response.json([{
      saida: JSON.stringify({ visual_conceito: conceitoCompleto }),
    }])
  );
  const lido = await port.lerConceito("peca-1", "versao-1");
  assert(lido.conceito?.cena === conceitoCompleto.cena, "parse tolerante");
});

Deno.test("lerConceito registra o codigo do erro da consulta", async () => {
  const { port } = portComJobs(() =>
    Response.json(
      { code: "42501", message: "permission denied for table jobs" },
      { status: 403 },
    )
  );
  const lido = await port.lerConceito("peca-1", "versao-1");
  assert(lido.conceito === null, "sem conceito no erro");
  assertIgual(lido.motivo, "erro_consulta:42501", "motivo do erro");
  assert(!JSON.stringify(lido).includes("permission"), "sem texto cru do banco");
});

Deno.test("lerConceito distingue ausencia de job de texto ok", async () => {
  const { port } = portComJobs(() => Response.json(null));
  const lido = await port.lerConceito("peca-1", "versao-1");
  assert(lido.conceito === null, "sem conceito");
  assertIgual(lido.motivo, "sem_job_texto_ok", "motivo de ausencia");
});

Deno.test("lerConceito aponta o campo faltando no conceito", async () => {
  const { port } = portComJobs(() =>
    Response.json([{
      saida: { visual_conceito: { cena: "cena", clima: "clima" } },
    }])
  );
  const lido = await port.lerConceito("peca-1", "versao-1");
  assert(lido.conceito === null, "conceito incompleto");
  assertIgual(
    lido.motivo,
    "campo_faltando:cores_da_marca",
    "campo faltando",
  );
});

Deno.test("lerConceito filtra peca, versao, tipo, status e limita a 1", async () => {
  const { port, urls } = portComJobs(() => Response.json([]));
  await port.lerConceito("peca-1", "versao-1");
  const url = urls[0];
  assert(url instanceof URL, "uma consulta a jobs");
  assertIgual(url.searchParams.get("peca_id"), "eq.peca-1", "filtro peca");
  assertIgual(
    url.searchParams.get("versao_id"),
    "eq.versao-1",
    "filtro versao",
  );
  assertIgual(url.searchParams.get("tipo"), "eq.gerar_texto", "filtro tipo");
  assertIgual(url.searchParams.get("status"), "eq.ok", "filtro status");
  assertIgual(url.searchParams.get("order"), "criado_em.desc", "ordem");
  assertIgual(url.searchParams.get("limit"), "1", "limite");
});

function assertIgual<T>(obtido: T, esperado: T, nome: string) {
  if (obtido !== esperado) {
    throw new Error(`${nome}: esperado ${esperado}, obtido ${obtido}`);
  }
}
