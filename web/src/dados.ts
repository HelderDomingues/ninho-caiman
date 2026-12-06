import { supabase } from './supabase';

export type Versao = { id: string; n: number; status: string; autor: string; chamada: string; legenda: string; texto_alternativo: string; slides: any[]; asset_paths: string[]; mudou: string[]; motivo_ajuste: string | null; criada_em: string };
export type Peca = { id: string; account_id: string; lote_id: string; formato_id: string; estado: string; texto_origem: string; exige_arte: boolean; criada_em: string; data_publicacao: string | null; hora_publicacao: string | null; peca_versoes: Versao[] };
export type Lote = { id: string; tema: string; criado_em: string; pecas: Peca[] };
export type Formato = { id: string; canal: string; formato: string; tipo: string; proporcao: string | null };

export async function carregarPecas(accountId: string) {
  if (!supabase) throw new Error('Supabase não configurado.');
  const [lotes, formatos] = await Promise.all([
    supabase.from('lotes').select('id,tema,criado_em,pecas!lote_id(id,account_id,lote_id,formato_id,estado,texto_origem,exige_arte,criada_em,data_publicacao,hora_publicacao,peca_versoes(id,n,status,autor,chamada,legenda,texto_alternativo,slides,asset_paths,mudou,motivo_ajuste,criada_em))')
      .eq('account_id', accountId).order('criado_em', { ascending: false }),
    supabase.from('formatos').select('id,canal,formato,tipo,proporcao'),
  ]);
  if (lotes.error) throw new Error(lotes.error.message);
  if (formatos.error) throw new Error(formatos.error.message);
  const mapa: Record<string, Formato> = {};
  (formatos.data || []).forEach((f: any) => { mapa[f.id] = f; });
  const lista = (lotes.data || []).map((l: any) => ({
    ...l,
    pecas: [...(l.pecas || [])].sort((a: Peca, b: Peca) => a.formato_id.localeCompare(b.formato_id)),
  }));
  return { lotes: lista as Lote[], formatos: mapa };
}

export async function carregarPeca(pecaId: string) {
  if (!supabase) throw new Error('Supabase não configurado.');
  const [peca, aprovacoes, publicacoes, formatos] = await Promise.all([
    supabase.from('pecas').select('id,account_id,lote_id,formato_id,estado,texto_origem,exige_arte,criada_em,data_publicacao,hora_publicacao,peca_versoes(id,n,status,autor,chamada,legenda,texto_alternativo,slides,asset_paths,mudou,motivo_ajuste,criada_em)').eq('id', pecaId).maybeSingle(),
    supabase.from('aprovacoes').select('versao_id,user_id,criada_em'),
    supabase.from('publicacoes').select('versao_id,marcada_em,url_publicada').eq('peca_id', pecaId).maybeSingle(),
    supabase.from('formatos').select('id,canal,formato,tipo,proporcao'),
  ]);
  if (peca.error) throw new Error(peca.error.message);
  if (!peca.data) return null;
  const limitesQuery = await supabase.from('limites')
    .select('max_versoes_por_peca,limite_versoes_ativo')
    .eq('account_id', peca.data.account_id).maybeSingle();
  let limites = limitesQuery.data;
  if (limitesQuery.error) {
    if (!/limite_versoes_ativo|schema cache|does not exist/i.test(limitesQuery.error.message || '')) {
      throw new Error(limitesQuery.error.message);
    }
    const anterior = await supabase.from('limites').select('max_versoes_por_peca')
      .eq('account_id', peca.data.account_id).maybeSingle();
    if (anterior.error) throw new Error(anterior.error.message);
    limites = { ...anterior.data, limite_versoes_ativo: false };
  }
  const mapa: Record<string, Formato> = {};
  (formatos.data || []).forEach((f: any) => { mapa[f.id] = f; });
  const versoes = [...(peca.data.peca_versoes || [])].sort((a: Versao, b: Versao) => b.n - a.n);
  return {
    peca: { ...peca.data, peca_versoes: versoes } as Peca,
    formato: mapa[peca.data.formato_id],
    aprovacoes: aprovacoes.data || [],
    publicacao: publicacoes.data || null,
    limites,
  };
}

