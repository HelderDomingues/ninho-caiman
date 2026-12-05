export type UsageMetadata = {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
};

export type CustoTexto = {
  tokensEntrada: number | null;
  tokensSaida: number | null;
  custoCentavos: number | null;
};

const USD_BRL = 5.5;
const INPUT_USD_PER_MILLION = 0.30;
const OUTPUT_USD_PER_MILLION = 2.50;
// Nano Banana 2.1 1K: US$ 0.0336 por imagem, input Standard US$ 1.50 por milhão.
// Fonte: https://ai.google.dev/gemini-api/docs/pricing, lida em 04/12/2026.
const IMAGE_1K_USD = 0.0336;
const IMAGE_INPUT_USD_PER_MILLION = 1.50;
export const IMAGE_MAX_INPUT_TOKENS = 131_072;

function contador(value: number | undefined): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
}

function emCentavos(usd: number): number {
  return Math.ceil(usd * USD_BRL * 100);
}

export function calcularCustoTexto(usage: UsageMetadata | null): CustoTexto {
  if (!usage) {
    return { tokensEntrada: null, tokensSaida: null, custoCentavos: null };
  }
  const tokensEntrada = contador(usage.promptTokenCount);
  const candidatos = contador(usage.candidatesTokenCount);
  const pensamentos = contador(usage.thoughtsTokenCount ?? 0);
  if (tokensEntrada === null || candidatos === null || pensamentos === null) {
    return { tokensEntrada, tokensSaida: null, custoCentavos: null };
  }

  const tokensSaida = candidatos + pensamentos;
  const custoUsd = (
    tokensEntrada * INPUT_USD_PER_MILLION + tokensSaida * OUTPUT_USD_PER_MILLION
  ) / 1_000_000;
  return { tokensEntrada, tokensSaida, custoCentavos: emCentavos(custoUsd) };
}

export function estimarCustoImagemCentavos(): number {
  return emCentavos(
    IMAGE_MAX_INPUT_TOKENS * IMAGE_INPUT_USD_PER_MILLION / 1_000_000 +
      IMAGE_1K_USD,
  );
}

export function calcularCustoImagemCentavos(
  tokensEntrada: number | null = null,
): number {
  const tokens = contador(tokensEntrada ?? undefined);
  if (tokens === null) return estimarCustoImagemCentavos();
  return emCentavos(
    tokens * IMAGE_INPUT_USD_PER_MILLION / 1_000_000 + IMAGE_1K_USD,
  );
}

export function estimarCustoTextoCentavos(
  bytesPedido: number,
  maxOutputTokens: number,
): number {
  if (
    !Number.isSafeInteger(bytesPedido) || bytesPedido < 0 ||
    !Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 0
  ) {
    throw new Error("Estimativa de custo inválida.");
  }
  // UTF-8 byte count is a conservative upper bound for the prompt and schema token count.
  const custoUsd = (
    bytesPedido * INPUT_USD_PER_MILLION +
    maxOutputTokens * OUTPUT_USD_PER_MILLION
  ) / 1_000_000;
  return emCentavos(custoUsd);
}
