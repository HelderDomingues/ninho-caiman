import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { supabase } from './supabase';
import type { Conta } from './contas';
import { Callout, Caption, ChoiceRow, FileButton, TextField } from './ui';

type Formato = { id: string; canal: string; formato: string; tipo: string; ordem: number };
type Pauta = { id: string; titulo: string };

export function NovoTema({ conta }: { conta: Conta }) {
  const navigate = useNavigate();
  const loc = useLocation();
  const pre = (loc.state as any)?.pautaId as string | undefined;
  const [formatos, setFormatos] = useState<Formato[]>([]);
  const [pautas, setPautas] = useState<Pauta[]>([]);
  const [sel, setSel] = useState<string[]>([]);
  const [modo, setModo] = useState('livre');
  const [tema, setTema] = useState('');
  const [pautaId, setPautaId] = useState<string | null>(null);
  const [origem, setOrigem] = useState('ia');
  const [carregando, setCarregando] = useState(true);
  const [erroCarga, setErroCarga] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    let vivo = true;
    const carregar = async () => {
      if (!supabase) {
        setErroCarga('Supabase não configurado.');
        setCarregando(false);
        return;
      }
      setCarregando(true);
      const [r1, r2, r3] = await Promise.all([
        supabase.from('account_formatos').select('formato_id,ativo').eq('account_id', conta.id).eq('ativo', true),
        supabase.from('formatos').select('id,canal,formato,tipo,ordem').order('ordem'),
        supabase.from('pautas').select('id,titulo').eq('account_id', conta.id).eq('status', 'aceita').order('titulo'),
      ]);
      if (!vivo) return;
      const falha = r1.error || r2.error || r3.error;
      if (falha) {
        setErroCarga(falha.message || 'Não foi possível carregar os formatos.');
        setCarregando(false);
        return;
      }
      const ativos = new Set((r1.data || []).map((x: any) => x.formato_id));
      const lista = (r2.data || []).filter((f: Formato) => ativos.has(f.id));
      setFormatos(lista);
      setSel(lista.filter(f => f.tipo !== 'video').map(f => f.id));
      const ps = (r3.data || []) as Pauta[];
      setPautas(ps);
      if (pre && ps.some(p => p.id === pre)) { setModo('pauta'); setPautaId(pre); }
      setCarregando(false);
    };
    carregar();
    return () => { vivo = false; };
  }, [conta.id]);

  const estaticos = formatos.filter(f => f.tipo !== 'video');
  const videos = formatos.filter(f => f.tipo === 'video');
  const todosEstaticos = estaticos.length > 0 && sel.length === estaticos.length && estaticos.every(f => sel.includes(f.id));
  const todosComVideo = formatos.length > 0 && sel.length === formatos.length && formatos.every(f => sel.includes(f.id));
  const atalho = todosEstaticos ? 'todos_estaticos' : todosComVideo ? 'todos_com_video' : sel.length === 1 ? 'uma_peca' : 'personalizado';
  const pauta = pautas.find(p => p.id === pautaId) || null;
  const temaOk = modo === 'livre' ? tema.trim() !== '' : !!pauta;
  const titulo = modo === 'livre' ? tema.trim() : (pauta?.titulo || '');
  const criar = async () => {
    if (!supabase || !temaOk || !sel.length) return;
    setEnviando(true);
    setErro('');
    const { error } = await supabase.rpc('criar_tema', {
      p_account_id: conta.id,
      p_tema: titulo,
      p_pauta_id: modo === 'pauta' ? pautaId : null,
      p_atalho: atalho,
      p_formatos: sel,
      p_persona_id: null,
      p_texto_origem: origem,
    });
    if (error) {
      setErro(/permission|row-level/i.test(error.message || '') ? 'Você não tem permissão para criar peças nesta conta.' : (error.message || 'Não foi possível criar as peças.'));
      setEnviando(false);
      return;
    }
    navigate('/pecas');
  };

  const alternar = (id: string) => setSel(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id]);

  if (carregando) return <div className="hx-page"><p className="hx-muted">Carregando formatos...</p></div>;
  if (erroCarga) return <div className="hx-page"><div className="hx-card"><p role="alert">{erroCarga}</p></div></div>;
  if (!formatos.length) return <div className="hx-page"><div className="hx-card hx-empty">
    <p>Nenhum formato ativo nesta conta. Ligue um formato em Configurações.</p>
  </div></div>;

  return <div className="hx-page hx-nova">
    <section className="hx-block" aria-label="O que postar">
      <h2><b>1</b> O que postar?</h2>
      <ChoiceRow label="Tema" options={[{ value: 'livre', label: 'Escrever um tema' }, { value: 'pauta', label: 'Usar uma pauta aceita' }]}
        value={modo} onChange={(v) => { setModo(v); setErro(''); }} />
      {modo === 'livre'
        ? <TextField label="Tema da peça" value={tema} onChange={setTema} />
        : pautas.length === 0
          ? <Caption>Nenhuma pauta aceita ainda. Escreva um tema.</Caption>
          : <div className="hx-opts">{pautas.map(p => <FileButton key={p.id} variant="secondary" compact selected={pautaId === p.id}
              onClick={() => setPautaId(pautaId === p.id ? null : p.id)}>{p.titulo}</FileButton>)}</div>}
    </section>

    <section className="hx-block" aria-label="Onde postar">
      <h2><b>2</b> Em quais redes?</h2>
      <div className="hx-opts">
        <FileButton variant="secondary" compact selected={todosEstaticos} onClick={() => setSel(estaticos.map(f => f.id))}>Todos os estáticos</FileButton>
        <FileButton variant="secondary" compact selected={todosComVideo} onClick={() => setSel(formatos.map(f => f.id))}>Todos, com vídeo</FileButton>
        <FileButton variant="secondary" compact selected={sel.length === 1} onClick={() => setSel([(estaticos[0] || formatos[0]).id])}>Só uma peça</FileButton>
      </div>
      <p className="hx-lbl">Estáticos (imagem e carrossel)</p>
      <div className="hx-opts">{estaticos.map(f => <FileButton key={f.id} variant="secondary" compact selected={sel.includes(f.id)} onClick={() => alternar(f.id)}>{f.canal}, {f.formato}</FileButton>)}</div>
      {videos.length > 0 && <>
        <p className="hx-lbl">Vídeo</p>
        <div className="hx-opts">{videos.map(f => <FileButton key={f.id} variant="secondary" compact selected={sel.includes(f.id)} onClick={() => alternar(f.id)}>{f.canal}, {f.formato}</FileButton>)}</div>
      </>}
      <Caption>O tema vira uma peça por formato marcado. Nesta etapa o texto é simulado e nenhuma imagem é gerada.</Caption>
    </section>

    <section className="hx-block" aria-label="Quem escreve">
      <h2><b>3</b> Quem escreve o texto?</h2>
      <ChoiceRow label="Texto" options={[{ value: 'ia', label: 'Deixar a IA escrever' }, { value: 'manual', label: 'Escrevo eu mesmo' }]}
        value={origem} onChange={setOrigem} />
      <Callout title="Geração simulada" tone="note">Nesta etapa os textos são simulados nos dois modos. Nenhuma API de IA é chamada e nada é cobrado.</Callout>
    </section>

    <div className="hx-final-bar">
      <FileButton variant="primary" disabled={!temaOk || !sel.length || enviando} onClick={criar}>
        {enviando ? 'Criando...' : sel.length === 1 ? 'Criar 1 peça deste tema' : `Criar ${sel.length} peças deste tema`}
      </FileButton>
      {!temaOk && <Caption>Falta o tema ou a pauta.</Caption>}
      {temaOk && !sel.length && <Caption>Marque ao menos um formato.</Caption>}
      {erro && <p role="alert" className="hx-auth-erro">{erro}</p>}
    </div>
  </div>;
}
