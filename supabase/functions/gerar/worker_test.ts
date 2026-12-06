import { ConfiguracaoError, geminiTimeoutMs, processarFila } from "./worker.ts";
import type {
  ConceitoDaFonte,
  ConceitoLido,
  ConfiguracaoGeracao,
  IdentidadeGeracao,
  WorkerJob,
  WorkerPort,
} from "./worker.ts";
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
  visualConcept?: ConceitoLido | ConceitoDaFonte | null;
  ref?: { bytes: Uint8Array; mimeType: string } | null;
  config?: ConfiguracaoGeracao;
  identity?: IdentidadeGeracao | null;
  support?: { bytes: Uint8Array; mimeType: string } | null;
  uploadFails?: boolean;
  jobStatus?: () => string | null;
} = {}) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const uploaded: Array<{ path: string; mimeType: string }> = [];
  const downloads: string[] = [];
  const apoioDownloads: Array<{ path: string; timeoutMs: number }> = [];
  const queue = [...(options.jobs || [])];
  const baseContext = options.context ?? contexto;
  const defaultIdentity: IdentidadeGeracao | null = baseContext.identidade
    ? {
      ...baseContext.identidade,
      imagem_path: "",
      atualizado_em: "2026-12-04T00:00:00Z",
    }
    : null;
  const port: WorkerPort = {
    async lerStatusJob() {
      return options.jobStatus?.() ?? "rodando";
    },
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
    async lerConfiguracao() {
      return options.config ?? {
        publico_geral: "Donos de pequenas empresas",
        tom_de_voz: "Direto e acolhedor",
        persona_id: null,
        persona: null,
        personas_rede: [],
        identidade: options.identity === undefined
          ? defaultIdentity
          : options.identity,
      };
    },
    async lerIdentidadeVisual() {
      return options.identity === undefined
        ? defaultIdentity
        : options.identity;
    },
    async baixarReferencia(path: string) {
      downloads.push(path);
      return options.ref ?? {
        bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
        mimeType: "image/png",
      };
    },
    async baixarImagemApoio(path: string, timeoutMs: number) {
      apoioDownloads.push({ path, timeoutMs });
      return options.support ?? null;
    },
    async enviarImagem(path, _bytes, mimeType) {
      uploaded.push({ path, mimeType });
      if (options.uploadFails) throw new Error("storage error details");
    },
  };
  return { port, calls, uploaded, downloads, apoioDownloads };
}

const respostaTexto: typeof fetch = async () =>
  Response.json({
    candidates: [{
      content: {
        parts: [{
          text: JSON.stringify({
            persona: "",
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
              {
                item: "Regras da marca",
                ok: true,
                detalhe: "Regras respeitadas.",
              },
              {
                item: "Público e tom gerais",
                ok: true,
                detalhe: "Aderente.",
              },
              {
                item: "Ajuste da rede",
                ok: true,
                detalhe: "Aderente.",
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

Deno.test("ajuste de texto preserva o conceito visual anterior", async () => {
  const conceitoAnterior = { cena: "Mesa organizada", clima: "calmo", cores_da_marca: "azul" };
  const { port, calls } = fakePort({
    jobs: [job("gerar_texto", {
      entrada: { modo: "ajuste", alvo: "texto", conceito_versao_id: "versao-anterior" },
    })],
    visualConcept: { conceito: conceitoAnterior },
  });
  await processarFila(port, { apiKey: "chave-falsa", fetcher: respostaTexto });
  const concluiu = calls.find((call) => call.name === "concluir_job");
  const saida = concluiu?.args.p_saida as Record<string, unknown>;
  assertIgual(saida.visual_conceito, conceitoAnterior, "conceito anterior preservado");
});

Deno.test("parar job aborta Gemini e não conta a parada como falha", async () => {
  let status = "rodando";
  const fetcher: typeof fetch = (_input, init = {}) => new Promise((_resolve, reject) => {
    init.signal?.addEventListener("abort", () => {
      reject(new DOMException("Interrompido", "AbortError"));
    }, { once: true });
    setTimeout(() => { status = "cancelado"; }, 10);
  });
  const { port, calls } = fakePort({ jobs: [job()], jobStatus: () => status });
  const logs: Array<Record<string, unknown>> = [];
  const resultado = await processarFila(port, {
    apiKey: "chave-falsa", fetcher, log: (event) => logs.push(event),
  });
  assertIgual(resultado, { processados: 1, concluidos: 0, falhas: 0, cancelados: 1 },
    "resumo de geração parada");
  assert(!calls.some((call) => call.name === "falhar_job" || call.name === "falhar_job_final"),
    "não marca job cancelado como erro");
  assertIgual(logs[0].status, "cancelado", "status de log");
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

Deno.test("HTTP 400 vira erro final e loga somente metadados sanitizados", async () => {
  const { port, calls } = fakePort({ jobs: [job()] });
  const erros: string[] = [];
  const prompts: string[] = [];
  const erroOriginal = console.error;
  console.error = (...args: unknown[]) => {
    erros.push(args.map(String).join(" "));
  };
  try {
    await processarFila(port, {
      apiKey: "chave-falsa-de-teste",
      fetcher: (_input, init = {}) => {
        const body = JSON.parse(String(init.body));
        const prompt = body.contents[0].parts[0].text;
        prompts.push(prompt);
        return Promise.resolve(Response.json({
          error: {
            code: 400,
            status: "INVALID_ARGUMENT",
            message: `${prompt} AIzaSecret123 pessoa@example.com`,
          },
        }, { status: 400 }));
      },
      now: () => 0,
    });
  } finally {
    console.error = erroOriginal;
  }

  const falha = calls.find((call) => call.name === "falhar_job_final")?.args;
  assert(
    String(falha?.p_erro).startsWith(
      "Solicitação recusada pelo Gemini (400 INVALID_ARGUMENT):",
    ),
    "erro final preserva HTTP e status Gemini",
  );
  assert(
    !JSON.stringify(calls).includes("AIzaSecret123") &&
      !JSON.stringify(calls).includes("pessoa@example.com"),
    "chave e e-mail não vão ao RPC",
  );
  assertIgual(erros.length, 1, "um log de falha Gemini");
  const log = JSON.parse(erros[0]);
  assertIgual(log.evento, "gemini_falha", "evento de log");
  assertIgual(log.etapa, "texto", "etapa do log");
  assertIgual(log.http, 400, "HTTP no log");
  assertIgual(log.gemini_status, "INVALID_ARGUMENT", "status Gemini no log");
  assertIgual(log.categoria, "invalid", "categoria no log");
  assert(
    !erros[0].includes("AIzaSecret123") &&
      !erros[0].includes("pessoa@example.com") &&
      !erros[0].includes("contents") &&
      !erros[0].includes(prompts[0]),
    "log não contém chave, e-mail ou corpo do pedido",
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

Deno.test("arte usa path com job id, MIME dos bytes e registra estimativa sem usage", async () => {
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
  assertIgual(uso?.p_custo_centavos, 127, "estimativa superior sem usage");
  assertIgual(uso?.p_tokens_entrada, null, "sem tokens de entrada");
  assertIgual(uso?.p_descartada, false, "imagem anexada");
  assert(
    calls.some((call) => call.name === "gravar_arte_versao"),
    "grava path na versão",
  );
});

Deno.test("saída JPEG grava .jpg e propaga image/jpeg até a versão", async () => {
  const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const { port, calls, uploaded } = fakePort({
    jobs: [job("gerar_imagem")],
  });
  const jpegResponse: typeof fetch = () =>
    Promise.resolve(Response.json({
      steps: [{
        type: "model_output",
        content: [{
          type: "image",
          data: btoa(String.fromCharCode(...jpegBytes)),
          mime_type: "image/jpeg",
        }],
      }],
    }));
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: jpegResponse,
    now: () => 0,
  });

  const path = "account-1/peca-1/v1/arte-job-1.jpg";
  assertIgual(uploaded[0]?.path, path, "path da saída JPEG");
  assertIgual(uploaded[0]?.mimeType, "image/jpeg", "MIME do upload");
  const gravar = calls.find((call) => call.name === "gravar_arte_versao");
  assertIgual(gravar?.args.p_path, path, "path gravado na versão");
  const saida = calls.find((call) => call.name === "concluir_job")?.args
    .p_saida as Record<string, unknown>;
  assertIgual(saida.path, path, "path concluído");
  assertIgual(saida.mime, "image/jpeg", "MIME concluído");
});

Deno.test("tipo do arquivo vem dos bytes, não do MIME declarado", async () => {
  const { port, calls, uploaded } = fakePort({ jobs: [job("gerar_imagem")] });
  const fetcher: typeof fetch = () =>
    Promise.resolve(Response.json({
      output_image: {
        data: btoa(String.fromCharCode(...pngBytes)),
        mime_type: "image/jpeg",
      },
    }));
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
  const path = "account-1/peca-1/v1/arte-job-1.png";
  const gravar = calls.find((call) => call.name === "gravar_arte_versao");
  assertIgual(gravar?.args.p_path, path, "path PNG gravado");
  const saida = calls.find((call) => call.name === "concluir_job")?.args
    .p_saida as Record<string, unknown>;
  assertIgual(saida.path, path, "path PNG concluído");
  assertIgual(saida.mime, "image/png", "MIME PNG concluído");
});

Deno.test("bytes de saída desconhecidos falham e registram uso descartado", async () => {
  const { port, calls } = fakePort({ jobs: [job("gerar_imagem")] });
  const respostaDesconhecida: typeof fetch = () =>
    Promise.resolve(Response.json({
      steps: [{
        type: "model_output",
        content: [{
          type: "image",
          data: btoa(String.fromCharCode(0, 1, 2, 3)),
          mime_type: "image/jpeg",
        }],
      }],
    }));
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: respostaDesconhecida,
    now: () => 0,
  });
  const falha = calls.find((call) => call.name === "falhar_job_final")?.args;
  assertIgual(
    falha?.p_erro,
    "Formato de imagem retornado pelo Gemini não reconhecido.",
    "erro de formato",
  );
  const uso = calls.find((call) => call.name === "registrar_uso")?.args;
  assertIgual(uso?.p_descartada, true, "uso descartado");
});

Deno.test("HTTP 400 sem imagem não registra uso", async () => {
  const { port, calls } = fakePort({ jobs: [job("gerar_imagem")] });
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: () => Promise.resolve(new Response(null, { status: 400 })),
    now: () => 0,
  });
  const falha = calls.find((call) => call.name === "falhar_job_final")?.args;
  assertIgual(
    falha?.p_erro,
    "Solicitação recusada pelo Gemini (400)",
    "400 sem corpo tem erro seguro",
  );
  assert(
    !calls.some((call) => call.name === "registrar_uso"),
    "sem imagem ou tokens não registra custo",
  );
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

function respostaTextoComPersona(persona: string): typeof fetch {
  return async () => {
    const body = await (await respostaTexto(
      new Request("https://fake.test"),
    )).json();
    const saida = JSON.parse(body.candidates[0].content.parts[0].text);
    saida.persona = persona;
    body.candidates[0].content.parts[0].text = JSON.stringify(saida);
    return Response.json(body);
  };
}

const identidadeTeste: IdentidadeGeracao = {
  cor_primaria: "#123456",
  cor_secundaria: "#abcdef",
  fonte_titulo: "Inter",
  fonte_texto: "Inter",
  regras: "Sem logo na arte",
  logo_path: "account-1/logo.png",
  imagem_path: "",
  atualizado_em: "2026-12-04T00:00:00Z",
};

Deno.test("texto usa personas da rede e registra a escolhida sem valores", async () => {
  const config: ConfiguracaoGeracao = {
    publico_geral: "Donos de pequenas empresas",
    tom_de_voz: "Direto e acolhedor",
    persona_id: null,
    persona: null,
    personas_rede: [
      { id: "p1", nome: "Gestor", descricao: "Decide com pouco tempo" },
      { id: "p2", nome: "Operador", descricao: "Executa o dia a dia" },
    ],
    identidade: identidadeTeste,
  };
  const { port, calls } = fakePort({ jobs: [job()], config });
  const prompts: string[] = [];
  const fetcher = respostaTextoComPersona("Operador");
  await processarFila(port, {
    apiKey: "fake-gemini-key-sentinel",
    fetcher: (input, init) => {
      prompts.push(String(init?.body ?? ""));
      return fetcher(input, init);
    },
    now: () => 0,
  });
  assert(prompts[0].includes("Gestor"), "lista a primeira persona");
  assert(prompts[0].includes("Operador"), "lista a segunda persona");
  assert(
    !prompts[0].includes("fake-gemini-key-sentinel"),
    "prompt não contém a API key",
  );
  const saida = calls.find((call) => call.name === "concluir_job")?.args
    .p_saida as Record<string, unknown>;
  const configUsada = saida.config_usada as Record<string, unknown>;
  assertIgual(saida.persona, "Operador", "persona na saída");
  assertIgual(configUsada.persona, "Operador", "persona em config_usada");
  assertIgual(
    configUsada.identidade_visual_atualizado_em,
    "2026-12-04T00:00:00Z",
    "timestamp da identidade",
  );
  const campos = configUsada.campos as string[];
  assert(campos.includes("accounts.publico_geral"), "campo de público");
  assert(campos.includes("personas.nome"), "campo de persona");
  assert(
    !JSON.stringify(configUsada).includes("Donos de pequenas empresas"),
    "config_usada não guarda valores",
  );
  assert(
    !JSON.stringify(configUsada).includes("fake-gemini-key-sentinel"),
    "config_usada não guarda a API key",
  );
});

Deno.test("persona explícita inválida falha terminal sem chamar Gemini", async () => {
  const { port, calls } = fakePort({ jobs: [job()] });
  port.lerConfiguracao = () => {
    throw new ConfiguracaoError(
      "Persona da peça não encontrada nesta conta.",
      true,
    );
  };
  let fetches = 0;
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: async () => {
      fetches++;
      return Response.json({});
    },
    now: () => 0,
  });
  assertIgual(fetches, 0, "não chama Gemini sem persona válida");
  assert(
    calls.some((call) => call.name === "falhar_job_final"),
    "persona inválida é falha final",
  );
});

function respostaImagemComUso(totalInputTokens: number): typeof fetch {
  return async () =>
    Response.json({
      output_image: {
        data: btoa(String.fromCharCode(...pngBytes)),
        mime_type: "image/png",
      },
      usage: { total_input_tokens: totalInputTokens },
    });
}

Deno.test("usage real de imagem entra no custo e nos tokens de entrada", async () => {
  const { port, calls } = fakePort({ jobs: [job("gerar_imagem")] });
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: respostaImagemComUso(1_000),
    now: () => 0,
  });
  const uso = calls.find((call) => call.name === "registrar_uso")?.args;
  assertIgual(uso?.p_tokens_entrada, 1_000, "tokens de entrada reais");
  assertIgual(uso?.p_custo_centavos, 20, "custo real com entrada");
});

Deno.test("imagem conceito envia apoio válido e registra só o nome do campo", async () => {
  const identity: IdentidadeGeracao = {
    ...identidadeTeste,
    imagem_path: "account-1/apoio.png",
  };
  const apoio = {
    bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 7]),
    mimeType: "image/png",
  };
  const { port, calls, apoioDownloads } = fakePort({
    jobs: [job("gerar_imagem")],
    identity,
    support: apoio,
  });
  const bodies: Array<Record<string, unknown>> = [];
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: async (_input, init = {}) => {
      bodies.push(JSON.parse(String(init.body)));
      return Response.json({
        output_image: {
          data: btoa(String.fromCharCode(...pngBytes)),
          mime_type: "image/png",
        },
      });
    },
    now: () => 0,
  });
  assertIgual(
    apoioDownloads.map((item) => item.path),
    ["account-1/apoio.png"],
    "baixa o apoio da conta",
  );
  assertIgual(
    (bodies[0].input as unknown[]).length,
    2,
    "texto mais imagem de apoio",
  );
  assert(
    !JSON.stringify(bodies[0]).includes("logo.png"),
    "logo não é enviado",
  );
  const saida = calls.find((call) => call.name === "concluir_job")?.args
    .p_saida as Record<string, unknown>;
  const configUsada = saida.config_usada as Record<string, unknown>;
  assert(
    (configUsada.campos as string[]).includes("identidade_visual.imagem_path"),
    "campo de apoio listado",
  );
  assert(
    !JSON.stringify(configUsada).includes("account-1/apoio.png"),
    "config_usada não guarda o path",
  );
  assertIgual(
    JSON.stringify(configUsada.avisos),
    "[]",
    "apoio válido não gera aviso",
  );
});

Deno.test("apoio envia PNG, JPEG e WebP por magic bytes e ignora GIF/texto", async () => {
  const formatos = [
    {
      mime: "image/png",
      bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    },
    { mime: "image/jpeg", bytes: new Uint8Array([0xff, 0xd8, 0xff]) },
    {
      mime: "image/webp",
      bytes: new Uint8Array([
        82,
        73,
        70,
        70,
        0,
        0,
        0,
        0,
        87,
        69,
        66,
        80,
      ]),
    },
    { mime: null, bytes: new Uint8Array([71, 73, 70, 56, 57, 97]) },
    { mime: null, bytes: new TextEncoder().encode("texto") },
  ];
  for (const formato of formatos) {
    const { port, calls } = fakePort({
      jobs: [job("gerar_imagem")],
      identity: { ...identidadeTeste, imagem_path: "account-1/apoio.img" },
      support: { bytes: formato.bytes, mimeType: "application/octet-stream" },
    });
    const bodies: Array<Record<string, unknown>> = [];
    await processarFila(port, {
      apiKey: "chave-falsa-de-teste",
      fetcher: (_input, init = {}) => {
        bodies.push(JSON.parse(String(init.body)));
        return respostaImagem(new Request("https://fake.test"), {});
      },
      now: () => 0,
    });
    const input = bodies[0].input as Array<Record<string, unknown>>;
    const saida = calls.find((call) => call.name === "concluir_job")?.args
      .p_saida as Record<string, unknown>;
    const avisos = (saida.config_usada as Record<string, unknown>)
      .avisos as string[];
    if (formato.mime) {
      assertIgual(input.length, 2, `${formato.mime} é enviado`);
      assertIgual(input[1].mime_type, formato.mime, "MIME do apoio");
      assert(
        !avisos.some((aviso) => aviso.includes("formato inválido")),
        "formato aceito sem aviso de invalidade",
      );
    } else {
      assertIgual(input.length, 1, "formato não suportado é ignorado");
      assert(
        avisos.some((aviso) => aviso.includes("formato inválido")),
        "formato inválido gera aviso",
      );
    }
  }
});

Deno.test("referência de família mantém PNG, JPEG e WebP pelo magic byte", async () => {
  const familyContext: ContextoGeracao = {
    ...contexto,
    job: { ...contexto.job, entrada: { modo: "familia" } },
    visual_ref_path: "account-1/anchor/v1/ref",
  };
  const formatos = [
    {
      mime: "image/png",
      bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    },
    { mime: "image/jpeg", bytes: new Uint8Array([0xff, 0xd8, 0xff]) },
    {
      mime: "image/webp",
      bytes: new Uint8Array([
        82,
        73,
        70,
        70,
        0,
        0,
        0,
        0,
        87,
        69,
        66,
        80,
      ]),
    },
  ];
  for (const formato of formatos) {
    const { port } = fakePort({
      jobs: [job("gerar_imagem", { entrada: { modo: "familia" } })],
      context: familyContext,
      ref: { bytes: formato.bytes, mimeType: "application/octet-stream" },
    });
    let input: Array<Record<string, unknown>> = [];
    await processarFila(port, {
      apiKey: "chave-falsa-de-teste",
      fetcher: (_url, init = {}) => {
        const body = JSON.parse(String(init.body));
        input = body.input;
        return respostaImagem(new Request("https://fake.test"), {});
      },
      now: () => 0,
    });
    assertIgual(
      input[1].mime_type,
      formato.mime,
      "MIME da referência aprovada",
    );
  }
});

Deno.test("apoio de 2 MiB é aceito e 2 MiB + 1 byte é ignorado com aviso", async () => {
  const identity: IdentidadeGeracao = {
    ...identidadeTeste,
    imagem_path: "account-1/apoio.png",
  };
  const limite = new Uint8Array(2 * 1024 * 1024);
  limite.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const grande = new Uint8Array(2 * 1024 * 1024 + 1);
  grande.set([137, 80, 78, 71, 13, 10, 26, 10]);

  for (const [bytes, esperado] of [[limite, 2], [grande, 1]] as const) {
    const { port, calls } = fakePort({
      jobs: [job("gerar_imagem")],
      identity,
      support: { bytes, mimeType: "image/png" },
    });
    const bodies: Array<Record<string, unknown>> = [];
    await processarFila(port, {
      apiKey: "chave-falsa-de-teste",
      fetcher: async (_input, init = {}) => {
        bodies.push(JSON.parse(String(init.body)));
        return Response.json({
          output_image: {
            data: btoa(String.fromCharCode(...pngBytes)),
            mime_type: "image/png",
          },
        });
      },
      now: () => 0,
    });
    assertIgual(
      (bodies[0].input as unknown[]).length,
      esperado,
      `referências para ${bytes.length} bytes`,
    );
    const saida = calls.find((call) => call.name === "concluir_job")?.args
      .p_saida as Record<string, unknown>;
    const avisos = (saida.config_usada as Record<string, unknown>)
      .avisos as string[];
    if (esperado === 1) {
      assert(
        avisos.some((aviso) => aviso.includes("acima de 2 MiB")),
        "aviso de tamanho",
      );
      assert(calls.some((call) => call.name === "concluir_job"), "não falha");
    }
  }
});

Deno.test("apoio ausente ou fora da conta não bloqueia e gera aviso", async () => {
  for (
    const [path, trecho] of [
      ["", "não configurada"],
      ["account-other/apoio.png", "caminho inválido"],
    ] as const
  ) {
    const { port, calls, apoioDownloads } = fakePort({
      jobs: [job("gerar_imagem")],
      identity: { ...identidadeTeste, imagem_path: path },
      support: { bytes: pngBytes, mimeType: "image/png" },
    });
    await processarFila(port, {
      apiKey: "chave-falsa-de-teste",
      fetcher: respostaImagem,
      now: () => 0,
    });
    assertIgual(apoioDownloads.length, 0, "não baixa apoio inválido");
    const saida = calls.find((call) => call.name === "concluir_job")?.args
      .p_saida as Record<string, unknown>;
    const avisos = (saida.config_usada as Record<string, unknown>)
      .avisos as string[];
    assert(
      avisos.some((aviso) => aviso.includes(trecho)),
      `aviso para ${path || "path vazio"}`,
    );
    assert(calls.some((call) => call.name === "concluir_job"), "não falha");
  }
});

Deno.test("download de apoio recebe somente o tempo restante até 40 segundos", async () => {
  const { port, apoioDownloads } = fakePort({
    jobs: [job("gerar_imagem")],
    identity: { ...identidadeTeste, imagem_path: "account-1/apoio.png" },
    support: { bytes: pngBytes, mimeType: "image/png" },
  });
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: respostaImagem,
    startedAt: 0,
    now: () => 39_000,
  });
  assertIgual(apoioDownloads[0]?.timeoutMs, 1_000, "tempo restante do apoio");
});

Deno.test("família envia arte aprovada primeiro e apoio depois", async () => {
  const familyContext: ContextoGeracao = {
    ...contexto,
    job: { ...contexto.job, entrada: { modo: "familia" } },
    visual_ref_path: "account-1/anchor/v1/ref.png",
  };
  const aprovada = new Uint8Array([
    137,
    80,
    78,
    71,
    13,
    10,
    26,
    10,
    1,
  ]);
  const apoio = new Uint8Array([
    137,
    80,
    78,
    71,
    13,
    10,
    26,
    10,
    2,
  ]);
  const { port } = fakePort({
    jobs: [job("gerar_imagem", { entrada: { modo: "familia" } })],
    context: familyContext,
    ref: { bytes: aprovada, mimeType: "image/png" },
    identity: { ...identidadeTeste, imagem_path: "account-1/apoio.png" },
    support: { bytes: apoio, mimeType: "image/png" },
  });
  const bodies: Array<Record<string, unknown>> = [];
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: async (_input, init = {}) => {
      bodies.push(JSON.parse(String(init.body)));
      return Response.json({
        output_image: {
          data: btoa(String.fromCharCode(...pngBytes)),
          mime_type: "image/png",
        },
      });
    },
    now: () => 0,
  });
  const input = bodies[0].input as Array<Record<string, unknown>>;
  assertIgual(input.length, 3, "texto, arte e apoio");
  assertIgual(input[0].type, "text", "texto primeiro");
  const primeira = atob(input[1].data as string);
  const segunda = atob(input[2].data as string);
  assertIgual(primeira.charCodeAt(8), 1, "arte aprovada primeiro");
  assertIgual(segunda.charCodeAt(8), 2, "apoio depois");
});

Deno.test("imagem sem conceito grava motivo curto e falha terminal", async () => {
  const { port, calls } = fakePort({
    jobs: [job("gerar_imagem")],
    visualConcept: { conceito: null, motivo: "erro_consulta:42501" },
  });
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: () => Promise.resolve(Response.json({})),
    now: () => 0,
  });
  const falha = calls.find((call) => call.name === "falhar_job_final")?.args;
  assertIgual(
    falha?.p_erro,
    "Conceito visual não disponível (erro_consulta:42501).",
    "motivo curto no erro",
  );
  assert(
    !calls.some((call) => call.name === "concluir_job"),
    "não conclui sem conceito",
  );
});

Deno.test("imagem mescla config_usada do texto com os campos da imagem", async () => {
  const fonte: ConceitoDaFonte = {
    ...conceito,
    config_usada: {
      campos: ["accounts.publico_geral", "identidade_visual.cor_primaria"],
      identidade_visual_atualizado_em: "2026-01-01T00:00:00Z",
      persona: "Gestor",
      avisos: ["aviso do texto"],
    },
  };
  const { port, calls } = fakePort({
    jobs: [job("gerar_imagem")],
    visualConcept: fonte,
    identity: identidadeTeste,
  });
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: respostaImagem,
    now: () => 0,
  });
  const saida = calls.find((call) => call.name === "concluir_job")?.args
    .p_saida as Record<string, unknown>;
  const configUsada = saida.config_usada as Record<string, unknown>;
  const campos = configUsada.campos as string[];
  assert(campos.includes("accounts.publico_geral"), "campo herdado do texto");
  assert(
    campos.includes("identidade_visual.cor_primaria"),
    "campo herdado e reenviado",
  );
  assertIgual(configUsada.persona, "Gestor", "persona herdada");
  assertIgual(
    configUsada.identidade_visual_atualizado_em,
    "2026-12-04T00:00:00Z",
    "timestamp da imagem",
  );
  assert(
    (configUsada.avisos as string[]).includes("aviso do texto"),
    "aviso herdado",
  );
  assert(
    !JSON.stringify(configUsada).includes("#123456"),
    "não guarda valor de cor",
  );
});

Deno.test("reuso idempotente registra campos vazios e aviso", async () => {
  const existing = "account-1/peca-1/v1/arte-job-1.png";
  const { port, calls } = fakePort({
    jobs: [job("gerar_imagem")],
    version: { n: 1, asset_paths: [existing] },
  });
  await processarFila(port, {
    apiKey: "chave-falsa-de-teste",
    fetcher: async () => Response.json({}),
    now: () => 0,
  });
  const saida = calls.find((call) => call.name === "concluir_job")?.args
    .p_saida as Record<string, unknown>;
  const configUsada = saida.config_usada as Record<string, unknown>;
  assertIgual(configUsada.campos, [], "nenhum campo novo");
  assert(
    (configUsada.avisos as string[]).some((aviso) =>
      aviso.includes("reaproveitada")
    ),
    "aviso de reaproveitamento",
  );
});
