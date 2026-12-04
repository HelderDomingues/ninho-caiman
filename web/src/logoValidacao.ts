export type TipoLogo = 'png' | 'webp' | 'jpg' | 'svg';
export type DimensoesLogo = { largura: number; altura: number };
export type TipoImagemLogo = Exclude<TipoLogo, 'svg'>;
export type ResultadoLogo =
  | { ok: true; tipo: TipoImagemLogo; extensao: TipoImagemLogo; largura: number; altura: number; avisos: string[] }
  | { ok: false; erro: string };

const MAX_BYTES = 2 * 1024 * 1024;
const PNG_MAGIC = [137, 80, 78, 71, 13, 10, 26, 10];
const JPEG_SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function igual(bytes: Uint8Array, inicio: number, esperado: number[]) {
  return esperado.every((v, i) => bytes[inicio + i] === v);
}

function dimensoes(largura: number, altura: number): DimensoesLogo | null {
  return largura > 0 && altura > 0 ? { largura, altura } : null;
}

function inteiro24Le(bytes: Uint8Array, offset: number) {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

export function detectarTipo(bytes: Uint8Array): TipoLogo | null {
  if (bytes.length >= PNG_MAGIC.length && igual(bytes, 0, PNG_MAGIC)) return 'png';
  if (bytes.length >= 3 && igual(bytes, 0, [0xff, 0xd8, 0xff])) return 'jpg';
  if (bytes.length >= 12 && igual(bytes, 0, [82, 73, 70, 70]) && igual(bytes, 8, [87, 69, 66, 80])) return 'webp';

  const texto = new TextDecoder().decode(bytes).replace(/^\uFEFF/, '').trimStart();
  if (/^<svg(?:[\s/>])/i.test(texto) || /^<\?xml\b/i.test(texto)) return 'svg';
  return null;
}

function dimensoesJpeg(bytes: Uint8Array): DimensoesLogo | null {
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    while (bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) return null;

    const marcador = bytes[offset++];
    if (marcador === 0xd9 || marcador === 0xda) return null;
    if (marcador === 0x00) return null;
    if (marcador === 0xd8 || marcador === 0x01 || (marcador >= 0xd0 && marcador <= 0xd7)) continue;
    if (offset + 2 > bytes.length) return null;

    const tamanho = (bytes[offset] << 8) | bytes[offset + 1];
    if (tamanho < 2 || offset + tamanho > bytes.length) return null;
    if (JPEG_SOF.has(marcador)) {
      if (tamanho < 7) return null;
      const altura = (bytes[offset + 3] << 8) | bytes[offset + 4];
      const largura = (bytes[offset + 5] << 8) | bytes[offset + 6];
      return dimensoes(largura, altura);
    }
    offset += tamanho;
  }
  return null;
}

function dimensoesWebp(bytes: Uint8Array): DimensoesLogo | null {
  if (bytes.length < 20) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tamanhoChunk = view.getUint32(16, true);
  if (tamanhoChunk > bytes.length - 20) return null;
  const chunk = String.fromCharCode(...bytes.subarray(12, 16));

  if (chunk === 'VP8 ' && tamanhoChunk >= 10 && bytes.length >= 30 &&
      igual(bytes, 23, [0x9d, 0x01, 0x2a])) {
    const largura = ((bytes[27] & 0x3f) << 8) | bytes[26];
    const altura = ((bytes[29] & 0x3f) << 8) | bytes[28];
    return dimensoes(largura, altura);
  }
  if (chunk === 'VP8L' && tamanhoChunk >= 5 && bytes[20] === 0x2f) {
    const largura = 1 + bytes[21] + ((bytes[22] & 0x3f) << 8);
    const altura = 1 + (bytes[22] >> 6) + (bytes[23] << 2) + ((bytes[24] & 0x0f) << 10);
    return dimensoes(largura, altura);
  }
  if (chunk === 'VP8X' && tamanhoChunk >= 10 && bytes.length >= 30) {
    return dimensoes(1 + inteiro24Le(bytes, 24), 1 + inteiro24Le(bytes, 27));
  }
  return null;
}

export function lerDimensoes(bytes: Uint8Array): DimensoesLogo | null {
  const tipo = detectarTipo(bytes);
  if (tipo === 'png') {
    if (bytes.length < 24 || !igual(bytes, 12, [73, 72, 68, 82])) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return dimensoes(view.getUint32(16), view.getUint32(20));
  }
  if (tipo === 'jpg') return dimensoesJpeg(bytes);
  if (tipo === 'webp') return dimensoesWebp(bytes);
  return null;
}

export function validarLogo({ nome: _nome, tamanho, bytes }: {
  nome: string; tamanho: number; bytes: Uint8Array;
}): ResultadoLogo {
  if (tamanho <= 0 || bytes.length === 0) {
    return { ok: false, erro: 'Arquivo vazio. Escolha uma imagem PNG, WebP ou JPG.' };
  }
  if (tamanho > MAX_BYTES) {
    return { ok: false, erro: `Arquivo de ${formatarTamanho(tamanho)} (${tamanho} bytes). O limite é 2 MB.` };
  }

  const tipo = detectarTipo(bytes);
  if (tipo === 'svg') return { ok: false, erro: 'SVG ainda não é aceito. Envie PNG ou WebP.' };
  if (!tipo) return { ok: false, erro: 'Arquivo não reconhecido. Envie PNG, WebP ou JPG.' };

  const tamanhoImagem = lerDimensoes(bytes);
  if (!tamanhoImagem) return { ok: false, erro: 'Não foi possível ler as dimensões. O arquivo está incompleto ou inválido.' };

  return {
    ok: true,
    tipo,
    extensao: tipo,
    ...tamanhoImagem,
    avisos: tipo === 'jpg' ? ['JPG não tem transparência. Prefira PNG ou WebP.'] : [],
  };
}

export function formatarTamanho(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(bytes / (1024 * 1024))} MB`;
  }
  if (bytes >= 1024) {
    return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(bytes / 1024)} KB`;
  }
  return `${Math.max(0, bytes)} bytes`;
}
