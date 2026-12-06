// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Configuracoes } from './configuracoes';
import type { Conta } from './contas';

const estado = vi.hoisted(() => ({
  uploads: [] as { path: string; contentType?: string }[],
  removes: [] as string[][],
  upserts: [] as Record<string, unknown>[],
  erroUpsert: null as string | null,
  semLinhaAtualizada: false,
  semLinhaUpsert: false,
  identidade: {} as Record<string, unknown>,
}));

vi.mock('./supabase', () => {
  const consulta = (data: unknown) => {
    const p: any = {
      eq: () => p,
      order: () => p,
      maybeSingle: () => Promise.resolve({ data, error: null }),
      single: () => Promise.resolve({ data, error: null }),
      then: (ok: any, erro: any) => Promise.resolve({ data, error: null }).then(ok, erro),
    };
    return p;
  };
  const cliente = {
    rpc: () => Promise.resolve({ data: true, error: null }),
    from: (tabela: string) => {
      const dados = tabela === 'identidade_visual'
        ? estado.identidade
        : tabela === 'limites' || tabela === 'rotina_pesquisa' ? null : [];
      return {
        select: () => consulta(dados),
        update: () => {
          const p: any = {
            eq: () => p,
            select: () => p,
            maybeSingle: () => Promise.resolve({ data: estado.semLinhaAtualizada ? null : { id: conta.id }, error: null }),
            then: (ok: any, erro: any) => Promise.resolve({ data: estado.semLinhaAtualizada ? null : { id: conta.id }, error: null }).then(ok, erro),
          };
          return p;
        },
        upsert: (linha: Record<string, unknown>) => {
          estado.upserts.push(linha);
          const resposta = {
            data: estado.semLinhaUpsert ? null : Array.isArray(linha)
              ? linha.map((x: any) => ({ account_id: conta.id, formato_id: x.formato_id, rede: x.rede }))
              : { account_id: conta.id },
            error: estado.erroUpsert ? { message: estado.erroUpsert } : null,
          };
          const p: any = {
            select: () => p,
            maybeSingle: () => Promise.resolve(resposta),
            single: () => Promise.resolve(resposta),
            then: (ok: any, erro: any) => Promise.resolve(resposta).then(ok, erro),
          };
          return p;
        },
        delete: () => {
          const p: any = {
            eq: () => p,
            in: () => p,
            select: () => p,
            maybeSingle: () => Promise.resolve({ data: { id: 'fonte-1' }, error: null }),
            then: (ok: any, erro: any) => Promise.resolve({ data: [], error: null }).then(ok, erro),
          };
          return p;
        },
        insert: () => ({ select: () => ({ single: () => Promise.resolve({ data: {}, error: null }) }) }),
      };
    },
    storage: {
      from: () => ({
        upload: (path: string, _arquivo: File, opcoes: { contentType?: string }) => {
          estado.uploads.push({ path, contentType: opcoes?.contentType });
          return Promise.resolve({ error: null });
        },
        remove: (paths: string[]) => {
          estado.removes.push(paths);
          return Promise.resolve({ error: null });
        },
        list: () => Promise.resolve({ data: [], error: null }),
        createSignedUrl: () => Promise.resolve({ data: { signedUrl: 'about:blank' }, error: null }),
      }),
    },
  };
  return { supabase: cliente };
});

const conta: Conta = {
  id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  nome: 'Conta teste',
  escopo: 'time',
  team_id: null,
  owner_user_id: null,
  publico_geral: '',
  tom_de_voz: '',
};

const be16 = (v: number) => [(v >> 8) & 255, v & 255];

function fotoJpeg() {
  const bytes = new Uint8Array([
    0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, ...be16(400), ...be16(800), 3,
    1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9,
  ]);
  const arquivo = new File([bytes], 'foto.JPEG', { type: '' });
  // jsdom 25 não implementa Blob.arrayBuffer.
  Object.defineProperty(arquivo, 'arrayBuffer', { value: async () => bytes.buffer });
  return arquivo;
}

let raiz: Root;
let container: HTMLDivElement;

const botao = (texto: string) =>
  Array.from(container.querySelectorAll('button'))
    .find(b => b.textContent?.trim() === texto) as HTMLButtonElement | undefined;

async function esperar(condicao: () => boolean) {
  for (let i = 0; i < 100; i++) {
    if (condicao()) return;
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  }
  throw new Error('condição não ocorreu');
}

beforeEach(async () => {
  estado.uploads.length = 0;
  estado.removes.length = 0;
  estado.upserts.length = 0;
  estado.erroUpsert = null;
  estado.semLinhaAtualizada = false;
  estado.semLinhaUpsert = false;
  estado.identidade = { imagem_path: `${conta.id}/imagem_path.jpg` };
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('createImageBitmap', async () => ({ width: 800, height: 400, close() {} }));
  container = document.createElement('div');
  document.body.append(container);
  raiz = createRoot(container);
  await act(async () => {
    raiz.render(<Configuracoes conta={conta} onContaAtualizada={() => {}} />);
  });
  await act(async () => { botao('Identidade visual')?.click(); });
});

afterEach(() => {
  act(() => raiz.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('imagem de apoio em Configurações', () => {
  it('envia sempre jpg e marca a seção como suja mesmo com o mesmo caminho salvo', async () => {
    const entrada = container.querySelector(
      'input[aria-label="Escolher Imagem de apoio"]',
    ) as HTMLInputElement;
    expect(entrada).not.toBeNull();

    expect(container.textContent).not.toContain('Você tem alterações não salvas');
    await act(async () => {
      Object.defineProperty(entrada, 'files', { value: [fotoJpeg()], configurable: true });
      entrada.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await esperar(() => estado.uploads.length === 1);

    expect(estado.uploads[0]).toEqual({
      path: `${conta.id}/imagem_path.jpg`,
      contentType: 'image/jpeg',
    });
    expect(container.textContent).toContain('Você tem alterações não salvas');
  });

  it('salva com imagem_path, mostra o erro do upsert e não apaga arquivo', async () => {
    estado.erroUpsert = 'new row violates row-level security policy';
    const entrada = container.querySelector(
      'input[aria-label="Escolher Imagem de apoio"]',
    ) as HTMLInputElement;
    await act(async () => {
      Object.defineProperty(entrada, 'files', { value: [fotoJpeg()], configurable: true });
      entrada.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await esperar(() => container.textContent!.includes('Você tem alterações não salvas'));

    await act(async () => { botao('Salvar')?.click(); });
    await esperar(() => container.textContent!.includes('Você não tem permissão'));

    expect(estado.upserts[0]).toMatchObject({ imagem_path: `${conta.id}/imagem_path.jpg` });
    expect(estado.removes).toEqual([]);
  });
});

describe('confirmação de salvamento', () => {
  it('grava a chave de versão junto aos limites e confirma', async () => {
    await act(async () => { botao('Limites e rotina')?.click(); });
    await act(async () => { (container.querySelector('input[type="checkbox"]') as HTMLInputElement)?.click(); });
    await esperar(() => container.textContent!.includes('Você tem alterações não salvas'));
    await act(async () => { botao('Salvar')?.click(); });
    await esperar(() => container.textContent!.includes('Salvo.'));
    expect(estado.upserts[0]).toMatchObject({ limite_versoes_ativo: true });
  });

  it('não confirma quando o upsert não devolve a linha gravada', async () => {
    estado.semLinhaUpsert = true;
    await act(async () => { botao('Limites e rotina')?.click(); });
    await act(async () => { (container.querySelector('input[type="checkbox"]') as HTMLInputElement)?.click(); });
    await esperar(() => container.textContent!.includes('Você tem alterações não salvas'));
    await act(async () => { botao('Salvar')?.click(); });
    await esperar(() => container.querySelector('[role="alert"]') !== null);
    expect(container.textContent).not.toContain('Salvo.');
  });
});
