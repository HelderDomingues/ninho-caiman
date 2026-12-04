import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import type { Conta } from './contas';
import { carregarPecas } from './dados';
import { Caption, FileButton } from './ui';

export function CalendarioBanco({ conta }: { conta: Conta }) {
  const hoje = new Date();
  const [ano] = useState(hoje.getFullYear());
  const [mes] = useState(hoje.getMonth());
  const [pecas, setPecas] = useState<any[]>([]);
  const [pautas, setPautas] = useState<any[]>([]);
  const [linhas, setLinhas] = useState<any[]>([]);
  const [aba, setAba] = useState('cal');
  const [erro, setErro] = useState('');

  useEffect(() => {
    let vivo = true;
    const mesRef = `${ano}-${String(mes + 1).padStart(2, '0')}-01`;
    Promise.all([
      carregarPecas(conta.id),
      supabase!.from('pautas').select('id,titulo,status,criado_em').eq('account_id', conta.id),
      supabase!.from('matriz_meses').select('id,mes,status,matriz_linhas(tema,data_publicacao,hora_publicacao,formato_id)').eq('account_id', conta.id).eq('mes', mesRef).maybeSingle(),
    ]).then(([p, pa, m]) => {
      if (!vivo) return;
      setPecas(p.lotes.flatMap((l: any) => l.pecas));
      setPautas(pa.data || []);
      setLinhas(m.data?.matriz_linhas || []);
    }).catch((e: any) => { if (vivo) setErro(e?.message || 'Não foi possível carregar.'); });
    return () => { vivo = false; };
  }, [conta.id, ano, mes]);

  const dias = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
  const inicio = (new Date(Date.UTC(ano, mes, 1)).getUTCDay() + 6) % 7;
  const cel: (number | null)[] = [...Array(inicio).fill(null), ...Array.from({ length: dias }, (_, i) => i + 1)];
  while (cel.length % 7) cel.push(null);
  const iso = (d: number) => `${ano}-${String(mes + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const noMes = (d: string | null) => !!d && d.startsWith(`${ano}-${String(mes + 1).padStart(2, '0')}-`);
  const comData = pecas.filter(p => noMes(p.data_publicacao));
  const pautasMes = pautas.filter(p => noMes(String(p.criado_em).slice(0, 10)));

  return <div className="hx-page hx-wide">
    <div className="hx-tabs" role="tablist" aria-label="Calendário e matriz">
      <button type="button" role="tab" className={'hx-tab' + (aba === 'cal' ? ' is-on' : '')} aria-selected={aba === 'cal'} onClick={() => setAba('cal')}>Calendário</button>
      <button type="button" role="tab" className={'hx-tab' + (aba === 'mat' ? ' is-on' : '')} aria-selected={aba === 'mat'} onClick={() => setAba('mat')}>Matriz do mês</button>
    </div>
    {erro && <p role="alert" className="hx-auth-erro">{erro}</p>}
    {aba === 'cal' && <>
      <Caption>Peças com data planejada e pautas criadas neste mês. A publicação continua manual.</Caption>
      <div className="hx-cal" role="table" aria-label="Calendário do mês">
        {['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map(d => <span key={d} className="hx-cal-h">{d}</span>)}
        {cel.map((d, k) => <div key={k} className={'hx-cal-c' + (d ? '' : ' is-empty')}>
          {d && <b>{d}</b>}
          {d && comData.filter(p => p.data_publicacao === iso(d)).map(p => <span key={p.id} className="hx-cal-i">{p.hora_publicacao || ''} Peça</span>)}
          {d && pautasMes.filter(p => String(p.criado_em).slice(0, 10) === iso(d)).map(p => <span key={p.id} className="hx-cal-i">{p.titulo}</span>)}
        </div>)}
      </div>
      {comData.length === 0 && pautasMes.length === 0 && <div className="hx-card hx-empty"><p>Nada com data neste mês ainda.</p></div>}
    </>}
    {aba === 'mat' && <>
      <Caption>Linhas do plano do mês. A matriz é editada no passo 7.</Caption>
      {linhas.length === 0 ? <div className="hx-card hx-empty"><p>Nenhuma linha na matriz deste mês.</p></div>
        : <div className="hx-tablewrap"><table className="hx-table"><thead><tr><th>Tema</th><th>Data</th><th>Hora</th></tr></thead>
          <tbody>{linhas.map((l, i) => <tr key={i}><td>{l.tema}</td><td>{l.data_publicacao || 'Sem data'}</td><td>{l.hora_publicacao || ''}</td></tr>)}</tbody>
        </table></div>}
    </>}
  </div>;
}


