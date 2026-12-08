import { vetarPeca } from "./vetos.ts";
function assert(c: unknown, n: string) { if (!c) throw new Error(n); }
const base = {
  w: 1000, h: 1250,
  chamada: { texto: "Conhecimento vira sistema", copia: "Conhecimento vira sistema", caixa: { x: 90, y: 1000, w: 600, h: 120 } },
  contrasteChamada: 7,
  logo: { caixa: { x: 800, y: 1100, w: 100, h: 50 }, larguraOriginal: 200, alturaOriginal: 100 },
};
const codigos = (e: Parameters<typeof vetarPeca>[0]) => vetarPeca(e).map((v) => v.codigo);
Deno.test("peça boa passa", () => assert(codigos(base).length === 0, "boa passa"));
Deno.test("contraste baixo veta", () => assert(codigos({ ...base, contrasteChamada: 1.4 }).includes("contraste"), "contraste"));
Deno.test("margem veta", () => assert(codigos({ ...base, chamada: { ...base.chamada, caixa: { x: -20, y: 1000, w: 600, h: 120 } } }).includes("margem"), "margem"));
Deno.test("cópia diferente veta", () => assert(codigos({ ...base, chamada: { ...base.chamada, texto: "Conhecimento vira sistema grátis" } }).includes("copia_diferente"), "cópia"));
Deno.test("texto pequeno veta", () => assert(codigos({ ...base, chamada: { ...base.chamada, caixa: { x: 90, y: 1000, w: 600, h: 14 } } }).includes("texto_pequeno"), "pequeno"));
Deno.test("logo deformado veta", () => assert(codigos({ ...base, logo: { ...base.logo, caixa: { x: 800, y: 1100, w: 160, h: 40 } } }).includes("logo_deformado"), "deformado"));
Deno.test("logo sobre texto veta", () => assert(codigos({ ...base, logo: { ...base.logo, caixa: { x: 600, y: 1050, w: 100, h: 50 } } }).includes("logo_sobre_texto"), "sobre texto"));
