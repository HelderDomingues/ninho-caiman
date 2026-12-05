export type TamanhoArte = { w: number; h: number; definido: boolean; cover?: boolean };
// Tamanhos confirmados pelo Ninho. Acrescente outros somente após decisão do canal.
export const TAMANHOS_CANAIS: Record<string, { w: number; h: number }> = { ig_imagem_unica: { w: 1080, h: 1440 } };
export function tamanhoDoFormato(id: string, proporcao: string | null, wImg: number, hImg: number): TamanhoArte {
  const tamanho = TAMANHOS_CANAIS[id];
  if (!tamanho) return { w: wImg, h: hImg, definido: false };
  const ratioCanal = tamanho.w / tamanho.h;
  const cover = Math.abs(wImg / hImg - ratioCanal) / ratioCanal > 0.01;
  return { ...tamanho, definido: true, ...(cover ? { cover: true } : {}) };
}
export function proporcaoRatio(proporcao: string | null) {
  if (!proporcao) return 0;
  const [w, h] = proporcao.split(':').map(Number);
  return w > 0 && h > 0 ? w / h : 0;
}
