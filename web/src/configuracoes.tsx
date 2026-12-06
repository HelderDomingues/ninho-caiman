import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import type { Conta } from './contas';
import { Caption, FileButton, Group } from './ui';
import { saida } from './saida';
import { formatarReais, paraCentavos } from './dinheiro';
import { LogoCampo } from './logoCampo';
import type { TipoImagemLogo } from './logoValidacao';
import { agendarExclusao, caminhoMarca, contentTypeImagem, remocaoSegura, validarFonte } from './arquivoMarca';
import { carregarFonteArmazenada } from './arte/renderArte';

type Formato = { id: string; canal: string; formato: string; tipo: string; proporcao: string | null; ordem: number };
type Fonte = { id: string; nome: string; url: string | null };
type Persona = { id: string; nome: string; descricao: string; redes: string[] };
type Limites = { max_versoes_por_peca: number; teto_gasto_por_pauta_centavos: number | null; limite_versoes_ativo: boolean };
type Rotina = { frequencia: string; pautas_por_dia: number; hora_local: string; ativa: boolean };
type Identidade = {
  cor_primaria: string; cor_secundaria: string; fonte_titulo: string; fonte_texto: string;
  regras: string; logo_path: string; logo_clara_path: string; imagem_path: string; fonte_arquivo_path: string;
};
type Rede = { perfil: string; ajuste: string };

const REDES = ['Instagram', 'Facebook', 'LinkedIn', 'YouTube', 'Site e blog'];
const rotuloRede = (r: string) => (r === 'Site e blog' ? 'Blog' : r);

const SECOES = [
  { id: 'marca', label: 'Marca' },
  { id: 'identidade', label: 'Identidade visual' },
  { id: 'redes', label: 'Redes' },
  { id: 'personas', label: 'Personas' },
  { id: 'formatos', label: 'Formatos' },
  { id: 'fontes', label: 'Fontes' },
  { id: 'limites', label: 'Limites e rotina' },
];

const ROTINA_PADRAO: Rotina = { frequencia: 'dias_uteis', pautas_por_dia: 3, hora_local: '07:00', ativa: false };
const LIMITES_PADRAO: Limites = { max_versoes_por_peca: 3, teto_gasto_por_pauta_centavos: null, limite_versoes_ativo: false };
const IDENT_VAZIA: Identidade = {
  cor_primaria: '', cor_secundaria: '', fonte_titulo: '', fonte_texto: '',
  regras: '', logo_path: '', logo_clara_path: '', imagem_path: '', fonte_arquivo_path: '',
};
const redesVazias = (): Record<string, Rede> =>
  Object.fromEntries(REDES.map(r => [r, { perfil: '', ajuste: '' }]));

function erroPt(msg: string) {
  if (/limite_versoes_ativo/i.test(msg)) return 'A configuração do limite de versões ainda não existe no banco. A migração 0012 é necessária.';
  if (/row-level security|permission denied|insufficient_privilege/i.test(msg)) {
    return 'Você não tem permissão para alterar esta conta.';
  }
  return msg;
}

function Campo({ label, value, onChange, disabled, type = 'text', min, max }: {
  label: string; value: string; onChange: (v: string) => void; disabled?: boolean; type?: string; min?: number; max?: number;
}) {
  return <label className="hx-field"><span>{label}</span><input className="file-field" type={type} min={min} max={max} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} /></label>;
}

function Area({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return <label className="hx-area"><span>{label}</span><textarea className="file-field" rows={3} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} /></label>;
}

function Arquivo({ label, path, disabled, onPick }: {
  label: string; path: string; disabled?: boolean; onPick: (f: File | undefined) => void;
}) {
  return <label className="hx-field"><span>{label}</span>
    <input className="file-field" type="file" disabled={disabled}
      onChange={(e) => { onPick(e.target.files?.[0]); e.target.value = ''; }} />
    <small className="hx-muted">{path ? `Enviado: ${path.split('/').pop()}` : 'Nenhum arquivo enviado'}</small>
  </label>;
}

export function Configuracoes({ conta, onContaAtualizada }: {
  conta: Conta;
  onContaAtualizada: (patch: Partial<Conta>) => void;
}) {
  const [admin, setAdmin] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [erroCarga, setErroCarga] = useState('');
  const [msgErro, setMsgErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [secao, setSecao] = useState('marca');

  const [marca, setMarca] = useState({ publico: conta.publico_geral, tom: conta.tom_de_voz });
  const [ident, setIdent] = useState<Identidade>(IDENT_VAZIA);
  const [logoRevision, setLogoRevision] = useState(0);
  const [logoResetKey, setLogoResetKey] = useState(0);
  const [logoApagar, setLogoApagar] = useState<string[]>([]);
  const [redes, setRedes] = useState<Record<string, Rede>>(redesVazias);
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [removidas, setRemovidas] = useState<string[]>([]);
  const [formatos, setFormatos] = useState<Formato[]>([]);
  const [itens, setItens] = useState<Record<string, boolean>>({});
  const [fontes, setFontes] = useState<Fonte[]>([]);
  const [limites, setLimites] = useState<Limites>(LIMITES_PADRAO);
  const [rotina, setRotina] = useState<Rotina>(ROTINA_PADRAO);
  const [teto, setTeto] = useState('');
  const [fonteAviso, setFonteAviso] = useState('');
  const [novaFonte, setNovaFonte] = useState({ nome: '', url: '' });
  const [salvando, setSalvando] = useState(false);
  const [snap, setSnap] = useState<Record<string, any>>({});

  const estadoDe = (s: string): any => {
    if (s === 'marca') return { publico: marca.publico, tom: marca.tom };
    if (s === 'identidade') return { ident, logoRevision, logoApagar };
    if (s === 'redes') return redes;
    if (s === 'personas') return { personas, removidas };
    if (s === 'formatos') return itens;
    if (s === 'limites') return { limites, rotina, teto };
    return null;
  };

  const secaoSuja = (s: string) => s !== 'fontes' && !!snap[s] &&
    JSON.stringify(estadoDe(s)) !== JSON.stringify(snap[s]);
  const sujo = secaoSuja(secao);

  const carregar = async () => {
    if (!supabase) {
      setErroCarga('Supabase não configurado.');
      setCarregando(false);
      return;
    }
    setCarregando(true);
    setErroCarga('');
    try {
      const buscarLimites = async () => {
        const atual = await supabase.from('limites')
          .select('max_versoes_por_peca,teto_gasto_por_pauta_centavos,limite_versoes_ativo')
          .eq('account_id', conta.id).maybeSingle();
        if (!atual.error) return atual;
        if (!/limite_versoes_ativo|schema cache|does not exist/i.test(atual.error.message || '')) return atual;
        const antigo = await supabase.from('limites')
          .select('max_versoes_por_peca,teto_gasto_por_pauta_centavos')
          .eq('account_id', conta.id).maybeSingle();
        return { ...antigo, data: antigo.data ? { ...antigo.data, limite_versoes_ativo: false } : null };
      };
      const [adm, fmt, af, fon, per, lim, rot, idv, red] = await Promise.all([
        supabase.rpc('is_account_admin', { acc: conta.id }),
        supabase.from('formatos').select('id,canal,formato,tipo,proporcao,ordem').order('ordem'),
        supabase.from('account_formatos').select('formato_id,ativo').eq('account_id', conta.id),
        supabase.from('fontes').select('id,nome,url').eq('account_id', conta.id).order('criado_em'),
        supabase.from('personas').select('id,nome,descricao,redes').eq('account_id', conta.id).order('criado_em'),
        buscarLimites(),
        supabase.from('rotina_pesquisa').select('frequencia,pautas_por_dia,hora_local,ativa').eq('account_id', conta.id).maybeSingle(),
        supabase.from('identidade_visual').select('*').eq('account_id', conta.id).maybeSingle(),
        supabase.from('account_redes').select('rede,perfil,ajuste').eq('account_id', conta.id),
      ]);
      const falha = [adm, fmt, af, fon, per, lim, rot, idv, red].map(r => r.error).find(Boolean);
      if (falha) throw falha;

      setAdmin(!!adm.data);
      const lista = (fmt.data || []) as Formato[];
      const mapa: Record<string, boolean> = {};
      lista.forEach(f => { mapa[f.id] = true; });
      (af.data || []).forEach((i: any) => { mapa[i.formato_id] = !!i.ativo; });
      setFormatos(lista);
      setItens(mapa);
      setFontes((fon.data || []) as Fonte[]);

      const pessoas = ((per.data || []) as any[]).map(p => ({
        id: p.id, nome: p.nome, descricao: p.descricao,
        redes: Array.isArray(p.redes) && p.redes.length ? p.redes : [...REDES],
      })) as Persona[];
      setPersonas(pessoas);
      setRemovidas([]);

      const lim2 = (lim.data || LIMITES_PADRAO) as Limites;
      setLimites(lim2);
      const r = (rot.data || ROTINA_PADRAO) as Rotina;
      setRotina({ ...r, hora_local: String(r.hora_local || '07:00').slice(0, 5) });
      setTeto(formatarReais(lim2.teto_gasto_por_pauta_centavos));

      const identidade = Object.fromEntries(
        Object.entries(IDENT_VAZIA).map(([k, v]) => [k, (idv.data as any)?.[k] ?? v]),
      ) as Identidade;
      setIdent(identidade);
      setLogoRevision(0);
      setLogoApagar([]);

      const mapaRedes = redesVazias();
      (red.data || []).forEach((r2: any) => {
        if (mapaRedes[r2.rede]) mapaRedes[r2.rede] = { perfil: r2.perfil || '', ajuste: r2.ajuste || '' };
      });
      setRedes(mapaRedes);

      setSnap({
        marca: JSON.parse(JSON.stringify({ publico: conta.publico_geral, tom: conta.tom_de_voz })),
        identidade: JSON.parse(JSON.stringify({ ident: identidade, logoRevision: 0, logoApagar: [] })),
        redes: JSON.parse(JSON.stringify(mapaRedes)),
        personas: JSON.parse(JSON.stringify({ personas: pessoas, removidas: [] })),
        formatos: JSON.parse(JSON.stringify(mapa)),
        limites: JSON.parse(JSON.stringify({
          limites: lim2, rotina: { ...r, hora_local: String(r.hora_local || '07:00').slice(0, 5) }, teto: formatarReais(lim2.teto_gasto_por_pauta_centavos),
        })),
      });
    } catch (e: any) {
      setErroCarga(erroPt(e?.message || 'Não foi possível carregar as configurações.'));
    }
    setCarregando(false);
  };

  useEffect(() => { carregar(); }, [conta.id]);

  useEffect(() => {
    let vivo = true;
    if (!ident.fonte_arquivo_path || !supabase) {
      setFonteAviso('');
      return () => { vivo = false; };
    }
    carregarFonteArmazenada(supabase.storage, ident.fonte_arquivo_path, ident.fonte_titulo || 'sans-serif')
      .then(() => { if (vivo) setFonteAviso('Fonte enviada carregada para a prévia e exportação.'); })
      .catch(() => { if (vivo) setFonteAviso('Não foi possível carregar a fonte enviada. Verifique o arquivo antes de exportar.'); });
    return () => { vivo = false; };
  }, [ident.fonte_arquivo_path, ident.fonte_titulo]);

  // Avisa reload, fechamento de aba e cliques no menu lateral.
  useEffect(() => {
    saida.ativo = admin && sujo;
    return () => { saida.ativo = false; };
  }, [admin, sujo]);

  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (admin && sujo) { e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [admin, sujo]);

  const descartar = (s = secao) => {
    const v = snap[s];
    if (!v) return;
    const c = (o: any) => JSON.parse(JSON.stringify(o));
    if (s === 'marca') setMarca(c(v));
    else if (s === 'identidade') {
      setIdent(c(v.ident));
      setLogoRevision(v.logoRevision);
      setLogoApagar(c(v.logoApagar));
      setLogoResetKey(k => k + 1);
    }
    else if (s === 'redes') setRedes(c(v));
    else if (s === 'personas') { setPersonas(c(v.personas)); setRemovidas([]); }
    else if (s === 'formatos') setItens(c(v));
    else if (s === 'limites') { setLimites(c(v.limites)); setRotina(c(v.rotina)); setTeto(v.teto); }
    setMsgErro('');
  };

  const trocarSecao = (s: string) => {
    if (s === secao) return;
    if (sujo && !window.confirm('Há alterações não salvas. Sair assim mesmo?')) return;
    if (sujo) descartar();
    setAviso('');
    setMsgErro('');
    setSecao(s);
  };

  const enviarImagem = async (
    campo: 'logo_path' | 'logo_clara_path' | 'imagem_path',
    file: File,
    tipo: TipoImagemLogo,
    extensao: TipoImagemLogo,
  ): Promise<string | null> => {
    if (!supabase || !admin) return 'Não foi possível enviar. Tente de novo.';
    const path = caminhoMarca(conta.id, campo, extensao);
    const contentType = contentTypeImagem(tipo);
    try {
      const { error } = await supabase.storage.from('marca')
        .upload(path, file, { upsert: true, contentType });
      if (error) {
        const mensagem = erroPt(error.message);
        return mensagem !== error.message ? mensagem : 'Não foi possível enviar. Tente de novo.';
      }
      setLogoApagar(paths => agendarExclusao(paths, ident[campo], path));
      setIdent(i => ({ ...i, [campo]: path }));
      setLogoRevision(revision => revision + 1);
      setAviso('Arquivo enviado. Salve a seção para guardar.');
      setMsgErro('');
      return null;
    } catch (e: any) {
      const original = e?.message || '';
      const mensagem = erroPt(original);
      return mensagem && mensagem !== original ? mensagem : 'Não foi possível enviar. Tente de novo.';
    }
  };

  const enviarFonte = async (file: File | undefined) => {
    if (!supabase || !admin || !file) return;
    setMsgErro('');
    setAviso('');
    const validacao = validarFonte({ nome: file.name, tamanho: file.size });
    if (validacao.ok === false) {
      setMsgErro(validacao.erro);
      return;
    }
    const path = caminhoMarca(conta.id, 'fonte_arquivo_path', validacao.extensao);
    const { error } = await supabase.storage.from('marca').upload(path, file, {
      upsert: true, contentType: validacao.contentType,
    });
    if (error) setMsgErro(erroPt(error.message));
    else {
      setIdent(i => ({ ...i, fonte_arquivo_path: path }));
      setLogoRevision(revision => revision + 1);
      setAviso('Arquivo enviado. Salve a seção para guardar.');
    }
  };

  const mudarPersona = (i: number, patch: Partial<Persona>) => {
    setPersonas(ps => ps.map((p, k) => (k === i ? { ...p, ...patch } : p)));
  };

  const adicionarPersona = () => {
    setPersonas(ps => [...ps, {
      id: `nova-${Date.now()}-${ps.length}`, nome: '', descricao: '', redes: [...REDES],
    }]);
  };

  const removerPersona = (i: number) => {
    const p = personas[i];
    if (!p.id.startsWith('nova-')) setRemovidas(r => [...r, p.id]);
    setPersonas(ps => ps.filter((_, k) => k !== i));
  };

  const salvar = async () => {
    if (!supabase || !admin) return;
    setSalvando(true);
    setMsgErro('');
    setAviso('');
    try {
      if (secao === 'marca') {
        const { data, error } = await supabase.from('accounts')
          .update({ publico_geral: marca.publico, tom_de_voz: marca.tom }).eq('id', conta.id).select('id').maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('Nenhuma alteração foi salva. Verifique sua permissão nesta conta.');
        onContaAtualizada({ publico_geral: marca.publico, tom_de_voz: marca.tom });
      } else if (secao === 'identidade') {
        const { data, error } = await supabase.from('identidade_visual').upsert({
          account_id: conta.id, ...ident, atualizado_em: new Date().toISOString(),
        }, { onConflict: 'account_id' }).select('account_id').maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('Nenhuma alteração foi salva. Verifique sua permissão nesta conta.');
        const paths = remocaoSegura(logoApagar, ident);
        if (paths.length) {
          const { error: erroRemocao } = await supabase.storage.from('marca').remove(paths);
          if (erroRemocao) {
            throw new Error('Configurações salvas, mas não foi possível apagar os arquivos antigos. Salve de novo para tentar.');
          }
        }
        setLogoApagar([]);
        setSnap(s => ({
          ...s,
          identidade: JSON.parse(JSON.stringify({ ident, logoRevision, logoApagar: [] })),
        }));
      } else if (secao === 'redes') {
        const linhas = REDES.map(r => ({
          account_id: conta.id, rede: r,
          perfil: (redes[r]?.perfil || '').trim(),
          ajuste: (redes[r]?.ajuste || '').trim(),
        }));
        const com = linhas.filter(l => l.perfil || l.ajuste);
        const sem = linhas.filter(l => !l.perfil && !l.ajuste).map(l => l.rede);
        if (com.length) {
          const { data, error } = await supabase.from('account_redes').upsert(com, { onConflict: 'account_id,rede' }).select('rede');
          if (error) throw error;
          if (!data || data.length !== com.length) throw new Error('Nem todas as redes foram salvas. Verifique sua permissão nesta conta.');
        }
        if (sem.length) {
          const { data, error } = await supabase.from('account_redes').delete()
            .eq('account_id', conta.id).in('rede', sem).select('rede');
          if (error) throw error;
          void data;
        }
      } else if (secao === 'personas') {
        const semNome = personas.find(p => !p.nome.trim());
        if (semNome) { setMsgErro('Toda persona precisa de nome.'); setSalvando(false); return; }
        const semRede = personas.find(p => !p.redes.length);
        if (semRede) { setMsgErro(`A persona "${semRede.nome.trim()}" precisa de pelo menos uma rede.`); setSalvando(false); return; }
        if (removidas.length) {
          const { error } = await supabase.from('personas').delete()
            .eq('account_id', conta.id).in('id', removidas);
          if (error) throw error;
        }
        for (const p of personas) {
          const base = { nome: p.nome.trim(), descricao: p.descricao.trim(), redes: p.redes };
          const { data, error } = p.id.startsWith('nova-')
            ? await supabase.from('personas').insert({ account_id: conta.id, ...base }).select('id').single()
            : await supabase.from('personas').update(base).eq('id', p.id).eq('account_id', conta.id).select('id').maybeSingle();
          if (error) throw error;
          if (!data) throw new Error('Uma persona não foi salva. Verifique sua permissão nesta conta.');
        }
        await carregar();
      } else if (secao === 'formatos') {
        const { data, error } = await supabase.from('account_formatos').upsert(formatos.map(f => ({
          account_id: conta.id, formato_id: f.id, ativo: itens[f.id] ?? true,
        })), { onConflict: 'account_id,formato_id' }).select('formato_id');
        if (error) throw error;
        if (!data || data.length !== formatos.length) throw new Error('Nem todos os formatos foram salvos. Verifique sua permissão nesta conta.');
      } else if (secao === 'limites') {
        const max = Math.min(20, Math.max(1, Number(limites.max_versoes_por_peca) || 3));
        const centavos = paraCentavos(teto);
        if (teto.trim() && centavos === null) {
          throw new Error('Use vírgula para centavos, ex. 1.250,00');
        }
        const r1 = await supabase.from('limites').upsert({
          account_id: conta.id, max_versoes_por_peca: max,
          teto_gasto_por_pauta_centavos: centavos,
          limite_versoes_ativo: limites.limite_versoes_ativo,
        }, { onConflict: 'account_id' }).select('account_id').maybeSingle();
        if (r1.error) throw r1.error;
        if (!r1.data) throw new Error('Os limites não foram salvos. Verifique sua permissão nesta conta.');
        const r2 = await supabase.from('rotina_pesquisa').upsert({
          account_id: conta.id, frequencia: rotina.frequencia,
          pautas_por_dia: Math.min(20, Math.max(1, Number(rotina.pautas_por_dia) || 1)),
          hora_local: rotina.hora_local || '07:00', ativa: rotina.ativa,
        }, { onConflict: 'account_id' }).select('account_id').maybeSingle();
        if (r2.error) throw r2.error;
        if (!r2.data) throw new Error('A rotina não foi salva. Verifique sua permissão nesta conta.');
        // Mostra de volta formatado e deixa o snapshot igual ao que ficou salvo.
        const tetoTexto = formatarReais(centavos);
        setTeto(tetoTexto);
        setSnap(s => ({ ...s, limites: { limites, rotina, teto: tetoTexto } }));
      }
      if (secao !== 'personas' && secao !== 'limites' && secao !== 'identidade') {
        setSnap(s => ({ ...s, [secao]: JSON.parse(JSON.stringify(estadoDe(secao))) }));
      }
      setAviso('Salvo.');
      saida.ativo = false;
    } catch (e: any) {
      setMsgErro(erroPt(e?.message || 'Não foi possível salvar.'));
    }
    setSalvando(false);
  };

  const adicionarFonte = async () => {
    if (!supabase || !admin || !novaFonte.nome.trim()) return;
    setMsgErro('');
    setAviso('');
    const { data, error } = await supabase.from('fontes')
      .insert({ account_id: conta.id, nome: novaFonte.nome.trim(), url: novaFonte.url.trim() || null })
      .select('id,nome,url').single();
    if (error) setMsgErro(erroPt(error.message));
    else {
      setFontes([...fontes, data as Fonte]);
      setNovaFonte({ nome: '', url: '' });
      setAviso('Fonte adicionada.');
    }
  };

  const removerFonte = async (id: string) => {
    if (!supabase || !admin) return;
    setMsgErro('');
    setAviso('');
    const { data, error } = await supabase.from('fontes').delete().eq('id', id).eq('account_id', conta.id).select('id').maybeSingle();
    if (error) setMsgErro(erroPt(error.message));
    else if (!data) setMsgErro('A fonte não foi removida. Verifique sua permissão nesta conta.');
    else {
      setFontes(fontes.filter(f => f.id !== id));
      setAviso('Fonte removida.');
    }
  };

  if (carregando) return <div className="hx-page"><p className="hx-muted">Carregando configurações...</p></div>;

  if (erroCarga) return <div className="hx-page"><div className="hx-card">
    <p role="alert">{erroCarga}</p>
    <FileButton variant="secondary" compact onClick={carregar}>Tentar de novo</FileButton>
  </div></div>;

  return <div className="hx-page hx-wide">
    {!admin && <Caption>Você pode ver as configurações desta conta. Só o admin edita.</Caption>}

    <div className="hx-cfg-lay">
      <nav className="hx-cfg-nav" aria-label="Seções das configurações">
        {SECOES.map(s => <button key={s.id} type="button"
          className={secao === s.id ? 'is-on' : ''} aria-current={secao === s.id ? 'page' : undefined}
          onClick={() => trocarSecao(s.id)}>{s.label}</button>)}
      </nav>

      <div className="hx-cfg-body">
        {secao === 'marca' && <Group heading="Marca">
          <Caption>Quem acessa a conta lê. Só o admin edita.</Caption>
          <Campo label="Nome da conta" value={conta.nome} onChange={() => {}} disabled />
          <Area label="Quem é o público" value={marca.publico} onChange={(v) => setMarca({ ...marca, publico: v })} disabled={!admin} />
          <Area label="Tom de voz" value={marca.tom} onChange={(v) => setMarca({ ...marca, tom: v })} disabled={!admin} />
        </Group>}

        {secao === 'identidade' && <Group heading="Identidade visual">
          <Caption>Cores, fontes e arquivos da marca. Operador só lê.</Caption>
          <label className="hx-field"><span>Cor primária</span>
            <span className="hx-cor">
              <input type="color" value={ident.cor_primaria || '#ffffff'} disabled={!admin}
                onChange={(e) => setIdent({ ...ident, cor_primaria: e.target.value })} />
              <input className="file-field" type="text" placeholder="#RRGGBB" value={ident.cor_primaria} disabled={!admin}
                onChange={(e) => setIdent({ ...ident, cor_primaria: e.target.value })} />
            </span>
          </label>
          <label className="hx-field"><span>Cor secundária</span>
            <span className="hx-cor">
              <input type="color" value={ident.cor_secundaria || '#ffffff'} disabled={!admin}
                onChange={(e) => setIdent({ ...ident, cor_secundaria: e.target.value })} />
              <input className="file-field" type="text" placeholder="#RRGGBB" value={ident.cor_secundaria} disabled={!admin}
                onChange={(e) => setIdent({ ...ident, cor_secundaria: e.target.value })} />
            </span>
          </label>
          <Campo label="Fonte do título" value={ident.fonte_titulo} onChange={(v) => setIdent({ ...ident, fonte_titulo: v })} disabled={!admin} />
          <Campo label="Fonte do texto" value={ident.fonte_texto} onChange={(v) => setIdent({ ...ident, fonte_texto: v })} disabled={!admin} />
          <Area label="Regras de uso da marca" value={ident.regras} onChange={(v) => setIdent({ ...ident, regras: v })} disabled={!admin} />
          <LogoCampo label="Logo" path={ident.logo_path} accountId={conta.id} disabled={!admin}
            resetKey={logoResetKey}
            onUpload={(file, tipo, extensao) => enviarImagem('logo_path', file, tipo, extensao)}
            onPathChange={(path) => setIdent(i => ({ ...i, logo_path: path }))}
            onScheduleDelete={(path) => setLogoApagar(paths => [...new Set([...paths, path])])} />
          <LogoCampo label="Logo clara" path={ident.logo_clara_path} accountId={conta.id} logoClara disabled={!admin}
            resetKey={logoResetKey}
            onUpload={(file, tipo, extensao) => enviarImagem('logo_clara_path', file, tipo, extensao)}
            onPathChange={(path) => setIdent(i => ({ ...i, logo_clara_path: path }))}
            onScheduleDelete={(path) => setLogoApagar(paths => [...new Set([...paths, path])])} />
          <LogoCampo label="Imagem de apoio" path={ident.imagem_path} accountId={conta.id} disabled={!admin}
            descricao="PNG, WebP ou JPG, até 2 MB. Serve de referência de estilo para as imagens geradas."
            resetKey={logoResetKey}
            onUpload={(file, tipo, extensao) => enviarImagem('imagem_path', file, tipo, extensao)}
            onPathChange={(path) => setIdent(i => ({ ...i, imagem_path: path }))}
            onScheduleDelete={(path) => setLogoApagar(paths => [...new Set([...paths, path])])} />
          <Arquivo label="Arquivo da fonte" path={ident.fonte_arquivo_path} disabled={!admin} onPick={enviarFonte} />
          {fonteAviso && <p role={fonteAviso.startsWith('Não') ? 'alert' : 'status'} className={fonteAviso.startsWith('Não') ? 'hx-auth-erro' : 'hx-status'}>{fonteAviso}</p>}
        </Group>}

        {secao === 'redes' && <Group heading="Redes">
          <Caption>O tom de voz geral é o da seção Marca. Aqui entra só o que muda nesta rede.</Caption>
          {REDES.map(r => <div key={r} className="hx-card">
            <strong>{rotuloRede(r)}</strong>
            <Campo label="Perfil (link ou @)" value={redes[r]?.perfil || ''} disabled={!admin}
              onChange={(v) => setRedes({ ...redes, [r]: { ...(redes[r] || { ajuste: '' }), perfil: v } })} />
            <Area label="Ajuste de tom e público nesta rede" value={redes[r]?.ajuste || ''} disabled={!admin}
              onChange={(v) => setRedes({ ...redes, [r]: { ...(redes[r] || { perfil: '' }), ajuste: v } })} />
          </div>)}
        </Group>}

        {secao === 'personas' && <Group heading="Personas da conta">
          <Caption>Quem a conta quer alcançar e em quais redes cada persona vale. Pelo menos uma rede por persona.</Caption>
          {personas.length === 0 && <p className="hx-muted">Nenhuma persona cadastrada.</p>}
          {personas.map((p, i) => <div key={p.id} className="hx-card">
            <Campo label="Nome" value={p.nome} onChange={(v) => mudarPersona(i, { nome: v })} disabled={!admin} />
            <Area label="Dores e linguagem" value={p.descricao} onChange={(v) => mudarPersona(i, { descricao: v })} disabled={!admin} />
            <div className="hx-field"><span>Redes onde ela vale</span>
              <div className="hx-persona-redes">
                {REDES.map(r => <label key={r} className="hx-check">
                  <input type="checkbox" checked={p.redes.includes(r)} disabled={!admin}
                    onChange={(e) => mudarPersona(i, {
                      redes: e.target.checked ? [...new Set([...p.redes, r])] : p.redes.filter(x => x !== r),
                    })} />
                  {rotuloRede(r)}
                </label>)}
              </div>
              {!p.redes.length && <small className="hx-auth-erro">Marque pelo menos uma rede.</small>}
            </div>
            {admin && <FileButton variant="ghost" compact onClick={() => removerPersona(i)}>Remover</FileButton>}
          </div>)}
          {admin && <FileButton variant="secondary" compact onClick={adicionarPersona}>Adicionar persona</FileButton>}
        </Group>}

        {secao === 'formatos' && <Group heading="Formatos da conta">
          <Caption>Ligue e desligue os formatos desta conta. O ajuste de tom e público agora fica na seção Redes.</Caption>
          {formatos.map(f => {
            const ativo = itens[f.id] ?? true;
            return <div key={f.id} className="hx-card">
              <div className="hx-rowtop">
                <strong>{f.canal}, {f.formato}</strong>
                <FileButton variant="secondary" compact selected={ativo} disabled={!admin}
                  onClick={() => setItens({ ...itens, [f.id]: !ativo })}>
                  {ativo ? 'Ativo' : 'Inativo'}
                </FileButton>
              </div>
            </div>;
          })}
        </Group>}

        {secao === 'fontes' && <Group heading="Fontes da pesquisa">
          <Caption>Links que a pesquisa pode usar. Só o admin adiciona e remove.</Caption>
          {fontes.length === 0 && <p className="hx-muted">Nenhuma fonte cadastrada.</p>}
          {fontes.map(f => <div key={f.id} className="hx-card hx-user">
            <div><strong>{f.nome}</strong><br /><small className="hx-muted">{f.url || 'Sem link'}</small></div>
            {admin && <FileButton variant="ghost" compact onClick={() => removerFonte(f.id)}>Remover</FileButton>}
          </div>)}
          {admin && <div className="hx-card">
            <strong>Adicionar fonte</strong>
            <Campo label="Nome" value={novaFonte.nome} onChange={(v) => setNovaFonte({ ...novaFonte, nome: v })} />
            <Campo label="Link" value={novaFonte.url} onChange={(v) => setNovaFonte({ ...novaFonte, url: v })} />
            <FileButton variant="secondary" compact disabled={!novaFonte.nome.trim()} onClick={adicionarFonte}>Adicionar fonte</FileButton>
          </div>}
        </Group>}

        {secao === 'limites' && <>
          <Group heading="Versões e gasto">
            <Caption>Teto de gasto vazio bloqueia geração paga.</Caption>
            <label className="hx-check">
              <input type="checkbox" checked={limites.limite_versoes_ativo} disabled={!admin}
                onChange={(e) => setLimites({ ...limites, limite_versoes_ativo: e.target.checked })} />
              Ativar limite de versões por peça
            </label>
            <Campo type="number" min={1} max={20} label="Máximo de versões por peça" value={String(limites.max_versoes_por_peca)}
              onChange={(v) => setLimites({ ...limites, max_versoes_por_peca: Number(v) || 1 })} disabled={!admin} />
            <Campo label="Teto de gasto por pauta, em R$" value={teto} onChange={setTeto} disabled={!admin} />
          </Group>
          <Group heading="Rotina de pesquisa">
            <Caption>Como a pesquisa de pautas roda para esta conta.</Caption>
            <label className="hx-field"><span>Frequência</span>
              <select className="file-field" value={rotina.frequencia} disabled={!admin} onChange={(e) => setRotina({ ...rotina, frequencia: e.target.value })}>
                <option value="todo_dia">Todo dia</option>
                <option value="dias_uteis">Dias úteis</option>
                <option value="semanal">Semanal</option>
              </select>
            </label>
            <Campo type="number" min={1} max={20} label="Pautas por dia" value={String(rotina.pautas_por_dia)}
              onChange={(v) => setRotina({ ...rotina, pautas_por_dia: Number(v) || 1 })} disabled={!admin} />
            <Campo type="time" label="Horário" value={rotina.hora_local} onChange={(v) => setRotina({ ...rotina, hora_local: v })} disabled={!admin} />
            <FileButton variant="secondary" compact selected={rotina.ativa} disabled={!admin} onClick={() => setRotina({ ...rotina, ativa: !rotina.ativa })}>
              {rotina.ativa ? 'Rotina ativa' : 'Rotina inativa'}
            </FileButton>
          </Group>
        </>}

        {admin && sujo && <div className="hx-save-bar" role="region" aria-label="Alterações não salvas">
          <p>Você tem alterações não salvas</p>
          <FileButton variant="primary" disabled={salvando} onClick={salvar}>{salvando ? 'Salvando...' : 'Salvar'}</FileButton>
          <FileButton variant="secondary" disabled={salvando} onClick={() => descartar()}>Descartar</FileButton>
        </div>}
        {aviso && <p role="status" className="hx-status">{aviso}</p>}
        {msgErro && <p role="alert" className="hx-auth-erro">{msgErro}</p>}
      </div>
    </div>
  </div>;
}
