// Vetos em código para a peça pronta. Funções puras, sem dependências.
// Não usa OCR: a cópia é comparada com o texto do brief, não com os pixels.
export type Caixa = { x: number; y: number; w: number; h: number };
export type EntradaVetos = {
  w: number;
  h: number;
  chamada: { texto: string; copia: string; caixa: Caixa };
  contrasteChamada: number; // razaoDeContraste(), 4.5 é o mínimo
  logo?: { caixa: Caixa; larguraOriginal: number; alturaOriginal: number };
};
export type Veto = { codigo: string; mensagem: string };

const MARGEM_MIN = 0.03; // fração da largura
const ALTURA_MIN_TEXTO = 0.02; // fração da altura (limite escolhido nos testes, ajustar)
const CONTRASTE_MIN = 4.5;
const TOLERANCIA_PROPORCAO_LOGO = 0.05;

function cruzam(a: Caixa, b: Caixa) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function vetarPeca(e: EntradaVetos): Veto[] {
  const v: Veto[] = [];
  const m = e.w * MARGEM_MIN;
  const c = e.chamada.caixa;
  if (c.x < m || c.y < m || c.x + c.w > e.w - m || c.y + c.h > e.h - m) {
    v.push({ codigo: "margem", mensagem: "Título fora da margem de segurança." });
  }
  if (c.h < e.h * ALTURA_MIN_TEXTO) {
    v.push({ codigo: "texto_pequeno", mensagem: "Título pequeno demais." });
  }
  if (e.chamada.texto.trim() !== e.chamada.copia.trim()) {
    v.push({ codigo: "copia_diferente", mensagem: "Texto da peça difere do texto aprovado." });
  }
  if (e.contrasteChamada < CONTRASTE_MIN) {
    v.push({ codigo: "contraste", mensagem: `Contraste ${e.contrasteChamada} abaixo de ${CONTRASTE_MIN}.` });
  }
  if (e.logo) {
    const l = e.logo.caixa;
    const original = e.logo.larguraOriginal / e.logo.alturaOriginal;
    if (Math.abs(l.w / l.h - original) / original > TOLERANCIA_PROPORCAO_LOGO) {
      v.push({ codigo: "logo_deformado", mensagem: "Logo com proporção diferente da original." });
    }
    if (cruzam(l, c)) v.push({ codigo: "logo_sobre_texto", mensagem: "Logo cruza o título." });
    if (l.x < m || l.y < m || l.x + l.w > e.w - m || l.y + l.h > e.h - m) {
      v.push({ codigo: "logo_na_borda", mensagem: "Logo fora da margem de segurança." });
    }
  }
  return v;
}
