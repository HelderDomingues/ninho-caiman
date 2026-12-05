import { describe, expect, it } from 'vitest';
import { criarTemaPrimeiroTeste, criarTrava, MSG_INICIO_FALHOU } from './novotemaFluxo';
import type { ResultadoInvocacao } from './gerarFuncao';

const entrada = { contaId: 'a1', tema: 'Tema do teste', pautaId: null, origem: 'ia' };

describe('novo tema do primeiro teste', () => {
  it('chama criar_tema_ia com um formato só e o atalho de uma peça', async () => {
    const chamadas: any[] = [];
    let invocou = 0;
    const r = await criarTemaPrimeiroTeste({
      rpc: async (fn, params) => {
        chamadas.push([fn, params]);
        return { data: { lote_id: 'l1', peca_ancora_id: 'p1', pecas: [{ id: 'p1' }] }, error: null };
      },
      invocar: async () => { invocou += 1; return { ok: true, processados: 1 }; },
      navegar: (destino) => chamadas.push(['navegar', destino]),
    }, entrada);

    expect(r.ok).toBe(true);
    const [fn, params] = chamadas[0];
    expect(fn).toBe('criar_tema_ia');
    expect(params).toMatchObject({
      p_account_id: 'a1',
      p_tema: 'Tema do teste',
      p_atalho: 'uma_peca',
      p_formatos: ['ig_imagem_unica'],
      p_texto_origem: 'ia',
    });
    expect(invocou).toBe(1);
    expect(chamadas.find(([t]) => t === 'navegar')?.[1]).toEqual({ pecaId: 'p1', loteId: 'l1' });
  });

  it('falha de invocação não apaga o tema e navega para a peça', async () => {
    const destinos: any[] = [];
    const r = await criarTemaPrimeiroTeste({
      rpc: async () => ({ data: { lote_id: 'l1', peca_ancora_id: 'p1', pecas: [] }, error: null }),
      invocar: async (): Promise<ResultadoInvocacao> => ({ ok: false, motivo: 'Sem servidor.' }),
      navegar: (destino) => destinos.push(destino),
    }, entrada);

    expect(r.ok).toBe(true);
    expect(r.invocacaoFalhou).toBe(true);
    expect(r.loteId).toBe('l1');
    expect(destinos).toHaveLength(1);
    expect(MSG_INICIO_FALHOU).toContain('Iniciar geração');
  });

  it('não invoca a geração quando o texto é manual', async () => {
    let invocou = 0;
    const r = await criarTemaPrimeiroTeste({
      rpc: async (fn) => ({ data: fn === 'criar_tema'
        ? { lote_id: 'l1', pecas: [{ id: 'p1' }] }
        : { lote_id: 'l1', peca_ancora_id: 'p1' }, error: null }),
      invocar: async () => { invocou += 1; return { ok: true, processados: 0 }; },
      navegar: () => {},
    }, { ...entrada, origem: 'manual' });
    expect(r.ok).toBe(true);
    expect(invocou).toBe(0);
  });

  it('devolve erro claro quando o banco recusa', async () => {
    const r = await criarTemaPrimeiroTeste({
      rpc: async () => ({ data: null, error: { message: 'Um ou mais formatos não estão ativos nesta conta.' } }),
      invocar: async () => ({ ok: true, processados: 0 }),
      navegar: () => {},
    }, entrada);
    expect(r.ok).toBe(false);
    expect(r.erro).toBe('Um ou mais formatos não estão ativos nesta conta.');
  });
});

describe('duplo clique', () => {
  it('não cria dois temas quando chamado duas vezes ao mesmo tempo', async () => {
    let criou = 0;
    const acao = criarTrava(async () => {
      criou += 1;
      await new Promise(r => setTimeout(r, 5));
      return criou;
    });
    const [a, b] = await Promise.all([acao(), acao()]);
    expect(criou).toBe(1);
    expect([a, b].filter(v => v !== undefined)).toHaveLength(1);
  });
});
