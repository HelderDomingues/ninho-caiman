import { describe, expect, it } from 'vitest';
import { tamanhoDoFormato } from './arte/tamanhos';
import {
  escolherLogoPorLuminancia, razaoDeContraste, deveAplicarScrim, posicaoDoLogo, evitarColisao,
  quebrarChamada, renderArte, baixarCanvasJpeg, lerDimensoesJpeg,
} from './arte/renderArte';

describe('tamanhoDoFormato', () => {
  it('amplia Instagram imagem única para o tamanho definido', () => {
    expect(tamanhoDoFormato('ig_imagem_unica', '3:4', 896, 1200)).toEqual({ w: 1080, h: 1440, definido: true });
  });
  it('mantém o tamanho original quando o formato não tem dimensão definida', () => {
    expect(tamanhoDoFormato('outro', '1:1', 1024, 1024)).toEqual({ w: 1024, h: 1024, definido: false });
  });
  it('mantém a saída do canal e indica cover quando as proporções diferem', () => {
    expect(tamanhoDoFormato('ig_imagem_unica', '1:1', 1000, 1000)).toEqual({ w: 1080, h: 1440, definido: true, cover: true });
  });
});

describe('composição da arte', () => {
  it('escolhe logo clara em fundo escuro e logo escura em fundo claro', () => {
    expect(escolherLogoPorLuminancia(0.1, 'normal', 'clara')).toBe('clara');
    expect(escolherLogoPorLuminancia(0.9, 'normal', 'clara')).toBe('normal');
    expect(escolherLogoPorLuminancia(0.1, 'normal')).toBe('normal');
  });
  it('calcula contraste WCAG e ativa scrim abaixo de 4,5', () => {
    expect(razaoDeContraste('#000000', '#ffffff')).toBe(21);
    expect(razaoDeContraste('#eeeeee', '#ffffff')).toBeLessThan(4.5);
    expect(deveAplicarScrim(razaoDeContraste('#eeeeee', '#ffffff'))).toBe(true);
    expect(deveAplicarScrim(razaoDeContraste('#ffffff', '#000000'))).toBe(false);
  });
  it.each(['3:4', '1:1', '9:16'])('dimensiona e posiciona logo para %s', (ratio) => {
    const h = ratio === '9:16' ? 1778 : ratio === '1:1' ? 1000 : 1333;
    const p = posicaoDoLogo(1000, h, 1, 1, ratio === '9:16' ? 0.20 : 0);
    expect((p.x + p.w) / 1000).toBeCloseTo(0.95, 5);
    expect(p.x / 1000).toBeGreaterThanOrEqual(0.77);
    expect(p.w / 1000).toBeLessThanOrEqual(0.18);
    if (ratio === '9:16') expect((p.y + p.h) / h).toBeLessThanOrEqual(0.8);
  });
  it('move a chamada para cima se ela encostar no logo', () => {
    expect(evitarColisao({ x: 10, y: 80, w: 80, h: 15 }, { x: 75, y: 80, w: 18, h: 10 }).y).toBeLessThan(80);
  });
  it('quebra chamada curta, longa e trunca a muito longa com aviso', () => {
    expect(quebrarChamada('Olá', 500, 100).linhas).toEqual(['Olá']);
    expect(quebrarChamada('Uma chamada que precisa ocupar algumas linhas', 280, 130).linhas.length).toBeLessThanOrEqual(3);
    const longa = quebrarChamada('palavra '.repeat(100), 240, 80);
    expect(longa.aviso).toBeTruthy();
    expect(longa.linhas).toHaveLength(3);
    expect(longa.linhas[2]).toContain('…');
  });
});

describe('renderArte', () => {
  it('não exige logo e mantém posições relativas em larguras diferentes', async () => {
    const a = await renderArte({ imagem: fakeBitmap(), chamada: 'Chamada de teste', w: 1080, h: 1440, identidade: {}, fonteTitulo: 'Arial' }, { canvas: fakeCanvas });
    const b = await renderArte({ imagem: fakeBitmap(), chamada: 'Chamada de teste', w: 540, h: 720, identidade: {}, fonteTitulo: 'Arial' }, { canvas: fakeCanvas });
    expect(a.aviso).toBeUndefined();
    expect(a.layout.chamada.x / 1080).toBeCloseTo(b.layout.chamada.x / 540, 5);
    expect(a.layout.chamada.y / 1440).toBeCloseTo(b.layout.chamada.y / 720, 5);
  });
  it('devolve aviso se o carregamento da logo falhar', async () => {
    const r = await renderArte({ imagem: fakeBitmap(), chamada: 'Teste', w: 1080, h: 1440, identidade: { logo_path: 'x' }, fonteTitulo: 'Arial' }, { canvas: fakeCanvas, carregarLogo: async () => { throw Error('falhou'); } });
    expect(r.aviso).toMatch(/logo/i);
  });
  it('exporta JPEG com as dimensões solicitadas e nunca um blob vazio', async () => {
    const canvas = fakeCanvas(1080, 1440);
    const blob = await baixarCanvasJpeg(canvas);
    expect(blob.type).toBe('image/jpeg');
    expect(blob.size).toBeGreaterThan(0);
    expect(await lerDimensoesJpeg(blob)).toEqual({ w: 1080, h: 1440 });
  });
});

function fakeBitmap(): ImageBitmap { return { width: 896, height: 1200, close() {} } as ImageBitmap; }
function fakeCanvas(w = 1080, h = 1440): HTMLCanvasElement {
  return { width: w, height: h, getContext: () => ({ drawImage() {}, fillRect() {}, fillText() {}, measureText: (s: string) => ({ width: s.length * 10 }), save() {}, restore() {}, beginPath() {}, roundRect() {}, clip() {}, createLinearGradient: () => ({ addColorStop() {} }), set font(_: string) {}, set fillStyle(_: any) {}, set textBaseline(_: string) {}, set shadowColor(_: string) {}, set shadowBlur(_: number) {}, set shadowOffsetX(_: number) {}, set shadowOffsetY(_: number) {}, set textAlign(_: string) {} }), toBlob: (cb: BlobCallback) => cb(new Blob([new Uint8Array([0xff,0xd8,0xff,0xc0,0,17,8,(h>>8)&255,h&255,(w>>8)&255,w&255,3,1,0x11,0,2,0x11,0,3,0x11,0,0xff,0xd9])], { type: 'image/jpeg' })) } as unknown as HTMLCanvasElement;
}
