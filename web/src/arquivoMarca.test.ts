import { describe, expect, it } from 'vitest';
import { agendarExclusao, caminhoMarca, contentTypeImagem, remocaoSegura, validarFonte } from './arquivoMarca';
import { validarLogo } from './logoValidacao';

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const be16 = (v: number) => [(v >> 8) & 255, v & 255];

function png(largura = 800, altura = 400) {
  const bytes = new Uint8Array(33);
  bytes.set(PNG);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  bytes.set([73, 72, 68, 82], 12);
  view.setUint32(16, largura);
  view.setUint32(20, altura);
  bytes.set([8, 6, 0, 0, 0], 24);
  return bytes;
}

function jpeg(largura = 800, altura = 400) {
  return new Uint8Array([
    0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, ...be16(altura), ...be16(largura), 3,
    1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9,
  ]);
}

const conta = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

describe('upload de imagem de apoio', () => {
  it('foto.JPEG com bytes de JPEG vira imagem_path.jpg com image/jpeg', () => {
    const validacao = validarLogo({ nome: 'foto.JPEG', tamanho: 1000, bytes: jpeg() });
    expect(validacao.ok).toBe(true);
    if (!validacao.ok) return;
    expect(caminhoMarca(conta, 'imagem_path', validacao.extensao)).toBe(`${conta}/imagem_path.jpg`);
    expect(contentTypeImagem(validacao.tipo)).toBe('image/jpeg');
  });

  it('nome .jpeg com bytes de PNG vira .png com image/png', () => {
    const validacao = validarLogo({ nome: 'foto.jpeg', tamanho: 1000, bytes: png() });
    expect(validacao.ok).toBe(true);
    if (!validacao.ok) return;
    expect(caminhoMarca(conta, 'imagem_path', validacao.extensao)).toBe(`${conta}/imagem_path.png`);
    expect(contentTypeImagem(validacao.tipo)).toBe('image/png');
  });

  it('não depende de file.type: arquivo sem tipo usa os bytes', async () => {
    const file = new File([jpeg()], 'foto.JPEG', { type: '' });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const validacao = validarLogo({ nome: file.name, tamanho: file.size, bytes });
    expect(file.type).toBe('');
    expect(validacao.ok).toBe(true);
    if (!validacao.ok) return;
    expect(caminhoMarca(conta, 'imagem_path', validacao.extensao)).toBe(`${conta}/imagem_path.jpg`);
    expect(contentTypeImagem(validacao.tipo)).toBe('image/jpeg');
  });

  it('recusa SVG, vazio e acima de 2 MB sem upload', () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(validarLogo({ nome: 'apoio.svg', tamanho: svg.length, bytes: svg })).toMatchObject({ ok: false });
    expect(validarLogo({ nome: 'apoio.png', tamanho: 0, bytes: new Uint8Array() })).toMatchObject({ ok: false });
    const acima = new Uint8Array(2 * 1024 * 1024 + 1);
    acima.set(PNG);
    expect(validarLogo({ nome: 'apoio.png', tamanho: acima.length, bytes: acima })).toMatchObject({ ok: false });
  });
});

describe('troca de arquivo no bucket marca', () => {
  it('mesmo caminho não agenda exclusão e pode ser salvo de novo', () => {
    const path = `${conta}/imagem_path.jpg`;
    expect(agendarExclusao([], path, path)).toEqual([]);
    expect(agendarExclusao([`${conta}/logo_path.png`], path, path)).toEqual([`${conta}/logo_path.png`]);
  });

  it('troca png para jpg agenda o antigo e nunca o novo', () => {
    const antigo = `${conta}/imagem_path.png`;
    const novo = `${conta}/imagem_path.jpg`;
    const agendados = agendarExclusao([], antigo, novo);
    expect(agendados).toEqual([antigo]);
    expect(agendados).not.toContain(novo);
  });

  it('remocaoSegura protege logo, logo clara e imagem atuais', () => {
    const logo = `${conta}/logo_path.png`;
    const clara = `${conta}/logo_clara_path.png`;
    const imagem = `${conta}/imagem_path.jpg`;
    const antiga = `${conta}/imagem_path.png`;
    expect(remocaoSegura([logo, clara, imagem, antiga], {
      logo_path: logo, logo_clara_path: clara, imagem_path: imagem,
    })).toEqual([antiga]);
  });
});

describe('arquivo da fonte', () => {
  it('aceita ttf, otf e woff2 com o content type certo', () => {
    expect(validarFonte({ nome: 'marca.ttf', tamanho: 1000 }))
      .toEqual({ ok: true, extensao: 'ttf', contentType: 'font/ttf' });
    expect(validarFonte({ nome: 'marca.OTF', tamanho: 1000 }))
      .toEqual({ ok: true, extensao: 'otf', contentType: 'font/otf' });
    expect(validarFonte({ nome: 'marca.woff2', tamanho: 1000 }))
      .toEqual({ ok: true, extensao: 'woff2', contentType: 'font/woff2' });
  });

  it('recusa extensão errada, vazio e acima de 2 MB com mensagem em português', () => {
    expect(validarFonte({ nome: 'virus.exe', tamanho: 1000 })).toEqual({
      ok: false, erro: 'Envie um arquivo de fonte TTF, OTF ou WOFF2.',
    });
    expect(validarFonte({ nome: 'marca.ttf', tamanho: 0 })).toMatchObject({ ok: false });
    expect(validarFonte({ nome: 'marca.woff2', tamanho: 2 * 1024 * 1024 + 1 })).toMatchObject({ ok: false });
  });
});
