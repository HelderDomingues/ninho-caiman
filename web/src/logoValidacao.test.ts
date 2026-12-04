import { describe, expect, it } from 'vitest';
import { detectarTipo, formatarTamanho, lerDimensoes, validarLogo } from './logoValidacao';

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const le16 = (v: number) => [v & 255, (v >> 8) & 255];
const be16 = (v: number) => [(v >> 8) & 255, v & 255];

function png(largura = 800, altura = 400, tamanho = 33) {
  const b = new Uint8Array(tamanho);
  b.set(PNG);
  const view = new DataView(b.buffer);
  view.setUint32(8, 13);
  b.set([73, 72, 68, 82], 12); // IHDR
  view.setUint32(16, largura);
  view.setUint32(20, altura);
  b.set([8, 6, 0, 0, 0], 24);
  return b;
}

function jpeg(largura = 800, altura = 400) {
  return new Uint8Array([
    0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, ...be16(altura), ...be16(largura), 3,
    1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9,
  ]);
}

function webp(tipo: 'VP8 ' | 'VP8L' | 'VP8X', dados: number[]) {
  const bytes = new Uint8Array(20 + dados.length);
  bytes.set([82, 73, 70, 70], 0); // RIFF
  new DataView(bytes.buffer).setUint32(4, bytes.length - 8, true);
  bytes.set([87, 69, 66, 80], 8); // WEBP
  bytes.set([...Array.from(tipo).map(c => c.charCodeAt(0))], 12);
  new DataView(bytes.buffer).setUint32(16, dados.length, true);
  bytes.set(dados, 20);
  return bytes;
}

const vp8 = (largura = 800, altura = 400) =>
  webp('VP8 ', [0, 0, 0, 0x9d, 1, 0x2a, ...le16(largura), ...le16(altura)]);
const vp8l = (largura = 640, altura = 480) => {
  const w = largura - 1;
  const h = altura - 1;
  return webp('VP8L', [0x2f, w & 255, ((w >> 8) & 63) | ((h & 3) << 6), (h >> 2) & 255, (h >> 10) & 15]);
};
const vp8x = (largura = 1200, altura = 600) => {
  const w = largura - 1;
  const h = altura - 1;
  return webp('VP8X', [0, 0, 0, 0, w & 255, (w >> 8) & 255, (w >> 16) & 255,
    h & 255, (h >> 8) & 255, (h >> 16) & 255]);
};

const arquivo = (nome: string, bytes: Uint8Array, tamanho = bytes.length) => ({ nome, bytes, tamanho });

describe('detectarTipo', () => {
  it('detecta PNG, JPEG, WebP e SVG pelo conteúdo', () => {
    expect(detectarTipo(png())).toBe('png');
    expect(detectarTipo(jpeg())).toBe('jpg');
    expect(detectarTipo(vp8())).toBe('webp');
    expect(detectarTipo(new TextEncoder().encode('\uFEFF  \n<?xml version="1.0"?><svg/>'))).toBe('svg');
    expect(detectarTipo(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe('lerDimensoes', () => {
  it('lê dimensões PNG, JPEG e WebP lossy, lossless e extended', () => {
    expect(lerDimensoes(png())).toEqual({ largura: 800, altura: 400 });
    expect(lerDimensoes(jpeg())).toEqual({ largura: 800, altura: 400 });
    expect(lerDimensoes(vp8())).toEqual({ largura: 800, altura: 400 });
    expect(lerDimensoes(vp8l())).toEqual({ largura: 640, altura: 480 });
    expect(lerDimensoes(vp8x())).toEqual({ largura: 1200, altura: 600 });
  });
});

describe('validarLogo', () => {
  it('aceita formatos válidos e avisa sobre JPG', () => {
    expect(validarLogo(arquivo('marca.png', png()))).toMatchObject({
      ok: true, tipo: 'png', extensao: 'png', largura: 800, altura: 400, avisos: [],
    });
    expect(validarLogo(arquivo('marca.webp', vp8()))).toMatchObject({
      ok: true, tipo: 'webp', extensao: 'webp', largura: 800, altura: 400,
    });
    expect(validarLogo(arquivo('marca.webp', vp8l()))).toMatchObject({
      ok: true, tipo: 'webp', extensao: 'webp', largura: 640, altura: 480,
    });
    expect(validarLogo(arquivo('marca.webp', vp8x()))).toMatchObject({
      ok: true, tipo: 'webp', extensao: 'webp', largura: 1200, altura: 600,
    });
    expect(validarLogo(arquivo('marca.jpg', jpeg()))).toMatchObject({
      ok: true, tipo: 'jpg', extensao: 'jpg', largura: 800, altura: 400,
      avisos: ['JPG não tem transparência. Prefira PNG ou WebP.'],
    });
  });

  it('usa o conteúdo, não o nome do arquivo', () => {
    expect(validarLogo(arquivo('marca.jpg', png()))).toMatchObject({ ok: true, tipo: 'png', extensao: 'png' });
    expect(validarLogo(arquivo('texto.png', new TextEncoder().encode('texto')))).toMatchObject({
      ok: false, erro: 'Arquivo não reconhecido. Envie PNG, WebP ou JPG.',
    });
  });

  it('recusa SVG com a mensagem própria', () => {
    const svg = new TextEncoder().encode(' \uFEFF <svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(validarLogo(arquivo('marca.svg', svg))).toMatchObject({
      ok: false, erro: 'SVG ainda não é aceito. Envie PNG ou WebP.',
    });
  });

  it('aceita exatamente 2 MB e recusa 2 MB mais um byte', () => {
    const maximo = 2 * 1024 * 1024;
    expect(validarLogo(arquivo('marca.png', png(800, 400, maximo)))).toMatchObject({ ok: true, tipo: 'png' });
    const acima = png(800, 400, maximo + 1);
    expect(validarLogo(arquivo('marca.png', acima))).toMatchObject({ ok: false });
  });

  it('recusa vazio, cabeçalho cortado e bytes aleatórios', () => {
    expect(validarLogo(arquivo('vazio.png', new Uint8Array()))).toMatchObject({ ok: false });
    expect(validarLogo(arquivo('cortado.png', PNG))).toMatchObject({ ok: false });
    expect(validarLogo(arquivo('aleatorio.png', new Uint8Array([1, 2, 3, 4, 5])))).toMatchObject({ ok: false });
  });
});

describe('formatarTamanho', () => {
  it('formata MB e KB em português', () => {
    expect(formatarTamanho(1_468_006)).toBe('1,4 MB');
    expect(formatarTamanho(320 * 1024)).toBe('320 KB');
  });
});
