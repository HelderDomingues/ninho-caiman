import { SCHEMA_TEXTO } from "./prompts.ts";

export const MODELOS_GEMINI = {
  texto: "gemini-3.5-flash-lite",
  imagem: "gemini-nano-banana-2.1",
} as const;

const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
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

export class GeminiError extends Error {
  constructor(
    readonly categoria: GeminiCategoria,
    readonly status: number | null,
    readonly usage: GeminiUsage | null = null,
    readonly imageReturned = false,
    readonly totalInputTokens: number | null = null,
  ) {
    super(mensagemSegura(categoria, status));
    this.name = "GeminiError";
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

function mensagemSegura(
  categoria: GeminiCategoria,
  status: number | null,
): string {
  if (categoria === "payment") {
    return "Saldo ou crédito do Gemini indisponível.";
  }
  if (categoria === "blocked") return "Conteúdo bloqueado pelo Gemini.";
  if (categoria === "auth") return "Autenticação do Gemini recusada.";
  if (categoria === "retryable") return "Gemini temporariamente indisponível.";
  return status == null
    ? "Resposta inválida do Gemini."
    : `Solicitação recusada pelo Gemini (${status}).`;
}

function classificarStatus(status: number): GeminiCategoria {
  if (status === 402) return "payment";
  if (status === 400) return "blocked";
  if (status === 401 || status === 403) return "auth";
  if (status === 429 || status >= 500) return "retryable";
  return "invalid";
}

async function requisitar(
  url: string,
  body: unknown,
  apiKey: string,
  fetcher: typeof fetch,
  timeoutMs: number,
  headersExtras: Record<string, string> = {},
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    Math.min(timeoutMs, MAX_GEMINI_TIMEOUT_MS),
  );
  try {
    const response = await fetcher(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": apiKey,
        ...headersExtras,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new GeminiError(
        classificarStatus(response.status),
        response.status,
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

function bloqueado(value: unknown): boolean {
  if (!objeto(value)) return false;
  const promptFeedback = value.promptFeedback;
  if (
    objeto(promptFeedback) && typeof promptFeedback.blockReason === "string" &&
    promptFeedback.blockReason !== "BLOCK_REASON_UNSPECIFIED"
  ) return true;
  if (!Array.isArray(value.candidates)) return false;
  return value.candidates.some((candidate) => {
    if (!objeto(candidate)) return false;
    return [
      "SAFETY",
      "BLOCKLIST",
      "PROHIBITED_CONTENT",
      "SPII",
      "IMAGE_SAFETY",
      "IMAGE_PROHIBITED_CONTENT",
    ]
      .includes(String(candidate.finishReason ?? ""));
  });
}

export async function chamarGeminiTexto(
  prompt: string,
  apiKey: string,
  fetcher: typeof fetch = fetch,
  timeoutMs = MAX_GEMINI_TIMEOUT_MS,
): Promise<GeminiTexto> {
  const url =
    `${GEMINI_BASE_URL}/models/${MODELOS_GEMINI.texto}:generateContent`;
  const response = await requisitar(
    url,
    montarCorpoTexto(prompt),
    apiKey,
    fetcher,
    timeoutMs,
  );

  if (!objeto(response)) throw new GeminiError("invalid", 200);
  if (bloqueado(response)) {
    throw new GeminiError("blocked", 200, metadadosUso(response));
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
  if (!text) throw new GeminiError("invalid", 200);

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
): Promise<GeminiImagem> {
  const input: Record<string, unknown>[] = [{ type: "text", text: prompt }];
  for (const reference of references.slice(0, 2)) {
    input.push({
      type: "image",
      mime_type: reference.mimeType,
      data: base64(reference.bytes),
    });
  }
  const response = await requisitar(
    `${GEMINI_BASE_URL}/interactions`,
    {
      model: MODELOS_GEMINI.imagem,
      input,
      store: false,
      response_format: {
        type: "image",
        mime_type: "image/png",
        aspect_ratio: aspectRatio,
        image_size: "1K",
      },
    },
    apiKey,
    fetcher,
    timeoutMs,
    { "Api-Revision": "2026-05-20" },
  );

  if (!objeto(response)) throw new GeminiError("invalid", 200);
  const totalInputTokens = tokensEntradaImagem(response);
  const output = objeto(response.output_image) ? response.output_image : null;
  const imageReturned = !!output && typeof output.data === "string" &&
    output.data.length > 0;
  if (bloqueado(response)) {
    throw new GeminiError(
      "blocked",
      200,
      null,
      imageReturned,
      totalInputTokens,
    );
  }
  if (!output || typeof output.data !== "string" || !output.data) {
    throw new GeminiError("invalid", 200, null, false, totalInputTokens);
  }
  let bytes: Uint8Array;
  try {
    bytes = bytesFromBase64(output.data);
  } catch {
    throw new GeminiError("invalid", 200, null, true, totalInputTokens);
  }
  return {
    bytes,
    reportedMimeType: typeof output.mime_type === "string"
      ? output.mime_type
      : null,
    totalInputTokens,
  };
}
