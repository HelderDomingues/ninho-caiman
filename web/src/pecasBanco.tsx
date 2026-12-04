import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { supabase } from './supabase';
import type { Conta } from './contas';
import { carregarPecas } from './dados';
import type { Formato, Lote, Peca } from './dados';
import { PecaDetalhe } from './pecaDetalhe';
import { ChoiceRow } from './ui';

const ABAS = [
  { id: 'revisar', label: 'Para revisar' },
  { id: 'prontas', label: 'Prontas para publicar' },
  { id: 'publicadas', label: 'Publicadas' },
  { id: 'todas', label: 'Todas' },
];

// Proporção do formato para a arte do card. Sem proporção na tabela, usa o padrão do tipo.
function ratioDe(f: Formato) {
  const p = f.proporcao || '';
  if (/^\d+(\.\d+)?:\d+$/.test(p)) return p.replace(':', ' / ');
  if (f.tipo === 'capa') return '1.91 / 1';
  if (f.tipo === 'video') return '9 / 16';
  if (f.canal === 'YouTube') return '1 / 1';
  return '3 / 4';
}

const ultimaVersao = (p: Peca) => [...p.peca_versoes].sort((a, b) => b.n - a.n)[0];

export function PecasBanco({ conta }: { conta: Conta }) {
  const [lotes, setLotes] = useState<Lote[]>([]);
  const [formatos, setFormatos] = useState<Record<string, Formato>>({});
  const loc = useLocation();
  const [aba, setAba] = useState(((loc.state as any)?.aba || 'todas'));
  const [visao, setVisao] = useState('lista');
  const [sel, setSel] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [versao, setVersao] = useState(0);
  const [capas, setCapas] = useState<Record<string, string>>({});

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    carregarPecas(conta.id)
      .then(r => { if (vivo) { setLotes(r.lotes); setFormatos(r.formatos); setErro(''); setCarregando(false); } })
      .catch((e: any) => {
        if (!vivo) return;
        const msg = e?.message || '';
        setErro(/row-level security|permission denied/i.test(msg) ? 'Você não tem permissão para ver as peças desta conta.' : msg || 'Não foi possível carregar as peças.');
        setCarregando(false);
      });
    return () => { vivo = false; };
  }, [conta.id, versao]);

  // Capas por URL assinada, em lote e com validade curta. Sem bucket ou sem arquivo, cai no placeholder.
  useEffect(() => {
    setCapas({});
    if (!supabase || visao !== 'galeria') return;
    const caminhos = [...new Set(lotes.flatMap(l => l.pecas.map(p => ultimaVersao(p)?.asset_paths?.[0] || '')).filter(Boolean))];
    if (!caminhos.length) return;
    let vivo = true;
    supabase.storage.from('pecas').createSignedUrls(caminhos, 120)
      .then(({ data }) => {
        if (!vivo) return;
        const m: Record<string, string> = {};
        (data || []).forEach((r: any) => { if (r.signedUrl) m[r.path] = r.signedUrl; });
        setCapas(m);
      })
      .catch(() => undefined);
    return () => { vivo = false; };
  }, [lotes, visao]);

  if (sel) return <PecaDetalhe pecaId={sel} formatos={formatos} onVoltar={() => setSel(null)}
    onChange={() => setVersao(v => v + 1)} textoVoltar={visao === 'galeria' ? '← Voltar à galeria' : undefined} />;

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

  const todas = lotes.flatMap(l => l.pecas);
  const cont = (estados: string[]) => todas.filter(p => estados.includes(p.estado)).length;
  const nRecusadas = cont(['recusada']);
  const resumo = [
    `${cont(['publicada'])} publicadas`,
    `${cont(['aprovada'])} aguardando publicação`,
    `${cont(['criada', 'em_revisao'])} em revisão`,
  ];
  if (nRecusadas > 0) resumo.push(`${nRecusadas} ${nRecusadas === 1 ? 'recusada' : 'recusadas'}`);
  const galeria = visao === 'galeria';

  return <div className="hx-page hx-pecas">
    <div className="hx-vtop">
      <div className="hx-tabs" role="tablist" aria-label="Peças por etapa">
        {ABAS.map(a => <button type="button" role="tab" key={a.id} aria-selected={aba === a.id}
          className={'hx-tab' + (aba === a.id ? ' is-on' : '')} onClick={() => setAba(a.id)}>{a.label}</button>)}
      </div>
      <ChoiceRow label="Ver como" options={[{ value: 'lista', label: 'Lista' }, { value: 'galeria', label: 'Galeria' }]}
        value={visao} onChange={(v) => { setVisao(v); if (v === 'galeria') setAba('todas'); }} />
    </div>
    {visiveis.length === 0 && <div className="hx-card hx-empty"><p>Nenhuma peça nesta aba.</p><Link to="/nova" className="hx-btn" data-variant="primary">+ Novo tema</Link></div>}
    {galeria && visiveis.length > 0 && <>
      <p className="hx-gal-sum">{resumo.join(', ')}.</p>
      <ul className="hx-gal" aria-label="Galeria de peças">
        {visiveis.flatMap(l => l.pecas.map(p => {
          const f = formatos[p.formato_id] || { id: p.formato_id, canal: 'Canal', formato: p.formato_id, tipo: 'imagem', proporcao: null };
          const v = ultimaVersao(p);
          const caminho = v?.asset_paths?.[0] || '';
          const url = caminho ? capas[caminho] : undefined;
          return <li key={p.id}>
            <button type="button" className={'hx-gcard hx-g-' + cls(p.estado)} onClick={() => setSel(p.id)}
              aria-label={`${f.canal}, ${f.formato}, ${rot(p.estado)}`}>
              <span className="hx-artwrap hx-gbox" style={{ aspectRatio: ratioDe(f) }}>
                {url ? <img src={url} alt="" />
                  : <span className="hx-art"><span className="hx-art-text">{v?.chamada || 'Arte simulada'}</span><span className="hx-art-bar" /></span>}
              </span>
              <span className="hx-gmeta">
                <span className={'hx-badge s-' + cls(p.estado)}>{rot(p.estado)}</span>
                <strong>{f.canal}, {f.formato}</strong>
                <small>{l.tema}</small>
              </span>
            </button>
          </li>;
        }))}
      </ul>
    </>}
    {!galeria && visiveis.map(l => {
      const n = l.pecas.length;
      const todasDoLote = lotes.find(x => x.id === l.id)?.pecas || l.pecas;
      const total = todasDoLote.length;
      const ap = todasDoLote.filter(p => p.estado === 'aprovada' || p.estado === 'publicada').length;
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
