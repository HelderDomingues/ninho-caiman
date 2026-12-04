import { geminiTimeoutMs, processarFila } from "./worker.ts";
import type { WorkerJob, WorkerPort } from "./worker.ts";
import type { ConceitoVisual, ContextoGeracao } from "./prompts.ts";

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

const contexto: ContextoGeracao = {
  job: { id: "job-1", tipo: "gerar_texto", entrada: { modo: "tema" } },
  conta: { nome: "Conta teste" },
  peca: {
    id: "peca-1",
    formato_id: "ig_imagem_unica",
    texto_origem: "ia",
    exige_arte: true,
  },
  formato: {
    id: "ig_imagem_unica",
    canal: "Instagram",
    formato: "Imagem única",
    proporcao: "3:4",
    limite_legenda: 2200,
    limite_chamada: 100,
  },
  tema: "Aprovar antes de gastar",
  persona: { nome: "Gestor", descricao: "Pouco tempo" },
  rede: { perfil: "@conta", ajuste: "Tom consultivo" },
  identidade: {
    cor_primaria: "#123456",
    cor_secundaria: "#abcdef",
    fonte_titulo: "Inter",
    fonte_texto: "Inter",
    regras: "Sem logo na arte",
    logo_path: "account/logo.png",
  },
  comentario: null,
  versao_anterior: null,
  visual_ref_path: "",
  conceito: "",
};

const conceito: ConceitoVisual = {
  cena: "Pessoa revisa uma pauta",
  clima: "consultivo",
  cores_da_marca: "azul e branco",
};

function job(
  tipo: WorkerJob["tipo"] = "gerar_texto",
  patch: Partial<WorkerJob> = {},
): WorkerJob {
  return {
    id: "job-1",
    account_id: "account-1",
    tipo,
    status: "rodando",
    peca_id: "peca-1",
    versao_id: "versao-1",
    lote_id: "lote-1",
    tentativas: 1,
    entrada: { modo: tipo === "gerar_imagem" ? "conceito" : "tema" },
    ...patch,
  };
}

function fakePort(options: {
  jobs?: WorkerJob[];
  context?: ContextoGeracao;
  podeGastar?: boolean;
  version?: { n: number; asset_paths: string[] };
  anchor?: { peca_id: string; versao_id: string } | null;
  visualConcept?: ConceitoVisual | null;
  ref?: { bytes: Uint8Array; mimeType: string } | null;
  uploadFails?: boolean;
} = {}) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const uploaded: Array<{ path: string; mimeType: string }> = [];
  const downloads: string[] = [];
  const queue = [...(options.jobs || [])];
  const port: WorkerPort = {
    async rpc(name, args = {}) {
      calls.push({ name, args });
      if (name === "recuperar_presos") return { data: 0, error: null };
      if (name === "pegar_job") {
        return { data: queue.shift() ?? null, error: null };
      }
      if (name === "contexto_geracao") {
        return { data: options.context ?? contexto, error: null };
      }
      if (name === "pode_gastar") {
        return {
          data: {
            ok: options.podeGastar ?? true,
            motivo: "Teto de teste excedido.",
          },
          error: null,
        };
      }
      return { data: null, error: null };
    },
    async lerVersao() {
      return options.version ?? { n: 1, asset_paths: [] };
    },
    async lerConceito() {
      return options.visualConcept ?? conceito;
    },
    async lerAncora() {
      return options.anchor ?? { peca_id: "peca-1", versao_id: "versao-1" };
    },
    async baixarReferencia(path: string) {
      downloads.push(path);
      return options.ref ?? {
        bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
        mimeType: "image/png",
      };
    },
    async enviarImagem(path, _bytes, mimeType) {
      uploaded.push({ path, mimeType });
      if (options.uploadFails) throw new Error("storage error details");
    },
  };
  return { port, calls, uploaded, downloads };
}

const respostaTexto: typeof fetch = async () =>
  Response.json({
    candidates: [{
      content: {
        parts: [{
          text: JSON.stringify({
            chamada: "Aprovar primeiro",
            legenda: "Uma ideia própria, sem fonte externa.",
            texto_alternativo: "Pessoa revisa uma pauta.",
            slides: [],
            visual_conceito: conceito,
            checagem: [
              {
                item: "PT-BR simples, sem travessão",
                ok: true,
                detalhe: "Revisado.",
              },
              {
                item: "Sem fato ou número externo sem fonte",
                ok: true,
                detalhe: "Ideia própria.",
              },
              {
                item: "Coerência com persona e tom",
                ok: true,
                detalhe: "Coerente.",
              },
            ],
          }),
        }],
      },
      finishReason: "STOP",
    }],
    usageMetadata: {
      promptTokenCount: 100,
      candidatesTokenCount: 80,
      thoughtsTokenCount: 10,
    },
  });

const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
const respostaImagem: typeof fetch = async () =>
  Response.json({
    output_image: {
      data: btoa(String.fromCharCode(...pngBytes)),
      mime_type: "image/png",
    },
  });

Deno.test("recupera jobs antes de pegar e retorna somente processados quando fila vazia", async () => {
  const { port, calls } = fakePort();
  const resultado = await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: respostaTexto,
    now: () => 0,
  });
  assertIgual(calls.slice(0, 2).map((call) => call.name), [
    "recuperar_presos",
    "pegar_job",
  ], "ordem da fila");
  assertIgual(resultado, { processados: 0 }, "resposta sem job");
});

Deno.test("texto grava versão, uso e saída interna sem devolver conteúdo", async () => {
  const { port, calls } = fakePort({ jobs: [job()] });
  const logs: Array<Record<string, unknown>> = [];
  const resultado = await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: respostaTexto,
    now: () => 0,
    log: (event) => logs.push(event),
  });
  const nomes = calls.map((call) => call.name);
  assert(nomes.includes("gravar_texto_versao"), "grava texto");
  assert(nomes.includes("registrar_uso"), "registra uso");
  assert(nomes.includes("concluir_job"), "conclui job");
  const uso = calls.find((call) => call.name === "registrar_uso")?.args;
  assertIgual(uso?.p_tokens_entrada, 100, "tokens de entrada");
  assertIgual(uso?.p_tokens_saida, 90, "tokens de saída");
  assertIgual(uso?.p_custo_centavos, 1, "custo real em centavos");
  assertIgual(
    resultado,
    { processados: 1, concluidos: 1, falhas: 0 },
    "resumo seguro",
  );
  assert(
    !JSON.stringify(resultado).includes("Aprovar primeiro"),
    "resposta HTTP não contém texto de job",
  );
  assertIgual(Object.keys(logs[0]).sort(), [
    "duracao_ms",
    "job_id",
    "status",
    "tipo",
  ], "campos permitidos no log");
  assert(
    !JSON.stringify(logs).includes("Aprovar primeiro"),
    "log não contém conteúdo do job",
  );
});

Deno.test("429 e 5xx usam backoff, 402 falha final, sem vazar corpo", async () => {
  for (
    const [status, falhaEsperada] of [
      [429, "falhar_job"],
      [503, "falhar_job"],
      [402, "falhar_job_final"],
    ] as const
  ) {
    const portMock = fakePort({ jobs: [job()] });
    const fetcher: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: { message: "segredo e prompt não devem vazar" },
        }),
        { status },
      );
    await processarFila(portMock.port, {
      apiKey: "chave-falsa-de-teste",
      fetcher,
      now: () => 0,
    });
    const chamadas = portMock.calls.map((call) => call.name);
    assert(
      chamadas.includes(falhaEsperada),
      `HTTP ${status} usa ${falhaEsperada}`,
    );
    assert(
      !chamadas.includes(status === 429 ? "falhar_job_final" : "concluir_job"),
      `HTTP ${status} não conclui`,
    );
    assert(
      !JSON.stringify(portMock.calls).includes("segredo e prompt"),
      "body Gemini não vai ao RPC",
    );
  }
});

Deno.test("texto bloqueado em HTTP 200 vira falha terminal", async () => {
  const { port, calls } = fakePort({ jobs: [job()] });
  const blocked: typeof fetch = async () =>
    Response.json({
      promptFeedback: { blockReason: "SAFETY" },
      candidates: [],
    });
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: blocked,
    now: () => 0,
  });
  assert(
    calls.some((call) => call.name === "falhar_job_final"),
    "bloqueio usa falha final",
  );
});

Deno.test("proporção ausente falha antes de Gemini", async () => {
  const ctx = {
    ...contexto,
    formato: { ...contexto.formato, proporcao: null },
  };
  const { port, calls } = fakePort({
    jobs: [job("gerar_imagem")],
    context: ctx,
  });
  let fetches = 0;
  const fetcher: typeof fetch = async () => {
    fetches++;
    return respostaImagem(new Request("https://fake.test"), {});
  };
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher,
    now: () => 0,
  });
  assertIgual(fetches, 0, "não chama Gemini sem proporção");
  assert(
    calls.some((call) => call.name === "falhar_job_final"),
    "proporção ausente é final",
  );
});

Deno.test("teto de imagem bloqueia Gemini e finaliza sem retentativa", async () => {
  const { port, calls } = fakePort({
    jobs: [job("gerar_imagem")],
    podeGastar: false,
  });
  let fetches = 0;
  const fetcher: typeof fetch = async () => {
    fetches++;
    return Response.json({});
  };
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher,
    now: () => 0,
  });
  assertIgual(fetches, 0, "não chama Gemini acima do teto");
  assert(
    calls.some((call) => call.name === "falhar_job_final"),
    "teto bloqueado é final",
  );
});

Deno.test("teto de texto bloqueia Gemini antes do gasto", async () => {
  const { port, calls } = fakePort({ jobs: [job()], podeGastar: false });
  let fetches = 0;
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: async () => {
      fetches++;
      return Response.json({});
    },
    now: () => 0,
  });
  assertIgual(fetches, 0, "não chama Gemini quando o preflight falha");
  assert(
    calls.some((call) => call.name === "falhar_job_final"),
    "texto sem orçamento é falha final",
  );
});

Deno.test("JSON inválido registra uso descartado e falha o job", async () => {
  const { port, calls } = fakePort({ jobs: [job()] });
  const invalidJson: typeof fetch = async () =>
    Response.json({
      candidates: [{
        content: { parts: [{ text: "{json inválido" }] },
        finishReason: "STOP",
      }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
    });
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: invalidJson,
    now: () => 0,
  });
  const uso = calls.find((call) => call.name === "registrar_uso")?.args;
  assertIgual(uso?.p_descartada, true, "resposta inválida é descartada");
  assert(
    calls.some((call) => call.name === "falhar_job"),
    "JSON inválido usa falha da fila",
  );
});

Deno.test("arte usa path com job id, MIME dos bytes e registra 19 centavos", async () => {
  const { port, calls, uploaded } = fakePort({ jobs: [job("gerar_imagem")] });
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: respostaImagem,
    now: () => 0,
  });
  assertIgual(
    uploaded[0].path,
    "account-1/peca-1/v1/arte-job-1.png",
    "path da arte",
  );
  assertIgual(uploaded[0].mimeType, "image/png", "MIME real");
  const uso = calls.find((call) => call.name === "registrar_uso")?.args;
  assertIgual(uso?.p_etapa, "imagem", "etapa");
  assertIgual(uso?.p_custo_centavos, 19, "custo");
  assertIgual(uso?.p_descartada, false, "imagem anexada");
  assert(
    calls.some((call) => call.name === "gravar_arte_versao"),
    "grava path na versão",
  );
});

Deno.test("tipo do arquivo vem dos bytes, não do MIME declarado", async () => {
  const { port, uploaded } = fakePort({ jobs: [job("gerar_imagem")] });
  const fetcher: typeof fetch = async () =>
    Response.json({
      output_image: {
        data: btoa(String.fromCharCode(...pngBytes)),
        mime_type: "image/jpeg",
      },
    });
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher,
    now: () => 0,
  });
  assertIgual(
    uploaded[0].path,
    "account-1/peca-1/v1/arte-job-1.png",
    "extensão dos bytes",
  );
  assertIgual(uploaded[0].mimeType, "image/png", "MIME dos bytes");
});

Deno.test("imagem retornada mas upload falho registra custo descartado", async () => {
  const { port, calls } = fakePort({
    jobs: [job("gerar_imagem")],
    uploadFails: true,
  });
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: respostaImagem,
    now: () => 0,
  });
  const uso = calls.find((call) => call.name === "registrar_uso")?.args;
  assertIgual(uso?.p_descartada, true, "marcada descartada");
  assert(
    calls.some((call) => call.name === "falhar_job"),
    "falha de upload usa backoff",
  );
});

Deno.test("payload de imagem inválido ainda registra custo descartado", async () => {
  const { port, calls } = fakePort({ jobs: [job("gerar_imagem")] });
  const invalidImage: typeof fetch = async () =>
    Response.json({
      output_image: { data: "não-base64", mime_type: "image/png" },
    });
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: invalidImage,
    now: () => 0,
  });
  const usage = calls.find((call) => call.name === "registrar_uso")?.args;
  assertIgual(usage?.p_descartada, true, "payload inválido é descartado");
  assert(
    calls.some((call) => call.name === "falhar_job_final"),
    "payload inválido termina o job",
  );
});

Deno.test("modo família baixa a referência da mesma conta e envia junto ao prompt", async () => {
  const familyContext: ContextoGeracao = {
    ...contexto,
    job: { ...contexto.job, entrada: { modo: "familia" } },
    visual_ref_path: "account-1/anchor/v1/ref.png",
  };
  const { port, downloads } = fakePort({
    jobs: [job("gerar_imagem", { entrada: { modo: "familia" } })],
    context: familyContext,
  });
  const bodies: Record<string, unknown>[] = [];
  const fetcher: typeof fetch = async (_input, init = {}) => {
    bodies.push(JSON.parse(String(init.body)));
    return Response.json({
      output_image: {
        data: btoa(String.fromCharCode(...pngBytes)),
        mime_type: "image/png",
      },
    });
  };
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher,
    now: () => 0,
  });
  assertIgual(
    downloads,
    ["account-1/anchor/v1/ref.png"],
    "caminho de referência",
  );
  assert(
    (bodies[0]?.input as unknown[])?.length === 2,
    "requisição inclui texto e imagem de referência",
  );
});

Deno.test("nunca baixa referência que pertence a outra conta", async () => {
  const crossAccount: ContextoGeracao = {
    ...contexto,
    job: { ...contexto.job, entrada: { modo: "familia" } },
    visual_ref_path: "account-other/anchor/v1/ref.png",
  };
  const { port, downloads, calls } = fakePort({
    jobs: [job("gerar_imagem", { entrada: { modo: "familia" } })],
    context: crossAccount,
  });
  let fetches = 0;
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: async () => {
      fetches++;
      return Response.json({});
    },
    now: () => 0,
  });
  assertIgual(downloads.length, 0, "não baixa imagem de outra conta");
  assertIgual(fetches, 0, "não chama Gemini com referência de outra conta");
  assert(
    calls.some((call) => call.name === "falhar_job_final"),
    "caminho cruzado é falha final",
  );
});

Deno.test("referência com assinatura inválida falha antes do Gemini", async () => {
  const familyContext: ContextoGeracao = {
    ...contexto,
    job: { ...contexto.job, entrada: { modo: "familia" } },
    visual_ref_path: "account-1/anchor/v1/ref.png",
  };
  const { port, calls } = fakePort({
    jobs: [job("gerar_imagem", { entrada: { modo: "familia" } })],
    context: familyContext,
    ref: { bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png" },
  });
  let fetches = 0;
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: async () => {
      fetches++;
      return Response.json({});
    },
    now: () => 0,
  });
  assertIgual(fetches, 0, "não gera com referência inválida");
  assert(
    calls.some((call) => call.name === "falhar_job_final"),
    "referência inválida é final",
  );
});

Deno.test("reusa arte da mesma job id sem chamar Gemini", async () => {
  const existing = "account-1/peca-1/v1/arte-job-1.png";
  const { port, calls } = fakePort({
    jobs: [job("gerar_imagem")],
    version: { n: 1, asset_paths: [existing] },
  });
  let fetches = 0;
  const fetcher: typeof fetch = async () => {
    fetches++;
    return Response.json({});
  };
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher,
    now: () => 0,
  });
  assertIgual(fetches, 0, "não repete chamada de imagem");
  assert(
    calls.some((call) => call.name === "concluir_job"),
    "conclui job com arte existente",
  );
});

Deno.test("processa no máximo três jobs por requisição", async () => {
  const jobs = [0, 1, 2, 3].map((i) =>
    job("gerar_texto", {
      id: `job-${i}`,
      versao_id: `versao-${i}`,
    })
  );
  const { port, calls } = fakePort({ jobs });
  const resultado = await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: respostaTexto,
    now: () => 0,
  });
  assertIgual(resultado.processados, 3, "limite de jobs");
  assertIgual(
    calls.filter((call) => call.name === "pegar_job").length,
    3,
    "limite de claims",
  );
});

Deno.test("não pega job novo ao completar o limite de 40 segundos", async () => {
  const { port, calls } = fakePort({ jobs: [job()] });
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: respostaTexto,
    startedAt: 0,
    now: () => 40_000,
  });
  assert(
    !calls.some((call) => call.name === "pegar_job"),
    "fila não é consultada após 40s",
  );
});

Deno.test("timeout Gemini reserva tempo para finalizar dentro do orçamento", () => {
  assertIgual(geminiTimeoutMs(0, 0), 60_000, "timeout máximo");
  assertIgual(
    geminiTimeoutMs(0, 39_000),
    51_000,
    "timeout reduzido pelo orçamento",
  );
  assertIgual(geminiTimeoutMs(0, 90_000), 0, "não inicia chamada sem reserva");
});
