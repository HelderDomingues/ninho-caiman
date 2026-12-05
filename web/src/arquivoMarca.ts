import { formatarTamanho } from './logoValidacao';
import type { TipoImagemLogo } from './logoValidacao';

export type ExtensaoFonte = 'ttf' | 'otf' | 'woff2';
export type CampoArquivo = 'logo_path' | 'logo_clara_path' | 'imagem_path' | 'fonte_arquivo_path';

const MAX_BYTES = 2 * 1024 * 1024;
const EXTENSOES_FONTE: ExtensaoFonte[] = ['ttf', 'otf', 'woff2'];
const CONTENT_TYPE_FONTE: Record<ExtensaoFonte, string> = {
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff2: 'font/woff2',
};

export function caminhoMarca(accountId: string, campo: CampoArquivo, extensao: string) {
  return `${accountId}/${campo}.${extensao}`;
}

export function contentTypeImagem(tipo: TipoImagemLogo) {
  return tipo === 'jpg' ? 'image/jpeg' : `image/${tipo}`;
}

export function validarFonte({ nome, tamanho }: { nome: string; tamanho: number }):
  | { ok: true; extensao: ExtensaoFonte; contentType: string }
  | { ok: false; erro: string } {
  const extensao = nome.split('.').pop()?.toLowerCase() as ExtensaoFonte | undefined;
  if (!extensao || !EXTENSOES_FONTE.includes(extensao)) {
    return { ok: false, erro: 'Envie um arquivo de fonte TTF, OTF ou WOFF2.' };
  }
  if (tamanho <= 0) {
    return { ok: false, erro: 'Arquivo vazio. Escolha uma fonte TTF, OTF ou WOFF2.' };
  }
  if (tamanho > MAX_BYTES) {
    return { ok: false, erro: `Arquivo de ${formatarTamanho(tamanho)} (${tamanho} bytes). O limite é 2 MB.` };
  }
  return { ok: true, extensao, contentType: CONTENT_TYPE_FONTE[extensao] };
}

export function agendarExclusao(atuais: string[], anterior: string, novo: string) {
  const restantes = atuais.filter(path => path !== novo);
  return anterior && anterior !== novo ? [...new Set([...restantes, anterior])] : restantes;
}

export function remocaoSegura(agendados: string[], ident: {
  logo_path: string; logo_clara_path: string; imagem_path: string;
}) {
  return [...new Set(agendados)].filter(path =>
    path !== ident.logo_path && path !== ident.logo_clara_path && path !== ident.imagem_path);
}
