import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import type { Conta } from './contas';
import { Caption, FileButton, Group } from './ui';

type Formato = { id: string; canal: string; formato: string; tipo: string; proporcao: string | null; ordem: number };
type ItemFormato = { formato_id: string; ativo: boolean; ajuste_canal: string };
type Fonte = { id: string; nome: string; url: string | null };
type Persona = { id: string; nome: string; descricao: string };
type Limites = { max_versoes_por_peca: number; teto_gasto_por_pauta_centavos: number | null };
type Rotina = { frequencia: string; pautas_por_dia: number; hora_local: string; ativa: boolean };

const ROTINA_PADRAO: Rotina = { frequencia: 'dias_uteis', pautas_por_dia: 3, hora_local: '07:00', ativa: false };
const LIMITES_PADRAO: Limites = { max_versoes_por_peca: 3, teto_gasto_por_pauta_centavos: null };

function erroPt(msg: string) {
  if (/row-level security|permission denied|insufficient_privilege/i.test(msg)) {
    return 'Você não tem permissão para alterar esta conta.';
  }
  return msg;
}

function reaisParaCentavos(texto: string) {
  const limpo = texto.replace(/[^\d,]/g, '').replace(',', '.');
  if (!limpo) return null;
  const n = Number(limpo);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

function centavosParaReais(v: number | null) {
  return v == null ? '' : (v / 100).toFixed(2).replace('.', ',');
}

function Campo({ label, value, onChange, disabled, type = 'text', min, max }: {
  label: string; value: string; onChange: (v: string) => void; disabled?: boolean; type?: string; min?: number; max?: number;
}) {
  return <label className="hx-field"><span>{label}</span><input className="file-field" type={type} min={min} max={max} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} /></label>;
}

function Area({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return <label className="hx-area"><span>{label}</span><textarea className="file-field" rows={3} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} /></label>;
}

export function Configuracoes({ conta, onContaAtualizada }: {
  conta: Conta;
  onContaAtualizada: (patch: Partial<Conta>) => void;
}) {
  const [admin, setAdmin] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [erroCarga, setErroCarga] = useState('');
  const [msgErro, setMsgErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [publico, setPublico] = useState(conta.publico_geral);
  const [tom, setTom] = useState(conta.tom_de_voz);
  const [formatos, setFormatos] = useState<Formato[]>([]);
  const [itens, setItens] = useState<Record<string, ItemFormato>>({});
  const [fontes, setFontes] = useState<Fonte[]>([]);
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [limites, setLimites] = useState<Limites>(LIMITES_PADRAO);
  const [rotina, setRotina] = useState<Rotina>(ROTINA_PADRAO);
  const [teto, setTeto] = useState('');
  const [novaFonte, setNovaFonte] = useState({ nome: '', url: '' });
  const [novaPersona, setNovaPersona] = useState({ nome: '', descricao: '' });
  const [salvando, setSalvando] = useState(false);

  const carregar = async () => {
    if (!supabase) {
      setErroCarga('Supabase não configurado.');
      setCarregando(false);
      return;
    }
    setCarregando(true);
    setErroCarga('');
    try {
      const [adm, fmt, af, fon, per, lim, rot] = await Promise.all([
        supabase.rpc('is_account_admin', { acc: conta.id }),
        supabase.from('formatos').select('id,canal,formato,tipo,proporcao,ordem').order('ordem'),
        supabase.from('account_formatos').select('formato_id,ativo,ajuste_canal').eq('account_id', conta.id),
        supabase.from('fontes').select('id,nome,url').eq('account_id', conta.id).order('criado_em'),
        supabase.from('personas').select('id,nome,descricao').eq('account_id', conta.id).order('criado_em'),
        supabase.from('limites').select('max_versoes_por_peca,teto_gasto_por_pauta_centavos').eq('account_id', conta.id).maybeSingle(),
        supabase.from('rotina_pesquisa').select('frequencia,pautas_por_dia,hora_local,ativa').eq('account_id', conta.id).maybeSingle(),
      ]);
      const falha = [adm, fmt, af, fon, per, lim, rot].map(r => r.error).find(Boolean);
      if (falha) throw falha;

      setAdmin(!!adm.data);
      const lista = (fmt.data || []) as Formato[];
      const mapa: Record<string, ItemFormato> = {};
      lista.forEach(f => { mapa[f.id] = { formato_id: f.id, ativo: true, ajuste_canal: '' }; });
      (af.data || []).forEach((i: any) => { if (mapa[i.formato_id]) mapa[i.formato_id] = i; });
      setFormatos(lista);
      setItens(mapa);
      setFontes((fon.data || []) as Fonte[]);
      setPersonas((per.data || []) as Persona[]);
      setLimites((lim.data || LIMITES_PADRAO) as Limites);
      const r = (rot.data || ROTINA_PADRAO) as Rotina;
      setRotina({ ...r, hora_local: String(r.hora_local || '07:00').slice(0, 5) });
      setTeto(centavosParaReais((lim.data as Limites | null)?.teto_gasto_por_pauta_centavos ?? null));
    } catch (e: any) {
      setErroCarga(erroPt(e?.message || 'Não foi possível carregar as configurações.'));
    }
    setCarregando(false);
  };

  useEffect(() => { carregar(); }, [conta.id]);

  const salvar = async () => {
    if (!supabase || !admin) return;
    setSalvando(true);
    setMsgErro('');
    setAviso('');
    const max = Math.min(20, Math.max(1, Number(limites.max_versoes_por_peca) || 3));
    const [r1, r2, r3, r4] = await Promise.all([
      supabase.from('accounts').update({ publico_geral: publico, tom_de_voz: tom }).eq('id', conta.id),
      supabase.from('limites').upsert({
        account_id: conta.id,
        max_versoes_por_peca: max,
        teto_gasto_por_pauta_centavos: reaisParaCentavos(teto),
      }, { onConflict: 'account_id' }),
      supabase.from('rotina_pesquisa').upsert({
        account_id: conta.id,
        frequencia: rotina.frequencia,
        pautas_por_dia: Math.min(20, Math.max(1, Number(rotina.pautas_por_dia) || 1)),
        hora_local: rotina.hora_local || '07:00',
        ativa: rotina.ativa,
      }, { onConflict: 'account_id' }),
      supabase.from('account_formatos').upsert(formatos.map(f => ({
        account_id: conta.id,
        formato_id: f.id,
        ativo: itens[f.id]?.ativo ?? true,
        ajuste_canal: itens[f.id]?.ajuste_canal ?? '',
      })), { onConflict: 'account_id,formato_id' }),
    ]);
    const falha = [r1, r2, r3, r4].find(r => r.error)?.error;
    if (falha) setMsgErro(erroPt(falha.message));
    else {
      setAviso('Configurações salvas.');
      onContaAtualizada({ publico_geral: publico, tom_de_voz: tom });
    }
    setSalvando(false);
  };

  const adicionarFonte = async () => {
    if (!supabase || !admin || !novaFonte.nome.trim()) return;
    setMsgErro('');
    setAviso('');
    const { data, error } = await supabase.from('fontes')
      .insert({ account_id: conta.id, nome: novaFonte.nome.trim(), url: novaFonte.url.trim() || null })
      .select('id,nome,url').single();
    if (error) setMsgErro(erroPt(error.message));
    else {
      setFontes([...fontes, data as Fonte]);
      setNovaFonte({ nome: '', url: '' });
      setAviso('Fonte adicionada.');
    }
  };

  const removerFonte = async (id: string) => {
    if (!supabase || !admin) return;
    setMsgErro('');
    setAviso('');
    const { error } = await supabase.from('fontes').delete().eq('id', id).eq('account_id', conta.id);
    if (error) setMsgErro(erroPt(error.message));
    else {
      setFontes(fontes.filter(f => f.id !== id));
      setAviso('Fonte removida.');
    }
  };

  const adicionarPersona = async () => {
    if (!supabase || !admin || !novaPersona.nome.trim()) return;
    setMsgErro('');
    setAviso('');
    const { data, error } = await supabase.from('personas')
      .insert({ account_id: conta.id, nome: novaPersona.nome.trim(), descricao: novaPersona.descricao.trim() })
      .select('id,nome,descricao').single();
    if (error) setMsgErro(erroPt(error.message));
    else {
      setPersonas([...personas, data as Persona]);
      setNovaPersona({ nome: '', descricao: '' });
      setAviso('Persona adicionada.');
    }
  };

  const removerPersona = async (id: string) => {
    if (!supabase || !admin) return;
    setMsgErro('');
    setAviso('');
    const { error } = await supabase.from('personas').delete().eq('id', id).eq('account_id', conta.id);
    if (error) setMsgErro(erroPt(error.message));
    else {
      setPersonas(personas.filter(p => p.id !== id));
      setAviso('Persona removida.');
    }
  };

  if (carregando) return <div className="hx-page"><p className="hx-muted">Carregando configurações...</p></div>;

  if (erroCarga) return <div className="hx-page"><div className="hx-card">
    <p role="alert">{erroCarga}</p>
    <FileButton variant="secondary" compact onClick={carregar}>Tentar de novo</FileButton>
  </div></div>;

  return <div className="hx-page">
    {!admin && <Caption>Você pode ver as configurações desta conta. Só o admin edita.</Caption>}

    <Group label="Marca" heading="Marca e canais">
      <Caption>Quem acessa a conta lê. Só o admin edita.</Caption>
      <Campo label="Nome da conta" value={conta.nome} onChange={() => {}} disabled />
      <Area label="Quem é o público" value={publico} onChange={setPublico} disabled={!admin} />
      <Area label="Tom de voz" value={tom} onChange={setTom} disabled={!admin} />
    </Group>

    <Group label="Formatos" heading="Formatos da conta">
      <Caption>Ligue e desligue os formatos desta conta. O ajuste vale só para esta conta.</Caption>
      {formatos.map(f => {
        const item = itens[f.id];
        return <div key={f.id} className="hx-card">
          <div className="hx-rowtop">
            <strong>{f.canal}, {f.formato}</strong>
            <FileButton variant="secondary" compact selected={!!item?.ativo} disabled={!admin}
              onClick={() => setItens({ ...itens, [f.id]: { ...(item || { formato_id: f.id, ativo: true, ajuste_canal: '' }), ativo: !item?.ativo } })}>
              {item?.ativo ? 'Ativo' : 'Inativo'}
            </FileButton>
          </div>
          <Campo label="Ajuste de público e tom neste canal" value={item?.ajuste_canal || ''}
            onChange={(v) => setItens({ ...itens, [f.id]: { ...(item || { formato_id: f.id, ativo: true, ajuste_canal: '' }), ajuste_canal: v } })}
            disabled={!admin} />
        </div>;
      })}
    </Group>

    <Group label="Fontes" heading="Fontes da pesquisa">
      <Caption>Links que a pesquisa pode usar. Só o admin adiciona e remove.</Caption>
      {fontes.length === 0 && <p className="hx-muted">Nenhuma fonte cadastrada.</p>}
      {fontes.map(f => <div key={f.id} className="hx-card hx-user">
        <div><strong>{f.nome}</strong><br /><small className="hx-muted">{f.url || 'Sem link'}</small></div>
        {admin && <FileButton variant="ghost" compact onClick={() => removerFonte(f.id)}>Remover</FileButton>}
      </div>)}
      {admin && <div className="hx-card">
        <strong>Adicionar fonte</strong>
        <Campo label="Nome" value={novaFonte.nome} onChange={(v) => setNovaFonte({ ...novaFonte, nome: v })} />
        <Campo label="Link" value={novaFonte.url} onChange={(v) => setNovaFonte({ ...novaFonte, url: v })} />
        <FileButton variant="secondary" compact disabled={!novaFonte.nome.trim()} onClick={adicionarFonte}>Adicionar fonte</FileButton>
      </div>}
    </Group>

    <Group label="Personas" heading="Personas da conta">
      <Caption>Quem a conta quer alcançar. Só o admin adiciona e remove.</Caption>
      {personas.length === 0 && <p className="hx-muted">Nenhuma persona cadastrada.</p>}
      {personas.map(p => <div key={p.id} className="hx-card hx-user">
        <div><strong>{p.nome}</strong><br /><small className="hx-muted">{p.descricao || 'Sem descrição'}</small></div>
        {admin && <FileButton variant="ghost" compact onClick={() => removerPersona(p.id)}>Remover</FileButton>}
      </div>)}
      {admin && <div className="hx-card">
        <strong>Adicionar persona</strong>
        <Campo label="Nome" value={novaPersona.nome} onChange={(v) => setNovaPersona({ ...novaPersona, nome: v })} />
        <Area label="Dores e linguagem" value={novaPersona.descricao} onChange={(v) => setNovaPersona({ ...novaPersona, descricao: v })} />
        <FileButton variant="secondary" compact disabled={!novaPersona.nome.trim()} onClick={adicionarPersona}>Adicionar persona</FileButton>
      </div>}
    </Group>

    <Group label="Limites" heading="Versões e gasto">
      <Caption>O limite de versões vale por peça. Teto de gasto vazio bloqueia geração paga.</Caption>
      <Campo type="number" min={1} max={20} label="Máximo de versões por peça" value={String(limites.max_versoes_por_peca)}
        onChange={(v) => setLimites({ ...limites, max_versoes_por_peca: Number(v) || 1 })} disabled={!admin} />
      <Campo label="Teto de gasto por pauta, em R$" value={teto} onChange={setTeto} disabled={!admin} />
    </Group>

    <Group label="Rotina" heading="Rotina de pesquisa">
      <Caption>Como a pesquisa de pautas roda para esta conta.</Caption>
      <label className="hx-field"><span>Frequência</span>
        <select className="file-field" value={rotina.frequencia} disabled={!admin} onChange={(e) => setRotina({ ...rotina, frequencia: e.target.value })}>
          <option value="todo_dia">Todo dia</option>
          <option value="dias_uteis">Dias úteis</option>
          <option value="semanal">Semanal</option>
        </select>
      </label>
      <Campo type="number" min={1} max={20} label="Pautas por dia" value={String(rotina.pautas_por_dia)}
        onChange={(v) => setRotina({ ...rotina, pautas_por_dia: Number(v) || 1 })} disabled={!admin} />
      <Campo type="time" label="Horário" value={rotina.hora_local} onChange={(v) => setRotina({ ...rotina, hora_local: v })} disabled={!admin} />
      <FileButton variant="secondary" compact selected={rotina.ativa} disabled={!admin} onClick={() => setRotina({ ...rotina, ativa: !rotina.ativa })}>
        {rotina.ativa ? 'Rotina ativa' : 'Rotina inativa'}
      </FileButton>
    </Group>

    {admin && <div className="hx-final-bar">
      <FileButton variant="primary" disabled={salvando} onClick={salvar}>{salvando ? 'Salvando...' : 'Salvar configurações'}</FileButton>
      {aviso && <p role="status" className="hx-status">{aviso}</p>}
      {msgErro && <p role="alert" className="hx-auth-erro">{msgErro}</p>}
    </div>}
    {!admin && msgErro && <p role="alert" className="hx-auth-erro">{msgErro}</p>}
  </div>;
}
