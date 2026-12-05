import { describe, expect, it } from 'vitest';
import { iniciarGeracao, MSG_SEM_SERVIDOR } from './gerarFuncao';
import type { ResultadoInvocacao } from './gerarFuncao';

const cliente = (invoke: () => Promise<{ data: any; error: any }>) => ({ functions: { invoke } });

describe('iniciarGeracao', () => {
  it('devolve só a contagem de processados', async () => {
    const r: ResultadoInvocacao = await iniciarGeracao(cliente(async () => ({ data: { processados: 2, conteudo: 'segredo' }, error: null })));
    expect(r).toEqual({ ok: true, processados: 2 });
  });

  it('avisa quando a sessão expirou', async () => {
    const r = await iniciarGeracao(cliente(async () => ({ data: null, error: { context: { status: 401 } } })));
    expect(r.ok).toBe(false);
    expect(r.motivo).toBe('Sessão expirou. Entre de novo.');
    expect(r.sessaoExpirada).toBe(true);
  });

  it('usa a mensagem de servidor para erro de rede ou CORS', async () => {
    const r = await iniciarGeracao(cliente(async () => { throw new Error('Failed to fetch'); }));
    expect(r.ok).toBe(false);
    expect(r.motivo).toBe(MSG_SEM_SERVIDOR);
  });
});
