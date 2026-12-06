import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';
import { carregarPeca } from './dados';
import type { Formato } from './dados';
import { iniciarGeracao, MSG_SEM_SERVIDOR } from './gerarFuncao';
import {
  aprovarConceito, aprovarVisual, erroDeTeto, errosFinais, estadoImagem, gerarImagemPeca,
  limiteVersoesAtingido, mensagemSeguraErro, outroConceito, pedirAjustePeca, podeAprovarPeca,
  podeMostrarPortao, podeMostrarVisual, precisaContinuar,
  recusarConceito, repetirEtapa,
} from './progressoLote';
import type { DepsAcao } from './progressoLote';
import { EtapasLote, useProgressoLote } from './progressoLotePainel';
import { MSG_INICIO_FALHOU } from './novotemaFluxo';
import { Callout, Caption, ChoiceRow, FileButton } from './ui';
import { baixarCanvasJpeg, carregarBitmap, carregarFonteArmazenada, renderArte } from './arte/renderArte';
import { tamanhoDoFormato } from './arte/tamanhos';
import { formatarReais } from './dinheiro';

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
  const [mensagemCopia, setMensagemCopia] = useState('');
  const [n, setN] = useState<number | null>(null);
  const [acao, setAcao] = useState('');
  const [texto, setTexto] = useState('');
  const [alvoAjuste, setAlvoAjuste] = useState<'texto' | 'imagem' | 'conceito'>('texto');
  const [enviando, setEnviando] = useState(false);
  const [podeAprovarConta, setPodeAprovarConta] = useState(false);
  const [mostrarRecusa, setMostrarRecusa] = useState(false);
  const [motivoConceito, setMotivoConceito] = useState('');
  const [mostrarOutro, setMostrarOutro] = useState(false);
  const [comentarioVisual, setComentarioVisual] = useState('');
  const [foto, setFoto] = useState<ImageBitmap | null>(null);
  const [identidade, setIdentidade] = useState<any>({});
  const [renderAvisos, setRenderAvisos] = useState<string[]>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [exportando, setExportando] = useState(false);

  const carregar = useCallback(async (silencioso = false) => {
    if (!silencioso) setCarregando(true);
    setErro('');
    try { setD(await carregarPeca(pecaId)); }
    catch (e: any) { setErro(erroPt(e?.message)); }
    if (!silencioso) setCarregando(false);
  }, [pecaId]);

  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => { if (d?.peca?.peca_versoes?.length && n === null) setN(d.peca.peca_versoes[0].n); }, [d, n]);

  const loteId = d?.peca?.lote_id || null;
  const { progresso, erro: erroProg, erroInicio, acabou, invocando, atualizar } = useProgressoLote(
    loteId, pecaId, () => { carregar(true); onChange(); },
  );

  const vs = d?.peca?.peca_versoes || [];
  const vSel = vs.find((x: any) => x.n === n) || vs[0];
  const asset = vSel?.asset_paths?.[0] as string | undefined;
  useEffect(() => {
    let vivo = true;
    setFoto(null); setIdentidade({}); setRenderAvisos([]);
    if (!supabase || !asset || !d?.peca?.account_id) return () => { vivo = false; };
    (async () => {
      const [arquivo, idv] = await Promise.all([
        supabase!.storage.from('pecas').download(asset),
        supabase!.from('identidade_visual').select('*').eq('account_id', d.peca.account_id).maybeSingle(),
      ]);
      if (!vivo) return;
      if (!arquivo.error && arquivo.data) setFoto(await carregarBitmap(arquivo.data));
      if (!idv.error && idv.data) setIdentidade(idv.data);
    })().catch(() => { if (vivo) setRenderAvisos(['Não foi possível carregar a imagem para a prévia.']); });
    return () => { vivo = false; };
  }, [asset, d?.peca?.account_id]);

  const dimensoes = foto ? tamanhoDoFormato(d?.peca?.formato_id, d?.formato?.proporcao, foto.width, foto.height) : null;
  const nomeFonte = identidade.fonte_titulo || 'sans-serif';
  useEffect(() => {
    if (!foto || !canvasRef.current) return;
    let vivo = true;
    (async () => {
      const avisos: string[] = [];
      if (identidade.fonte_arquivo_path) {
        try { await carregarFonteArmazenada(supabase!.storage, identidade.fonte_arquivo_path, nomeFonte); }
        catch { avisos.push('Não foi possível carregar a fonte enviada. Foi usada a fonte de título cadastrada.'); }
      }
      if (!vivo || !canvasRef.current || !dimensoes) return;
      const resultado = await renderArte({ imagem: foto, chamada: vSel?.chamada || '', w: dimensoes.w, h: dimensoes.h, identidade, fonteTitulo: nomeFonte }, {
        canvas: () => canvasRef.current!,
        carregarLogo: async (path) => {
          const { data, error } = await supabase!.storage.from('marca').download(path);
          if (error || !data) throw new Error('Falha ao baixar logo');
          return carregarBitmap(data);
        },
      });
      if (vivo) setRenderAvisos([...avisos, ...resultado.avisos]);
    })().catch(() => { if (vivo) setRenderAvisos(['Não foi possível compor a prévia da peça.']); });
    return () => { vivo = false; };
  }, [foto, dimensoes?.w, dimensoes?.h, vSel?.chamada, identidade, nomeFonte]);

  useEffect(() => {
    const conta = d?.peca?.account_id;
    if (!supabase || !conta) return;
    let vivo = true;
    supabase.rpc('can_approve', { acc: conta }).then(({ data, error }) => {
      if (vivo) setPodeAprovarConta(!error && data === true);
    });
    return () => { vivo = false; };
  }, [d?.peca?.account_id]);

  const agir = async (rpc: string, params: any) => {
    if (!supabase) return;
    setEnviando(true); setErro('');
    const { error } = await supabase.rpc(rpc, params);
    if (error) setErro(erroPt(error.message));
    else { setAcao(''); setTexto(''); setN(null); await carregar(); onChange(); }
    setEnviando(false);
  };

  const executarLote = async (fn: (deps: DepsAcao) => Promise<{ ok: boolean; erro?: string }>) => {
    if (!supabase) return;
    setEnviando(true); setErro('');
    const deps: DepsAcao = { rpc: (nome, params) => supabase!.rpc(nome, params) as any, invocar: iniciarGeracao };
    const r = await fn(deps);
    if (!r.ok) setErro(r.erro || 'Não foi possível concluir a ação.');
    else { setMostrarRecusa(false); setMostrarOutro(false); setMotivoConceito(''); setComentarioVisual(''); await carregar(true); onChange(); atualizar(); }
    setEnviando(false);
  };

  if (carregando) return <div className="hx-page"><p className="hx-muted">Carregando peça...</p></div>;
  if (erro && !d) return <div className="hx-page"><div className="hx-card"><p role="alert">{erro}</p><FileButton variant="secondary" compact onClick={onVoltar}>Voltar</FileButton></div></div>;
  if (!d) return <div className="hx-page"><div className="hx-card"><p>Peça não encontrada.</p><FileButton variant="secondary" compact onClick={onVoltar}>Voltar</FileButton></div></div>;

  const p = d.peca;
  const v = vSel;
  const ultima = vs[0];
  const f = d.formato || { canal: 'Canal', formato: p.formato_id };
  const temImagem = !!ultima?.asset_paths?.[0];
  const podeAprovar = podeAprovarPeca(p.estado, v, ultima, p.exige_arte, temImagem);
  const eAncora = !!progresso && progresso.lote.peca_ancora_id === p.id;
  const portao = !!progresso && podeMostrarPortao(
    progresso, p.id, ultima?.chamada, ultima?.id,
    p.texto_origem === 'manual', ultima?.mudou?.includes('Conceito') || false,
  );
  const imagemJob = progresso?.jobs.filter(j => j.tipo === 'gerar_imagem' && j.versao_id === ultima?.id).slice(-1)[0];
  const estadoDaImagem = estadoImagem(ultima?.asset_paths?.[0], imagemJob);
  const imagemEmAndamento = imagemJob?.status === 'pendente' || imagemJob?.status === 'rodando';
  const podeGerarImagem = !!progresso && p.exige_arte && !temImagem &&
    (p.texto_origem === 'manual' || !!progresso.lote.conceito_aprovado_em) &&
    p.estado !== 'publicada' && p.estado !== 'recusada' && !imagemEmAndamento;
  const limiteVersoes = limiteVersoesAtingido(
    !!d.limites?.limite_versoes_ativo,
    vs.length,
    Number(d.limites?.max_versoes_por_peca || 3),
  );
  const jobAtivo = progresso?.jobs.filter(j => j.versao_id === ultima?.id &&
    (j.status === 'pendente' || j.status === 'rodando')).slice(-1)[0];
  const visual = !!progresso && podeMostrarVisual(progresso, p.id, temImagem);
  const falhas = progresso ? errosFinais(progresso) : [];
  const restantes = progresso ? Math.max(0, 3 - progresso.lote.tentativas_visual) : 0;
  const baixar = async () => {
    if (!supabase || !v?.asset_paths?.[0]) return;
    const { data, error } = await supabase.storage.from('pecas').createSignedUrl(v.asset_paths[0], 60);
    if (data?.signedUrl) window.open(data.signedUrl, '_blank');
    else setErro(error?.message || 'Não foi possível baixar a imagem original.');
  };

  const copiarLegenda = async () => {
    try {
      await navigator.clipboard.writeText(v?.legenda || '');
      setMensagemCopia('Legenda copiada.');
    } catch {
      setMensagemCopia('Não foi possível copiar a legenda neste navegador.');
    }
  };

  const exportar = async () => {
    if (!foto || !dimensoes || !supabase) return;
    setExportando(true); setErro('');
    try {
      const avisosFonte: string[] = [];
      if (identidade.fonte_arquivo_path) {
        try { await carregarFonteArmazenada(supabase.storage, identidade.fonte_arquivo_path, nomeFonte); }
        catch { avisosFonte.push('Não foi possível carregar a fonte enviada. Foi usada a fonte de título cadastrada.'); }
      }
      const resultado = await renderArte({ imagem: foto, chamada: v?.chamada || '', w: dimensoes.w, h: dimensoes.h, identidade, fonteTitulo: nomeFonte }, {
        carregarLogo: async (path) => { const { data, error } = await supabase!.storage.from('marca').download(path); if (error || !data) throw error || new Error('Logo indisponível'); return carregarBitmap(data); },
      });
      const blob = await baixarCanvasJpeg(resultado.canvas);
      const url = URL.createObjectURL(blob); const a = document.createElement('a');
      const safe = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      a.href = url; a.download = `ninho-${safe(f.canal)}-${safe(f.formato)}-v${v?.n || 1}-${dimensoes.w}x${dimensoes.h}.jpg`; a.click(); URL.revokeObjectURL(url);
      setRenderAvisos([...avisosFonte, ...resultado.avisos, ...(dimensoes.definido ? [] : ['Tamanho do canal ainda não definido para este formato. Exportado no tamanho original da imagem.'])]);
    } catch (e: any) { setErro(e?.message || 'Não foi possível exportar a peça.'); }
    setExportando(false);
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
    <div className="hx-artwrap hx-k-imagem">
      {foto && dimensoes
        ? <canvas ref={canvasRef} className="hx-art hx-art-renderizada" width={dimensoes.w} height={dimensoes.h} aria-label={`Prévia: ${v?.chamada || ''}`} />
        : <div className="hx-art"><span className="hx-art-text">{asset ? 'Imagem gerada indisponível' : v?.chamada || 'Arte simulada'}</span><span className="hx-art-bar" /></div>}
    </div>
    {renderAvisos.map((a, i) => <p role="alert" className="hx-auth-erro" key={`${a}-${i}`}>{a}</p>)}
    <Caption>{foto
      ? 'A chamada e o logo são aplicados por cima da imagem ao exportar.'
      : asset ? 'A imagem existe, mas não foi possível carregá-la para a prévia.' : 'Arte simulada nesta etapa. Nenhuma imagem foi gerada.'}</Caption>
    {foto && !dimensoes?.definido && <Caption>Tamanho do canal ainda não definido para este formato. Exportado no tamanho original da imagem.</Caption>}
    <div className="hx-card"><strong>Legenda</strong><p>{v?.legenda || 'Sem legenda.'}</p></div>
    <div className="hx-card">
      <strong>Baixar e copiar</strong>
      <div className="hx-opts">
        <FileButton variant="primary" disabled={!foto || !dimensoes || !v?.asset_paths?.[0] || exportando} onClick={exportar}>
          {exportando ? 'Preparando...' : 'Baixar peça composta'}
        </FileButton>
        <FileButton variant="secondary" disabled={!v?.asset_paths?.[0]} onClick={baixar}>Baixar imagem original</FileButton>
        <FileButton variant="secondary" onClick={copiarLegenda}>Copiar legenda</FileButton>
      </div>
      {mensagemCopia && <p role="status" className="hx-status">{mensagemCopia}</p>}
      {!v?.asset_paths?.[0] && <Caption>A imagem ainda não está disponível para baixar.</Caption>}
    </div>

    {eAncora && progresso && <EtapasLote progresso={progresso} imagemPath={ultima?.asset_paths?.[0] || ''} textoManual={p.texto_origem === 'manual'} />}
    {invocando && <Caption>Processando a fila de geração...</Caption>}
    {jobAtivo && <div className="hx-card">
      <Caption>Etapa em andamento: {jobAtivo.tipo === 'gerar_texto' ? 'texto' : 'imagem'}.</Caption>
      <FileButton variant="secondary" disabled={enviando}
        onClick={() => agir('cancelar_job', { p_id: jobAtivo.id })}>Parar geração</FileButton>
    </div>}

    {erroProg && <p role="alert" className="hx-auth-erro">{erroProg}</p>}

    {p.exige_arte && <div className="hx-card">
      <strong>Imagem</strong>
      <p role="status">Estado: {estadoDaImagem}</p>
      {podeGerarImagem && imagemJob?.status !== 'erro' && imagemJob?.status !== 'cancelado' && podeAprovarConta && <FileButton variant="primary" disabled={enviando}
        onClick={() => executarLote(deps => gerarImagemPeca(p.lote_id, p.id, ultima.id, deps))}>Gerar imagem</FileButton>}
      {podeGerarImagem && !podeAprovarConta && <Caption>Aguardando aprovação de quem tem permissão.</Caption>}
      {p.texto_origem !== 'manual' && !progresso?.lote.conceito_aprovado_em && !temImagem && <Caption>Aprove o conceito para liberar a geração da imagem.</Caption>}
      {p.exige_arte && <Caption>Gasto do tema: {progresso?.gastoCentavos == null ? 'aguardando registro' : `R$ ${formatarReais(progresso.gastoCentavos)}`}</Caption>}
    </div>}

    {eAncora && progresso && precisaContinuar(progresso) && (erroInicio || acabou) && <div className="hx-card">
      <Callout title="Geração" tone="note">
        {erroInicio
          ? (erroInicio === MSG_SEM_SERVIDOR ? `${MSG_SEM_SERVIDOR} ${MSG_INICIO_FALHOU}` : erroInicio)
          : 'O acompanhamento pausou. Toque em Iniciar geração para continuar.'}
      </Callout>
      <div className="hx-opts">
        <FileButton variant="secondary" compact onClick={atualizar}>Iniciar geração</FileButton>
      </div>
    </div>}

    {portao && <div className="hx-card">
      <strong>Aprovar o conceito</strong>
      <p><b>Chamada:</b> {ultima.chamada}</p>
      <p><b>Legenda:</b> {ultima.legenda || 'Sem legenda.'}</p>
      <p><b>Texto alternativo:</b> {ultima.texto_alternativo || 'Sem texto alternativo.'}</p>
      <Caption>Você aprova o texto e o conceito. A imagem vem em seguida.</Caption>
      {podeAprovarConta
        ? <div className="hx-opts">
          <FileButton variant="primary" disabled={enviando}
            onClick={() => executarLote(deps => aprovarConceito(progresso!.lote.id, deps))}>Aprovar conceito</FileButton>
          <FileButton variant="secondary" selected={mostrarRecusa} onClick={() => setMostrarRecusa(v => !v)}>Recusar conceito</FileButton>
        </div>
        : <Caption>Aguardando aprovação de quem tem permissão.</Caption>}
      {mostrarRecusa && <div className="hx-card">
        <label className="hx-area"><span>Motivo da recusa (obrigatório)</span>
          <textarea className="file-field" rows={3} value={motivoConceito} onChange={(e) => setMotivoConceito(e.target.value)} /></label>
        <div className="hx-opts">
          <FileButton variant="primary" disabled={!motivoConceito.trim() || enviando}
            onClick={() => executarLote(deps => recusarConceito(progresso!.lote.id, motivoConceito, deps))}>Confirmar recusa</FileButton>
          <FileButton variant="ghost" onClick={() => { setMostrarRecusa(false); setMotivoConceito(''); }}>Cancelar</FileButton>
        </div>
      </div>}
    </div>}

    {visual && <div className="hx-card">
      <strong>Aprovar o visual</strong>
      <Caption>Restam {restantes} de 3 imagens-conceito.</Caption>
      {podeAprovarConta
        ? <div className="hx-opts">
          <FileButton variant="primary" disabled={enviando}
            onClick={() => executarLote(deps => aprovarVisual(progresso!.lote.id, deps))}>Aprovar visual</FileButton>
          <FileButton variant="secondary" selected={mostrarOutro} onClick={() => setMostrarOutro(v => !v)}>Outro conceito visual</FileButton>
        </div>
        : <Caption>Aguardando aprovação de quem tem permissão.</Caption>}
      {mostrarOutro && <div className="hx-card">
        <label className="hx-area"><span>Comentário do novo conceito (opcional)</span>
          <textarea className="file-field" rows={3} value={comentarioVisual} onChange={(e) => setComentarioVisual(e.target.value)} /></label>
        <div className="hx-opts">
          <FileButton variant="primary" disabled={restantes === 0 || enviando}
            onClick={() => executarLote(deps => outroConceito(progresso!.lote.id, comentarioVisual, deps))}>Pedir outro conceito</FileButton>
          <FileButton variant="ghost" onClick={() => { setMostrarOutro(false); setComentarioVisual(''); }}>Cancelar</FileButton>
        </div>
      </div>}
    </div>}

    {falhas.map(j => <div className="hx-card" key={j.id}>
      <Callout title="Esta etapa falhou." tone="warning">
        {erroDeTeto(j.erro) ? 'O teto de gasto deste tema ou do dia foi atingido.' : mensagemSeguraErro(j.erro)}
      </Callout>
      {!erroDeTeto(j.erro) && <div className="hx-opts">
        <FileButton variant="secondary" compact disabled={enviando}
          onClick={() => executarLote(deps => repetirEtapa(j.id, deps))}>Refazer etapa</FileButton>
      </div>}
    </div>)}
    {progresso?.jobs.filter(j => j.versao_id === ultima?.id && j.status === 'cancelado').map(j => <div className="hx-card" key={j.id}>
      <Caption>Etapa parada: {j.tipo === 'gerar_texto' ? 'texto' : 'imagem'}.</Caption>
      <FileButton variant="secondary" compact disabled={enviando}
        onClick={() => executarLote(deps => repetirEtapa(j.id, deps))}>Refazer etapa</FileButton>
    </div>)}

    <div className="hx-card"><strong>Histórico de versões</strong>
      <ul className="hx-hist">{vs.map((x: any) => <li key={x.id}>v{x.n}: {VROT[x.status] || x.status}, por {x.autor}
        {x.motivo_ajuste ? '. Ajuste pedido: ' + x.motivo_ajuste : ''}</li>)}</ul>
    </div>

    <div className="hx-detail-actions">
      {p.estado === 'em_revisao' && p.exige_arte && !temImagem && <Callout title="Imagem necessária" tone="warning">
        Esta peça exige arte. Gere a imagem antes de aprovar.
      </Callout>}
      {p.estado === 'em_revisao' && <div className="hx-bar3">
        <FileButton variant="primary" disabled={!podeAprovar || enviando} onClick={() => agir('aprovar_peca', { p_peca_id: p.id, p_versao_id: v.id })}>Aprovar</FileButton>
        <FileButton variant="secondary" selected={acao === 'ajuste'} disabled={limiteVersoes || enviando} onClick={() => { setAcao('ajuste'); setTexto(''); setAlvoAjuste('texto'); }}>Pedir ajuste</FileButton>
        <FileButton variant="ghost" selected={acao === 'recusar'} onClick={() => { setAcao('recusar'); setTexto(''); }}>Recusar</FileButton>
      </div>}
      {limiteVersoes && <Callout title="Limite de versões atingido" tone="warning">O limite de {d.limites.max_versoes_por_peca} versões está ativo. Desative-o em Configurações para pedir outro ajuste.</Callout>}
      {p.estado === 'aprovada' && <div className="hx-card hx-ready"><h4>Pronta para publicar</h4>
        <div className="hx-opts">
          <FileButton variant="primary" disabled={enviando} onClick={() => agir('marcar_publicada', { p_peca_id: p.id, p_link: null })}>Marcar como publicada</FileButton>
          <FileButton variant="ghost" disabled={limiteVersoes || enviando} onClick={() => { setAcao('ajuste'); setTexto(''); setAlvoAjuste('texto'); }}>Pedir ajuste</FileButton>
        </div>
      </div>}
      {p.estado === 'publicada' && <div className="hx-card"><strong>Publicada</strong>
        <p>Publicada em {d.publicacao?.marcada_em ? new Date(d.publicacao.marcada_em).toLocaleString('pt-BR') : 'data não disponível'}.</p>
        {d.publicacao?.url_publicada && <p>{d.publicacao.url_publicada}</p>}
      </div>}
      {p.estado === 'recusada' && <div className="hx-bar3">
        <FileButton variant="secondary" selected={acao === 'ajuste'} disabled={limiteVersoes || enviando} onClick={() => { setAcao('ajuste'); setTexto(''); setAlvoAjuste('texto'); }}>Pedir ajuste</FileButton>
      </div>}
      {acao && <div className="hx-card">
        {acao === 'ajuste' && <ChoiceRow label="O que ajustar?" options={[
          { value: 'texto', label: 'Texto' }, { value: 'imagem', label: 'Imagem' }, { value: 'conceito', label: 'Conceito' },
        ]} value={alvoAjuste} onChange={(x) => { setAlvoAjuste(x as typeof alvoAjuste); setTexto(''); }} />}
        {acao === 'recusar' && <label className="hx-area"><span>Motivo da recusa (obrigatório)</span>
          <textarea className="file-field" rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} /></label>}
        {acao === 'ajuste' && alvoAjuste !== 'conceito' && <label className="hx-area">
          <span>{alvoAjuste === 'texto' ? 'O que mudar no texto? (obrigatório)' : 'O que mudar na imagem? (obrigatório)'}</span>
          <textarea className="file-field" rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} />
        </label>}
        {acao === 'ajuste' && alvoAjuste === 'conceito' && <Caption>O conceito volta para aprovação com o texto preservado. A imagem anterior fica na versão anterior.</Caption>}
        <div className="hx-opts">
          <FileButton variant="primary" disabled={enviando || (acao === 'recusar' && !texto.trim()) || (acao === 'ajuste' && alvoAjuste !== 'conceito' && !texto.trim())}
            onClick={() => acao === 'ajuste'
              ? executarLote(deps => pedirAjustePeca(alvoAjuste, p.lote_id, p.id, texto, deps))
              : agir('recusar_peca', { p_peca_id: p.id, p_motivo: texto })}>
            {acao === 'ajuste' ? alvoAjuste === 'conceito' ? 'Reabrir conceito' : 'Confirmar ajuste' : 'Confirmar recusa'}
          </FileButton>
          <FileButton variant="ghost" onClick={() => { setAcao(''); setTexto(''); }}>Cancelar</FileButton>
        </div>
      </div>}
    </div>
  </div>;
}
