// Dinheiro em reais digitado como texto. Aceita "12,50" e "12.50"; com os dois
// separadores, o ponto é milhar e a vírgula é decimal ("1.250,00").
export function paraCentavos(texto: string): number | null {
  const s = texto.trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
  if (!s) return null;
  const virgulas = (s.match(/,/g) || []).length;
  const pontos = (s.match(/\./g) || []).length;
  if (!virgulas && /\.\d{3}$/.test(s)) return null;
  let normal: string;
  if (virgulas && pontos) {
    if (!/^\d{1,3}(?:\.\d{3})+,\d+$/.test(s)) return null;
    normal = s.replace(/\./g, '').replace(',', '.');
  } else if (virgulas) {
    if (virgulas > 1 || !/^\d+,\d+$/.test(s)) return null;
    normal = s.replace(',', '.');
  } else if (pontos > 1) {
    if (!/^\d{1,3}(?:\.\d{3})+$/.test(s)) return null;
    normal = s.replace(/\./g, ''); // "1.250.000" é milhar
  } else {
    if (!/^\d+(?:\.\d+)?$/.test(s)) return null;
    normal = s; // "12.50" é decimal
  }
  const valor = Number(normal);
  return Number.isFinite(valor) ? Math.round(valor * 100) : null;
}

export function formatarReais(centavos: number | null): string {
  if (centavos == null) return '';
  return (centavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
