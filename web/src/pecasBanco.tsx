import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { Conta } from './contas';
import { carregarPecas } from './dados';
import type { Formato, Lote } from './dados';
import { PecaDetalhe } from './pecaDetalhe';

const ABAS = [
  { id: 'revisar', label: 'Para revisar' },
  { id: 'prontas', label: 'Prontas para publicar' },
  { id: 'publicadas', label: 'Publicadas' },
  { id: 'todas', label: 'Todas' },
];

export function PecasBanco({ conta }: { conta: Conta }) {
  const [lotes, setLotes] = useState<Lote[]>([]);
  const [formatos, setFormatos] = useState<Record<string, Formato>>({});
  const loc = useLocation();
  const [aba, setAba] = useState(((loc.state as any)?.aba || 'todas'));
  const [sel, setSel] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    carregarPecas(conta.id)
      .then(r => { if (vivo) { setLotes(r.lotes); setFormatos(r.formatos); setErro(''); setCarregando(false); } })
      .catch((e: any) => { if (vivo) { setErro(e?.message || 'Não foi possível carregar as peças.'); setCarregando(false); } });
    return () => { vivo = false; };
  }, [conta.id, versao]);

  if (sel) return <PecaDetalhe pecaId={sel} formatos={formatos} onVoltar={() => setSel(null)}
    onChange={() => setVersao(v => v + 1)} />;

  if (carregando) return <div className="hx-page"><p className="hx-muted">Carregando peças...</p></div>;
  if (erro) return <div className="hx-page"><div className="hx-card"><p role="alert">{erro}</p></div></div>;
  if (!lotes.length) return <div className="hx-page"><div className="hx-card hx-empty">
    <p>Nenhuma peça ainda. Crie o primeiro tema.</p>
    <Link to="/nova" className="hx-btn" data-variant="primary">+ Novo tema</Link>
  </div></div>;

  const filtro = (e: string) => aba === 'todas' || (aba === 'revisar' && e === 'em_revisao') ||
    (aba === 'prontas' && e === 'aprovada') || (aba === 'publicadas' && e === 'publicada');
  const visiveis = lotes.map(l => ({ ...l, pecas: l.pecas.filter(p => filtro(p.estado)) })).filter(l => l.pecas.length);
  const rot = (e: string) => e === 'aprovada' ? 'Aguardando publicação' : e === 'publicada' ? 'Publicada' : e === 'recusada' ? 'Recusada' : 'Em revisão';
  const cls = (e: string) => e === 'aprovada' ? 'aprovada' : e === 'publicada' ? 'entregue' : e === 'recusada' ? 'substituida' : 'aguardando';

  return <div className="hx-page hx-pecas">
    <div className="hx-tabs" role="tablist" aria-label="Peças por etapa">
      {ABAS.map(a => <button type="button" role="tab" key={a.id} aria-selected={aba === a.id}
        className={'hx-tab' + (aba === a.id ? ' is-on' : '')} onClick={() => setAba(a.id)}>{a.label}</button>)}
    </div>
    {visiveis.length === 0 && <div className="hx-card hx-empty"><p>Nenhuma peça nesta aba.</p><Link to="/nova" className="hx-btn" data-variant="primary">+ Novo tema</Link></div>}
    {visiveis.map(l => {
      const n = l.pecas.length;
      const todas = lotes.find(x => x.id === l.id)?.pecas || l.pecas;
      const total = todas.length;
      const ap = todas.filter(p => p.estado === 'aprovada' || p.estado === 'publicada').length;
      return <div key={l.id}>
        <p className="hx-lote-h"><strong>{l.tema}</strong><small>{total} {total === 1 ? 'peça' : 'peças'} neste tema, {ap} de {total} aprovadas</small></p>
        <ul className="hx-plist">
          {l.pecas.map(p => {
            const f = formatos[p.formato_id] || { canal: 'Canal', formato: p.formato_id };
            return <li key={p.id} className="hx-li">
              <button type="button" className="hx-item" onClick={() => setSel(p.id)}>
                <span className="hx-item-t"><i className={'hx-dot hx-dot-' + f.canal.toLowerCase()} />
                  <strong>{f.canal}, {f.formato}</strong><small>Clique para abrir a peça</small></span>
                <span className={'hx-badge s-' + cls(p.estado)}>{rot(p.estado)}</span>
              </button>
            </li>;
          })}
        </ul>
      </div>;
    })}
  </div>;
}


