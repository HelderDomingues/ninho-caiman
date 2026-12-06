import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Conta } from './contas';
import { carregarPecas } from './dados';

export function HojeBanco({ conta }: { conta: Conta }) {
  const [dados, setDados] = useState<any>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    let vivo = true;
    carregarPecas(conta.id).then(r => { if (vivo) setDados(r); })
      .catch((e: any) => { if (vivo) setErro(e?.message || 'Não foi possível carregar.'); });
    return () => { vivo = false; };
  }, [conta.id]);

  if (erro) return <div className="hx-page"><div className="hx-card"><p role="alert">{erro}</p></div></div>;
  if (!dados) return <div className="hx-page"><p className="hx-muted">Carregando...</p></div>;

  const pecas = dados.lotes.flatMap((l: any) => l.pecas);
  const rev = pecas.filter((p: any) => p.estado === 'em_revisao').length;
  const prontas = pecas.filter((p: any) => p.estado === 'aprovada').length;
  const pub = pecas.filter((p: any) => p.estado === 'publicada').length;
  const cards = [
    { n: rev, t: 'Esperando sua revisão', d: 'Aprove, peça ajuste ou recuse.', to: '/pecas', aba: 'revisar' },
    { n: prontas, t: 'Prontas para publicar', d: 'Baixe a arte, copie a legenda e marque como publicada.', to: '/pecas', aba: 'prontas' },
    { n: pub, t: 'Publicadas', d: 'Marcadas pelo time.', to: '/pecas', aba: 'publicadas' },
  ];

  return <div className="hx-page hx-hoje">
    <section className="hx-cta" aria-label="Criar uma peça">
      <div><h2>Precisa de conteúdo novo?</h2><p>Escolha o tema. Ele vira uma peça para cada rede e você só revisa.</p></div>
      <Link to="/nova" className="hx-btn" data-variant="primary">+ Novo tema</Link>
    </section>
    {pecas.length === 0 ? <div className="hx-card hx-empty"><p>Nenhuma peça ainda. Crie o primeiro tema.</p>
      <Link to="/nova" className="hx-btn" data-variant="primary">+ Novo tema</Link></div>
    : <div className="hx-tasks">{cards.map(c => <Link key={c.t} to={c.to} state={{ aba: c.aba }} className={'hx-task' + (c.n > 0 ? ' has' : '')}>
      <strong className="hx-task-n">{c.n}</strong><span className="hx-task-b"><strong>{c.t}</strong><small>{c.d}</small></span>
      <span className="hx-pend-go">Abrir</span></Link>)}</div>}
    {dados.lotes.length > 0 && <div className="hx-card"><strong>Últimos lotes</strong>
      <ul className="hx-hist">{dados.lotes.slice(0, 5).map((l: any) => <li key={l.id}>
        <Link to="/pecas" state={{ aba: 'todas', loteId: l.id }}>{l.tema}: {l.pecas.length} {l.pecas.length === 1 ? 'peça' : 'peças'}</Link></li>)}</ul>
    </div>}
  </div>;
}

