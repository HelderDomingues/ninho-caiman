import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from './supabase';
import type { Conta } from './contas';

type Peca = { id: string; formato_id: string; estado: string; criada_em: string };
type Lote = { id: string; tema: string; criado_em: string; pecas: Peca[] };
type Formato = { id: string; canal: string; formato: string };

const ESTADO: Record<string, { rotulo: string; cls: string }> = {
  criada: { rotulo: 'Em revisão', cls: 'aguardando' },
  em_revisao: { rotulo: 'Em revisão', cls: 'aguardando' },
  aprovada: { rotulo: 'Aguardando publicação', cls: 'aprovada' },
  publicada: { rotulo: 'Publicada', cls: 'entregue' },
  recusada: { rotulo: 'Recusada', cls: 'substituida' },
};

export function PecasBanco({ conta }: { conta: Conta }) {
  const [lotes, setLotes] = useState<Lote[]>([]);
  const [formatos, setFormatos] = useState<Record<string, Formato>>({});
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');

  useEffect(() => {
    let vivo = true;
    const carregar = async () => {
      if (!supabase) {
        setErro('Supabase não configurado.');
        setCarregando(false);
        return;
      }
      setCarregando(true);
      setErro('');
      const [r1, r2] = await Promise.all([
        supabase.from('lotes').select('id,tema,criado_em,pecas(id,formato_id,estado,criada_em)')
          .eq('account_id', conta.id).order('criado_em', { ascending: false }),
        supabase.from('formatos').select('id,canal,formato'),
      ]);
      if (!vivo) return;
      const falha = r1.error || r2.error;
      if (falha) {
        setErro(falha.message || 'Não foi possível carregar as peças.');
        setCarregando(false);
        return;
      }
      const mapa: Record<string, Formato> = {};
      (r2.data || []).forEach((f: any) => { mapa[f.id] = f; });
      const lista = (r1.data || []).map((l: any) => ({
        ...l,
        pecas: [...(l.pecas || [])].sort((a: Peca, b: Peca) => a.criada_em.localeCompare(b.criada_em)),
      }));
      setFormatos(mapa);
      setLotes(lista);
      setCarregando(false);
    };
    carregar();
    return () => { vivo = false; };
  }, [conta.id]);

  if (carregando) return <div className="hx-page"><p className="hx-muted">Carregando peças...</p></div>;
  if (erro) return <div className="hx-page"><div className="hx-card"><p role="alert">{erro}</p></div></div>;
  if (!lotes.length) return <div className="hx-page"><div className="hx-card hx-empty">
    <p>Nenhuma peça ainda. Crie o primeiro tema.</p>
    <Link to="/nova" className="hx-btn" data-variant="primary">+ Novo tema</Link>
  </div></div>;

  return <div className="hx-page hx-pecas">
    {lotes.map(l => {
      const n = l.pecas.length;
      const aprovadas = l.pecas.filter(p => p.estado === 'aprovada' || p.estado === 'publicada').length;
      return <div key={l.id}>
        <p className="hx-lote-h">
          <strong>{l.tema}</strong>
          <small>{n} {n === 1 ? 'peça' : 'peças'} neste tema, {aprovadas} de {n} aprovadas</small>
        </p>
        <ul className="hx-plist">
          {l.pecas.map(p => {
            const f = formatos[p.formato_id] || { canal: 'Canal', formato: p.formato_id };
            const st = ESTADO[p.estado] || ESTADO.criada;
            return <li key={p.id} className="hx-li">
              <div className="hx-item">
                <span className="hx-item-t">
                  <i className={'hx-dot hx-dot-' + f.canal.toLowerCase()} />
                  <strong>{f.canal}, {f.formato}</strong>
                  <small>Texto simulado nesta etapa</small>
                </span>
                <span className={'hx-badge s-' + st.cls}>{st.rotulo}</span>
              </div>
            </li>;
          })}
        </ul>
      </div>;
    })}
  </div>;
}
