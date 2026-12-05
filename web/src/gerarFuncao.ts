import { supabase } from './supabase';

// A Edge Function só aceita https://ninho-caiman.netlify.app e http://localhost:5173.
// Fora dessas origens o navegador barra a chamada (CORS) e cai na mensagem genérica.
export type ResultadoInvocacao = {
  ok: boolean;
  processados?: number;
  motivo?: string;
  sessaoExpirada?: boolean;
};

export const MSG_SEM_SERVIDOR = 'Não consegui falar com o servidor de geração.';

type ClienteGeracao = {
  functions: { invoke: (nome: string, opcoes?: Record<string, unknown>) => Promise<{ data: any; error: any }> };
};

export async function iniciarGeracao(cliente: ClienteGeracao | null = supabase as any): Promise<ResultadoInvocacao> {
  if (!cliente) return { ok: false, motivo: MSG_SEM_SERVIDOR };
  try {
    // O cliente do supabase-js manda o JWT do usuário logado no Authorization.
    const { data, error } = await cliente.functions.invoke('gerar', { method: 'POST' });
    if (error) {
      const status = error?.context?.status ?? error?.status;
      if (status === 401) return { ok: false, motivo: 'Sessão expirou. Entre de novo.', sessaoExpirada: true };
      return { ok: false, motivo: MSG_SEM_SERVIDOR };
    }
    return { ok: true, processados: Number(data?.processados) || 0 };
  } catch {
    return { ok: false, motivo: MSG_SEM_SERVIDOR };
  }
}
