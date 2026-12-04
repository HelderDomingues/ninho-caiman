import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { carregarPeca } from './dados';
import type { Formato } from './dados';
import { Caption, FileButton } from './ui';

const ROT: Record<string, string> = { criada: 'Em revisão', em_revisao: 'Em revisão', aprovada: 'Aguardando publicação', publicada: 'Publicada', recusada: 'Recusada' };
const VROT: Record<string, string> = { aguardando: 'Em revisão', aprovada: 'Aprovada', recusada: 'Recusada', substituida: 'Substituída' };

function erroPt(msg: string) {
  if (/row-level security|permission denied/i.test(msg)) return 'Você não tem permissão para alterar esta peça.';
  return msg || 'Não foi possível concluir a ação.';
}

export function PecaDetalhe({ pecaId, formatos, onVoltar, onChange, textoVoltar }: {
  pecaId: string; formatos: Record<string, Formato>; onVoltar: () => void; onChange: () => void; textoVoltar?: string;
}) {
  const [d, setD] = useState<any>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [n, setN] = useState<number | null>(null);
  const [acao, setAcao] = useState('');
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);

  const carregar = async () => {
    setCarregando(true); setErro('');
    try { setD(await carregarPeca(pecaId)); }
    catch (e: any) { setErro(erroPt(e?.message)); }
    setCarregando(false);
  };
  useEffect(() => { carregar(); }, [pecaId]);
  useEffect(() => { if (d?.peca?.peca_versoes?.length && n === null) setN(d.peca.peca_versoes[0].n); }, [d, n]);

  const agir = async (rpc: string, params: any) => {
    if (!supabase) return;
    setEnviando(true); setErro('');
    const { error } = await supabase.rpc(rpc, params);
    if (error) setErro(erroPt(error.message));
    else { setAcao(''); setTexto(''); setN(null); await carregar(); onChange(); }
    setEnviando(false);
  };

  if (carregando) return <div className="hx-page"><p className="hx-muted">Carregando peça...</p></div>;
  if (erro && !d) return <div className="hx-page"><div className="hx-card"><p role="alert">{erro}</p><FileButton variant="secondary" compact onClick={onVoltar}>Voltar</FileButton></div></div>;
  if (!d) return <div className="hx-page"><div className="hx-card"><p>Peça não encontrada.</p><FileButton variant="secondary" compact onClick={onVoltar}>Voltar</FileButton></div></div>;

  const p = d.peca;
  const vs = p.peca_versoes || [];
  const v = vs.find((x: any) => x.n === n) || vs[0];
  const ultima = vs[0];
  const f = d.formato || { canal: 'Canal', formato: p.formato_id };
  const podeAprovar = p.estado === 'em_revisao' && v?.n === ultima?.n && v?.status === 'aguardando';
  const baixar = async () => {
    if (!supabase || !v?.asset_paths?.[0]) return;
    const { data } = await supabase.storage.from('pecas').createSignedUrl(v.asset_paths[0], 60);
    if (data?.signedUrl) window.open(data.signedUrl, '_blank');
  };

  return <div className="hx-page hx-detail">
    <FileButton variant="ghost" compact onClick={onVoltar}>{textoVoltar || '← Voltar ao lote'}</FileButton>
    <header className="hx-detail-h">
      <h3>{f.canal}, {f.formato}</h3>
      <span className={'hx-badge s-' + (p.estado === 'publicada' ? 'entregue' : p.estado === 'aprovada' ? 'aprovada' : p.estado === 'recusada' ? 'substituida' : 'aguardando')}>{ROT[p.estado] || p.estado}</span>
    </header>
    {vs.length > 1 && <div className="hx-tabs" role="tablist" aria-label="Versões">
      {vs.map((x: any) => <button type="button" role="tab" key={x.id} aria-selected={v?.id === x.id}
        className={'hx-tab' + (v?.id === x.id ? ' is-on' : '')} onClick={() => setN(x.n)}>v{x.n}, {VROT[x.status] || x.status}</button>)}
    </div>}
    {erro && <p role="alert" className="hx-auth-erro">{erro}</p>}
    <div className="hx-artwrap hx-k-imagem"><div className="hx-art"><span className="hx-art-text">{v?.chamada || 'Arte simulada'}</span><span className="hx-art-bar" /></div></div>
    <Caption>Arte simulada nesta etapa. Nenhuma imagem foi gerada.</Caption>
    <div className="hx-card"><strong>Legenda</strong><p>{v?.legenda || 'Sem legenda.'}</p></div>

    <div className="hx-card"><strong>Histórico de versões</strong>
      <ul className="hx-hist">{vs.map((x: any) => <li key={x.id}>v{x.n}: {VROT[x.status] || x.status}, por {x.autor}
        {x.motivo_ajuste ? '. Ajuste pedido: ' + x.motivo_ajuste : ''}</li>)}</ul>
    </div>

    <div className="hx-detail-actions">
      {p.estado === 'em_revisao' && <div className="hx-bar3">
        <FileButton variant="primary" disabled={!podeAprovar || enviando} onClick={() => agir('aprovar_peca', { p_peca_id: p.id, p_versao_id: v.id })}>Aprovar</FileButton>
        <FileButton variant="secondary" selected={acao === 'ajuste'} onClick={() => { setAcao('ajuste'); setTexto(''); }}>Pedir ajuste</FileButton>
        <FileButton variant="ghost" selected={acao === 'recusar'} onClick={() => { setAcao('recusar'); setTexto(''); }}>Recusar</FileButton>
      </div>}
      {p.estado === 'aprovada' && <div className="hx-card hx-ready"><h4>Pronta para publicar</h4>
        <div className="hx-opts">
          <FileButton variant="secondary" onClick={() => navigator.clipboard?.writeText(v?.legenda || '')}>Copiar legenda</FileButton>
          {v?.asset_paths?.[0] && <FileButton variant="secondary" onClick={baixar}>Baixar arte</FileButton>}
          <FileButton variant="primary" disabled={enviando} onClick={() => agir('marcar_publicada', { p_peca_id: p.id, p_link: null })}>Marcar como publicada</FileButton>
          <FileButton variant="ghost" onClick={() => { setAcao('ajuste'); setTexto(''); }}>Pedir ajuste</FileButton>
        </div>
        {!v?.asset_paths?.[0] && <Caption>Arte ainda não disponível nesta etapa.</Caption>}
      </div>}
      {p.estado === 'publicada' && <div className="hx-card"><strong>Publicada</strong>
        <p>Publicação manual registrada. {d.publicacao?.url_publicada || ''}</p></div>}
      {p.estado === 'recusada' && <div className="hx-bar3">
        <FileButton variant="secondary" selected={acao === 'ajuste'} onClick={() => { setAcao('ajuste'); setTexto(''); }}>Pedir ajuste</FileButton>
      </div>}
      {acao && <div className="hx-card">
        <label className="hx-area"><span>{acao === 'ajuste' ? 'Comentário do ajuste (obrigatório)' : 'Motivo da recusa (obrigatório)'}</span>
          <textarea className="file-field" rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} /></label>
        <div className="hx-opts">
          <FileButton variant="primary" disabled={!texto.trim() || enviando}
            onClick={() => agir(acao === 'ajuste' ? 'pedir_ajuste_peca' : 'recusar_peca', acao === 'ajuste'
              ? { p_peca_id: p.id, p_comentario: texto } : { p_peca_id: p.id, p_motivo: texto })}>
            {acao === 'ajuste' ? 'Confirmar ajuste' : 'Confirmar recusa'}
          </FileButton>
          <FileButton variant="ghost" onClick={() => { setAcao(''); setTexto(''); }}>Cancelar</FileButton>
        </div>
      </div>}
    </div>
  </div>;
}





