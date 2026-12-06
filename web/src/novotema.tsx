import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { supabase } from './supabase';
import type { Conta } from './contas';
import { Callout, Caption, ChoiceRow, FileButton, TextField } from './ui';
import { FORMATOS_PRIMEIRO_TESTE } from './formatoPrimeiroTeste';
import { criarTemaPrimeiroTeste, criarTrava } from './novotemaFluxo';
import { iniciarGeracao } from './gerarFuncao';

type Formato = { id: string; canal: string; formato: string; tipo: string; ordem: number };
type Pauta = { id: string; titulo: string };

export function NovoTema({ conta }: { conta: Conta }) {
  const navigate = useNavigate();
  const loc = useLocation();
  const pre = (loc.state as any)?.pautaId as string | undefined;
  const [formatos, setFormatos] = useState<Formato[]>([]);
  const [pautas, setPautas] = useState<Pauta[]>([]);
  const [modo, setModo] = useState('livre');
  const [tema, setTema] = useState('');
  const [chamada, setChamada] = useState('');
  const [legenda, setLegenda] = useState('');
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
      const lista = (r2.data || []).filter((f: Formato) => ativos.has(f.id) && FORMATOS_PRIMEIRO_TESTE.includes(f.id));
      setFormatos(lista);
      const ps = (r3.data || []) as Pauta[];
      setPautas(ps);
      if (pre && ps.some(p => p.id === pre)) { setModo('pauta'); setPautaId(pre); }
      setCarregando(false);
    };
    carregar();
    return () => { vivo = false; };
  }, [conta.id]);

  const disponivel = formatos[0] || null;
  const pauta = pautas.find(p => p.id === pautaId) || null;
  const temaOk = modo === 'livre' ? tema.trim() !== '' : !!pauta;
  const titulo = modo === 'livre' ? tema.trim() : (pauta?.titulo || '');
  const textoManualOk = origem !== 'manual' || (!!chamada.trim() && !!legenda.trim());

  // A implementação fica fora da trava para enxergar o estado atual a cada clique.
  const ultimaCriacao = useRef<() => Promise<void>>();
  ultimaCriacao.current = async () => {
    if (!supabase || !temaOk || !disponivel) return;
    setEnviando(true);
    setErro('');
    try {
      const r = await criarTemaPrimeiroTeste({
        rpc: (fn, params) => supabase!.rpc(fn, params) as any,
        invocar: iniciarGeracao,
        navegar: (destino) => navigate('/pecas', { state: destino }),
      }, {
        contaId: conta.id,
        tema: titulo,
        pautaId: modo === 'pauta' ? pautaId : null,
        origem,
        chamada,
        legenda,
      });
      if (!r.ok) setErro(r.erro);
    } finally {
      setEnviando(false);
    }
  };
  const criar = useRef(criarTrava(() => ultimaCriacao.current!())).current;

  if (carregando) return <div className="hx-page"><p className="hx-muted">Carregando formatos...</p></div>;
  if (erroCarga) return <div className="hx-page"><div className="hx-card"><p role="alert">{erroCarga}</p></div></div>;
  if (!formatos.length) {
    // Sem o formato do primeiro teste: ainda pode haver outros ativos, então avisa em vez de sumir.
    return <div className="hx-page hx-nova">
      <section className="hx-block" aria-label="Onde postar">
        <h2><b>2</b> Em quais redes?</h2>
        <Callout title="Formato indisponível" tone="warning">Ligue Instagram, imagem única em Configurações.</Callout>
      </section>
      <div className="hx-final-bar">
        <FileButton variant="primary" disabled>Ligue o formato para criar</FileButton>
      </div>
    </div>;
  }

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
      {disponivel
        ? <p className="hx-lbl">{disponivel.canal}, {disponivel.formato}</p>
        : <Callout title="Formato indisponível" tone="warning">Ligue Instagram, imagem única em Configurações.</Callout>}
      <Caption>Primeiro teste: uma peça só, imagem única do Instagram. Os outros formatos entram depois.</Caption>
    </section>

    <section className="hx-block" aria-label="Quem escreve">
      <h2><b>3</b> Quem escreve o texto?</h2>
      <ChoiceRow label="Texto" options={[{ value: 'ia', label: 'Deixar a IA escrever' }, { value: 'manual', label: 'Escrevo eu mesmo' }]}
        value={origem} onChange={setOrigem} />
      {origem === 'ia'
        ? <Callout title="Como funciona" tone="note">A IA escreve o texto da peça. Você aprova o conceito antes de a imagem ser gerada. Cada geração tem teto de gasto por tema e por dia.</Callout>
        : <>
          <label className="hx-area"><span>Chamada (obrigatória)</span>
            <textarea className="file-field" rows={2} value={chamada} onChange={(e) => setChamada(e.target.value)} /></label>
          <label className="hx-area"><span>Legenda (obrigatória)</span>
            <textarea className="file-field" rows={5} value={legenda} onChange={(e) => setLegenda(e.target.value)} /></label>
          <Callout title="Texto manual" tone="note">O texto fica salvo na peça. Você ainda pode aprovar o conceito e gerar a imagem depois.</Callout>
        </>}
    </section>

    <div className="hx-final-bar">
      <FileButton variant="primary" disabled={!temaOk || !textoManualOk || !disponivel || enviando} onClick={criar}>
        {enviando ? 'Criando...' : 'Criar 1 peça deste tema'}
      </FileButton>
      {!temaOk && <Caption>Falta o tema ou a pauta.</Caption>}
      {!textoManualOk && <Caption>Preencha a chamada e a legenda para usar texto manual.</Caption>}
      {temaOk && !disponivel && <Caption>Ligue Instagram, imagem única em Configurações.</Caption>}
      {erro && <p role="alert" className="hx-auth-erro">{erro}</p>}
    </div>
  </div>;
}
