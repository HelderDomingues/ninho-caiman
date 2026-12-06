import {
  chamarGeminiImagem,
  chamarGeminiTexto,
  GeminiError,
  MODELOS_GEMINI,
} from "./gemini.ts";

function assert(condicao: unknown, nome: string): asserts condicao {
  if (!condicao) throw new Error(nome);
}

function assertIgual<T>(obtido: T, esperado: T, nome: string) {
  if (JSON.stringify(obtido) !== JSON.stringify(esperado)) {
    throw new Error(
      `${nome}: esperado ${JSON.stringify(esperado)}, obtido ${
        JSON.stringify(obtido)
      }`,
    );
  }
}

Deno.test("texto usa o endpoint documentado, JSON Schema e usageMetadata", async () => {
  const chamadas: Array<{ url: string; init: RequestInit }> = [];
  const fetcher: typeof fetch = async (input, init = {}) => {
    chamadas.push({ url: String(input), init });
    return Response.json({
      candidates: [{
        content: { parts: [{ text: '{"chamada":"ok"}' }] },
        finishReason: "STOP",
      }],
      usageMetadata: {
        promptTokenCount: 10,
        candidatesTokenCount: 5,
        thoughtsTokenCount: 2,
      },
    });
  };

  const resultado = await chamarGeminiTexto(
    "pedido de teste",
    "chave-falsa-de-teste",
    fetcher,
    1000,
  );
  const chamada = chamadas[0];
  assert(chamada, "fetch deve ser chamada");
  assert(
    chamada.url.endsWith(
      "/v1beta/models/gemini-3.5-flash-lite:generateContent",
    ),
    "URL de texto",
  );
  const headers = new Headers(chamada.init.headers);
  assertIgual(
    headers.get("x-goog-api-key"),
    "chave-falsa-de-teste",
    "header Gemini",
  );
  assert(
    !String(chamada.init.body).includes("chave-falsa-de-teste"),
    "chave não vai no body",
  );
  const body = JSON.parse(String(chamada.init.body));
  assertIgual(
    body.generationConfig.responseFormat.text.mimeType,
    "APPLICATION_JSON",
    "formato JSON",
  );
  assertIgual(
    body.generationConfig.responseFormat.text.schema.type,
    "object",
    "schema de resposta",
  );
  assertIgual(resultado.texto, '{"chamada":"ok"}', "texto retornado");
  assertIgual(resultado.usage, {
    promptTokenCount: 10,
    candidatesTokenCount: 5,
    thoughtsTokenCount: 2,
  }, "usageMetadata");
});

Deno.test("chamada Gemini recebe sinal externo para permitir parar o job", async () => {
  const controller = new AbortController();
  let interrompida = false;
  const fetcher: typeof fetch = (_input, init = {}) => new Promise((_resolve, reject) => {
    init.signal?.addEventListener("abort", () => {
      interrompida = true;
      reject(new DOMException("Interrompido", "AbortError"));
    }, { once: true });
  });
  const chamada = chamarGeminiTexto("pedido", "chave-falsa", fetcher, 5000, controller.signal);
  controller.abort();
  try {
    await chamada;
  } catch {
    assert(interrompida, "sinal chegou ao fetch");
  }
  assert(interrompida, "fetch encerrou pela interrupção");
});

Deno.test("erros 429, 402, 401 e 403 viram categorias seguras sem corpo bruto", async () => {
  const fetchStatus = (status: number): typeof fetch => async () =>
    new Response(
      JSON.stringify({ error: { message: "conteúdo bruto confidencial" } }),
      { status },
    );

  for (
    const [status, categoria] of [
      [429, "retryable"],
      [503, "retryable"],
      [402, "payment"],
      [401, "auth"],
      [403, "auth"],
    ] as const
  ) {
    try {
      await chamarGeminiTexto(
        "pedido",
        "chave-falsa-de-teste",
        fetchStatus(status),
        1000,
      );
      throw new Error(`HTTP ${status} deveria falhar`);
    } catch (error) {
      assert(
        error instanceof GeminiError,
        `HTTP ${status} deve gerar GeminiError`,
      );
      assertIgual(error.categoria, categoria, `categoria HTTP ${status}`);
      assert(
        !error.message.includes("conteúdo bruto confidencial"),
        "body externo não deve vazar",
      );
      assert(
        !error.message.includes("chave-falsa-de-teste"),
        "chave não deve vazar",
      );
    }
  }
});

Deno.test("bloqueio safety retornado em HTTP 200 é erro final", async () => {
  const fetcher: typeof fetch = async () =>
    Response.json({
      promptFeedback: { blockReason: "SAFETY" },
      candidates: [],
      usageMetadata: { promptTokenCount: 21, candidatesTokenCount: 0 },
    });
  try {
    await chamarGeminiTexto("pedido", "chave-falsa-de-teste", fetcher, 1000);
    throw new Error("bloqueio deveria falhar");
  } catch (error) {
    assert(error instanceof GeminiError, "deve ser GeminiError");
    assertIgual(error.categoria, "blocked", "categoria safety");
    assertIgual(
      error.usage?.promptTokenCount,
      21,
      "preserva tokens do bloqueio",
    );
  }
});

Deno.test("imagem usa Interactions, 1K e envia referência somente quando fornecida", async () => {
  const payloads: Record<string, unknown>[] = [];
  const requests: Array<{ url: string; headers: Headers }> = [];
  const fetcher: typeof fetch = async (input, init = {}) => {
    requests.push({ url: String(input), headers: new Headers(init.headers) });
    payloads.push(JSON.parse(String(init.body)));
    return Response.json({
      output_image: { data: btoa("fake-png"), mime_type: "image/png" },
    });
  };
  const reference = {
    bytes: new Uint8Array([1, 2, 3]),
    mimeType: "image/jpeg",
  };

  const conceito = await chamarGeminiImagem(
    "prompt conceito",
    "3:4",
    "chave-falsa-de-teste",
    fetcher,
    1000,
  );
  const familia = await chamarGeminiImagem(
    "prompt família",
    "3:4",
    "chave-falsa-de-teste",
    fetcher,
    1000,
    [reference],
  );
  assertIgual(payloads.length, 2, "duas chamadas simuladas");
  assert(
    requests.every((request) =>
      request.url ===
        "https://generativelanguage.googleapis.com/v1beta/interactions"
    ),
    "endpoint de imagem",
  );
  assertIgual(
    requests[0].headers.get("x-goog-api-key"),
    "chave-falsa-de-teste",
    "header de API key",
  );
  assertIgual(
    requests[0].headers.get("Api-Revision"),
    "2026-05-20",
    "revisão documentada",
  );
  assert(
    !requests[0].url.includes("chave-falsa-de-teste"),
    "chave não vai na URL",
  );
  assert(
    !String(payloads[0]).includes("chave-falsa-de-teste"),
    "chave não vai no payload",
  );
  assertIgual(payloads[0].model, "gemini-nano-banana-2.1", "modelo imagem");
  assertIgual(payloads[0].store, false, "Interactions não armazena interação");
  assertIgual(payloads[0].response_format, {
    type: "image",
    mime_type: "image/jpeg",
    aspect_ratio: "3:4",
    image_size: "1K",
  }, "formato e tamanho imagem");
  assertIgual(
    (payloads[0].input as unknown[]).length,
    1,
    "conceito só envia texto",
  );
  assertIgual(
    (payloads[1].input as unknown[]).length,
    2,
    "família envia texto e imagem",
  );
  assertIgual(
    (payloads[1].input as Array<Record<string, unknown>>)[1].mime_type,
    "image/jpeg",
    "referência JPEG mantém o MIME de entrada",
  );
  assertIgual(familia.bytes.length, 8, "base64 decodificado");
  assertIgual(conceito.reportedMimeType, "image/png", "mime reportado");
});

Deno.test("imagem aceita duas referências na ordem enviada e lê usage", async () => {
  let payload: Record<string, unknown> = {};
  const fetcher: typeof fetch = async (_input, init = {}) => {
    payload = JSON.parse(String(init.body));
    return Response.json({
      output_image: { data: btoa("fake-png"), mime_type: "image/png" },
      usage: { total_input_tokens: 321 },
    });
  };
  const primeira = { bytes: new Uint8Array([1]), mimeType: "image/png" };
  const segunda = { bytes: new Uint8Array([2]), mimeType: "image/webp" };
  const resultado = await chamarGeminiImagem(
    "prompt",
    "1:1",
    "chave-falsa-de-teste",
    fetcher,
    1000,
    [primeira, segunda],
  );
  const input = payload.input as Array<Record<string, unknown>>;
  assertIgual(input.length, 3, "texto e duas imagens");
  assertIgual(input[1].mime_type, "image/png", "primeira referência");
  assertIgual(input[2].mime_type, "image/webp", "segunda referência");
  assertIgual(resultado.totalInputTokens, 321, "usage de entrada");
});

Deno.test("timeout interrompe fetch externo em vez de esperar indefinidamente", async () => {
  let viuAbort = false;
  const fetcher: typeof fetch = (_input, init = {}) =>
    new Promise((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => {
        viuAbort = true;
        reject(new DOMException("aborted", "AbortError"));
      }, { once: true });
    });
  try {
    await chamarGeminiTexto("pedido", "chave-falsa-de-teste", fetcher, 5);
    throw new Error("timeout deveria falhar");
  } catch (error) {
    assert(error instanceof GeminiError, "timeout deve ser GeminiError");
    assertIgual(error.categoria, "retryable", "timeout retryable");
    assert(viuAbort, "AbortController deve interromper fetch");
  }
});

Deno.test("timeout cobre também a leitura do corpo da resposta", async () => {
  let viuAbort = false;
  const fetcher: typeof fetch = async (_input, init = {}) =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          init.signal?.addEventListener("abort", () => {
            viuAbort = true;
            controller.error(new DOMException("aborted", "AbortError"));
          }, { once: true });
        },
      }),
      { status: 200 },
    );
  try {
    await chamarGeminiTexto("pedido", "chave-falsa-de-teste", fetcher, 5);
    throw new Error("timeout no body deveria falhar");
  } catch (error) {
    assert(
      error instanceof GeminiError,
      "timeout do body deve ser GeminiError",
    );
    assertIgual(error.categoria, "retryable", "timeout do body retryable");
    assert(viuAbort, "AbortController deve interromper leitura do body");
  }
});

Deno.test("imagem ausente em resposta 200 vira erro sem expor o body", async () => {
  const fetcher: typeof fetch = async () =>
    Response.json({ output_text: "texto privado do provedor" });
  try {
    await chamarGeminiImagem(
      "prompt",
      "1:1",
      "chave-falsa-de-teste",
      fetcher,
      1000,
    );
    throw new Error("resposta sem imagem deveria falhar");
  } catch (error) {
    assert(error instanceof GeminiError, "deve ser GeminiError");
    assertIgual(error.categoria, "invalid", "categoria sem imagem");
    assert(
      !error.message.includes("texto privado do provedor"),
      "body não deve vazar",
    );
  }
});

Deno.test("resposta com imagem inválida sinaliza que a API retornou imagem", async () => {
  const fetcher: typeof fetch = async () =>
    Response.json({
      output_image: { data: "não-base64", mime_type: "image/png" },
    });
  try {
    await chamarGeminiImagem(
      "prompt",
      "1:1",
      "chave-falsa-de-teste",
      fetcher,
      1000,
    );
    throw new Error("base64 inválido deveria falhar");
  } catch (error) {
    assert(error instanceof GeminiError, "deve ser GeminiError");
    assert(
      error.imageReturned,
      "a resposta indica que a API devolveu payload de imagem",
    );
  }
});

Deno.test("IDs de modelo usados são os IDs exatos da documentação oficial", () => {
  assertIgual(MODELOS_GEMINI.texto, "gemini-3.5-flash-lite", "ID texto");
  assertIgual(MODELOS_GEMINI.imagem, "gemini-nano-banana-2.1", "ID imagem");
});

Deno.test("HTTP 400 INVALID_ARGUMENT é requisição inválida, não bloqueio", async () => {
  const fetcher: typeof fetch = () =>
    Promise.resolve(Response.json({
      error: {
        code: 400,
        status: "INVALID_ARGUMENT",
        message: "Request contains an invalid argument.",
      },
    }, { status: 400 }));
  try {
    await chamarGeminiImagem(
      "prompt",
      "3:4",
      "chave-falsa-de-teste",
      fetcher,
      1000,
    );
    throw new Error("400 deveria falhar");
  } catch (error) {
    assert(error instanceof GeminiError, "deve ser GeminiError");
    assertIgual(error.categoria, "invalid", "400 não é bloqueio");
    assertIgual(error.httpStatus, 400, "http status");
    assertIgual(error.geminiStatus, "INVALID_ARGUMENT", "gemini status");
    assertIgual(
      error.message,
      "Solicitação recusada pelo Gemini (400 INVALID_ARGUMENT): Request contains an invalid argument.",
      "mensagem final do job",
    );
  }
});

Deno.test("HTTP 400 FAILED_PRECONDITION mantém o status no texto", async () => {
  const fetcher: typeof fetch = () =>
    Promise.resolve(Response.json({
      error: {
        code: 400,
        status: "FAILED_PRECONDITION",
        message: "Imagem de referência em formato não suportado.",
      },
    }, { status: 400 }));
  try {
    await chamarGeminiTexto(
      "pedido",
      "chave-falsa-de-teste",
      fetcher,
      1000,
    );
    throw new Error("400 deveria falhar");
  } catch (error) {
    assert(error instanceof GeminiError, "deve ser GeminiError");
    assertIgual(error.categoria, "invalid", "categoria pré-condição");
    assertIgual(error.httpStatus, 400, "http status");
    assertIgual(
      error.geminiStatus,
      "FAILED_PRECONDITION",
      "gemini status",
    );
    assert(
      error.message.includes("400 FAILED_PRECONDITION"),
      "status no texto do erro",
    );
  }
});

Deno.test("imagem lê o último bloco image do último step model_output", async () => {
  let payload: Record<string, unknown> = {};
  const fetcher: typeof fetch = (_input, init = {}) => {
    payload = JSON.parse(String(init.body));
    return Promise.resolve(Response.json({
      usage: { total_input_tokens: 42 },
      steps: [
        {
          type: "model_output",
          content: [
            { type: "text", text: "rascunho" },
            { type: "image", data: btoa("primeira"), mime_type: "image/png" },
          ],
        },
        {
          type: "model_output",
          content: [
            { type: "image", data: btoa("segunda"), mime_type: "image/webp" },
          ],
        },
      ],
    }));
  };
  const resultado = await chamarGeminiImagem(
    "prompt",
    "1:1",
    "chave-falsa-de-teste",
    fetcher,
    1000,
  );
  assertIgual(payload.model, "gemini-nano-banana-2.1", "modelo imagem");
  assertIgual(
    new TextDecoder().decode(resultado.bytes),
    "segunda",
    "último bloco image",
  );
  assertIgual(resultado.reportedMimeType, "image/webp", "mime do bloco");
  assertIgual(resultado.totalInputTokens, 42, "tokens continuam lidos");
});

Deno.test("steps sem image ainda aceitam output_image legado", async () => {
  const fetcher: typeof fetch = () =>
    Promise.resolve(Response.json({
      steps: [{
        type: "model_output",
        content: [{ type: "text", text: "sem imagem" }],
      }],
      output_image: { data: btoa("legado"), mime_type: "image/png" },
    }));
  const resultado = await chamarGeminiImagem(
    "prompt",
    "1:1",
    "chave-falsa-de-teste",
    fetcher,
    1000,
  );
  assertIgual(
    new TextDecoder().decode(resultado.bytes),
    "legado",
    "fallback legado",
  );
});

Deno.test("steps sem image e sem legado vira resposta inválida", async () => {
  const fetcher: typeof fetch = () =>
    Promise.resolve(Response.json({
      steps: [{
        type: "model_output",
        content: [{ type: "text", text: "texto privado" }],
      }],
    }));
  try {
    await chamarGeminiImagem(
      "prompt",
      "1:1",
      "chave-falsa-de-teste",
      fetcher,
      1000,
    );
    throw new Error("resposta sem imagem deveria falhar");
  } catch (error) {
    assert(error instanceof GeminiError, "deve ser GeminiError");
    assertIgual(error.categoria, "invalid", "categoria sem imagem");
    assertIgual(
      error.message,
      "Resposta inválida do Gemini.",
      "mensagem sem imagem",
    );
  }
});

Deno.test("bloqueio em HTTP 200 traz o motivo de segurança", async () => {
  const casos: Array<{ corpo: Record<string, unknown>; motivo: string }> = [
    {
      corpo: { promptFeedback: { blockReason: "SAFETY" } },
      motivo: "SAFETY",
    },
    {
      corpo: { promptFeedback: { blockReason: "OTHER" } },
      motivo: "OTHER",
    },
    {
      corpo: { candidates: [{ finishReason: "IMAGE_SAFETY" }] },
      motivo: "IMAGE_SAFETY",
    },
    {
      corpo: {
        steps: [{
          type: "model_output",
          content: [],
          finish_reason: "PROHIBITED_CONTENT",
        }],
      },
      motivo: "PROHIBITED_CONTENT",
    },
    {
      corpo: {
        steps: [{ type: "model_output", content: [], status: "BLOCKED" }],
      },
      motivo: "BLOCKED",
    },
  ];
  for (const caso of casos) {
    const fetcher: typeof fetch = () =>
      Promise.resolve(Response.json(caso.corpo));
    try {
      await chamarGeminiImagem(
        "prompt",
        "1:1",
        "chave-falsa-de-teste",
        fetcher,
        1000,
      );
      throw new Error(`bloqueio ${caso.motivo} deveria falhar`);
    } catch (error) {
      assert(error instanceof GeminiError, "deve ser GeminiError");
      assertIgual(error.categoria, "blocked", `categoria ${caso.motivo}`);
      assertIgual(
        error.message,
        `Conteúdo bloqueado pelo Gemini (${caso.motivo}).`,
        `mensagem ${caso.motivo}`,
      );
    }
  }
});

Deno.test("detalhe do Gemini mascara chave, remove e-mail e corta em 160", async () => {
  const chave = "AIzaSyFAKE1234567890abcdefghij";
  const prompt = "prompt privado";
  const detalhe = `${chave} fale com pessoa@example.com ${prompt} ${
    "x".repeat(300)
  }`;
  const fetcher: typeof fetch = () =>
    Promise.resolve(Response.json({
      error: {
        code: 400,
        status: "INVALID_ARGUMENT",
        message: detalhe,
      },
    }, { status: 400 }));
  try {
    await chamarGeminiTexto(
      prompt,
      "chave-falsa-de-teste",
      fetcher,
      1000,
    );
    throw new Error("400 deveria falhar");
  } catch (error) {
    assert(error instanceof GeminiError, "deve ser GeminiError");
    assert(error.detalhe !== null, "detalhe presente");
    assert(error.detalhe.includes("[chave]"), "chave mascarada");
    assert(
      !error.detalhe.includes(chave),
      "chave original não aparece",
    );
    assert(
      !error.detalhe.includes("pessoa@example.com"),
      "e-mail removido",
    );
    assert(!error.detalhe.includes(prompt), "prompt removido");
    assert(
      error.detalhe.length <= 160,
      "detalhe limitado a 160 caracteres",
    );
    assert(
      error.message.length <= 300,
      "mensagem limitada a 300 caracteres",
    );
  }
});

Deno.test("detalhe de erro remove base64 enviado como imagem de referência", async () => {
  const base64 = btoa("imagem privada");
  const fetcher: typeof fetch = () =>
    Promise.resolve(Response.json({
      error: {
        code: 400,
        status: "INVALID_ARGUMENT",
        message: `imagem recusada: ${base64}`,
      },
    }, { status: 400 }));
  try {
    await chamarGeminiImagem(
      "prompt",
      "1:1",
      "chave-falsa-de-teste",
      fetcher,
      1000,
      [{
        bytes: new TextEncoder().encode("imagem privada"),
        mimeType: "image/png",
      }],
    );
    throw new Error("400 deveria falhar");
  } catch (error) {
    assert(error instanceof GeminiError, "deve ser GeminiError");
    assert(!error.message.includes(base64), "base64 não vai à mensagem do job");
    assert(!error.detalhe?.includes(base64), "base64 não vai ao detalhe");
  }
});
