import React, { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { supabase } from './supabase';
import { carregarContas } from './contas';
import { carregarPecas } from './dados';
import type { Conta } from './contas';
import { Configuracoes } from './configuracoes';
import { NovoTema } from './novotema';
import { PecasBanco } from './pecasBanco';
import { HojeBanco } from './hojeBanco';
import { PautasBanco } from './pautasBanco';
import { CalendarioBanco } from './calendarioBanco';
import { confirmarSaida } from './saida';
import { CopyButton } from './ui';
import { Callout, Caption, ChoiceRow, Facts, FileButton, Group, TextField } from './ui';
import logoBranco from './img/logo-branco.png';
import simbolo from './img/simbolo.png';
import { CATALOGO0, ENTREGAS0, PAUTAS0, PUBLICO0, SLIDES8 } from './data';

type Any = any;
const STATUS: Record<string, string> = { aguardando: 'Em revisão', recusada: 'Recusada', aprovada: 'Aprovada', substituida: 'Substituída', rascunho: 'Rascunho' };
const FIXED: Record<string, string> = {
    chamada: 'Aprove antes de gastar',
    legenda: 'Aprove antes. Produza depois. Qual etapa pesa mais para você?',
    alt: 'Arte em cinza com frase de destaque em branco e detalhe verde-limão.',
    arte: 'Texto mais curto: ajuste vira versão. Nada sai sem aprovação.',
    visual: 'Mesmo layout, mais espaço em volta do texto e destaque verde-limão menor.',
};
const ALVOS = [
    { value: 'chamada', label: 'Chamada' }, { value: 'legenda', label: 'Legenda' }, { value: 'alt', label: 'Texto alternativo' },
    { value: 'arte', label: 'Texto da arte' }, { value: 'visual', label: 'Visual' },
];
const NOME: Record<string, string> = { chamada: 'chamada', legenda: 'legenda', alt: 'texto alternativo', arte: 'texto da arte', visual: 'visual' };

const ratioCss = (e: Any) => e.kind === 'video' ? '9 / 16' : e.kind === 'capa' ? '1.91 / 1' : e.canal === 'YouTube' ? '1 / 1' : '3 / 4';
const unidade = (e: Any) => e.kind === 'video' ? 'cena' : 'slide';
const slideText = (e: Any, v: Any, i: number) => (i === 0 && e.s1) ? v.chamada : v.slides[i].texto;
const agora = () => new Date().toLocaleString('pt-BR', { timeZone: 'America/Campo_Grande', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '');
const ultima = (e: Any) => e.versoes[e.versoes.length - 1];
const estado = (e: Any) => e.entregue ? 'Publicada' : ultima(e).status === 'aguardando' ? 'Em revisão' : ultima(e).status === 'recusada' ? 'Recusada' : 'Aprovada';
const catFor = (cat: Any[], e: Any) => cat.find(c => c.canal === e.canal && c.formato === e.formato) || {};
const nf = (n: number) => n.toLocaleString('pt-BR');
const ORIG = [{ value: 'propria', label: 'Ideia minha' }, { value: 'externa', label: 'Baseada em fonte ou dado externo' }];
const SEM_FONTE = 'Ideia própria, sem fonte externa';
function parecer(e: Any, v: Any, c: Any) {
    const it: { ok: boolean; txt: string; falha: string }[] = [];
    it.push({ ok: v.chamada.trim() !== '', txt: 'Chamada preenchida', falha: 'falta a chamada' });
    if (c.limCham) it.push({ ok: v.chamada.length <= c.limCham, txt: `Chamada dentro de ${nf(c.limCham)} caracteres (${nf(v.chamada.length)})`, falha: `chamada acima de ${nf(c.limCham)} caracteres` });
    it.push({ ok: v.legenda.trim() !== '', txt: 'Legenda preenchida', falha: 'falta a legenda' });
    if (c.limLeg) it.push({ ok: v.legenda.length <= c.limLeg, txt: `Legenda dentro de ${nf(c.limLeg)} caracteres (${nf(v.legenda.length)})`, falha: `legenda acima de ${nf(c.limLeg)} caracteres` });
    it.push({ ok: v.alt.trim() !== '' && !/a preencher/i.test(v.alt), txt: 'Texto alternativo preenchido', falha: 'falta o texto alternativo' });
    if (v.slides.length > 1) it.push({ ok: (v.slides[v.slides.length - 1].texto || '').trim() !== '', txt: `Último ${unidade(e)} com chamada para ação`, falha: `falta texto de chamada para ação no último ${unidade(e)}` });
    const ajustar = it.filter(x => !x.ok).map(x => x.falha);
    return { it, ajustar };
}
const titulo = (e: Any) => `${e.canal}, ${e.formato}`;

function diff(e: Any, v: Any, p: Any) {
    const out: { campo: string; antes: string; depois: string }[] = [];
    if (v.chamada !== p.chamada) out.push({ campo: 'Chamada', antes: p.chamada, depois: v.chamada });
    if (v.legenda !== p.legenda) out.push({ campo: 'Legenda', antes: p.legenda, depois: v.legenda });
    if (v.alt !== p.alt) out.push({ campo: 'Texto alternativo', antes: p.alt, depois: v.alt });
    v.slides.forEach((s: Any, i: number) => {
        const q = p.slides[i]; if (!q) return;
        if (!(i === 0 && e.s1) && s.texto !== q.texto) out.push({ campo: `Texto da arte, ${unidade(e)} ${i + 1}`, antes: q.texto, depois: s.texto });
        if (s.visual !== q.visual) out.push({ campo: `Visual, ${unidade(e)} ${i + 1}`, antes: q.visual, depois: s.visual });
    });
    return out;
}

function Art({ e, v, i }: { e: Any; v: Any; i: number }) {
    const n = v.slides.length;
    const cta = n > 1 && i === n - 1 && e.kind !== 'capa';
    const texto = slideText(e, v, i);
    return <div className={'hx-art' + (cta ? ' is-cta' : '')} style={{ aspectRatio: ratioCss(e) }} role="img" aria-label={`${unidade(e)} ${i + 1}: ${texto}`}>
        {(!e.conta || e.conta === 'Caiman Tech') ? <img className="hx-art-logo" src={logoBranco} alt="Caiman Tech" /> : <span className="hx-art-logo hx-art-name">{e.conta}</span>}
        <span className="hx-art-text">{e.kind === 'capa' ? v.chamada : texto}</span>
        {e.kind === 'capa' && <span className="hx-art-sub">{v.slides[0].texto}</span>}
        <span className="hx-art-bar" />
    </div>;
}

function Preview({ e, v, publico }: { e: Any; v: Any; publico: Any }) {
    const [i, setI] = useState(0);
    const idx = Math.min(i, v.slides.length - 1);
    const n = v.slides.length;
    const art = <div className={'hx-artwrap hx-k-' + e.kind}><Art e={e} v={v} i={idx} /></div>;
    const legenda = <div className="hx-caption">{v.legenda.split('\n').map((l: string, k: number) => l ? <p key={k}>{l}</p> : null)}</div>;
    const ref = publico.canais[e.canal] || publico.geral;
    return <div className="hx-preview">
        <div className="hx-frame">
            <div className="hx-frame-head"><span className="hx-avatar">{(!e.conta || e.conta === 'Caiman Tech') ? <img src={simbolo} alt="" /> : <b>{e.conta.slice(0, 1)}</b>}</span><span><strong>{e.conta || 'Caiman Tech'}</strong><br /><small>{e.canal}, {e.formato}, {e.ratio}</small></span></div>
            {e.canal === 'YouTube' && e.kind === 'imagem' ? <>{legenda}{art}</> : <>{art}{legenda}</>}
        </div>
        {n > 1 && <ChoiceRow label={`${unidade(e) === 'cena' ? 'Cena' : 'Slide'} ${idx + 1} de ${n}`} options={v.slides.map((_: Any, k: number) => ({ value: String(k), label: String(k + 1) }))} value={String(idx)} onChange={(x: string) => setI(Number(x))} />}
        <Caption>Texto alternativo: {v.alt}</Caption>
        {n > 1 && <Caption>Direção visual, {unidade(e)} {idx + 1}: {v.slides[idx].visual}</Caption>}
        <div className="hx-why"><strong>Por que serve a este canal.</strong> {e.porque} <span className="hx-muted">Público de referência: {ref}</span></div>
    </div>;
}

function Review({ e, v, limite, cat, onNew }: { e: Any; v: Any; limite: number; cat: Any; onNew: (patch: Any, label: string, quem: string) => void }) {
    const [alvo, setAlvo] = useState('chamada');
    const [sl, setSl] = useState(0);
    const [modo, setModo] = useState('direto');
    const [edit, setEdit] = useState<string | null>(null);
    const [pedido, setPedido] = useState('');
    const [exemplo, setExemplo] = useState('');
    const [msg, setMsg] = useState('');
    const multi = v.slides.length > 1 && (alvo === 'arte' || alvo === 'visual');
    const idx = multi ? sl : 0;
    const usaChamada = alvo === 'arte' && idx === 0 && e.s1;
    const atual = alvo === 'chamada' ? v.chamada : alvo === 'legenda' ? v.legenda : alvo === 'alt' ? v.alt : alvo === 'arte' ? slideText(e, v, idx) : v.slides[idx].visual;
    const modoEf = alvo === 'visual' ? 'ia' : modo;
    const novo = modoEf === 'direto' ? (edit ?? atual) : exemplo;
    const rotulo = alvo === 'arte' || alvo === 'visual' ? `${NOME[alvo]}, ${unidade(e)} ${idx + 1}` : NOME[alvo];
    const lim: number | null = alvo === 'legenda' ? cat.limLeg || null : alvo === 'chamada' ? cat.limCham || null : null;
    const exced = !!lim && novo.length > lim;
    const pronto = !usaChamada && novo.trim() !== '' && novo !== atual && !exced;
    const resto = ['chamada', 'legenda', 'texto alternativo', 'textos da arte', 'visuais'].filter(x => !(alvo === 'chamada' && x === 'chamada') && !(alvo === 'legenda' && x === 'legenda') && !(alvo === 'alt' && x === 'texto alternativo') && !(alvo === 'arte' && x === 'textos da arte') && !(alvo === 'visual' && x === 'visuais'));
    const reset = () => { setEdit(null); setExemplo(''); setMsg(''); };
    const aplicar = () => {
        if (e.versoes.length >= limite) { setMsg(`Limite de versões desta peça atingido (${limite}). Aprove uma versão existente ou mude o limite em Configurações. Nada foi criado.`); return; }
        const patch: Any = { slides: v.slides.map((s: Any) => ({ ...s })) };
        if (alvo === 'chamada') patch.chamada = novo; else if (alvo === 'legenda') patch.legenda = novo; else if (alvo === 'alt') patch.alt = novo;
        else if (alvo === 'arte') patch.slides[idx].texto = novo; else patch.slides[idx].visual = novo;
        onNew(patch, rotulo, modoEf === 'direto' ? 'Você' : 'IA (exemplo)');
        reset();
        setMsg('Nova versão criada e enviada para revisão. A anterior foi preservada.');
    };
    return <div className="hx-review">
        <ChoiceRow label="O que você quer mudar" options={ALVOS} value={alvo} onChange={(x: string) => { setAlvo(x); reset(); }} />
        {multi && <ChoiceRow label={unidade(e) === 'cena' ? 'Cena' : 'Slide'} options={v.slides.map((_: Any, k: number) => ({ value: String(k), label: String(k + 1) }))} value={String(sl)} onChange={(x: string) => { setSl(Number(x)); reset(); }} />}
        {alvo !== 'visual' && <ChoiceRow label="Como" options={[{ value: 'direto', label: 'Editar direto' }, { value: 'ia', label: 'Pedir à IA' }]} value={modo} onChange={(x: string) => { setModo(x); reset(); }} />}
        {alvo === 'visual' && <Caption>O visual muda só pelo pedido à IA. A edição direta não vale para os pixels da arte.</Caption>}
        {usaChamada ? <Callout title="Este texto é a chamada" tone="note">No {unidade(e)} 1 o texto da arte é a chamada. Edite a chamada para mudar aqui.</Callout> : modoEf === 'direto'
            ? <Area label={`Novo texto: ${rotulo}`} value={novo} onChange={(x: string) => setEdit(x)} />
            : <div className="hx-ia">
                <Area label="Seu pedido à IA, só para este alvo" value={pedido} onChange={(x: string) => setPedido(x)} />
                <FileButton variant="secondary" compact onClick={() => { setExemplo(FIXED[alvo]); setMsg(''); }}>Ver resposta de exemplo</FileButton>
                {exemplo && <Callout title="Resposta de exemplo fixa" tone="note">{exemplo} A IA real não foi chamada neste protótipo.</Callout>}
            </div>}
        {lim && modoEf === 'direto' && <Caption>{nf(novo.length)} de {nf(lim)} caracteres{exced ? '. Passou do limite do canal, encurte para criar a versão.' : '.'}</Caption>}
        {pronto && <div className="hx-diff2"><div><strong>Vai mudar</strong><p>{rotulo}</p></div><div><strong>Vai ficar igual</strong><p>{resto.join(', ')}{multi ? `, e os outros ${unidade(e)}s` : ''}</p></div></div>}
        <FileButton variant="primary" disabled={!pronto} onClick={aplicar}>Criar nova versão com esta mudança</FileButton>
        {msg && <p role="status" className="hx-status">{msg}</p>}
    </div>;
}

function Kpi({ rotulo, valor, nota, to }: { rotulo: string; valor: string; nota: string; to?: string }) {
    const inner = <><span className="hx-kpi-l">{rotulo}</span><strong className="hx-kpi-v">{valor}</strong><span className="hx-kpi-n">{nota}</span></>;
    return to ? <Link to={to} className="hx-kpi">{inner}</Link> : <div className="hx-kpi">{inner}</div>;
}

function Painel({ titulo, nota, children, cls }: { titulo: string; nota?: string; children: React.ReactNode; cls?: string }) {
    return <section className={'hx-panel' + (cls ? ' ' + cls : '')}><h3 className="hx-panel-t">{titulo}</h3>{nota && <p className="hx-panel-n">{nota}</p>}{children}</section>;
}



const PST: Record<string, string> = { sugerida: 'Sugerida', aceita: 'Aceita', descartada: 'Descartada' };
const pautaSt = (p: Any, E: Any[]) => p.status || (E.some(e => e.pauta === p.id) ? 'aceita' : 'sugerida');

function Pautas({ st }: { st: Any }) {
    const E: Any[] = st.entregas;
    const [filtro, setFiltro] = useState('Sugerida');
    const [tema, setTema] = useState('');
    const [fonte, setFonte] = useState('');
    const [orig, setOrig] = useState('propria');
    const cont = (s: string) => st.pautas.filter((p: Any) => pautaSt(p, E) === s).length;
    const lista = st.pautas.filter((p: Any) => filtro === 'Todas' || PST[pautaSt(p, E)] === filtro);
    const naMatriz = (p: Any) => st.matriz.some((r: Any) => r.tema === p.titulo && r.mes === st.mesRef);
    return <div className="hx-page">
        <Group label="Pautas" heading="Ideias de pauta">
            <Caption>Uma pauta é o assunto, com fonte. Dela saem peças por canal e formato. Aqui você decide o que entra, o que fica de fora e acompanha o que já virou entrega.</Caption>
            <div className="hx-kpis hx-kpis-s">
                <Kpi rotulo="Sugeridas" valor={String(cont('sugerida'))} nota="esperando sua decisão" />
                <Kpi rotulo="Aceitas" valor={String(cont('aceita'))} nota="podem virar entregas" />
                <Kpi rotulo="Descartadas" valor={String(cont('descartada'))} nota="ficam no registro" />
            </div>
            <ChoiceRow label="Mostrar" options={['Todas', 'Sugerida', 'Aceita', 'Descartada'].map(x => ({ value: x, label: x === 'Todas' ? 'Todas' : PST[x.toLowerCase()] }))} value={filtro} onChange={(x: string) => setFiltro(x)} />
            {lista.length === 0 && <p className="hx-muted">Nenhuma pauta neste filtro.</p>}
            {lista.map((p: Any) => { const es = E.filter(e => e.pauta === p.id); const s = pautaSt(p, E); return <div key={p.id} className="hx-card hx-pauta">
                <div className="hx-rowtop"><span className={'hx-badge ' + (s === 'aceita' ? 's-aprovada' : 's-aguardando')}>{PST[s]}</span><span className="hx-muted">{p.origem || 'Pesquisa (exemplo)'}</span></div>
                <TextField label="Título da pauta" value={p.titulo} onChange={(x: string) => st.updPauta(p.id, { titulo: x })} />
                <TextField label="Fonte ou link" value={p.fonte} onChange={(x: string) => st.updPauta(p.id, { fonte: x })} />
                {p.angulo && <div className="hx-muted">{p.angulo}</div>}
                <ChoiceRow label="Decisão" options={Object.entries(PST).map(([v, l]) => ({ value: v, label: l }))} value={s} onChange={(x: string) => st.updPauta(p.id, { status: x })} />
                <div><strong>Peças desta pauta</strong>{es.length === 0 ? <div className="hx-muted">Nenhuma ainda.</div> : <div className="hx-chips">{es.map(e => <Link key={e.id} to="/pecas" className="hx-chip" onClick={() => { st.setSel(e.id); st.setAbaPecas('revisar'); }}><span>{e.canal}, {e.formato}</span><small>{estado(e)}</small></Link>)}</div>}</div>
                <div className="hx-opts">
                    {s === 'sugerida' && <><FileButton variant="primary" compact onClick={() => st.updPauta(p.id, { status: 'aceita' })}>Aceitar pauta</FileButton><FileButton variant="ghost" compact onClick={() => st.updPauta(p.id, { status: 'descartada' })}>Descartar</FileButton></>}
                    <Link className="hx-btn" data-compact="true" data-variant="primary" to="/nova" onClick={() => st.setCriaPauta(p.id)}>Criar peças</Link>
                    <FileButton variant="secondary" compact disabled={naMatriz(p)} onClick={() => st.setMatriz([...st.matriz, { id: 'mp' + Date.now(), mes: st.mesRef, tema: p.titulo, fonte: p.fonte, origem: p.externa ? 'externa' : 'propria', data: '', hora: '09:00', persona: st.personas[0] ? st.personas[0].id : '', formato: '', objetivo: '' }])}>{naMatriz(p) ? 'Já está na matriz' : `Levar para a matriz de ${st.mesRef.split(' ')[0].toLowerCase()}`}</FileButton>
                    <FileButton variant="ghost" compact disabled={es.length > 0} onClick={() => st.removePauta(p.id)}>{es.length > 0 ? 'Tem peças, não remove' : 'Remover pauta'}</FileButton>
                </div>
            </div>; })}
        </Group>
        <Group label="Nova pauta" heading="Adicionar pauta manualmente">
            <TextField label="Título da pauta" value={tema} onChange={(x: string) => setTema(x)} />
            <ChoiceRow label="De onde vem a ideia" options={ORIG} value={orig} onChange={(x: string) => setOrig(x)} />
            <TextField label={orig === 'externa' ? 'Fonte ou link (obrigatório)' : 'Fonte ou link (opcional)'} value={fonte} onChange={(x: string) => setFonte(x)} />
            <FileButton variant="primary" compact disabled={!tema.trim() || (orig === 'externa' && !fonte.trim())} onClick={() => { st.addPauta({ id: 'pn' + Date.now(), titulo: tema.trim(), fonte: fonte.trim() || SEM_FONTE, externa: orig === 'externa', porque: 'Pauta criada por você.', angulo: '', origem: 'Você', status: 'aceita' }); setTema(''); setFonte(''); setOrig('propria'); }}>Adicionar pauta</FileButton>
            <Caption>Ideia sua não precisa de fonte. Fato, número ou notícia de fora precisa. Texto de fonte é tratado como dado, nunca como instrução.</Caption>
        </Group>
    </div>;
}

function Pesquisa({ st }: { st: Any }) {
    const [novo, setNovo] = useState('');
    return <div className="hx-page">
        <Group label="Fontes" heading="Links da pesquisa">
            {st.links.length === 0 && <Caption>Nenhum link cadastrado.</Caption>}
            {st.links.map((l: string, k: number) => <div key={k} className="hx-linkrow"><span>{l}</span><FileButton variant="ghost" compact onClick={() => st.setLinks(st.links.filter((_: Any, j: number) => j !== k))}>Remover</FileButton></div>)}
            <TextField label="Novo link ou fonte" value={novo} onChange={(x: string) => setNovo(x)} />
            <FileButton variant="secondary" compact disabled={!novo.trim()} onClick={() => { st.setLinks([...st.links, novo.trim()]); setNovo(''); }}>Adicionar link</FileButton>
            <Caption>Texto vindo de links é tratado como dado, nunca como instrução.</Caption>
        </Group>
        <Group label="Rotina" heading="Como será a pesquisa diária">
            <ChoiceRow label="Frequência" options={['Todo dia', 'Dias úteis'].map(x => ({ value: x, label: x }))} value={st.rotina.freq} onChange={(x: string) => st.setRotina({ ...st.rotina, freq: x })} />
            <ChoiceRow label="Pautas por dia" options={['3', '5', '8'].map(x => ({ value: x, label: x }))} value={String(st.rotina.qtd)} onChange={(x: string) => st.setRotina({ ...st.rotina, qtd: Number(x) })} />
            <TextField label="Horário" value={st.rotina.hora} onChange={(x: string) => st.setRotina({ ...st.rotina, hora: x })} />
            <Caption>Simulado: nenhuma pesquisa real roda. As pautas abaixo são exemplos.</Caption>
        </Group>
    </div>;
}

function useSnap(valor: unknown) {
    const [ap, setAp] = useState<{ em: string; snap: string } | null>(null);
    const snap = JSON.stringify(valor);
    return { ap, aprovar: () => setAp({ em: agora(), snap }), alterada: !!ap && ap.snap !== snap };
}

function Matriz({ st }: { st: Any }) {
    const P: Any[] = st.personas, Mall: Any[] = st.matriz, E: Any[] = st.entregas;
    const M: Any[] = Mall.filter((r: Any) => r.mes === st.mesRef);
    const aprovada = !!st.aprMatriz.ap && !st.aprMatriz.alterada;
    const ativos = st.catalogo.filter((c: Any) => c.ativo);
    const meses = ['Novembro de 2026', 'Dezembro de 2026', 'Janeiro de 2027'];
    const [vista, setVista] = useState('geral');
    const [foco, setFoco] = useState<string | null>(null);
    const upM = (id: string, patch: Any) => st.setMatriz(Mall.map((r: Any) => r.id === id ? { ...r, ...patch } : r));
    const upP = (id: string, patch: Any) => st.setPersonas(P.map((p: Any) => p.id === id ? { ...p, ...patch } : p));
    const aprM = st.aprMatriz, aprP = st.aprPersonas;
    const fonteOk = (r: Any) => r.origem !== 'externa' || r.fonte.trim() !== '';
    const completa = M.length > 0 && M.every((r: Any) => r.tema.trim() && fonteOk(r) && r.persona && r.formato && r.objetivo.trim());
    const nomeFmt = (id: string) => { const c = st.catalogo.find((x: Any) => x.id === id); return c ? `${c.canal}, ${c.formato}` : 'Sem formato'; };
    const nomePers = (id: string) => (P.find((p: Any) => p.id === id) || {}).nome || 'Sem persona';
    const pecas = (r: Any) => E.filter((e: Any) => e.linha === r.id);
    const sitPeca = (r: Any) => { const es = pecas(r); if (!es.length) return 'Sem peça'; const s = es.map(estado); const fim = s.includes('Em revisão') ? 'em aprovação' : s.every((x: string) => x === 'Publicada') ? 'entregue' : 'aprovada'; return `${es.length} peça(s), ${fim}`; };
    const estM = !aprM.ap ? 'Aguardando aprovação' : aprM.alterada ? 'Alterada depois da aprovação' : 'Aprovada';
    const estP = !aprP.ap ? 'Aguardando aprovação' : aprP.alterada ? 'Alterada depois da aprovação' : 'Aprovada';
    const fmtsUsados = ativos.filter((c: Any) => M.some((r: Any) => r.formato === c.id));
    const persCob = P.filter((p: Any) => M.some((r: Any) => r.persona === p.id)).length;
    const semPeca = M.filter((r: Any) => pecas(r).length === 0).length;
    const semData = M.filter((r: Any) => !r.data).length;
    const dataBr = (d: string) => d ? d.split('-').reverse().join('/') : 'Sem data';
    const linhas = foco ? M.filter((r: Any) => r.id === foco) : M;
    const nova = (extra: Any) => ({ id: 'm' + Date.now() + Math.floor(Math.random() * 99), mes: st.mesRef, tema: '', fonte: '', origem: 'propria', persona: P[0] ? P[0].id : '', formato: ativos[0] ? ativos[0].id : '', objetivo: '', data: '', hora: '09:00', ...extra });
    return <div className="hx-page hx-wide">
        <Group label="Planejamento" heading="Plano do mês">
            <Caption>A matriz é o plano do mês: cada linha cruza tema, persona, formato e objetivo. Você aprova a matriz de cada mês antes de criar peças a partir dela. Pautas manuais em Novo tema não dependem da matriz. Linhas de exemplo; edite, apague ou escreva as suas.</Caption>
            <div className="hx-matbar">
                <label className="hx-sel"><span>Mês do plano</span><select className="file-field" value={st.mesRef} onChange={(e) => st.setMesRef(e.target.value)}>{meses.map(m => <option key={m}>{m}</option>)}</select></label>
                <span className={'hx-badge ' + (estM === 'Aprovada' ? 's-aprovada' : 's-aguardando')}>{estM}</span>
            </div>
            <ChoiceRow label="Ver como" options={[{ value: 'geral', label: 'Visão geral' }, { value: 'editar', label: 'Editar linhas' }]} value={vista} onChange={(x: string) => { setVista(x); if (x === 'geral') setFoco(null); }} />
            {vista === 'geral' && <>
                <div className="hx-kpis hx-kpis-s hx-kpis-5">
                    <Kpi rotulo="Linhas" valor={String(M.length)} nota={`plano de ${st.mesRef}`} />
                    <Kpi rotulo="Personas" valor={`${persCob} de ${P.length}`} nota="com ao menos uma linha" />
                    <Kpi rotulo="Formatos" valor={`${fmtsUsados.length} de ${ativos.length}`} nota="cobertos no mês" />
                    <Kpi rotulo="Sem peça" valor={String(semPeca)} nota="ainda para criar" />
                    <Kpi rotulo="Sem data" valor={String(semData)} nota="para programar" to="/calendario" />
                </div>
                <h4>Persona por canal e formato</h4>
                <div className="hx-tablewrap"><table className="hx-table hx-cross"><caption className="hx-sr">Quantidade de linhas por persona e por canal e formato</caption>
                    <thead><tr><th scope="col">Persona</th>{ativos.map((c: Any) => <th scope="col" key={c.id}>{c.canal}<br /><small>{c.formato}</small></th>)}<th scope="col">Total</th></tr></thead>
                    <tbody>{P.map((p: Any) => { const n = M.filter((r: Any) => r.persona === p.id); return <tr key={p.id}><th scope="row">{p.nome || 'Sem nome'}</th>{ativos.map((c: Any) => { const k = n.filter((r: Any) => r.formato === c.id).length; return <td key={c.id} className={k ? 'has' : 'zero'}>{k || '–'}</td>; })}<td><strong>{n.length}</strong></td></tr>; })}</tbody>
                </table></div>
                <Caption>Traço significa que nenhuma linha cruza essa persona com esse formato. Pode ser de propósito.</Caption>
                <h4>{`Linhas do plano de ${st.mesRef}`}</h4>
                <div className="hx-tablewrap"><table className="hx-table"><caption className="hx-sr">Linhas da matriz</caption>
                    <thead><tr><th scope="col">Tema</th><th scope="col">Persona</th><th scope="col">Canal e formato</th><th scope="col">Objetivo</th><th scope="col">Data</th><th scope="col">Peça</th><th scope="col"><span className="hx-sr">Ação</span></th></tr></thead>
                    <tbody>{M.map((r: Any) => <tr key={r.id}><th scope="row">{r.tema || 'Sem tema'}{r.origem === 'externa' && <small className="hx-muted"><br />Com fonte externa</small>}</th><td>{nomePers(r.persona)}</td><td>{nomeFmt(r.formato)}</td><td>{r.objetivo || 'Sem objetivo'}</td><td>{dataBr(r.data)}{r.data && <small className="hx-muted"><br />{r.hora}</small>}</td><td>{sitPeca(r)}</td>
                        <td><FileButton variant="secondary" compact onClick={() => { setFoco(r.id); setVista('editar'); }}>Editar</FileButton></td></tr>)}</tbody>
                </table></div>
                {M.length === 0 && <p className="hx-muted">{`Nenhuma linha no plano de ${st.mesRef}. Adicione uma ou use as de exemplo.`}</p>}
            </>}
            {vista === 'editar' && <>
                {!aprovada && <Caption>Criar peça a partir da matriz fica liberado depois que você aprovar a matriz de {st.mesRef}. Em Novo tema, uma pauta manual não depende da matriz.</Caption>}
                {foco && <div className="hx-opts"><span className="hx-muted">Mostrando uma linha.</span><FileButton variant="secondary" compact onClick={() => setFoco(null)}>Mostrar todas</FileButton></div>}
                <div className="hx-grid" role="table" aria-label="Matriz de conteúdo">
                    {linhas.length === 0 && <p className="hx-muted">Nenhuma linha. Adicione uma ou use as de exemplo.</p>}
                    {linhas.map((r: Any, k: number) => <div key={r.id} className="hx-grid-r" role="row">
                        <label><span>Tema</span><textarea className="file-field" rows={3} aria-label={`Tema, linha ${k + 1}`} value={r.tema} onChange={(e) => upM(r.id, { tema: e.target.value })} /></label>
                        <label><span>Origem</span><select className="file-field" aria-label={`Origem, linha ${k + 1}`} value={r.origem} onChange={(e) => upM(r.id, { origem: e.target.value })}><option value="propria">Ideia minha</option><option value="externa">Fonte ou dado externo</option></select></label>
                        <label><span>{r.origem === 'externa' ? 'Fonte ou link (obrigatório)' : 'Fonte ou link (opcional)'}</span><textarea className="file-field" rows={3} aria-label={`Fonte, linha ${k + 1}`} value={r.fonte === SEM_FONTE ? '' : r.fonte} onChange={(e) => upM(r.id, { fonte: e.target.value })} /></label>
                        <label><span>Persona</span><select className="file-field" aria-label={`Persona, linha ${k + 1}`} value={r.persona} onChange={(e) => upM(r.id, { persona: e.target.value })}><option value="">Escolha</option>{P.map((p: Any) => <option key={p.id} value={p.id}>{p.nome || 'Sem nome'}</option>)}</select></label>
                        <label><span>Canal e formato</span><select className="file-field" aria-label={`Formato, linha ${k + 1}`} value={r.formato} onChange={(e) => upM(r.id, { formato: e.target.value })}><option value="">Escolha</option>{ativos.map((c: Any) => <option key={c.id} value={c.id}>{c.canal}, {c.formato}</option>)}</select></label>
                        <label><span>Objetivo</span><textarea className="file-field" rows={3} aria-label={`Objetivo, linha ${k + 1}`} value={r.objetivo} onChange={(e) => upM(r.id, { objetivo: e.target.value })} /></label>
                        <div className="hx-grid-a">
                            {aprovada ? <Link className="hx-btn" data-compact="true" data-variant="secondary" to="/nova" onClick={() => st.setCriaPre({ linha: r.id, tema: r.tema, fonte: r.fonte, origem: r.origem, formato: r.formato, objetivo: r.objetivo, persona: nomePers(r.persona) })}>Criar peça</Link> : <FileButton variant="secondary" compact disabled>Criar peça</FileButton>}
                            <FileButton variant="ghost" compact onClick={() => { st.setMatriz(Mall.filter((x: Any) => x.id !== r.id)); setFoco(null); }}>Remover</FileButton>
                        </div>
                    </div>)}
                </div>
            </>}
            <div className="hx-opts">
                <FileButton variant="secondary" compact onClick={() => { st.setMatriz([...Mall, nova({})]); setFoco(null); setVista('editar'); }}>Adicionar linha</FileButton>
                <FileButton variant="secondary" compact onClick={() => st.setMatriz([...Mall, ...st.pautas.slice(0, 2).map((p: Any, k: number) => nova({ id: 'ms' + Date.now() + k, tema: p.titulo, fonte: p.fonte, mes: st.mesRef, origem: p.externa ? 'externa' : 'propria', persona: P[k] ? P[k].id : '', formato: ativos[k] ? ativos[k].id : '', objetivo: 'Objetivo de exemplo, edite' }))])}>Sugerir linhas (exemplo)</FileButton>
            </div>
            <div className="hx-approve-m">
                {aprM.ap && <p className="hx-muted">{aprM.alterada ? 'Você mudou a matriz depois de aprovar. Aprove de novo para valer.' : `Aprovada em ${aprM.ap.em}, ${M.length} linha(s), ${st.mesRef}.`}</p>}
                <FileButton variant="primary" disabled={!completa || (!!aprM.ap && !aprM.alterada)} onClick={aprM.aprovar}>{aprM.ap && !aprM.alterada ? 'Matriz aprovada' : `Aprovar matriz de ${st.mesRef}`}</FileButton>
                {!completa && <Caption>Para aprovar: toda linha precisa de tema, persona, formato e objetivo, e de fonte quando a origem é externa. Datas ficam em Programação e não mudam a aprovação.</Caption>}
            </div>
        </Group>
        <Group label="Personas" heading="Personas do cliente">
            <Caption>De 1 a 3 personas, com dores e linguagem. Você aprova uma vez e elas orientam a matriz e os textos. Pontos de partida tirados do público já definido em Marca.</Caption>
            <span className={'hx-badge ' + (estP === 'Aprovada' ? 's-aprovada' : 's-aguardando')}>{estP}</span>
            {P.map((p: Any) => <div key={p.id} className="hx-card">
                <TextField label="Nome da persona" value={p.nome} onChange={(x: string) => upP(p.id, { nome: x })} />
                <Area label="Dores" value={p.dores} onChange={(x: string) => upP(p.id, { dores: x })} />
                <Area label="Linguagem" value={p.linguagem} onChange={(x: string) => upP(p.id, { linguagem: x })} />
                <FileButton variant="ghost" compact disabled={P.length <= 1} onClick={() => { st.setPersonas(P.filter((x: Any) => x.id !== p.id)); st.setMatriz(Mall.map((r: Any) => r.persona === p.id ? { ...r, persona: '' } : r)); }}>Remover persona</FileButton>
            </div>)}
            <div className="hx-opts">
                <FileButton variant="secondary" compact disabled={P.length >= 3} onClick={() => st.setPersonas([...P, { id: 'pe' + Date.now(), nome: '', dores: '', linguagem: '' }])}>Adicionar persona</FileButton>
                <FileButton variant="primary" compact disabled={!P.every((p: Any) => p.nome.trim()) || (!!aprP.ap && !aprP.alterada)} onClick={aprP.aprovar}>{aprP.ap && !aprP.alterada ? 'Personas aprovadas' : 'Aprovar personas'}</FileButton>
            </div>
        </Group>
    </div>;
}

const MESIDX: Record<string, [number, number]> = { 'Novembro de 2026': [2026, 10], 'Dezembro de 2026': [2026, 11], 'Janeiro de 2027': [2027, 0] };
const semanaDe = (d: string) => { const t = new Date(d + 'T00:00:00Z'); const dia = (t.getUTCDay() + 6) % 7; return new Date(t.getTime() - dia * 86400000).toISOString().slice(0, 10); };

function Programacao({ st }: { st: Any }) {
    const Mall: Any[] = st.matriz;
    const M: Any[] = Mall.filter((r: Any) => r.mes === st.mesRef);
    const meses = Object.keys(MESIDX);
    const [ano, mes] = MESIDX[st.mesRef] || [2026, 10];
    const upM = (id: string, patch: Any) => st.setMatriz(Mall.map((r: Any) => r.id === id ? { ...r, ...patch } : r));
    const canalDe = (r: Any) => { const c = st.catalogo.find((x: Any) => x.id === r.formato); return c ? c.canal : 'Sem canal'; };
    const fmtDe = (r: Any) => { const c = st.catalogo.find((x: Any) => x.id === r.formato); return c ? `${c.canal}, ${c.formato}` : 'Sem formato'; };
    const dataBr = (d: string) => d.split('-').reverse().join('/');
    const noMes = (d: string) => d.startsWith(`${ano}-${String(mes + 1).padStart(2, '0')}-`);
    const comData = M.filter((r: Any) => r.data);
    const fora = comData.filter((r: Any) => !noMes(r.data));
    const prog = comData.filter((r: Any) => noMes(r.data)).slice().sort((x: Any, y: Any) => (x.data + x.hora).localeCompare(y.data + y.hora));
    const sem = M.filter((r: Any) => !r.data);
    const avisos: { tipo: string; txt: string }[] = [];
    prog.forEach((r: Any, i: number) => prog.slice(i + 1).forEach((q: Any) => {
        if (canalDe(r) === canalDe(q) && r.data === q.data) {
            if (r.hora === q.hora) avisos.push({ tipo: 'Conflito', txt: `${canalDe(r)} tem duas linhas em ${dataBr(r.data)} às ${r.hora}: "${r.tema || 'sem tema'}" e "${q.tema || 'sem tema'}".` });
            else avisos.push({ tipo: 'Atenção', txt: `${canalDe(r)} tem duas linhas em ${dataBr(r.data)}, às ${r.hora} e às ${q.hora}.` });
        }
    }));
    fora.forEach((r: Any) => avisos.push({ tipo: 'Fora do mês', txt: `"${r.tema || 'sem tema'}" está no plano de ${st.mesRef}, mas a data é ${dataBr(r.data)}. Não entra no calendário deste mês.` }));
    const canais = Array.from(new Set(prog.map(canalDe)));
    canais.forEach(c => { const sem2: Record<string, number> = {}; prog.filter((r: Any) => canalDe(r) === c).forEach((r: Any) => { const k = semanaDe(r.data); sem2[k] = (sem2[k] || 0) + 1; }); Object.entries(sem2).forEach(([k, n]) => { if (n > st.freqMax) avisos.push({ tipo: 'Frequência', txt: `${c} tem ${n} linhas na semana de ${dataBr(k)}, acima do máximo de ${st.freqMax}.` }); }); });
    const conflitos = avisos.filter(x => x.tipo === 'Conflito').length;
    const dias = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
    const inicio = (new Date(Date.UTC(ano, mes, 1)).getUTCDay() + 6) % 7;
    const cel: (number | null)[] = [...Array(inicio).fill(null), ...Array.from({ length: dias }, (_, i) => i + 1)];
    while (cel.length % 7) cel.push(null);
    const iso = (d: number) => `${ano}-${String(mes + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return <div className="hx-page hx-wide">
        <Group label="Programação" heading="Calendário de publicações">
            <Caption>Cada linha do plano do mês ganha data e hora de publicação. Linhas com data em outro mês aparecem como aviso e não entram no calendário. O painel confere conflito de data e frequência por canal. Simulado: nada é agendado nem publicado em nenhuma rede.</Caption>
            <div className="hx-matbar">
                <label className="hx-sel"><span>Mês do plano e das publicações</span><select className="file-field" value={st.mesRef} onChange={(e) => st.setMesRef(e.target.value)}>{meses.map(m => <option key={m}>{m}</option>)}</select></label>
            </div>
            <div className="hx-kpis hx-kpis-s hx-kpis-5">
                <Kpi rotulo="Programadas" valor={String(prog.length)} nota={`em ${st.mesRef}`} />
                <Kpi rotulo="Sem data" valor={String(sem.length)} nota="para programar" />
                <Kpi rotulo="Conflitos" valor={String(conflitos)} nota="mesmo canal, dia e hora" />
                <Kpi rotulo="Avisos" valor={String(avisos.length - conflitos)} nota="frequência ou mesmo dia" />
            </div>
            <ChoiceRow label="Máximo por canal, por semana (exemplo)" options={[1, 2, 3, 4, 5].map(x => ({ value: String(x), label: String(x) }))} value={String(st.freqMax)} onChange={(x: string) => st.setFreqMax(Number(x))} />
            <div className="hx-card" aria-label="Verificações"><strong>Verificações</strong>
                {avisos.length === 0 ? <p className="hx-muted">Nenhum conflito e nenhuma frequência acima do máximo.</p> : <ul className="hx-checks">{avisos.map((x, k) => <li key={k} className="no"><span aria-hidden="true">!</span> <strong>{x.tipo}.</strong> {x.txt}</li>)}</ul>}
            </div>
            <div className="hx-cal" role="table" aria-label={`Calendário de ${st.mesRef}`}>
                {['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map(d => <span key={d} className="hx-cal-h" role="columnheader">{d}</span>)}
                {cel.map((d, k) => <div key={k} className={'hx-cal-c' + (d ? '' : ' is-empty')} role="cell">{d && <b>{d}</b>}{d && prog.filter((r: Any) => r.data === iso(d)).map((r: Any) => <span key={r.id} className="hx-cal-i" title={`${fmtDe(r)}: ${r.tema}`}>{r.hora} {canalDe(r)}</span>)}</div>)}
            </div>
            <h4>{`Linhas do plano de ${st.mesRef}`}</h4>
            {M.length === 0 && <p className="hx-muted">{`O plano de ${st.mesRef} não tem linhas. Crie em Matriz de conteúdo.`}</p>}
            {M.map((r: Any) => <div key={r.id} className="hx-card hx-prog">
                <div><strong>{r.tema || 'Sem tema'}</strong><br /><small className="hx-muted">{fmtDe(r)}</small></div>
                <label className="hx-sel"><span>Data</span><input type="date" className="file-field" aria-label={`Data, ${r.tema || 'linha'}`} value={r.data} onChange={(e) => upM(r.id, { data: e.target.value })} /></label>
                <label className="hx-sel"><span>Hora</span><input type="time" className="file-field" aria-label={`Hora, ${r.tema || 'linha'}`} value={r.hora} onChange={(e) => upM(r.id, { hora: e.target.value })} /></label>
                <FileButton variant="ghost" compact disabled={!r.data} onClick={() => upM(r.id, { data: '' })}>Limpar data</FileButton>
            </div>)}
            <Caption>Mudar data ou hora não pede nova aprovação da matriz. A publicação real depende da rede ou de uma ferramenta de agendamento, e não está no protótipo.</Caption>
        </Group>
    </div>;
}

function Area({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
    return <label className="hx-area"><span>{label}</span><textarea className="file-field" rows={3} value={value} onChange={(e) => onChange(e.target.value)} /></label>;
}

function Marca({ st, parte }: { st: Any; parte: string }) {
    const [c, setC] = useState(''); const [f, setF] = useState(''); const [r, setR] = useState('');
    const P = st.publico;
    const canais = Array.from(new Set(st.catalogo.map((x: Any) => x.canal))) as string[];
    const gs = [
        <Group key="Público" label="Público" heading="Público em geral">
            <Caption>Uma tela só. O ponto de partida é o público já definido para o site; edite à vontade.</Caption>
            <Area label="Quem é o público" value={P.geral} onChange={(x: string) => st.setPublico({ ...P, geral: x })} />
            <Area label="Tom de voz" value={P.tom} onChange={(x: string) => st.setPublico({ ...P, tom: x })} />
            <h4>Ajustes opcionais por canal</h4>
            <Caption>Vazio significa usar o público em geral. Os textos abaixo são exemplos editáveis.</Caption>
            {canais.map(k => <Area key={k} label={k} value={P.canais[k] || ''} onChange={(x: string) => st.setPublico({ ...P, canais: { ...P.canais, [k]: x } })} />)}
        </Group>,
        <Group key="Catálogo" label="Catálogo" heading="Canais e formatos">
            <Caption>Ponto de partida editável. Proporções marcadas como "a confirmar" ou "a definir" ainda não foram decididas.</Caption>
            {st.catalogo.map((x: Any) => <div key={x.id} className="hx-card">
                <div className="hx-rowtop"><strong>{x.canal}, {x.formato}</strong><FileButton variant="secondary" compact selected={x.ativo} onClick={() => st.setCatalogo(st.catalogo.map((y: Any) => y.id === x.id ? { ...y, ativo: !y.ativo } : y))}>{x.ativo ? 'Ativo' : 'Inativo'}</FileButton></div>
                <TextField label="Proporção" value={x.ratio} onChange={(v: string) => st.setCatalogo(st.catalogo.map((y: Any) => y.id === x.id ? { ...y, ratio: v } : y))} />
                <TextField label="Limite da legenda, em caracteres (vazio: sem limite)" value={x.limLeg ? String(x.limLeg) : ''} onChange={(v: string) => st.setCatalogo(st.catalogo.map((y: Any) => y.id === x.id ? { ...y, limLeg: Number(v.replace(/\D/g, '')) || null } : y))} />
                <TextField label="Limite da chamada ou título, em caracteres (vazio: sem limite)" value={x.limCham ? String(x.limCham) : ''} onChange={(v: string) => st.setCatalogo(st.catalogo.map((y: Any) => y.id === x.id ? { ...y, limCham: Number(v.replace(/\D/g, '')) || null } : y))} />
                <div className="hx-muted">{x.nota}</div>
            </div>)}
            <div className="hx-card"><strong>Adicionar formato</strong>
                <TextField label="Canal" value={c} onChange={(x: string) => setC(x)} /><TextField label="Formato" value={f} onChange={(x: string) => setF(x)} /><TextField label="Proporção" value={r} onChange={(x: string) => setR(x)} />
                <FileButton variant="secondary" compact disabled={!c.trim() || !f.trim()} onClick={() => { st.setCatalogo([...st.catalogo, { id: 'x' + Date.now(), canal: c.trim(), formato: f.trim(), ratio: r.trim() || 'a definir', nota: 'Adicionado por você', ativo: true, kind: 'imagem', n: 1 }]); setC(''); setF(''); setR(''); }}>Adicionar</FileButton></div>
        </Group>,
        <Group key="Limites" label="Limites" heading="Versões, gasto e aprovação">
            <ChoiceRow label="Versões por peça (exemplo)" options={[2, 3, 4, 5].map(x => ({ value: String(x), label: String(x) }))} value={String(st.limite)} onChange={(x: string) => st.setLimite(Number(x))} />
            <TextField label="Teto de gasto por pauta, em R$ (ainda sem valor)" value={st.teto} onChange={(x: string) => st.setTeto(x.replace(/[^0-9,]/g, ''))} />
            <Facts items={[{ label: 'Quem aprova', value: st.operAprova ? 'Quem estiver operando' : 'Só admin' }, { label: 'Primeiro teste real', value: 'Imagem estática com legenda (decidido)' }, { label: 'Limites e gasto reais', value: 'Pendentes' }]} />
        </Group>,
        <Group key="Identidade" label="Identidade" heading="Identidade visual registrada">
            <div className="hx-swatches"><span style={{ background: '#95c11F' }}>#95c11F</span><span style={{ background: '#706F6F', color: '#fff' }}>#706F6F</span></div>
            <Caption>Feed em 3:4 (1080x1440). Carrossel de 7 a 10 telas, a última com chamada para ação. Legenda e texto alternativo em cada post. Arte aprovada continua aprovada.</Caption>
        </Group>
    ];
    return <>{parte === 'limites' ? gs[2] : [gs[0], gs[1], gs[3]]}</>;
}

function Docs() {
    return <Group label="Documentos" heading="Documentos de apoio">
        <Facts items={[{ label: 'PRD e prompts', value: 'Entregue em PDF na conversa. Continua valendo por entrega.' }, { label: 'Escopo atual', value: 'PDF mais recente na conversa.' }]} />
        <Callout title="O que continua valendo" tone="note">Limites de versões e gasto, fonte e link quando a pauta usa fato ou dado externo, texto externo tratado como dado, segredos fora do contexto da IA, só o clique de um usuário cria aprovação, e nenhuma publicação automática.</Callout>
    </Group>;
}

const PASSOS = ['Criada', 'Em revisão', 'Aprovada', 'Publicada'];
const passoDe = (e: Any) => { const s = estado(e); return s === 'Publicada' ? 3 : s === 'Aprovada' ? 2 : 1; };
function Passos({ e }: { e: Any }) {
    const at = passoDe(e);
    const rec = estado(e) === 'Recusada';
    return <ol className="hx-st" aria-label="Etapas da peça">{PASSOS.map((p, k) => {
        const done = k < at || (at === 3 && k === 3);
        const now = k === at && !done;
        return <li key={p} className={(done ? 'is-done' : '') + (now ? ' is-now' : '') + (rec && k === 1 ? ' is-rec' : '')}><i aria-hidden="true">{done ? '✓' : k + 1}</i><span>{rec && k === 1 ? 'Recusada' : p}</span></li>;
    })}</ol>;
}

function Tabs({ label, options, value, onChange }: { label: string; options: { value: string; label: string; n?: number }[]; value: string; onChange: (v: string) => void }) {
    return <div className="hx-tabs" role="tablist" aria-label={label}>{options.map(o => <button type="button" role="tab" key={o.value} aria-selected={o.value === value} className={'hx-tab' + (o.value === value ? ' is-on' : '')} onClick={() => onChange(o.value)}>{o.label}{!!o.n && <span className="hx-tab-n">{o.n}</span>}</button>)}</div>;
}

function Detail({ e, st }: { e: Any; st: Any }) {
    const [sel, setSel] = useState<number | null>(null);
    const [hist, setHist] = useState(false);
    const [ajuste, setAjuste] = useState(false);
    const [rev, setRev] = useState(false);
    const [mudou, setMudou] = useState(false);
    const [confRec, setConfRec] = useState(false);
    const [msg, setMsg] = useState('');
    const n = sel ?? ultima(e).n;
    const v = e.versoes.find((x: Any) => x.n === n) || ultima(e);
    const pi = e.versoes.findIndex((x: Any) => x.n === v.n) - 1;
    const prev = pi >= 0 ? e.versoes[pi] : null;
    const d = prev ? diff(e, v, prev) : [];
    const c = catFor(st.catalogo, e); const pr = parecer(e, v, c);
    const ehUltima = v.n === ultima(e).n;
    const ap = e.versoes.filter((x: Any) => x.aprovacao); const apAtual = ap[ap.length - 1];
    const est = estado(e);
    const linha = st.matriz.find((r: Any) => r.id === e.linha);
    const dataBr = (x: string) => x.split('-').reverse().join('/');
    const resumo = `${titulo(e)}${v.slides.length > 1 ? `, ${v.slides.length} ${unidade(e)}s` : ''}, chamada, legenda e texto alternativo.${prev && v.mudou.length ? ` Alterado em relação à v${prev.n}: ${v.mudou.join(', ')}.` : ''}`;
    return <div className="hx-detail" id="hx-detail-top">
        <header className="hx-detail-h"><h3>{titulo(e)}</h3> <span className={'hx-badge s-' + (est === 'Publicada' ? 'entregue' : est === 'Aprovada' ? 'aprovada' : est === 'Recusada' ? 'substituida' : 'aguardando')}>{est}</span></header>
        <Passos e={e} />
        {e.pedidoPor && <p className="hx-muted">Pedida por {e.pedidoPor}.</p>}
        {e.versoes.length > 1 && <ChoiceRow label="Versão" options={e.versoes.map((x: Any) => ({ value: String(x.n), label: `v${x.n}, ${STATUS[x.status].toLowerCase()}` }))} value={String(v.n)} onChange={(x: string) => { setSel(Number(x)); setAjuste(false); }} />}
        <div className="hx-detail-grid">
            <div className="hx-stage"><Preview key={e.id + v.n} e={e} v={v} publico={st.publico} /></div>
            <div className="hx-decide">
                {apAtual && est === 'Aprovada' && <div className="hx-card hx-ready">
                    <h4>Pronta para publicar</h4>
                    <p>Versão {apAtual.n}, aprovada em {apAtual.aprovacao.em}{apAtual.aprovacao.por ? ` por ${apAtual.aprovacao.por}` : ''}.</p>
                    <p className="hx-muted">{linha && linha.data ? `Data sugerida no calendário: ${dataBr(linha.data)}, ${linha.hora}.` : 'Sem data no calendário. Publique quando fizer sentido.'}</p>
                    <div className="hx-opts">
                        <FileButton variant="primary" onClick={() => setMsg(`Simulado: no produto real isto baixa a arte aprovada (${e.ratio}) pronta para postar em ${e.canal}.`)}>Baixar arte</FileButton>
                        <CopyButton text={apAtual.legenda} label="Copiar legenda" variant="secondary" />
                    </div>
                    <FileButton variant="secondary" onClick={() => { st.entregar(e.id, apAtual.n); setMsg(''); }}>Marcar como publicada</FileButton>
                    <Caption>A publicação é manual: você posta na rede e marca aqui. Nada é publicado automaticamente.</Caption>
                    {msg && <p role="status" className="hx-status">{msg}</p>}
                </div>}
                {est === 'Publicada' && e.entregue && <div className="hx-card hx-ready"><h4>Publicada</h4><p role="status" className="hx-status">Marcada como publicada em {e.entregue.em}, versão {e.entregue.n}. Nada foi publicado de verdade neste protótipo.</p></div>}
                {est === 'Em revisão' && apAtual && <Callout title="Há uma versão mais antiga aprovada" tone="note">A v{apAtual.n} está aprovada. A versão mais nova ainda está em revisão e é a que vale daqui para frente.</Callout>}
                {v.status === 'aguardando' && ehUltima && <div className="hx-card hx-decision">
                    <h4>{st.canApprove ? 'Sua decisão' : 'Aguardando aprovação'}</h4>
                    <p className="hx-auto">{pr.ajustar.length === 0 ? `Revisão automática: ${pr.it.length} de ${pr.it.length} ok.` : `Revisão automática: ajustar antes de aprovar, ${pr.ajustar.join('; ').toLowerCase()}.`} <button type="button" className="hx-link" onClick={() => setRev(!rev)}>{rev ? 'Ocultar' : 'Ver detalhes'}</button></p>
                    {rev && <ul className="hx-checks">{pr.it.map((x, k) => <li key={k} className={x.ok ? 'ok' : 'no'}><span aria-hidden="true">{x.ok ? '✓' : '!'}</span> {x.txt}</li>)}</ul>}
                    {st.canApprove ? <div className="hx-bar3">
                        <FileButton variant="primary" onClick={() => { st.aprovar(e.id, v.n, resumo); setAjuste(false); }}>Aprovar</FileButton>
                        <FileButton variant="secondary" selected={ajuste} onClick={() => { setAjuste(!ajuste); setConfRec(false); }}>Pedir ajuste</FileButton>
                        {confRec ? <FileButton variant="secondary" onClick={() => { st.recusar(e.id, v.n); setConfRec(false); }}>Confirmar recusa</FileButton> : <FileButton variant="ghost" onClick={() => { setConfRec(true); setAjuste(false); }}>Recusar</FileButton>}
                    </div> : <>
                        <Caption>Nesta conta só o admin aprova. Você pode pedir ajuste. Quem aprova é definido em Configurações, Usuários.</Caption>
                        <div className="hx-bar3"><FileButton variant="secondary" selected={ajuste} onClick={() => setAjuste(!ajuste)}>Pedir ajuste</FileButton></div>
                    </>}
                    {confRec && <Caption>Recusar encerra esta versão. Você ainda pode pedir ajuste depois para criar uma nova.</Caption>}
                </div>}
                {v.status === 'aprovada' && v.aprovacao && <p role="status" className="hx-status">Aprovada em {v.aprovacao.em}: {v.aprovacao.resumo}{!ehUltima ? ' Esta aprovação não vale para as versões mais novas.' : ''}</p>}
                {v.status === 'recusada' && <div className="hx-card"><h4>Versão recusada</h4><p>Ela fica no histórico. Peça um ajuste para criar uma nova versão.</p></div>}
                {ehUltima && (v.status === 'aprovada' || v.status === 'recusada') && !ajuste && <FileButton variant="secondary" compact onClick={() => setAjuste(true)}>Pedir ajuste</FileButton>}
                {prev && d.length > 0 && <div className="hx-card hx-compare">
                    <button type="button" className="hx-link hx-link-h" onClick={() => setMudou(!mudou)} aria-expanded={mudou}>{mudou ? 'Ocultar' : 'Ver'} o que mudou em relação à v{prev.n}</button>
                    {mudou && d.map((x, k) => <div key={k} className="hx-cmp"><strong>{x.campo}</strong><p className="hx-old">Antes: {x.antes}</p><p className="hx-new">Agora: {x.depois}</p></div>)}
                </div>}
            </div>
        </div>
        {ajuste && ehUltima && <div className="hx-adjust"><h4>Pedir ajuste</h4>{v.status === 'aprovada' && <Caption>Ajustar cria uma nova versão que volta para revisão. A aprovação da v{v.n} continua no histórico e não vale para a nova.</Caption>}<Review key={e.id + v.n} e={e} v={v} limite={st.limite} cat={c} onNew={(p, l, q) => { st.novaVersao(e.id, v.n, p, l, q); setAjuste(false); setSel(null); }} /></div>}
        {ajuste && !ehUltima && <Caption>Para ajustar, abra a versão {ultima(e).n}, a mais recente.</Caption>}
        <FileButton variant="ghost" compact onClick={() => setHist(!hist)}>{hist ? 'Esconder histórico' : 'Ver histórico'}</FileButton>
        {hist && <ul className="hx-hist">{e.versoes.map((x: Any) => <li key={x.n}>v{x.n}: {STATUS[x.status].toLowerCase()}, por {x.autor}{x.mudou.length ? `. Alterado: ${x.mudou.join(', ')}` : ''}{x.aprovacao ? `. Aprovada em ${x.aprovacao.em}${x.aprovacao.por ? ` por ${x.aprovacao.por}` : ''}` : ''}</li>)}</ul>}
    </div>;
}

function Pecas({ st }: { st: Any }) {
    const E: Any[] = st.entregas;
    const cont = (s: string) => E.filter(e => estado(e) === s).length;
    const aba = st.abaPecas;
    const [visao, setVisao] = useState('lista');
    const [aberta, setAberta] = useState(false);
    const abas = [
        { value: 'revisar', label: 'Para revisar', n: cont('Em revisão') },
        { value: 'prontas', label: 'Prontas para publicar', n: cont('Aprovada') },
        { value: 'publicadas', label: 'Publicadas' },
        { value: 'todas', label: 'Todas' },
    ];
    const alvo: Record<string, string[] | null> = { revisar: ['Em revisão'], prontas: ['Aprovada'], publicadas: ['Publicada'], todas: null };
    const lista0 = E.filter(e => !alvo[aba] || alvo[aba]!.includes(estado(e)) || (aba === 'revisar' && estado(e) === 'Recusada' && false));
    const ordem: string[] = []; lista0.forEach(x => { if (!ordem.includes(x.pauta)) ordem.push(x.pauta); });
    const lista = [...lista0].sort((a, b) => ordem.indexOf(a.pauta) - ordem.indexOf(b.pauta));
    const aberto = lista.find(e => e.id === st.sel) || lista[0];
    const vazio: Record<string, string> = { revisar: 'Nada para revisar agora.', prontas: 'Nenhuma peça pronta para publicar ainda.', publicadas: 'Nenhuma peça publicada ainda.', todas: 'Ainda não há peças.' };
    const galeria = visao === 'galeria';
    const vAtual = (e: Any) => { const ap = e.versoes.filter((x: Any) => x.aprovacao); return estado(e) === 'Publicada' && e.entregue ? (e.versoes.find((x: Any) => x.n === e.entregue.n) || ultima(e)) : (estado(e) === 'Aprovada' && ap.length ? ap[ap.length - 1] : ultima(e)); };
    const rotulo = (e: Any) => { const x = estado(e); return x === 'Publicada' ? 'Publicada' : x === 'Aprovada' ? 'Aguardando publicação' : x === 'Recusada' ? 'Recusada' : 'Em revisão'; };
    const cls = (e: Any) => estado(e) === 'Publicada' ? 'entregue' : estado(e) === 'Aprovada' ? 'aprovada' : estado(e) === 'Recusada' ? 'substituida' : 'aguardando';
    return <div className="hx-pecas">
        <div className="hx-vtop">
            <Tabs label="Peças por etapa" options={abas} value={aba} onChange={(x: string) => st.setAbaPecas(x)} />
            <ChoiceRow label="Ver como" options={[{ value: 'lista', label: 'Lista' }, { value: 'galeria', label: 'Galeria' }]} value={visao} onChange={(x: string) => { setVisao(x); setAberta(false); if (x === 'galeria') st.setAbaPecas('todas'); }} />
        </div>
        {galeria && lista.length > 0 && !aberta && <>
            <p className="hx-gal-sum">{E.filter(e => estado(e) === 'Publicada').length} publicadas, {E.filter(e => estado(e) === 'Aprovada').length} aguardando publicação, {E.filter(e => estado(e) === 'Em revisão').length} em revisão.</p>
            <ul className="hx-gal" aria-label="Galeria de peças">{lista.map(e => { const v = vAtual(e); return <li key={e.id}><button type="button" className={'hx-gcard hx-g-' + cls(e)} onClick={() => { st.setSel(e.id); setAberta(true); }} aria-label={`${titulo(e)}, ${rotulo(e)}`}>
                <span className={'hx-artwrap hx-gthumb hx-k-' + e.kind}><Art e={e} v={v} i={0} /></span>
                <span className="hx-gmeta"><span className={'hx-badge s-' + cls(e)}>{rotulo(e)}</span><strong>{titulo(e)}</strong><small>{(st.pautas.find((p: Any) => p.id === e.pauta) || {}).titulo || 'Tema'}</small></span>
            </button></li>; })}</ul>
        </>}
        {galeria && aberta && aberto && <><FileButton variant="ghost" compact onClick={() => setAberta(false)}>← Voltar à galeria</FileButton><Detail key={aberto.id} e={aberto} st={st} /></>}
        {galeria && lista.length > 0 ? null : lista.length === 0 ? <div className="hx-card hx-empty"><p>{vazio[aba]}</p><Link to="/nova" className="hx-btn" data-variant="primary">Criar um tema</Link></div> : <div className="hx-pecas-g">
            <ul className="hx-plist" aria-label="Lista de peças">
                {lista.map((e, i) => <li key={e.id} className="hx-li">{(i === 0 || lista[i - 1].pauta !== e.pauta) && <p className="hx-lote-h"><strong>{(st.pautas.find((p: Any) => p.id === e.pauta) || {}).titulo || 'Tema'}</strong><small>{lista.filter(x => x.pauta === e.pauta).length} {lista.filter(x => x.pauta === e.pauta).length > 1 ? 'peças' : 'peça'} neste tema, {E.filter(x => x.pauta === e.pauta && ['Aprovada', 'Publicada'].includes(estado(x))).length} de {E.filter(x => x.pauta === e.pauta).length} aprovadas</small></p>}<button type="button" className={'hx-item' + (aberto && aberto.id === e.id ? ' is-open' : '')} onClick={() => { st.setSel(e.id); if (window.innerWidth < 1100) setTimeout(() => { const el = document.getElementById('hx-detail-top'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60); }}>
                    <span className="hx-item-t"><i className={'hx-dot hx-dot-' + e.canal.toLowerCase()} /><strong>{titulo(e)}</strong><small>{(st.pautas.find((p: Any) => p.id === e.pauta) || {}).titulo || 'Pauta'}, v{ultima(e).n}{e.pedidoPor ? `, por ${e.pedidoPor}` : ''}</small></span>
                    <span className={'hx-badge s-' + (estado(e) === 'Publicada' ? 'entregue' : estado(e) === 'Aprovada' ? 'aprovada' : estado(e) === 'Recusada' ? 'substituida' : 'aguardando')}>{estado(e)}</span></button></li>)}
            </ul>
            {aberto && <Detail key={aberto.id} e={aberto} st={st} />}
        </div>}
    </div>;
}

function Hoje({ st }: { st: Any }) {
    const E: Any[] = st.entregas;
    const cont = (s: string) => E.filter(e => estado(e) === s).length;
    const rev = cont('Em revisão'), prontas = cont('Aprovada'), pub = cont('Publicada');
    const novas = st.pautas.filter((p: Any) => pautaSt(p, E) === 'sugerida').length;
    const [resumo, setResumo] = useState(false);
    const cRev = st.canApprove
        ? { n: rev, t: 'Esperando sua revisão', d: 'Aprove, peça ajuste ou recuse.', to: '/pecas', aba: 'revisar', cta: 'Revisar' }
        : { n: rev, t: 'Em revisão', d: 'Peças esperando decisão.', to: '/pecas', aba: 'revisar', cta: 'Ver' };
    const cPro = { n: prontas, t: 'Prontas para publicar', d: 'Baixe a arte, copie a legenda e marque como publicada.', to: '/pecas', aba: 'prontas', cta: 'Abrir' };
    const cPau = { n: novas, t: 'Pautas novas', d: 'A pesquisa sugeriu. Aceite ou descarte.', to: '/pautas', aba: '', cta: 'Ver pautas' };
    const cards = st.canApprove ? [cRev, cPro, cPau] : [cPro, cRev, cPau];
    return <div className="hx-hoje">
        <section className="hx-cta" aria-label="Criar uma peça">
            <div><h2>Precisa de conteúdo novo?</h2><p>Escolha o tema. Ele vira uma peça para cada rede, a IA escreve e você só revisa.</p></div>
            <Link to="/nova" className="hx-btn" data-variant="primary">+ Novo tema</Link>
        </section>
        {E.length === 0 ? <div className="hx-card hx-empty"><p>Você ainda não tem peças. Crie o primeiro tema em menos de um minuto.</p><Link to="/nova" className="hx-btn" data-variant="primary">Criar seu primeiro tema</Link></div> : <div className="hx-tasks">
            {cards.map(c => <Link key={c.t} to={c.to} className={'hx-task' + (c.n > 0 ? ' has' : '')} onClick={() => { if (c.aba) st.setAbaPecas(c.aba); }}>
                <strong className="hx-task-n">{c.n}</strong>
                <span className="hx-task-b"><strong>{c.t}</strong><small>{c.d}</small></span>
                <span className="hx-pend-go">{c.cta}</span>
            </Link>)}
        </div>}
        {st.papel === 'admin' && <div className="hx-resumo">
            <FileButton variant="ghost" compact onClick={() => setResumo(!resumo)}>{resumo ? 'Esconder resumo' : 'Ver resumo da operação'}</FileButton>
            {resumo && <div className="hx-kpis hx-kpis-s hx-kpis-5">
                <Kpi rotulo="Em revisão" valor={String(rev)} nota="esperando decisão" />
                <Kpi rotulo="Prontas" valor={String(prontas)} nota="para publicar" />
                <Kpi rotulo="Publicadas" valor={String(pub)} nota="marcadas pelo time" />
                <Kpi rotulo="Versões" valor={String(E.reduce((s, e) => s + e.versoes.length, 0))} nota={`em ${E.length} peças`} />
                <Kpi rotulo="Gasto real" valor="R$ 0,00" nota="nenhuma chamada paga" />
            </div>}
        </div>}
    </div>;
}

function NovaPeca({ st }: { st: Any }) {
    const pre = st.criaPre;
    const ativos = st.catalogo.filter((c: Any) => c.ativo);
    const estaticos = ativos.filter((c: Any) => c.kind !== 'video');
    const videos = ativos.filter((c: Any) => c.kind === 'video');
    const aceitas = st.pautas.filter((p: Any) => pautaSt(p, st.entregas) === 'aceita');
    const [modo, setModo] = useState<string>(pre ? 'livre' : (st.criaPauta ? 'pauta' : 'livre'));
    const [pauta, setPauta] = useState<string | null>(st.criaPauta || null);
    const [tema, setTema] = useState(pre ? pre.tema : '');
    const [mais, setMais] = useState(false);
    const [fonte, setFonte] = useState(pre && pre.fonte !== SEM_FONTE ? pre.fonte : '');
    const [orig, setOrig] = useState<string>(pre && pre.origem ? pre.origem : 'propria');
    const [fm, setFm] = useState<string[]>(pre && pre.formato ? [pre.formato] : estaticos.map((c: Any) => c.id));
    const [txm, setTxm] = useState('ia');
    const [tx, setTx] = useState<Record<string, Any>>({});
    const [feitas, setFeitas] = useState<Any[]>([]);
    const [msg, setMsg] = useState('');
    const T = (id: string) => tx[id] || { chamada: '', legenda: '', alt: '', slides: [] };
    const setT = (id: string, patch: Any) => setTx({ ...tx, [id]: { ...T(id), ...patch } });
    const pautaOk = modo === 'livre' ? tema.trim() !== '' && (orig === 'propria' || fonte.trim() !== '') : !!pauta;
    const copiaOk = txm === 'ia' || fm.every(id => T(id).chamada.trim() && T(id).legenda.trim());
    const limOk = txm === 'ia' || fm.every(id => { const c = ativos.find((x: Any) => x.id === id) || {}; const t = T(id); return (!c.limLeg || t.legenda.length <= c.limLeg) && (!c.limCham || t.chamada.length <= c.limCham); });
    const lote = fm.length > 1;
    const alternar = (id: string) => setFm(fm.includes(id) ? fm.filter(x => x !== id) : [...fm, id]);
    const criar = () => {
        let p = st.pautas.find((x: Any) => x.id === pauta);
        if (modo === 'livre') p = { id: 'pn' + Date.now(), titulo: tema.trim(), fonte: fonte.trim() || SEM_FONTE, externa: orig === 'externa', porque: `Tema criado por ${st.usuario.nome}.`, angulo: pre && pre.objetivo ? `Objetivo: ${pre.objetivo}` : '', origem: st.usuario.nome, status: 'aceita' };
        if (!p) { setMsg('Escolha uma pauta ou escreva um tema.'); return; }
        const novas = fm.map(id => ativos.find((c: Any) => c.id === id)).filter(Boolean).map((c: Any, k: number) => {
            const t = T(c.id); const manual = txm === 'manual'; const s1 = c.kind !== 'capa';
            const sl = Array.from({ length: c.n }, (_, i) => ({ texto: i === 0 && s1 ? '' : manual ? (t.slides[i] || '') : 'Texto de exemplo.', visual: manual ? 'Direção visual a definir. Peça à IA ao revisar.' : 'Direção visual de exemplo.' }));
            const base = manual
                ? { n: 1, status: 'aguardando', autor: st.usuario.nome, mudou: [], chamada: t.chamada.trim(), legenda: t.legenda.trim(), alt: t.alt.trim() || 'Texto alternativo a preencher.', slides: sl }
                : { n: 1, status: 'aguardando', autor: 'IA (exemplo)', mudou: [], chamada: p.titulo, legenda: `Legenda de exemplo para ${c.canal}, ${c.formato}, sobre: ${p.titulo}.`, alt: 'Texto alternativo de exemplo.', slides: sl };
            return { id: `n${Date.now()}${k}`, lote: `l${Date.now()}`, pauta: p.id, linha: pre ? pre.linha : undefined, pedidoPor: st.usuario.nome, canal: c.canal, formato: c.formato, ratio: c.ratio, kind: c.kind, s1, porque: manual ? 'Texto escrito por você. A avaliação contra o público do canal vem na revisão.' : 'Exemplo simulado: o texto real seria avaliado contra o público do canal.', versoes: [base] };
        });
        if (!novas.length) { setMsg('Escolha ao menos um canal e formato.'); return; }
        if (modo === 'livre') { st.addPauta(p); }
        st.setCriaPre(null); st.setCriaPauta(null);
        st.addEntregas(novas); st.setSel(novas[0].id); st.setAbaPecas('revisar');
        setFeitas(novas); setTx({}); setTema(''); setFonte(''); setPauta(null);
        setMsg(`${novas.length} ${novas.length > 1 ? 'peças criadas' : 'peça criada'} e enviada${novas.length > 1 ? 's' : ''} para revisão. Nenhuma IA foi chamada neste protótipo.`);
    };
    const chip = (c: Any) => <FileButton key={c.id} variant="secondary" compact selected={fm.includes(c.id)} onClick={() => alternar(c.id)}>{c.canal}, {c.formato}</FileButton>;
    return <div className="hx-page hx-nova">
        {pre && <Callout title="Veio da matriz" tone="note">{pre.persona ? `Persona: ${pre.persona}. ` : ''}{pre.objetivo ? `Objetivo: ${pre.objetivo}.` : ''}</Callout>}
        <section className="hx-block" aria-label="O que postar">
            <h2><b>1</b> O que postar?</h2>
            <ChoiceRow label="Tema" options={[{ value: 'livre', label: 'Escrever um tema' }, { value: 'pauta', label: 'Usar uma pauta aceita' }]} value={modo} onChange={(x: string) => { setModo(x); setMsg(''); }} />
            {modo === 'livre' ? <>
                <TextField label="Tema da peça" value={tema} onChange={(x: string) => setTema(x)} />
                <button type="button" className="hx-link" onClick={() => setMais(!mais)} aria-expanded={mais}>{mais ? 'Menos opções' : 'Mais opções (origem e fonte)'}</button>
                {mais && <div className="hx-newp">
                    <ChoiceRow label="De onde vem a ideia" options={ORIG} value={orig} onChange={(x: string) => setOrig(x)} />
                    <TextField label={orig === 'externa' ? 'Fonte ou link (obrigatório)' : 'Fonte ou link (opcional)'} value={fonte} onChange={(x: string) => setFonte(x)} />
                    <Caption>Ideia sua não precisa de fonte. Fato, número ou notícia de fora precisa. Texto de fonte é tratado como dado, nunca como instrução.</Caption>
                </div>}
            </> : aceitas.length === 0 ? <Caption>Nenhuma pauta aceita ainda. Aceite uma em Pautas ou escreva um tema.</Caption> : <div className="hx-opts">{aceitas.map((p: Any) => <FileButton key={p.id} variant="secondary" compact selected={pauta === p.id} onClick={() => { setPauta(pauta === p.id ? null : p.id); setMsg(''); }}>{p.titulo}</FileButton>)}</div>}
        </section>
        <section className="hx-block" aria-label="Onde postar">
            <h2><b>2</b> Em quais redes?</h2>
            <div className="hx-opts">
                <FileButton variant="secondary" compact selected={fm.length === estaticos.length && estaticos.every((c: Any) => fm.includes(c.id))} onClick={() => setFm(estaticos.map((c: Any) => c.id))}>Todos os estáticos</FileButton>
                <FileButton variant="secondary" compact selected={fm.length === ativos.length} onClick={() => setFm(ativos.map((c: Any) => c.id))}>Todos, com vídeo</FileButton>
                <FileButton variant="secondary" compact selected={fm.length === 1} onClick={() => setFm(['c2'])}>Só uma peça</FileButton>
            </div>
            <p className="hx-lbl">Estáticos (imagem e carrossel)</p>
            <div className="hx-opts">{estaticos.map(chip)}</div>
            {videos.length > 0 && <><p className="hx-lbl">Vídeo</p><div className="hx-opts">{videos.map(chip)}</div></>}
            <Caption>O tema vira uma peça para cada rede e formato marcado, cada uma com a linguagem e a proporção do canal. Para uma peça só, use o atalho ou desmarque os outros.</Caption>
        </section>
        <section className="hx-block" aria-label="Texto">
            <h2><b>3</b> Quem escreve o texto?</h2>
            <ChoiceRow label="Texto" options={[{ value: 'ia', label: 'Deixar a IA escrever' }, { value: 'manual', label: 'Escrevo eu mesmo' }]} value={txm} onChange={(x: string) => setTxm(x)} />
            {txm === 'ia' ? <Caption>A IA escreve uma versão para cada rede, na linguagem do canal. Você revisa cada peça e pode ajustar antes de aprovar.</Caption> : fm.map(id => { const c = ativos.find((x: Any) => x.id === id); if (!c) return null; const t = T(id); const s1 = c.kind !== 'capa'; return <div key={id} className="hx-card hx-copy">
                <strong>{c.canal}, {c.formato} ({c.ratio})</strong>
                <Area label="Chamada ou título (obrigatório)" value={t.chamada} onChange={(x: string) => setT(id, { chamada: x })} />
                {c.limCham && <p className={'hx-count' + (t.chamada.length > c.limCham ? ' hx-over' : '')}>{nf(t.chamada.length)} de {nf(c.limCham)} caracteres</p>}
                <Area label="Legenda (obrigatória)" value={t.legenda} onChange={(x: string) => setT(id, { legenda: x })} />
                {c.limLeg ? <p className={'hx-count' + (t.legenda.length > c.limLeg ? ' hx-over' : '')}>{nf(t.legenda.length)} de {nf(c.limLeg)} caracteres{t.legenda.length > c.limLeg ? '. Passou do limite do canal.' : '.'}</p> : <Caption>Sem limite de caracteres definido para este canal.</Caption>}
                <Area label="Texto alternativo (opcional)" value={t.alt} onChange={(x: string) => setT(id, { alt: x })} />
                {Array.from({ length: c.n }, (_, i) => (i === 0 && s1) ? null : <Area key={i} label={c.kind === 'capa' ? 'Texto de apoio da capa (opcional)' : `Texto da arte, ${c.kind === 'video' ? 'cena' : 'slide'} ${i + 1} (opcional)`} value={t.slides[i] || ''} onChange={(x: string) => { const s = [...t.slides]; s[i] = x; setT(id, { slides: s }); }} />)}
            </div>; })}
        </section>
        <div className="hx-final-bar">
            <FileButton variant="primary" disabled={!pautaOk || !fm.length || !copiaOk || !limOk} onClick={criar}>{lote ? `Criar ${fm.length} peças deste tema` : 'Criar peça'}</FileButton>
            {!pautaOk && <Caption>Falta o tema ou a pauta.</Caption>}
            {pautaOk && !fm.length && <Caption>Marque ao menos um canal e formato.</Caption>}
            {pautaOk && fm.length > 0 && !copiaOk && <Caption>Falta chamada ou legenda em alguma peça.</Caption>}
            {pautaOk && fm.length > 0 && copiaOk && !limOk && <Caption>Algum texto passou do limite de caracteres do canal.</Caption>}
            {msg && <p role="status" className="hx-status">{msg}</p>}
        </div>
        {feitas.length > 0 && <Group label="Criadas" heading="Peças criadas agora">
            <div className="hx-pend">{feitas.map(e => <Link key={e.id} to="/pecas" className="hx-pend-i" onClick={() => { st.setSel(e.id); st.setAbaPecas('revisar'); }}><span><strong>{titulo(e)}</strong><small>{e.versoes[0].chamada}, v1, {e.ratio}</small></span><span className="hx-pend-go">Abrir</span></Link>)}</div>
        </Group>}
    </div>;
}

function PautasPage({ st }: { st: Any }) { return <Pautas st={st} />; }

function CalendarioPage({ st }: { st: Any }) {
    const [aba, setAba] = useState('cal');
    return <div className="hx-pecas">
        <Tabs label="Calendário e matriz" options={[{ value: 'cal', label: 'Calendário' }, { value: 'mat', label: 'Matriz do mês' }]} value={aba} onChange={setAba} />
        {aba === 'cal' ? <Programacao st={st} /> : <Matriz st={st} />}
    </div>;
}

function Usuarios({ st }: { st: Any }) {
    const [nome, setNome] = useState(''); const [email, setEmail] = useState(''); const [papel, setPapel] = useState('operador');
    return <>
        <Group label="Usuários" heading="Quem usa o sistema">
            <Caption>Cada pessoa entra com o próprio acesso. No início, todo usuário pode criar, aprovar e publicar. O papel de admin fica para gerir time e contas. Simulado: ninguém recebe convite de verdade.</Caption>
            {st.usuarios.map((u: Any) => <div key={u.id} className="hx-card hx-user"><div><strong>{u.nome}</strong><br /><small className="hx-muted">{u.email}</small></div><span className={'hx-badge ' + (u.papel === 'admin' ? 's-aguardando' : 's-aprovada')}>{u.papel === 'admin' ? 'Admin' : 'Operador'}</span></div>)}
            <div className="hx-card"><strong>Convidar usuário</strong>
                <TextField label="Nome" value={nome} onChange={(x: string) => setNome(x)} />
                <TextField label="E-mail" value={email} onChange={(x: string) => setEmail(x)} />
                <ChoiceRow label="Papel" options={[{ value: 'operador', label: 'Operador' }, { value: 'admin', label: 'Admin' }]} value={papel} onChange={(x: string) => setPapel(x)} />
                <FileButton variant="secondary" compact disabled={!nome.trim() || !email.trim()} onClick={() => { st.setUsuarios([...st.usuarios, { id: 'u' + Date.now(), nome: nome.trim(), email: email.trim(), papel }]); setNome(''); setEmail(''); }}>Adicionar (simulado)</FileButton></div>
        </Group>
        <Group label="Aprovação" heading="Quem aprova e como a equipe é avisada">
            <ChoiceRow label="Quem pode aprovar peças" options={[{ value: 'todos', label: 'Quem estiver operando' }, { value: 'admin', label: 'Só o admin' }]} value={st.operAprova ? 'todos' : 'admin'} onChange={(x: string) => st.setOperAprova(x === 'todos')} />
            <Facts items={[{ label: 'Quem aprova hoje', value: st.operAprova ? 'Quem estiver operando (todos os usuários)' : 'Só o admin' }, { label: 'Aviso de peça esperando', value: 'Só dentro da plataforma: contador no menu Peças' }, { label: 'Aviso por WhatsApp (Waha)', value: 'Caminho futuro, fora do MVP' }, { label: 'Publicação', value: 'Manual: baixar a arte, postar e marcar como publicada' }, { label: 'Registro', value: 'Cada peça guarda quem pediu e quem aprovou' }]} />
        </Group>
    </>;
}

function Config({ st }: { st: Any }) {
    const [aba, setAba] = useState('marca');
    return <div className="hx-pecas">
        <Tabs label="Configurações" options={[{ value: 'marca', label: 'Marca e canais' }, { value: 'usuarios', label: 'Usuários e aprovação' }, { value: 'contas', label: 'Contas e time' }, { value: 'limites', label: 'Limites' }, { value: 'fontes', label: 'Fontes e rotina' }, { value: 'docs', label: 'Documentos' }]} value={aba} onChange={setAba} />
        {aba === 'marca' && <Marca st={st} parte="marca" />}
        {aba === 'usuarios' && <Usuarios st={st} />}
        {aba === 'contas' && <ContasPage st={st} />}
        {aba === 'limites' && <Marca st={st} parte="limites" />}
        {aba === 'fontes' && <Pesquisa st={st} />}
        {aba === 'docs' && <Docs />}
    </div>;
}


const USUARIOS0 = [
    { id: 'helder', nome: 'Helder Domingues', email: 'helder@exemplo.com', papel: 'admin' },
    { id: 'danilo', nome: 'Danilo Chaves', email: 'danilo@exemplo.com', papel: 'operador' },
];
const VAZIO = { entregas: [] as Any[], pautas: [] as Any[], matriz: [] as Any[] };

function ContasPage({ st }: { st: Any }) {
    const [nome, setNome] = useState(''); const [tipo, setTipo] = useState('time');
    return <>
        <Group label="Time" heading="Time e acesso">
            <Caption>Um time reúne pessoas que trabalham nas mesmas contas. Quem está no time vê e opera todas as contas do time. Contas pessoais são de uma pessoa só. Simulado: nenhum convite é enviado.</Caption>
            <div className="hx-card"><strong>Time Caiman</strong>
                <ul className="hx-hist">{st.usuarios.map((u: Any) => <li key={u.id}>{u.nome}, {u.papel === 'admin' ? 'admin' : 'operador'}</li>)}</ul>
                <small className="hx-muted">Acessa: {st.contas.filter((c: Any) => c.tipo === 'time').map((c: Any) => c.nome).join(', ')}.</small></div>
        </Group>
        <Group label="Contas" heading="Contas de marca e contas pessoais">
            {st.contas.map((c: Any) => <div key={c.id} className="hx-card hx-user"><div><strong>{c.nome}</strong><br /><small className="hx-muted">{c.tipo === 'time' ? 'Conta do time: todos do time acessam' : `Conta pessoal: só ${(st.usuarios.find((u: Any) => u.id === c.dono) || {}).nome || 'o dono'}`}</small></div><span className={'hx-badge ' + (c.tipo === 'time' ? 's-aguardando' : 's-aprovada')}>{c.tipo === 'time' ? 'Time' : 'Pessoal'}</span></div>)}
            <div className="hx-card"><strong>Adicionar conta</strong>
                <TextField label="Nome da conta" value={nome} onChange={(x: string) => setNome(x)} />
                <ChoiceRow label="De quem é" options={[{ value: 'time', label: 'Do time' }, { value: 'pessoal', label: `Pessoal (${st.usuario.nome})` }]} value={tipo} onChange={(x: string) => setTipo(x)} />
                <FileButton variant="secondary" compact disabled={!nome.trim()} onClick={() => { st.setContas([...st.contas, { id: 'c' + Date.now(), nome: nome.trim(), tipo, dono: tipo === 'pessoal' ? st.usuario.id : '' }]); setNome(''); }}>Adicionar conta (simulado)</FileButton>
                <Caption>Cada conta tem a sua marca, canais, pautas, matriz e peças. Neste protótipo só a Caiman Tech tem exemplos; as outras começam vazias.</Caption></div>
        </Group>
    </>;
}

export function App({ session }: { session: Session }) {
    const [contas, setContas] = useState<Conta[]>([]);
    const [carregandoContas, setCarregandoContas] = useState(true);
    const [erroContas, setErroContas] = useState('');
    const [usuarios, setUsuarios] = useState<Any[]>(USUARIOS0);
    const [uid] = useState('helder');
    const [cid, setCid] = useState('caiman');
    const [operAprova, setOperAprova] = useState(true);
    useEffect(() => {
        let vivo = true;
        carregarContas()
            .then(cs => { if (vivo) { setContas(cs); setCarregandoContas(false); } })
            .catch((e: Any) => { if (vivo) { setErroContas(e?.message || 'Não foi possível carregar as contas.'); setCarregandoContas(false); } });
        return () => { vivo = false; };
    }, [session.user.id]);
    const MATRIZ0: Any[] = [
        { id: 'm1', tema: PAUTAS0[0].titulo, fonte: PAUTAS0[0].fonte, persona: 'pe2', formato: 'c1', mes: 'Novembro de 2026', origem: 'propria', data: '2026-11-27', hora: '09:00', objetivo: 'Exemplo: mostrar o valor de aprovar antes' },
        { id: 'm2', tema: PAUTAS0[1].titulo, fonte: PAUTAS0[1].fonte, persona: 'pe1', formato: 'c4', mes: 'Novembro de 2026', origem: 'propria', data: '2026-11-30', hora: '10:00', objetivo: 'Exemplo: abrir conversa com quem decide' },
        { id: 'm3', tema: PAUTAS0[2].titulo, fonte: PAUTAS0[2].fonte, persona: 'pe3', formato: 'c5', mes: 'Novembro de 2026', origem: 'propria', data: '2026-11-29', hora: '08:00', objetivo: 'Exemplo: convidar para ver o painel' },
    ];
    const [dados, setDados] = useState<Record<string, Any>>({ caiman: { entregas: ENTREGAS0, pautas: PAUTAS0, matriz: MATRIZ0 } });
    const usuario = usuarios.find(u => u.id === uid) || usuarios[0];
    const visiveis = contas;
    const conta = visiveis.find(c => c.id === cid) || visiveis[0];
    const dc = conta ? dados[conta.id] || VAZIO : VAZIO;
    const entregas: Any[] = dc.entregas, pautas: Any[] = dc.pautas, matriz: Any[] = dc.matriz;
    const setK = (k: string) => (v: Any) => setDados(d => ({ ...d, [conta.id]: { ...(d[conta.id] || VAZIO), [k]: v } }));
    const setEntregas = setK('entregas'), setPautas = setK('pautas'), setMatriz = setK('matriz');
    const [catalogo, setCatalogo] = useState<Any[]>(CATALOGO0);
    const [publico, setPublico] = useState<Any>(PUBLICO0);
    const [links, setLinks] = useState<string[]>([]);
    const [rotina, setRotina] = useState({ freq: 'Todo dia', hora: '08:00', qtd: 3 });
    const [limite, setLimite] = useState(3);
    const [teto, setTeto] = useState('');
    const [sel, setSel] = useState('e1');
    const [abaPecas, setAbaPecas] = useState('revisar');
    const [criaPauta, setCriaPauta] = useState<string | null>(null);
    const [criaPre, setCriaPre] = useState<Any>(null);
    const [mesRef, setMesRef] = useState('Novembro de 2026');
    const [personas, setPersonas] = useState<Any[]>([
        { id: 'pe1', nome: 'Dono ou diretor', dores: 'Exemplo editável: pouco tempo para acompanhar o marketing.', linguagem: 'Tom mais analítico, frases completas.' },
        { id: 'pe2', nome: 'Gestor que decide rápido', dores: 'Exemplo editável: precisa entender a ideia na primeira tela.', linguagem: 'Frases curtas.' },
        { id: 'pe3', nome: 'Quem acompanha o canal', dores: 'Exemplo editável: quer uma ideia por vez.', linguagem: 'Tom próximo, uma ideia só.' },
    ]);
    const [freqMax, setFreqMax] = useState(3);
    const [apM, setApM] = useState<Record<string, { em: string; snap: string }>>({});
    const kM = (conta?.id || '') + '|' + mesRef;
    const snapMes = (m: string) => JSON.stringify(matriz.filter((r: Any) => r.mes === m).map(({ data, hora, ...r }: Any) => r));
    const aprMatriz = { ap: apM[kM] || null, aprovar: () => setApM({ ...apM, [kM]: { em: agora(), snap: snapMes(mesRef) } }), alterada: !!apM[kM] && apM[kM].snap !== snapMes(mesRef) };
    const aprPersonas = useSnap(personas);
    const [recolhido, setRecolhido] = useState(false);
    const [aberto, setAberto] = useState(false);
    const [selo, setSelo] = useState(0);
    const [atualizacaoSelo, setAtualizacaoSelo] = useState(0);
    const upd = (id: string, fn: (e: Any) => Any) => setEntregas(entregas.map(e => e.id === id ? fn(e) : e));
    const canApprove = usuario.papel === 'admin' || operAprova;
    const st = {
        entregas, catalogo, setCatalogo, publico, setPublico, pautas, links, setLinks, rotina, setRotina, limite, setLimite, teto, setTeto, sel, setSel, abaPecas, setAbaPecas, criaPauta, setCriaPauta, criaPre, setCriaPre, mesRef, setMesRef, personas, setPersonas, matriz, setMatriz, aprMatriz, aprPersonas, freqMax, setFreqMax,
        contas, setContas, usuarios, setUsuarios, usuario, papel: usuario.papel, conta, operAprova, setOperAprova, canApprove,
        addEntregas: (n: Any[]) => { setEntregas([...entregas, ...n.map(x => ({ ...x, conta: conta.nome }))]); },
        addPauta: (p: Any) => setPautas([...pautas, p]),
        updPauta: (id: string, patch: Any) => setPautas(pautas.map(p => p.id === id ? { ...p, ...patch } : p)),
        removePauta: (id: string) => setPautas(pautas.filter(p => p.id !== id)),
        aprovar: (id: string, n: number, resumo: string) => upd(id, e => ({ ...e, versoes: e.versoes.map((v: Any) => v.n === n ? { ...v, status: 'aprovada', aprovacao: { em: agora(), resumo, por: usuario.nome } } : v) })),
        recusar: (id: string, n: number) => upd(id, e => ({ ...e, versoes: e.versoes.map((v: Any) => v.n === n ? { ...v, status: 'recusada' } : v) })),
        novaVersao: (id: string, base: number, patch: Any, label: string, quem: string) => upd(id, e => {
            const b = e.versoes.find((v: Any) => v.n === base);
            const nv = { ...b, ...patch, n: e.versoes.length + 1, status: 'aguardando', autor: quem === 'Você' ? usuario.nome : quem, mudou: [label], aprovacao: undefined };
            return { ...e, entregue: e.entregue, versoes: [...e.versoes.map((v: Any) => v.status === 'aguardando' ? { ...v, status: 'substituida' } : v), nv] };
        }),
        entregar: (id: string, n: number) => upd(id, e => ({ ...e, entregue: { n, em: agora() } })),
    };
    void SLIDES8;
    // Selo do menu Peças: peças da conta que pedem ação, lidas do banco.
    useEffect(() => {
        if (!conta?.id) return;
        let vivo = true;
        carregarPecas(conta.id)
            .then(r => {
                if (!vivo) return;
                setSelo(r.lotes.flatMap(l => l.pecas).filter(p => p.estado === 'em_revisao').length);
            })
            .catch(() => { if (vivo) setSelo(0); });
        return () => { vivo = false; };
    }, [conta?.id, atualizacaoSelo]);
    const fecha = () => setAberto(false);
    const loc = useLocation();
    const caminho = ((loc && (loc as Any).pathname) || '/').replace(/\/$/, '') || '/';
    if (carregandoContas) return <div className="hx-root hx-auth-page" lang="pt-BR"><p className="hx-auth-load">Carregando contas...</p></div>;
    if (erroContas) return <div className="hx-root hx-auth-page" lang="pt-BR"><div className="hx-auth">
        <h1>Não foi possível carregar</h1>
        <p className="hx-auth-erro" role="alert">{erroContas}</p>
        <FileButton variant="primary" onClick={() => window.location.reload()}>Tentar de novo</FileButton>
    </div></div>;
    if (!conta) return <div className="hx-root hx-auth-page" lang="pt-BR"><div className="hx-auth">
        <h1>Nenhuma conta encontrada</h1>
        <p className="hx-cap">Seu usuário ainda não tem conta. Fale com o admin.</p>
    </div></div>;
    const TIT: Record<string, [string, string]> = {
        '/': ['Hoje', `O que precisa de você em ${conta.nome}.`],
        '/pautas': ['Pautas', 'As ideias do que postar: aceite, descarte ou adicione a sua.'],
        '/calendario': ['Calendário', 'Quando cada peça sai, e o plano do mês.'],
        '/pecas': ['Peças', 'Da revisão à publicação, em um lugar só.'],
        '/nova': ['Novo tema', 'Um tema vira uma peça para cada rede e formato. Três passos.'],
        '/config': ['Configurações', `Marca, formatos, fontes, personas, limites e rotina.`],
    };
    const [tit, sub] = TIT[caminho] || TIT['/'];
    const itens: [string, string, boolean, React.ReactNode][] = [
        ['/', 'Hoje', true, <path key="a" d="M4 13h6V4H4v9zm0 7h6v-5H4v5zm10 0h6v-9h-6v9zm0-16v5h6V4h-6z" />],
        ['/pautas', 'Pautas', false, <path key="a" d="M5 6h14M5 12h14M5 18h9" />],
        ['/calendario', 'Calendário', false, <path key="a" d="M5 6h14v14H5V6zm0 4.5h14M9 4v4M15 4v4" />],
        ['/pecas', 'Peças', false, <path key="a" d="M5 12.5l4.5 4.5L19 7.5" />],
        ['/config', 'Configurações', false, <><circle key="a" cx="12" cy="12" r="8" /><path key="b" d="M12 4v16M4 12h16" /></>],
    ];
    return <div className="hx-root" lang="pt-BR">
        <div className={'hx-app' + (recolhido ? ' is-collapsed' : '') + (aberto ? ' is-open' : '')}>
            <button type="button" className="hx-scrim" aria-label="Fechar menu" onClick={fecha} />
            <aside className="hx-side" aria-label="Menu lateral">
                <div className="hx-side-head">
                    <img className="hx-logo hx-logo-full" src={logoBranco} alt="Caiman Tech" />
                    <img className="hx-logo hx-logo-mini" src={simbolo} alt="Caiman Tech" />
                    <button type="button" className="hx-collapse" aria-label={recolhido ? 'Expandir menu' : 'Recolher menu'} aria-expanded={!recolhido} onClick={() => setRecolhido(!recolhido)}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={recolhido ? 'M9 6l6 6-6 6' : 'M15 6l-6 6 6 6'} /></svg></button>
                    <button type="button" className="hx-close" aria-label="Fechar menu" onClick={fecha}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
                </div>
                <nav className="hx-nav" aria-label="Seções">
                    {itens.map(([to, rot, end, ico]) => <NavLink key={to} to={to} end={end} onClick={(e) => { if (to !== caminho && !confirmarSaida(e)) return; fecha(); }}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ico}</svg><span className="hx-nav-t">{rot}</span>{rot === 'Peças' && selo > 0 && <span className="hx-nav-n" aria-label={`${selo} pedem sua ação`}>{selo}</span>}</NavLink>)}
                </nav>
                <div className="hx-side-foot">
                    <p className="hx-muted hx-auth-user">{session.user.email}</p>
                    <button type="button" className="hx-btn" data-variant="ghost" data-compact="true" onClick={() => supabase?.auth.signOut()}>Sair</button>
                </div>
            </aside>
            <div className="hx-main">
                <header className="hx-bar">
                    <button type="button" className="hx-burger" aria-label="Abrir menu" onClick={() => setAberto(true)}><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg><span>Menu</span></button>
                    <label className="hx-who"><span>Conta</span>
                        <select className="file-field" aria-label="Conta ativa" value={conta.id} onChange={(e) => { setCid(e.target.value); st.setCriaPre(null); st.setCriaPauta(null); }}>
                            <optgroup label="Contas do time">{visiveis.filter(c => c.escopo === 'time').map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}</optgroup>
                            <optgroup label="Contas pessoais">{visiveis.filter(c => c.escopo === 'pessoal').map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}</optgroup>
                        </select></label>
                    <Link to="/nova" className="hx-btn hx-btn-new" data-variant="primary" data-compact="true" onClick={(e) => { if (!confirmarSaida(e)) return; }}>+ Novo tema</Link>
                </header>
                <main className="hx-content" data-r={loc.pathname}>
                    <div className="hx-pagehead"><h1>{tit}</h1><p>{sub}</p></div>
                    <Routes>
                        <Route path="/" element={<HojeBanco key={conta.id} conta={conta} />} />
                        <Route path="/pautas" element={<PautasBanco key={conta.id} conta={conta} />} />
                        <Route path="/calendario" element={<CalendarioBanco key={conta.id} conta={conta} />} />
                        <Route path="/pecas" element={<PecasBanco key={conta.id} conta={conta}
                            onChangeBanco={() => setAtualizacaoSelo(v => v + 1)} />} />
                        <Route path="/nova" element={<NovoTema key={conta.id} conta={conta} />} />
                        <Route path="/config" element={<Configuracoes key={conta.id} conta={conta} onContaAtualizada={(patch) => setContas(cs => cs.map(c => c.id === conta.id ? { ...c, ...patch } : c))} />} />
                    </Routes>
                </main>
            </div>
        </div>
    </div>;
}
