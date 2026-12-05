import {
  calcularCustoImagemCentavos,
  calcularCustoTexto,
  estimarCustoImagemCentavos,
  estimarCustoTextoCentavos,
} from "./custo.ts";

function assertIgual<T>(obtido: T, esperado: T, nome: string) {
  if (obtido !== esperado) {
    throw new Error(`${nome}: esperado ${esperado}, obtido ${obtido}`);
  }
}

Deno.test("calcula custo de texto com tokens de pensamento", () => {
  const custo = calcularCustoTexto({
    promptTokenCount: 1_000_000,
    candidatesTokenCount: 1_000_000,
    thoughtsTokenCount: 100_000,
  });
  assertIgual(custo.tokensEntrada, 1_000_000, "tokens de entrada");
  assertIgual(custo.tokensSaida, 1_100_000, "tokens de saída");
  assertIgual(custo.custoCentavos, 1_678, "custo em centavos");
});

Deno.test("arredonda custo fracionário para cima", () => {
  const custo = calcularCustoTexto({
    promptTokenCount: 1,
    candidatesTokenCount: 0,
    thoughtsTokenCount: 0,
  });
  assertIgual(custo.custoCentavos, 1, "arredondamento");
});

Deno.test("tokens ausentes não são tratados como custo zero", () => {
  const custo = calcularCustoTexto(null);
  assertIgual(custo.tokensEntrada, null, "entrada ausente");
  assertIgual(custo.tokensSaida, null, "saída ausente");
  assertIgual(custo.custoCentavos, null, "custo ausente");
});

Deno.test("imagem 1K sem entrada custa 19 centavos com USD_BRL 5.5", () => {
  assertIgual(calcularCustoImagemCentavos(0), 19, "custo de imagem");
});

Deno.test("preflight de imagem inclui 131072 tokens e custa 127 centavos", () => {
  assertIgual(estimarCustoImagemCentavos(), 127, "estimativa superior");
  assertIgual(calcularCustoImagemCentavos(null), 127, "sem usage usa teto");
});

Deno.test("custo real de imagem soma tokens de entrada ao valor 1K", () => {
  assertIgual(calcularCustoImagemCentavos(1_000), 20, "entrada real");
});

Deno.test("preflight textual usa limite de saída e arredonda para cima", () => {
  assertIgual(
    estimarCustoTextoCentavos(100_000, 4_096),
    23,
    "estimativa conservadora",
  );
});
