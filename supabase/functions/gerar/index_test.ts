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

function assertIgual<T>(obtido: T, esperado: T, nome: string) {
  if (obtido !== esperado) {
    throw new Error(`${nome}: esperado ${esperado}, obtido ${obtido}`);
  }
}
