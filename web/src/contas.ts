import { supabase } from './supabase';

export type Conta = {
  id: string;
  nome: string;
  escopo: 'time' | 'pessoal';
  team_id: string | null;
  owner_user_id: string | null;
  publico_geral: string;
  tom_de_voz: string;
};

export async function carregarContas(): Promise<Conta[]> {
  if (!supabase) throw new Error('Supabase não configurado.');
  const { data, error } = await supabase
    .from('accounts')
    .select('id,nome,escopo,team_id,owner_user_id,publico_geral,tom_de_voz')
    .order('nome');
  if (error) throw new Error(error.message);
  return (data || []) as Conta[];
}
