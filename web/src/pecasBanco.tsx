import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { supabase } from './supabase';
import type { Conta } from './contas';
import { carregarPecas } from './dados';
import type { Formato, Lote, Peca } from './dados';
import { PecaDetalhe } from './pecaDetalhe';
import { ChoiceRow, FileButton } from './ui';
import { carregarBitmap, carregarFonteArmazenada, renderArte } from './arte/renderArte';
import { tamanhoDoFormato } from './arte/tamanhos';

const ABAS = [
  { id: 'revisar', label: 'Para revisar' },
  { id: 'prontas', label: 'Prontas para publicar' },
  { id: 'publicadas', label: 'Publicadas' },
  { id: 'todas', label: 'Todas' },
];

const REDES = ['Instagram', 'Facebook', 'LinkedIn', 'YouTube', 'Site e blog'];
const ESTADOS = [
  { id: 'em_revisao', label: 'Em revisão' },
  { id: 'aprovada', label: 'Aguardando publicação' },
  { id: 'publicada', label: 'Publicada' },
  { id: 'recusada', label: 'Recusada' },
];
const PAGINA = 24;

type ItemGaleria = {
  id: string; lote_id: string | null; tema: string; formato_id: string; estado: string;
  rotulo: string; capa: string | null; criada_em: string; rede: string; formato_nome: string;
};

function MiniaturaArte({ path, chamada, formatoId, formato, identidade, carregarLogo }: {
  path: string | null; chamada: string; formatoId: string; formato: Formato;
  identidade: any; carregarLogo: (path: string) => Promise<ImageBitmap>;
}) {
  const [foto, setFoto] = useState<ImageBitmap | null>(null);
  const [falhou, setFalhou] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fonte = identidade.fonte_titulo || 'sans-serif';

  useEffect(() => {
    let vivo = true;
    let bitmap: ImageBitmap | null = null;
    setFoto(null); setFalhou(false);
    if (!path || !supabase) return () => { vivo = false; };
    supabase.storage.from('pecas').download(path).then(async ({ data, error }) => {
      if (error || !data) throw new Error('Imagem indisponível');
      bitmap = await carregarBitmap(data);
      if (vivo) setFoto(bitmap);
    }).catch(() => { if (vivo) setFalhou(true); });
    return () => { vivo = false; bitmap?.close(); };
  }, [path]);

  const dimensoes = foto ? tamanhoDoFormato(formatoId, formato.proporcao, foto.width, foto.height) : null;
  useEffect(() => {
    if (!foto || !dimensoes || !canvasRef.current) return;
    void renderArte({
      imagem: foto, chamada, w: dimensoes.w, h: dimensoes.h, identidade, fonteTitulo: fonte,
    }, {
      canvas: () => canvasRef.current!,
      carregarLogo,
    }).catch(() => setFalhou(true));
  }, [foto, chamada, dimensoes?.w, dimensoes?.h, identidade, fonte, carregarLogo]);

  if (!path) return <span className="hx-art"><span className="hx-art-text">Arte simulada</span><span className="hx-art-bar" /></span>;
  if (falhou) return <span className="hx-art"><span className="hx-art-text">Imagem indisponível</span></span>;
  if (!dimensoes) return <span className="hx-art"><span className="hx-art-text">Carregando imagem...</span></span>;
  return <canvas ref={canvasRef} className="hx-art hx-art-renderizada" width={dimensoes.w} height={dimensoes.h} aria-label={`Prévia: ${chamada}`} />;
}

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
const escaparLike = (s: string) => s.replace(/[\\%_]/g, (m) => '\\' + m);

function erroLegivel(e: any, padrao: string) {
  const msg = e?.message || '';
  return /row-level security|permission denied/i.test(msg) ? 'Você não tem permissão para ver as peças desta conta.' : msg || padrao;
}

type Filtros = { rede: string; estado: string; lote: string; busca: string };

// Consulta da galeria direto na view, com filtro e ordem no servidor.
function baseGaleria(contaId: string, f: Filtros, contagem = false) {
  let q = supabase!.from('v_galeria_pecas')
    .select('id,lote_id,tema,formato_id,estado,rotulo,capa,criada_em,rede,formato_nome',
      contagem ? { count: 'exact' } : undefined)
    .eq('account_id', contaId);
  if (f.rede) q = q.eq('rede', f.rede);
  if (f.estado) q = q.eq('estado', f.estado);
  if (f.lote) q = q.eq('lote_id', f.lote);
  if (f.busca) q = q.ilike('tema', `%${escaparLike(f.busca)}%`);
  return q.order('criada_em', { ascending: false }).order('id', { ascending: false });
}

// Contagem por estado para o resumo: respeita rede e tema, não o filtro de estado.
function contarEstados(contaId: string, rede: string, lote: string, estados: string[]) {
  let q = supabase!.from('v_galeria_pecas')
    .select('id', { count: 'exact', head: true }).eq('account_id', contaId);
  if (rede) q = q.eq('rede', rede);
  if (lote) q = q.eq('lote_id', lote);
  return q.in('estado', estados);
}

export function PecasBanco({ conta, onChangeBanco }: { conta: Conta; onChangeBanco?: () => void }) {
  const [lotes, setLotes] = useState<Lote[]>([]);
  const [formatos, setFormatos] = useState<Record<string, Formato>>({});
  const loc = useLocation();
  const [aba, setAba] = useState(((loc.state as any)?.aba || 'todas'));
  const [visao, setVisao] = useState('lista');
  const [sel, setSel] = useState<string | null>(((loc.state as any)?.pecaId as string) || null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [versao, setVersao] = useState(0);

  const [itens, setItens] = useState<ItemGaleria[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [resumo, setResumo] = useState({ publicada: 0, aprovada: 0, revisao: 0, recusada: 0 });
  const [identidade, setIdentidade] = useState<any>({});
  const logos = useRef(new Map<string, Promise<ImageBitmap>>());
  const [carregandoGal, setCarregandoGal] = useState(true);
  const [erroGal, setErroGal] = useState('');
  const [fRede, setFRede] = useState('');
  const [fEstado, setFEstado] = useState('');
  const [fLote, setFLote] = useState('');
  const [busca, setBusca] = useState('');
  const [buscaDeb, setBuscaDeb] = useState('');
  const carregados = useRef(PAGINA);
  const pedido = useRef(0); // cada carga da primeira página cancela um "Carregar mais" em voo

  useEffect(() => {
    const destino = loc.state as { aba?: string; pecaId?: string; loteId?: string } | null;
    if (destino?.aba && ABAS.some(x => x.id === destino.aba)) setAba(destino.aba);
    if (destino) {
      setSel(destino.pecaId || null);
      setFLote(destino.loteId || '');
    }
  }, [loc.key]);

  const carregarLogo = useCallback((path: string) => {
    const pronto = logos.current.get(path);
    if (pronto) return pronto;
    const bitmap = supabase!.storage.from('marca').download(path).then(({ data, error }) => {
      if (error || !data) throw new Error('Logo indisponível');
      return carregarBitmap(data);
    });
    logos.current.set(path, bitmap);
    return bitmap;
  }, []);

  useEffect(() => {
    let vivo = true;
    setIdentidade({});
    logos.current.clear();
    if (!supabase) return () => { vivo = false; };
    void (async () => {
      const { data, error } = await supabase!.from('identidade_visual').select('*').eq('account_id', conta.id).maybeSingle();
        if (error || !data) return;
        if (data.fonte_arquivo_path) {
          try { await carregarFonteArmazenada(supabase!.storage, data.fonte_arquivo_path, data.fonte_titulo || 'sans-serif'); }
          catch { /* A tela de Identidade visual informa a falha da fonte. */ }
        }
        if (vivo) setIdentidade(data);
    })().catch(() => {});
    return () => {
      vivo = false;
      for (const bitmap of logos.current.values()) void bitmap.then(b => b.close()).catch(() => {});
      logos.current.clear();
    };
  }, [conta.id]);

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

  useEffect(() => {
    const t = setTimeout(() => setBuscaDeb(busca.trim()), 300);
    return () => clearTimeout(t);
  }, [busca]);

  // Filtro novo volta para a primeira página. Este efeito vem antes do de carga.
  useEffect(() => { carregados.current = PAGINA; }, [fRede, fEstado, fLote, buscaDeb]);

  useEffect(() => {
    if (!supabase || visao !== 'galeria') return;
    let vivo = true;
    pedido.current += 1;
    const limite = Math.max(PAGINA, carregados.current);
    setCarregandoGal(true);
    setErroGal('');
    (async () => {
      try {
        const filtros = { rede: fRede, estado: fEstado, lote: fLote, busca: buscaDeb };
        const [pagina, cPub, cApr, cRev, cRec] = await Promise.all([
          baseGaleria(conta.id, filtros, true).limit(limite),
          contarEstados(conta.id, fRede, fLote, ['publicada']),
          contarEstados(conta.id, fRede, fLote, ['aprovada']),
          contarEstados(conta.id, fRede, fLote, ['criada', 'em_revisao']),
          contarEstados(conta.id, fRede, fLote, ['recusada']),
        ]);
        if (!vivo) return;
        if (pagina.error) throw pagina.error;
        const linhas = (pagina.data || []) as ItemGaleria[];
        setItens(linhas);
        carregados.current = Math.max(PAGINA, linhas.length);
        setTotal(pagina.count ?? null);
        setResumo({
          publicada: cPub.count ?? 0, aprovada: cApr.count ?? 0,
          revisao: cRev.count ?? 0, recusada: cRec.count ?? 0,
        });
      } catch (e: any) {
        if (vivo) setErroGal(erroLegivel(e, 'Não foi possível carregar a galeria.'));
      } finally {
        if (vivo) setCarregandoGal(false);
      }
    })();
    return () => { vivo = false; };
  }, [conta.id, visao, fRede, fEstado, fLote, buscaDeb, versao]);

  const versoesGaleria = new Map<string, Peca['peca_versoes'][number]>();
  lotes.forEach(l => l.pecas.forEach(p => versoesGaleria.set(p.id, ultimaVersao(p))));

  if (sel) return <PecaDetalhe pecaId={sel} formatos={formatos} onVoltar={() => setSel(null)}
    onChange={() => { setVersao(v => v + 1); onChangeBanco?.(); }}
    textoVoltar={visao === 'galeria' ? '← Voltar à galeria' : undefined} />;

  if (carregando) return <div className="hx-page"><p className="hx-muted">Carregando peças...</p></div>;
  if (erro) return <div className="hx-page"><div className="hx-card"><p role="alert">{erro}</p></div></div>;
  if (!lotes.length) return <div className="hx-page"><div className="hx-card hx-empty">
    <p>Nenhuma peça ainda. Crie o primeiro tema.</p>
    <Link to="/nova" className="hx-btn" data-variant="primary">+ Novo tema</Link>
  </div></div>;

  const filtro = (e: string) => aba === 'todas' || (aba === 'revisar' && e === 'em_revisao') ||
    (aba === 'prontas' && e === 'aprovada') || (aba === 'publicadas' && e === 'publicada');
  const visiveis = lotes.filter(l => !fLote || l.id === fLote)
    .map(l => ({ ...l, pecas: l.pecas.filter(p => filtro(p.estado)) })).filter(l => l.pecas.length);
  const rot = (e: string) => e === 'aprovada' ? 'Aguardando publicação' : e === 'publicada' ? 'Publicada' : e === 'recusada' ? 'Recusada' : 'Em revisão';
  const cls = (e: string) => e === 'aprovada' ? 'aprovada' : e === 'publicada' ? 'entregue' : e === 'recusada' ? 'substituida' : 'aguardando';
  const galeria = visao === 'galeria';
  const temFiltro = !!(fRede || fEstado || fLote || busca);

  const limparFiltros = () => {
    setFRede(''); setFEstado(''); setFLote(''); setBusca('');
  };

  const carregarMais = async () => {
    if (!supabase || !itens.length || carregandoGal) return;
    const meu = pedido.current;
    const ultimo = itens[itens.length - 1];
    setCarregandoGal(true);
    setErroGal('');
    try {
      const { data, error } = await baseGaleria(conta.id, { rede: fRede, estado: fEstado, lote: fLote, busca: buscaDeb })
        .or(`criada_em.lt.${ultimo.criada_em},and(criada_em.eq.${ultimo.criada_em},id.lt.${ultimo.id})`)
        .limit(PAGINA);
      if (meu !== pedido.current) return; // filtro mudou no meio: a carga nova já refez a lista
      if (error) throw error;
      const novos = (data || []) as ItemGaleria[];
      setItens([...itens, ...novos]);
      carregados.current = itens.length + novos.length;
    } catch (e: any) {
      if (meu === pedido.current) setErroGal(erroLegivel(e, 'Não foi possível carregar mais peças.'));
    } finally {
      if (meu === pedido.current) setCarregandoGal(false);
    }
  };

  const resumoTexto = [
    `${resumo.publicada} publicadas`,
    `${resumo.aprovada} aguardando publicação`,
    `${resumo.revisao} em revisão`,
  ];
  if (resumo.recusada > 0) resumoTexto.push(`${resumo.recusada} ${resumo.recusada === 1 ? 'recusada' : 'recusadas'}`);

  return <div className="hx-page hx-pecas hx-wide">
    <div className="hx-vtop">
      {!galeria && <div className="hx-tabs" role="tablist" aria-label="Peças por etapa">
        {ABAS.map(a => <button type="button" role="tab" key={a.id} aria-selected={aba === a.id}
          className={'hx-tab' + (aba === a.id ? ' is-on' : '')} onClick={() => setAba(a.id)}>{a.label}</button>)}
      </div>}
      <ChoiceRow label="Ver como" options={[{ value: 'lista', label: 'Lista' }, { value: 'galeria', label: 'Galeria' }]}
        value={visao} onChange={(v) => { setVisao(v); if (v === 'galeria') setAba('todas'); }} />
    </div>

    {!galeria && fLote && <p className="hx-gal-sum">
      Lote: {lotes.find(l => l.id === fLote)?.tema || 'selecionado'}{' '}
      <FileButton variant="ghost" compact onClick={() => setFLote('')}>Limpar filtro</FileButton>
    </p>}

    {galeria && <div className="hx-gfiltros">
      <label className="hx-field"><span>Rede</span>
        <select className="file-field" value={fRede} onChange={(e) => setFRede(e.target.value)}>
          <option value="">Todas</option>
          {REDES.map(r => <option key={r} value={r}>{r === 'Site e blog' ? 'Blog' : r}</option>)}
        </select>
      </label>
      <label className="hx-field"><span>Estado</span>
        <select className="file-field" value={fEstado} onChange={(e) => setFEstado(e.target.value)}>
          <option value="">Todos</option>
          {ESTADOS.map(e => <option key={e.id} value={e.id}>{e.label}</option>)}
        </select>
      </label>
      <label className="hx-field"><span>Tema</span>
        <select className="file-field" value={fLote} onChange={(e) => setFLote(e.target.value)}>
          <option value="">Todos</option>
          {lotes.map(l => <option key={l.id} value={l.id}>{l.tema}</option>)}
        </select>
      </label>
      <label className="hx-field"><span>Buscar por tema</span>
        <input type="search" className="file-field" value={busca} placeholder="Buscar por tema"
          onChange={(e) => setBusca(e.target.value)} />
      </label>
      {temFiltro && <FileButton variant="ghost" compact onClick={limparFiltros}>Limpar filtros</FileButton>}
    </div>}

    {erroGal && <p role="alert" className="hx-auth-erro">{erroGal}</p>}

    {galeria && itens.length > 0 && <>
      <p className="hx-gal-sum">{resumoTexto.join(', ')}.</p>
      {total != null && <p className="hx-gal-sum">Mostrando {itens.length} de {total}.</p>}
      <ul className="hx-gal" aria-label="Galeria de peças">
        {itens.map(p => {
          const f = formatos[p.formato_id] ||
            { id: p.formato_id, canal: p.rede, formato: p.formato_nome, tipo: 'imagem', proporcao: null };
          const versao = versoesGaleria.get(p.id);
          return <li key={p.id}>
            <button type="button" className={'hx-gcard hx-g-' + cls(p.estado)} onClick={() => setSel(p.id)}
              title={p.tema} aria-label={`${p.rede}, ${p.formato_nome}, ${p.rotulo}: ${p.tema}`}>
              <span className="hx-artwrap hx-gbox" style={{ aspectRatio: ratioDe(f) }}>
                <MiniaturaArte path={p.capa} chamada={versao?.chamada || ''} formatoId={p.formato_id}
                  formato={f} identidade={identidade} carregarLogo={carregarLogo} />
              </span>
              <span className="hx-gmeta">
                <span className={'hx-badge s-' + cls(p.estado)}>{p.rotulo}</span>
                <small className="hx-grede">{p.rede}, {p.formato_nome}</small>
                <span className="hx-gtitle">{p.tema}</span>
              </span>
            </button>
          </li>;
        })}
      </ul>
      {total != null && itens.length < total && <div className="hx-final-bar">
        <FileButton variant="secondary" disabled={carregandoGal} onClick={carregarMais}>
          {carregandoGal ? 'Carregando...' : 'Carregar mais'}
        </FileButton>
      </div>}
    </>}

    {galeria && carregandoGal && itens.length === 0 && <p className="hx-muted">Carregando galeria...</p>}

    {galeria && !carregandoGal && !erroGal && itens.length === 0 && <div className="hx-card hx-empty">
      <p>{temFiltro ? 'Nenhuma peça com esses filtros.' : 'Nenhuma peça ainda. Crie o primeiro tema.'}</p>
      {temFiltro
        ? <FileButton variant="secondary" compact onClick={limparFiltros}>Limpar filtros</FileButton>
        : <Link to="/nova" className="hx-btn" data-variant="primary">+ Novo tema</Link>}
    </div>}

    {!galeria && visiveis.length === 0 && <div className="hx-card hx-empty"><p>Nenhuma peça nesta aba.</p>
      {fLote && <FileButton variant="secondary" compact onClick={() => setFLote('')}>Limpar filtro do lote</FileButton>}
      <Link to="/nova" className="hx-btn" data-variant="primary">+ Novo tema</Link></div>}

    {!galeria && visiveis.map(l => {
      const todasDoLote = lotes.find(x => x.id === l.id)?.pecas || l.pecas;
      const totalLote = todasDoLote.length;
      const ap = todasDoLote.filter(p => p.estado === 'aprovada' || p.estado === 'publicada').length;
      return <div key={l.id}>
        <p className="hx-lote-h"><strong>{l.tema}</strong><small>{totalLote} {totalLote === 1 ? 'peça' : 'peças'} neste tema, {ap} de {totalLote} aprovadas</small></p>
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
