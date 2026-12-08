export type Retangulo = { x: number; y: number; w: number; h: number };
export type IdentidadeArte = { logo_path?: string; logo_clara_path?: string; fonte_arquivo_path?: string; cor_primaria?: string; fonte_titulo?: string };
export type ResultadoRender = { canvas: HTMLCanvasElement; aviso?: string; avisos: string[]; layout: { chamada: Retangulo; logo?: Retangulo; fontePx: number; scrim: boolean; contrasteFundo: number } };
type OpcoesRender = { canvas?: (w: number, h: number) => HTMLCanvasElement; carregarLogo?: (path: string) => Promise<ImageBitmap>; modoFundoClaro?: ModoFundoClaro };
// Estilo convertido de .hx-art-foto .hx-art-text em style.css.
export const ESTILO_CHAMADA = { left: 0.09, bottom: 0.09, right: 0.09, cor: '#ffffff', peso: 600, lineHeight: 1.15, tracking: -0.02, minFonte: 0.025, fonte: 0.054 };
export const STORIES_SEGURO = { topo: 0.14, base: 0.20 }; // padrão do Ninho, não regra da rede
const MARGEM_LOGO = 0.05, MAX_LARGURA_LOGO = 0.18, MAX_ALTURA_LOGO = 0.10;
export function luminancia(rgb: [number, number, number]) { const lin = rgb.map(v => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]; }
function rgb(hex: string): [number, number, number] { const s = hex.replace('#', ''); return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)]; }
export function razaoDeContraste(texto: string, fundo: string) { const a = luminancia(rgb(texto)), b = luminancia(rgb(fundo)); return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100; }
export function deveAplicarScrim(contraste: number) { return contraste < 4.5; }
export function escolherLogoPorLuminancia(fundo: number, logo?: string, logoClara?: string) { if (logo && logoClara) return fundo < 0.45 ? logoClara : logo; return logo || logoClara; }
export const CONTRASTE_MIN_LOGO_BRANCO = 3;
export function logoBrancoLegivel(lumArea: number) { return 1.05 / (lumArea + 0.05) >= CONTRASTE_MIN_LOGO_BRANCO; }
export type ModoFundoClaro = 'scrim' | 'colorido';
export function decidirLogo(lumArea: number, logo?: string, logoClara?: string, modo: ModoFundoClaro = 'scrim'): { path?: string; scrimLogo: boolean } {
  if (logoClara && logoBrancoLegivel(lumArea)) return { path: logoClara, scrimLogo: false };
  if (logoClara && (!logo || modo === 'scrim')) return { path: logoClara, scrimLogo: true };
  return { path: logo, scrimLogo: false };
}
export function posicaoDoLogo(w: number, h: number, logoW = 1, logoH = 1, safeBottom = 0): Retangulo { const largura = Math.min(w * MAX_LARGURA_LOGO, h * MAX_ALTURA_LOGO * logoW / logoH); const altura = largura * logoH / logoW; return { x: w * (1 - MARGEM_LOGO) - largura, y: h * (1 - safeBottom - MARGEM_LOGO) - altura, w: largura, h: altura }; }
export function evitarColisao(chamada: Retangulo, logo: Retangulo): Retangulo { const colide = chamada.x < logo.x + logo.w && chamada.x + chamada.w > logo.x && chamada.y < logo.y + logo.h && chamada.y + chamada.h > logo.y; return colide ? { ...chamada, y: Math.max(0, logo.y - chamada.h - chamada.h * 0.18) } : chamada; }
export function quebrarChamada(texto: string, largura: number, altura: number, medir = (s: string, px: number) => s.length * px * 0.54) {
  let px = largura * ESTILO_CHAMADA.fonte; const minimo = largura * ESTILO_CHAMADA.minFonte;
  const wrap = (size: number) => { const linhas: string[] = []; let atual = ''; for (const palavra of texto.trim().split(/\s+/)) { const teste = atual ? `${atual} ${palavra}` : palavra; if (atual && medir(teste, size) > largura * (1 - ESTILO_CHAMADA.left - ESTILO_CHAMADA.right)) { linhas.push(atual); atual = palavra; } else atual = teste; } if (atual) linhas.push(atual); return linhas; };
  let linhas = wrap(px); while ((linhas.length > 3 || linhas.length * px * ESTILO_CHAMADA.lineHeight > altura) && px > minimo) { px *= 0.92; linhas = wrap(px); }
  let aviso = ''; if (linhas.length > 3 || linhas.length * px * ESTILO_CHAMADA.lineHeight > altura) { linhas = linhas.slice(0, 3); const max = largura * (1 - ESTILO_CHAMADA.left - ESTILO_CHAMADA.right); while (linhas[2] && medir(linhas[2] + '…', minimo) > max) linhas[2] = linhas[2].slice(0, -1).trimEnd(); linhas[2] = (linhas[2] || '').replace(/[.,;:!?…]*$/, '') + '…'; px = minimo; aviso = 'A chamada foi encurtada para caber na arte.'; }
  return { linhas, fontePx: px, aviso, altura: linhas.length * px * ESTILO_CHAMADA.lineHeight };
}
export async function renderArte(input: { imagem: ImageBitmap; chamada: string; w: number; h: number; identidade: IdentidadeArte; logo?: ImageBitmap; logoClara?: ImageBitmap; fonteTitulo?: string; cover?: boolean }, opcoes: OpcoesRender = {}): Promise<ResultadoRender> {
  const canvas = (opcoes.canvas || ((w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }))(input.w, input.h); canvas.width = input.w; canvas.height = input.h;
  const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Canvas indisponível.'); desenharCover(ctx, input.imagem, input.w, input.h);
  const avisos: string[] = [], stories = input.h / input.w > 1.6, safeTop = stories ? STORIES_SEGURO.topo : 0, safeBottom = stories ? STORIES_SEGURO.base : 0, areaH = input.h * (1 - safeTop - safeBottom);
  const layoutTxt = quebrarChamada(input.chamada || '', input.w, areaH, (s, px) => { ctx.font = `600 ${px}px ${input.fonteTitulo || 'sans-serif'}`; return ctx.measureText(s).width; });
  let chamada: Retangulo = { x: input.w * ESTILO_CHAMADA.left, y: input.h * (1 - safeBottom) - input.h * ESTILO_CHAMADA.bottom - layoutTxt.altura, w: input.w * (1 - ESTILO_CHAMADA.left - ESTILO_CHAMADA.right), h: layoutTxt.altura };
  const lumAreaLogo = amostraLuminanciaAlta(ctx, { x: input.w * 0.77, y: input.h * (1 - safeBottom) - input.h * 0.15, w: input.w * 0.18, h: input.h * 0.1 }); const decisaoLogo = decidirLogo(lumAreaLogo, input.identidade.logo_path, input.identidade.logo_clara_path, opcoes.modoFundoClaro); const logoPath = decisaoLogo.path; let logoBitmap = input.logo;
  if (logoPath && !logoBitmap && opcoes.carregarLogo) { try { logoBitmap = await opcoes.carregarLogo(logoPath); } catch { avisos.push('Não foi possível carregar o logo. A peça foi exportada sem logo.'); } }
  let logo: Retangulo | undefined;
  if (logoBitmap) { logo = posicaoDoLogo(input.w, input.h, logoBitmap.width, logoBitmap.height, safeBottom); chamada = evitarColisao(chamada, logo); }
  const contrasteFundo = razaoDeContraste(ESTILO_CHAMADA.cor, amostraHexPercentil(ctx, chamada, 0.9));
  const scrim = deveAplicarScrim(contrasteFundo);
  if (scrim) { const g = ctx.createLinearGradient(0, chamada.y - chamada.h * 0.35, 0, chamada.y + chamada.h * 1.2); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.35, 'rgba(0,0,0,.72)'); g.addColorStop(1, 'rgba(0,0,0,.88)'); ctx.fillStyle = g; ctx.fillRect(chamada.x - input.w * 0.09, chamada.y - chamada.h * 0.35, input.w, chamada.h * 1.55); }
  if (logoBitmap && logo && decisaoLogo.scrimLogo) { const m = logo.h * 0.6, g = ctx.createRadialGradient(logo.x + logo.w / 2, logo.y + logo.h / 2, logo.h * 0.2, logo.x + logo.w / 2, logo.y + logo.h / 2, logo.w / 2 + m); g.addColorStop(0, 'rgba(0,0,0,.62)'); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(logo.x - m * 2, logo.y - m * 2, logo.w + m * 4, logo.h + m * 4); }
  if (logoBitmap && logo) ctx.drawImage(logoBitmap, logo.x, logo.y, logo.w, logo.h);
  ctx.font = `600 ${layoutTxt.fontePx}px "${input.fonteTitulo || 'sans-serif'}", sans-serif`; ctx.fillStyle = ESTILO_CHAMADA.cor; ctx.textBaseline = 'top'; ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = input.w * 0.009; ctx.shadowOffsetY = input.h * 0.0014;
  const step = layoutTxt.fontePx * ESTILO_CHAMADA.lineHeight; layoutTxt.linhas.forEach((linha, i) => desenharTextoComTracking(ctx, linha, chamada.x, chamada.y + i * step, layoutTxt.fontePx * ESTILO_CHAMADA.tracking));
  if (layoutTxt.aviso) avisos.push(layoutTxt.aviso); if (logoPath && logoBitmap && /\.jpe?g$/i.test(logoPath)) avisos.push('O logo está em JPG. Prefira PNG ou WebP para preservar transparência.');
  return { canvas, avisos, aviso: avisos[0], layout: { chamada, logo, fontePx: layoutTxt.fontePx, scrim, contrasteFundo } };
}
function desenharCover(ctx: CanvasRenderingContext2D, imagem: ImageBitmap, w: number, h: number) { const scale = Math.max(w / imagem.width, h / imagem.height), sw = w / scale, sh = h / scale; ctx.drawImage(imagem, (imagem.width - sw) / 2, (imagem.height - sh) / 2, sw, sh, 0, 0, w, h); }
function amostraLuminanciaAlta(ctx: CanvasRenderingContext2D, r: Retangulo) { try { const d = ctx.getImageData(r.x, r.y, Math.max(1, r.w), Math.max(1, r.h)).data; const t: number[] = []; const stride = Math.max(4, Math.floor(d.length / 800 / 4) * 4); for (let i = 0; i < d.length; i += stride) t.push(luminancia([d[i], d[i + 1], d[i + 2]])); if (!t.length) return 0.5; t.sort((x, y) => x - y); return t[Math.min(t.length - 1, Math.floor(t.length * 0.9))]; } catch { return 0.5; } }
function amostraLuminancia(ctx: CanvasRenderingContext2D, r: Retangulo) { try { const d = ctx.getImageData(r.x, r.y, Math.max(1, r.w), Math.max(1, r.h)).data; let sum = 0, n = 0, stride = Math.max(4, Math.floor(d.length / 800 / 4) * 4); for (let i = 0; i < d.length; i += stride) { sum += luminancia([d[i], d[i + 1], d[i + 2]]); n++; } return n ? sum / n : 0.5; } catch { return 0.5; } }
function amostraHexPercentil(ctx: CanvasRenderingContext2D, r: Retangulo, percentil: number) {
  try {
    const x = Math.max(0, Math.floor(r.x)), y = Math.max(0, Math.floor(r.y));
    const w = Math.max(1, Math.min(ctx.canvas.width - x, Math.ceil(r.w))), h = Math.max(1, Math.min(ctx.canvas.height - y, Math.ceil(r.h)));
    const d = ctx.getImageData(x, y, w, h).data; const tons: number[] = [];
    const stride = Math.max(4, Math.floor(d.length / 800 / 4) * 4);
    for (let i = 0; i < d.length; i += stride) tons.push(luminancia([d[i], d[i + 1], d[i + 2]]));
    tons.sort((a, b) => a - b);
    const l = tons[Math.min(tons.length - 1, Math.floor(tons.length * percentil))] ?? 0.5;
    const v = Math.round(l * 255).toString(16).padStart(2, '0'); return `#${v}${v}${v}`;
  } catch { return '#808080'; }
}
function desenharTextoComTracking(ctx: CanvasRenderingContext2D, texto: string, x: number, y: number, tracking: number) {
  if (!tracking) { ctx.fillText(texto, x, y); return; }
  for (const caractere of texto) { ctx.fillText(caractere, x, y); x += ctx.measureText(caractere).width + tracking; }
}
export function baixarCanvasJpeg(canvas: HTMLCanvasElement) { return new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob && blob.size ? resolve(blob) : reject(new Error('Não foi possível criar o arquivo JPEG.')), 'image/jpeg', 0.92)); }
export async function lerDimensoesJpeg(blob: Blob): Promise<{ w: number; h: number }> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const sof = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  let i = 2;
  while (i + 8 < bytes.length) {
    if (bytes[i] !== 0xff) { i++; continue; }
    const marker = bytes[i + 1]; i += 2;
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    const length = (bytes[i] << 8) | bytes[i + 1];
    if (sof.has(marker)) return { h: (bytes[i + 3] << 8) | bytes[i + 4], w: (bytes[i + 5] << 8) | bytes[i + 6] };
    if (length < 2) break;
    i += length;
  }
  throw new Error('O arquivo JPEG não contém dimensões válidas.');
}
export function carregarBitmap(blob: Blob) { return createImageBitmap(blob); }
export async function carregarFonteArmazenada(storage: any, path?: string, nome?: string) { if (!path || !nome || typeof FontFace === 'undefined') return; const { data, error } = await storage.from('marca').download(path); if (error || !data) throw new Error('Não foi possível carregar a fonte da marca.'); const face = new FontFace(nome, await data.arrayBuffer()); await face.load(); document.fonts.add(face); await document.fonts.load(`600 24px "${nome}"`); }
