import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from './supabase';
import type { Conta } from './contas';
import { Caption, FileButton, Group, TextField } from './ui';

type Pauta = { id: string; titulo: string; fonte_texto: string; link: string | null; origem: string; status: string };
const PST: Record<string, string> = { sugerida: 'Sugerida', aceita: 'Aceita', descartada: 'Descartada' };

export function PautasBanco({ conta }: { conta: Conta }) {
  const [pautas, setPautas] = useState<Pauta[]>([]);
  const [filtro, setFiltro] = useState('todas');
  const [titulo, setTitulo] = useState('');
  const [fonte, setFonte] = useState('');
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(true);

  const carregar = async () => {
    if (!supabase) return;
    setCarregando(true); setErro('');
    const { data, error } = await supabase.from('pautas')
      .select('id,titulo,fonte_texto,link,origem,status').eq('account_id', conta.id).order('criado_em', { ascending: false });
    if (error) setErro(error.message);
    else setPautas((data || []) as Pauta[]);
    setCarregando(false);
  };
  useEffect(() => { carregar(); }, [conta.id]);

  const mudar = async (id: string, status: string) => {
    if (!supabase) return;
    const { error } = await supabase.from('pautas').update({ status }).eq('id', id).eq('account_id', conta.id);
    if (error) setErro(error.message); else carregar();
  };
  const adicionar = async () => {
    if (!supabase || !titulo.trim()) return;
    const { error } = await supabase.from('pautas').insert({
      account_id: conta.id, titulo: titulo.trim(), fonte_texto: fonte.trim() || 'Ideia própria, sem fonte externa',
      link: fonte.trim() || null, origem: 'manual', status: 'aceita',
    });
    if (error) setErro(error.message);
    else { setTitulo(''); setFonte(''); carregar(); }
  };
  const lista = pautas.filter(p => filtro === 'todas' || p.status === filtro);

  if (carregando) return <div className="hx-page"><p className="hx-muted">Carregando pautas...</p></div>;

  return <div className="hx-page">
    <Group label="Pautas" heading="Ideias de pauta">
      <Caption>Uma pauta é o assunto. Dela saem peças por canal e formato.</Caption>
      {erro && <p role="alert" className="hx-auth-erro">{erro}</p>}
      <div className="hx-opts">{[['todas', 'Todas'], ['sugerida', 'Sugeridas'], ['aceita', 'Aceitas'], ['descartada', 'Descartadas']].map(([v, l]) =>
        <FileButton key={v} variant="secondary" compact selected={filtro === v} onClick={() => setFiltro(v)}>{l}</FileButton>)}</div>
      {lista.length === 0 && <p className="hx-muted">Nenhuma pauta neste filtro.</p>}
      {lista.map(p => <div key={p.id} className="hx-card">
        <div className="hx-rowtop"><strong>{p.titulo}</strong><span className={'hx-badge ' + (p.status === 'aceita' ? 's-aprovada' : 's-aguardando')}>{PST[p.status] || p.status}</span></div>
        <small className="hx-muted">{p.fonte_texto || 'Sem fonte'}</small>
        <div className="hx-opts">
          {p.status !== 'aceita' && <FileButton variant="secondary" compact onClick={() => mudar(p.id, 'aceita')}>Aceitar</FileButton>}
          {p.status !== 'descartada' && <FileButton variant="ghost" compact onClick={() => mudar(p.id, 'descartada')}>Descartar</FileButton>}
          {p.status === 'aceita' && <Link className="hx-btn" data-compact="true" data-variant="secondary" to="/nova" state={{ pautaId: p.id }}>Criar tema</Link>}
        </div>
      </div>)}
    </Group>
    <Group label="Nova pauta" heading="Adicionar pauta">
      <TextField label="Título da pauta" value={titulo} onChange={setTitulo} />
      <TextField label="Fonte ou link (opcional)" value={fonte} onChange={setFonte} />
      <FileButton variant="primary" compact disabled={!titulo.trim()} onClick={adicionar}>Adicionar pauta</FileButton>
    </Group>
  </div>;
}

