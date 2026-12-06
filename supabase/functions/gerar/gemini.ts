import { SCHEMA_TEXTO } from "./prompts.ts";

export const MODELOS_GEMINI = {
  texto: "gemini-3.5-flash-lite",
  imagem: "gemini-nano-banana-2.1",
} as const;

const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
const MIME_SAIDA_IMAGEM = "image/jpeg";
export const MAX_GEMINI_TIMEOUT_MS = 60_000;
export const MAX_OUTPUT_TOKENS = 4096;

export type GeminiCategoria =
  | "retryable"
  | "payment"
  | "blocked"
  | "auth"
  | "invalid";
export type GeminiUsage = {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
};
export type GeminiTexto = { texto: string; usage: GeminiUsage | null };
export type GeminiImagem = {
  bytes: Uint8Array;
  reportedMimeType: string | null;
  totalInputTokens: number | null;
};

export type GeminiErroExtra = {
  httpStatus?: number | null;
  geminiStatus?: string | null;
  detalhe?: string | null;
  bytesPedido?: number | null;
};

export class GeminiError extends Error {
  readonly httpStatus: number | null;
  readonly geminiStatus: string | null;
  readonly detalhe: string | null;
  readonly bytesPedido: number | null;

  constructor(
    readonly categoria: GeminiCategoria,
    readonly status: number | null,
    readonly usage: GeminiUsage | null = null,
    readonly imageReturned = false,
    readonly totalInputTokens: number | null = null,
    extra: GeminiErroExtra = {},
  ) {
    const httpStatus = extra.httpStatus ?? status;
    const geminiStatus = extra.geminiStatus ?? null;
    const detalhe = sanitizarDetalhe(extra.detalhe);
    super(mensagemSegura(categoria, httpStatus, geminiStatus, detalhe));
    this.name = "GeminiError";
    this.httpStatus = httpStatus;
    this.geminiStatus = geminiStatus;
    this.detalhe = detalhe;
    this.bytesPedido = extra.bytesPedido ?? null;
  }
}

export function montarCorpoTexto(prompt: string): Record<string, unknown> {
  return {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: {
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      responseFormat: {
        text: { mimeType: "APPLICATION_JSON", schema: SCHEMA_TEXTO },
      },
    },
  };
}

const LIMITE_MENSAGEM = 300;
const LIMITE_DETALHE = 160;

function sanitizarDetalhe(
  raw: unknown,
  valoresSensiveis: string[] = [],
): string | null {
  if (typeof raw !== "string") return null;
  let limpo = raw
    .replace(/AIza[0-9A-Za-z_-]+/g, "[chave]")
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  for (const valor of valoresSensiveis) {
    if (valor) limpo = limpo.replaceAll(valor, "[conteudo removido]");
  }
  return limpo ? limpo.slice(0, LIMITE_DETALHE) : null;
}

function textosDoPedido(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(textosDoPedido);
  if (!objeto(value)) return [];
  return Object.entries(value).flatMap(([key, item]) =>
    (key === "text" || key === "data") && typeof item === "string"
      ? [item]
      : textosDoPedido(item)
  );
}

function sanitizarStatusGemini(raw: unknown): string | null {
  if (typeof raw !== "string" || !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(raw)) {
    return null;
  }
  return raw.toUpperCase();
}

function cortar(texto: string, limite: number): string {
  return texto.length > limite ? texto.slice(0, limite) : texto;
}

function mensagemSegura(
  categoria: GeminiCategoria,
  status: number | null,
  geminiStatus: string | null = null,
  detalhe: string | null = null,
): string {
  if (categoria === "payment") {
    return "Saldo ou crédito do Gemini indisponível.";
  }
  if (categoria === "blocked") {
    return detalhe
      ? `Conteúdo bloqueado pelo Gemini (${detalhe}).`
      : "Conteúdo bloqueado pelo Gemini.";
  }
  if (categoria === "auth") return "Autenticação do Gemini recusada.";
  if (categoria === "retryable") return "Gemini temporariamente indisponível.";
  if (status != null && status >= 400) {
    const rotulo = geminiStatus ? ` ${geminiStatus}` : "";
    const cauda = detalhe ? `: ${detalhe}` : "";
    return cortar(
      `Solicitação recusada pelo Gemini (${status}${rotulo})${cauda}`,
      LIMITE_MENSAGEM,
    );
  }
  return "Resposta inválida do Gemini.";
}

function classificarStatus(status: number): GeminiCategoria {
  if (status === 402) return "payment";
  if (status === 401 || status === 403) return "auth";
  if (status === 429 || status >= 500) return "retryable";
  return "invalid";
}

async function detalheDoErro(
  response: Response,
  body: unknown,
): Promise<{ geminiStatus: string | null; mensagem: string | null }> {
  try {
    const corpo: unknown = await response.json();
    if (!objeto(corpo) || !objeto(corpo.error)) {
      return { geminiStatus: null, mensagem: null };
    }
    return {
      geminiStatus: sanitizarStatusGemini(corpo.error.status),
      mensagem: sanitizarDetalhe(
        corpo.error.message,
        textosDoPedido(body),
      ),
    };
  } catch {
    return { geminiStatus: null, mensagem: null };
  }
}

async function requisitar(
  url: string,
  body: unknown,
  apiKey: string,
  fetcher: typeof fetch,
  timeoutMs: number,
  headersExtras: Record<string, string> = {},
  sinalExterno?: AbortSignal,
): Promise<unknown> {
  const controller = new AbortController();
  const abortar = () => controller.abort();
  if (sinalExterno?.aborted) abortar();
  else sinalExterno?.addEventListener("abort", abortar, { once: true });
  const timer = setTimeout(
    () => controller.abort(),
    Math.min(timeoutMs, MAX_GEMINI_TIMEOUT_MS),
  );
  const payload = JSON.stringify(body);
  try {
    const response = await fetcher(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": apiKey,
        ...headersExtras,
      },
      body: payload,
      signal: controller.signal,
    });
    if (!response.ok) {
      const detalhe = await detalheDoErro(response, body);
      throw new GeminiError(
        classificarStatus(response.status),
        response.status,
        null,
        false,
        null,
        {
          httpStatus: response.status,
          geminiStatus: detalhe.geminiStatus,
          detalhe: detalhe.mensagem,
          bytesPedido: new TextEncoder().encode(payload).length,
        },
      );
    }
    try {
      return await response.json();
    } catch {
      throw new GeminiError(
        controller.signal.aborted ? "retryable" : "invalid",
        response.status,
      );
    }
  } catch (error) {
    if (error instanceof GeminiError) throw error;
    throw new GeminiError("retryable", null);
  } finally {
    clearTimeout(timer);
    sinalExterno?.removeEventListener("abort", abortar);
  }
}

function objeto(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function metadadosUso(value: unknown): GeminiUsage | null {
  if (!objeto(value) || !objeto(value.usageMetadata)) return null;
  const usage = value.usageMetadata;
  return {
    promptTokenCount: typeof usage.promptTokenCount === "number"
      ? usage.promptTokenCount
      : undefined,
    candidatesTokenCount: typeof usage.candidatesTokenCount === "number"
      ? usage.candidatesTokenCount
      : undefined,
    thoughtsTokenCount: typeof usage.thoughtsTokenCount === "number"
      ? usage.thoughtsTokenCount
      : undefined,
  };
}

function tokensEntradaImagem(value: unknown): number | null {
  if (!objeto(value) || !objeto(value.usage)) return null;
  const tokens = value.usage.total_input_tokens;
  return typeof tokens === "number" && Number.isSafeInteger(tokens) &&
      tokens >= 0
    ? tokens
    : null;
}

const MOTIVOS_SEGURANCA = [
  "SAFETY",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
];

function motivoDeSeguranca(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  const upper = value.toUpperCase();
  if (upper === "BLOCK_REASON_UNSPECIFIED") return null;
  if (upper.includes("BLOCK")) return value;
  return MOTIVOS_SEGURANCA.some((motivo) => upper.includes(motivo))
    ? value
    : null;
}

function motivoBloqueio(value: unknown): string | null {
  if (!objeto(value)) return null;
  const promptFeedback = value.promptFeedback;
  if (objeto(promptFeedback)) {
    const blockReason = promptFeedback.blockReason;
    if (
      typeof blockReason === "string" &&
      blockReason !== "BLOCK_REASON_UNSPECIFIED"
    ) return blockReason;
  }
  if (Array.isArray(value.candidates)) {
    for (const candidate of value.candidates) {
      if (!objeto(candidate)) continue;
      const motivo = motivoDeSeguranca(candidate.finishReason);
      if (motivo) return motivo;
    }
  }
  if (Array.isArray(value.steps)) {
    for (const step of value.steps) {
      if (!objeto(step)) continue;
      for (
        const campo of [
          "block_reason",
          "blockReason",
          "finish_reason",
          "finishReason",
          "status",
        ]
      ) {
        const motivo = motivoDeSeguranca(step[campo]);
        if (motivo) return motivo;
      }
    }
  }
  return null;
}

type ImagemDaResposta = { data: string; mimeType: string | null };

function imagemDosSteps(
  value: Record<string, unknown>,
): ImagemDaResposta | null {
  if (!Array.isArray(value.steps)) return null;
  let achada: ImagemDaResposta | null = null;
  for (const step of value.steps) {
    if (!objeto(step) || step.type !== "model_output") continue;
    achada = null;
    if (!Array.isArray(step.content)) continue;
    for (const bloco of step.content) {
      if (!objeto(bloco) || bloco.type !== "image") continue;
      if (typeof bloco.data !== "string" || !bloco.data) continue;
      achada = {
        data: bloco.data,
        mimeType: typeof bloco.mime_type === "string" ? bloco.mime_type : null,
      };
    }
  }
  return achada;
}

function imagemLegada(
  value: Record<string, unknown>,
): ImagemDaResposta | null {
  const output = value.output_image;
  if (!objeto(output)) return null;
  if (typeof output.data !== "string" || !output.data) return null;
  return {
    data: output.data,
    mimeType: typeof output.mime_type === "string" ? output.mime_type : null,
  };
}

export async function chamarGeminiTexto(
  prompt: string,
  apiKey: string,
  fetcher: typeof fetch = fetch,
  timeoutMs = MAX_GEMINI_TIMEOUT_MS,
  sinalExterno?: AbortSignal,
): Promise<GeminiTexto> {
  const url =
    `${GEMINI_BASE_URL}/models/${MODELOS_GEMINI.texto}:generateContent`;
  const body = montarCorpoTexto(prompt);
  const bytesPedido = new TextEncoder().encode(JSON.stringify(body)).length;
  const response = await requisitar(
    url,
    body,
    apiKey,
    fetcher,
    timeoutMs,
    {},
    sinalExterno,
  );

  if (!objeto(response)) {
    throw new GeminiError("invalid", 200, null, false, null, { bytesPedido });
  }
  const motivo = motivoBloqueio(response);
  if (motivo) {
    throw new GeminiError(
      "blocked",
      200,
      metadadosUso(response),
      false,
      null,
      { detalhe: motivo, bytesPedido },
    );
  }
  const candidate = Array.isArray(response.candidates)
    ? response.candidates[0]
    : null;
  const content = objeto(candidate) && objeto(candidate.content)
    ? candidate.content
    : null;
  const parts = content && Array.isArray(content.parts) ? content.parts : [];
  const text = parts
    .filter(objeto)
    .map((part) => typeof part.text === "string" ? part.text : "")
    .join("");
  if (!text) {
    throw new GeminiError("invalid", 200, null, false, null, { bytesPedido });
  }

  return { texto: text, usage: metadadosUso(response) };
}

function base64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(
      offset,
      Math.min(offset + chunkSize, bytes.length),
    );
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function bytesFromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function chamarGeminiImagem(
  prompt: string,
  aspectRatio: string,
  apiKey: string,
  fetcher: typeof fetch = fetch,
  timeoutMs = MAX_GEMINI_TIMEOUT_MS,
  references: Array<{ bytes: Uint8Array; mimeType: string }> = [],
  sinalExterno?: AbortSignal,
): Promise<GeminiImagem> {
  const input: Record<string, unknown>[] = [{ type: "text", text: prompt }];
  for (const reference of references.slice(0, 2)) {
    input.push({
      type: "image",
      mime_type: reference.mimeType,
      data: base64(reference.bytes),
    });
  }
  const body = {
    model: MODELOS_GEMINI.imagem,
    input,
    store: false,
    response_format: {
      type: "image",
      mime_type: MIME_SAIDA_IMAGEM,
      aspect_ratio: aspectRatio,
      image_size: "1K",
    },
  };
  const bytesPedido = new TextEncoder().encode(JSON.stringify(body)).length;
  const response = await requisitar(
    `${GEMINI_BASE_URL}/interactions`,
    body,
    apiKey,
    fetcher,
    timeoutMs,
    { "Api-Revision": "2026-05-20" },
    sinalExterno,
  );

  if (!objeto(response)) {
    throw new GeminiError("invalid", 200, null, false, null, { bytesPedido });
  }
  const totalInputTokens = tokensEntradaImagem(response);
  const imagem = imagemDosSteps(response) ?? imagemLegada(response);
  const imageReturned = imagem !== null;
  const motivo = motivoBloqueio(response);
  if (motivo) {
    throw new GeminiError(
      "blocked",
      200,
      null,
      imageReturned,
      totalInputTokens,
      { detalhe: motivo, bytesPedido },
    );
  }
  if (!imagem) {
    throw new GeminiError(
      "invalid",
      200,
      null,
      false,
      totalInputTokens,
      { bytesPedido },
    );
  }
  let bytes: Uint8Array;
  try {
    bytes = bytesFromBase64(imagem.data);
  } catch {
    throw new GeminiError(
      "invalid",
      200,
      null,
      true,
      totalInputTokens,
      { bytesPedido },
    );
  }
  return {
    bytes,
    reportedMimeType: imagem.mimeType,
    totalInputTokens,
  };
}
