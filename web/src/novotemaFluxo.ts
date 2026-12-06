import { FORMATOS_PRIMEIRO_TESTE } from './formatoPrimeiroTeste';
import type { ResultadoInvocacao } from './gerarFuncao';
import { erroRpc } from './progressoLote';

export const MSG_INICIO_FALHOU =
  "O tema foi criado, mas não consegui iniciar a geração. Toque em 'Iniciar geração' para tentar de novo.";

type Rpc = (fn: string, params: Record<string, unknown>) => Promise<{ data?: any; error?: any }>;
type Destino = { pecaId?: string; loteId?: string };
type Deps = { rpc: Rpc; invocar: () => Promise<ResultadoInvocacao>; navegar: (destino: Destino) => void };
type Entrada = { contaId: string; tema: string; pautaId: string | null; origem: string; chamada: string; legenda: string; personaId?: string | null };

export type ResultadoTema = {
  ok: boolean;
  erro?: string;
  loteId?: string;
  pecaId?: string;
  invocacaoFalhou?: boolean;
};

// Trava síncrona: um duplo clique não abre duas criações.
export function criarTrava<T extends (...args: any[]) => Promise<any>>(fn: T) {
  let ocupado = false;
  return async (...args: Parameters<T>) => {
    if (ocupado) return undefined;
    ocupado = true;
    try {
      return await fn(...args);
    } finally {
      ocupado = false;
    }
  };
}

export async function criarTemaPrimeiroTeste(deps: Deps, entrada: Entrada): Promise<ResultadoTema> {
  const params = {
    p_account_id: entrada.contaId,
    p_tema: entrada.tema,
    p_pauta_id: entrada.pautaId,
    p_atalho: 'uma_peca',
    p_formatos: [...FORMATOS_PRIMEIRO_TESTE],
    p_persona_id: entrada.personaId ?? null,
    p_texto_origem: entrada.origem,
  };

  // Texto manual continua no fluxo antigo e não chama a geração.
  if (entrada.origem === 'manual') {
    const { data, error } = await deps.rpc('criar_tema_manual', {
      ...params, p_chamada: entrada.chamada.trim(), p_legenda: entrada.legenda.trim(),
    });
    if (error) return { ok: false, erro: erroRpc(error.message) };
    if (!data?.lote_id) return { ok: false, erro: 'Não foi possível criar o tema.' };
    deps.navegar({ loteId: data.lote_id, pecaId: data.pecas?.[0]?.id });
    return { ok: true, loteId: data.lote_id, pecaId: data.pecas?.[0]?.id, invocacaoFalhou: false };
  }

  const { data, error } = await deps.rpc('criar_tema_ia', params);
  if (error) return { ok: false, erro: erroRpc(error.message) };
  const pecaId = data?.peca_ancora_id;
  const loteId = data?.lote_id;
  if (!loteId || !pecaId) return { ok: false, erro: 'O tema foi criado, mas a peça principal não veio. Abra Peças.' };

  // Navega antes de esperar a geração: ela pode levar até 100 s.
  deps.navegar({ pecaId, loteId });
  let invocacaoFalhou = false;
  try {
    const r = await deps.invocar();
    invocacaoFalhou = !r.ok;
  } catch {
    invocacaoFalhou = true;
  }
  return { ok: true, loteId, pecaId, invocacaoFalhou };
}
