import { useCallback, useEffect, useRef, useState } from 'react';
import { iniciarGeracao } from './gerarFuncao';
import {
  assinaturaProgresso, carregarProgresso, criarCicloGeracao, etapasLote, precisaContinuar,
} from './progressoLote';
import type { ProgressoLote } from './progressoLote';
import { formatarReais } from './dinheiro';
import { Caption } from './ui';

const LIMITE_ACOMPANHAMENTO_MS = 3 * 60_000;

// Acompanha o lote aberto: consulta de 5 em 5 s e, se houver job na fila,
// invoca a geração no máximo 6 vezes, uma a cada 15 s.
export function useProgressoLote(loteId: string | null, pecaId: string, aoMudar?: () => void) {
  const [progresso, setProgresso] = useState<ProgressoLote | null>(null);
  const [erro, setErro] = useState('');
  const [erroInicio, setErroInicio] = useState('');
  const [acabou, setAcabou] = useState(false);
  const [invocando, setInvocando] = useState(false);
  const [rodada, setRodada] = useState(0);
  const aoMudarRef = useRef(aoMudar);
  aoMudarRef.current = aoMudar;
  const assinatura = useRef('');

  const aplicar = useCallback((p: ProgressoLote) => {
    setProgresso(p);
    const s = assinaturaProgresso(p);
    if (s !== assinatura.current) {
      assinatura.current = s;
      aoMudarRef.current?.();
    }
  }, []);

  useEffect(() => {
    if (!loteId) { setProgresso(null); return; }
    let vivo = true;
    const inicio = Date.now();
    const ciclo = criarCicloGeracao();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let souAncora: boolean | null = null;
    let emVoo = false;
    setAcabou(false);
    setInvocando(false);

    const tick = async () => {
      let p: ProgressoLote | null = null;
      try {
        p = await carregarProgresso(loteId);
        if (!vivo) return;
        aplicar(p);
        setErro('');
        if (souAncora === null) souAncora = p.lote.peca_ancora_id === pecaId;
      } catch (e: any) {
        if (vivo) setErro(e?.message || 'Não foi possível acompanhar a geração.');
      }
      if (!vivo) return;
      if (p && !souAncora) return;
      if (p && precisaContinuar(p) && !emVoo && ciclo.podeInvocar(Date.now())) {
        ciclo.registrar(Date.now());
        emVoo = true;
        setInvocando(true);
        void iniciarGeracao().then(r => {
          if (!vivo) return;
          setErroInicio(r.ok ? '' : (r.motivo || ''));
          emVoo = false;
          setInvocando(false);
        }).catch(() => {
          if (!vivo) return;
          setErroInicio('');
          emVoo = false;
          setInvocando(false);
        });
      }
      if (!vivo) return;
      if (Date.now() - inicio >= LIMITE_ACOMPANHAMENTO_MS) {
        if (p && precisaContinuar(p)) setAcabou(true);
        return;
      }
      if (p && !precisaContinuar(p)) return;
      timer = setTimeout(tick, 5000);
    };
    tick();
    return () => { vivo = false; if (timer) clearTimeout(timer); };
  }, [loteId, pecaId, aplicar, rodada]);

  const atualizar = useCallback(() => {
    setAcabou(false);
    setErroInicio('');
    setRodada(v => v + 1);
  }, []);

  return { progresso, erro, erroInicio, acabou, invocando, atualizar };
}

export function EtapasLote({ progresso }: { progresso: ProgressoLote }) {
  return <div className="hx-card">
    <strong>Andamento do tema</strong>
    <ul className="hx-hist">
      {etapasLote(progresso).map(e => <li key={e.titulo}>{e.titulo}: {e.estado}</li>)}
    </ul>
    {progresso.gastoCentavos != null && <Caption>Gasto do tema: R$ {formatarReais(progresso.gastoCentavos)}</Caption>}
  </div>;
}
