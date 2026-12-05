import { describe, expect, it } from 'vitest';
import {
  COLUNAS_JOB, aprovarConceito, carregarProgresso, criarCicloGeracao, erroDeTeto,
  erroRpc, estadoJob, etapasLote, mensagemSeguraErro, podeMostrarPortao,
  precisaContinuar, recusarConceito,
} from './progressoLote';
import type { JobLote, ProgressoLote } from './progressoLote';

const AGORA = new Date('2026-12-04T12:00:00Z').getTime();

function job(patch: Partial<JobLote> = {}): JobLote {
  return {
    id: 'j1', tipo: 'gerar_texto', status: 'pendente', entrada: {}, erro: null,
    peca_id: 'p1', versao_id: 'v1', lote_id: 'l1', tentativas: 0, max_tentativas: 3,
    executar_apos: null, iniciado_em: null, criado_em: '2026-12-04T10:00:00Z',
    terminado_em: null, ...patch,
  };
}

function lote(patch: Record<string, unknown> = {}) {
  return {
    id: 'l1', peca_ancora_id: 'p1', conceito_aprovado_em: null,
    visual_aprovado_em: null, tentativas_visual: 0, visual_ref_path: null, ...patch,
  };
}

function progresso(jobs: JobLote[], lotePatch: Record<string, unknown> = {}): ProgressoLote {
  return { lote: lote(lotePatch), jobs, gastoCentavos: null };
}

// Fake do supabase: registra os selects e devolve as linhas combinadas.
function fakeDb(p: ProgressoLote) {
  const selects: [string, string][] = [];
  const db = {
    from(t: string) {
      const q: any = {
        select(cols: string) { selects.push([t, cols]); return q; },
        eq() { return q; },
        order() { return q; },
        maybeSingle() {
          if (t === 'lotes') return Promise.resolve({ data: p.lote, error: null });
          if (t === 'v_lote_progresso') return Promise.resolve({ data: { gasto_centavos: p.gastoCentavos }, error: null });
          return Promise.resolve({ data: null, error: null });
        },
        then(resolve: any, reject: any) {
          const resposta = t === 'jobs'
            ? { data: p.jobs, error: null }
            : { data: [], error: null };
          return Promise.resolve(resposta).then(resolve, reject);
        },
      };
      return q;
    },
  };
  return { db, selects };
}

describe('estadoJob', () => {
  it('traduz pendente, rodando e ok', () => {
    expect(estadoJob(job(), AGORA)).toBe('Na fila');
    expect(estadoJob(job({ status: 'rodando' }), AGORA)).toBe('Gerando agora');
    expect(estadoJob(job({ status: 'ok' }), AGORA)).toBe('Pronto');
  });

  it('mostra erro final sem texto técnico', () => {
    expect(estadoJob(job({ status: 'erro' }), AGORA)).toBe('Falhou');
  });

  it('mostra nova tentativa quando o job temporário tem data futura', () => {
    expect(estadoJob(job({
      status: 'pendente', tentativas: 1,
      executar_apos: new Date(AGORA + 30_000).toISOString(),
    }), AGORA)).toBe('Nova tentativa em instantes');
  });

  it('sem data futura e com tentativa, continua na fila', () => {
    expect(estadoJob(job({ tentativas: 1 }), AGORA)).toBe('Na fila');
  });
});

describe('etapasLote', () => {
  it('calcula as cinco etapas na ordem', () => {
    const e = etapasLote(progresso([job({ status: 'ok' })]), AGORA);
    expect(e.map(x => x.titulo)).toEqual([
      '1 Texto', '2 Conceito', '3 Imagem do conceito', '4 Visual aprovado', '5 Outros formatos',
    ]);
    expect(e[0].estado).toBe('Pronto');
    expect(e[1].estado).toBe('Esperando aprovação');
    expect(e[4].estado).toBe('Fora do primeiro teste');
  });

  it('não mostra falha de um job antigo quando o conceito novo já deu certo', () => {
    const e = etapasLote(progresso([
      job({ id: 'j1', tipo: 'gerar_imagem', status: 'erro', entrada: { modo: 'conceito' }, criado_em: '2026-12-04T10:00:00Z' }),
      job({ id: 'j2', tipo: 'gerar_imagem', status: 'ok', entrada: { modo: 'conceito' }, criado_em: '2026-12-04T10:05:00Z' }),
    ], { conceito_aprovado_em: '2026-12-04T10:01:00Z' }), AGORA);
    expect(e[2].estado).toBe('Pronto');
  });
});

describe('carregarProgresso', () => {
  it('pede só as colunas liberadas de jobs, sem saida e sem *', async () => {
    const { db, selects } = fakeDb(progresso([job()], {}));
    const p = await carregarProgresso('l1', db as any);
    const jobsSelect = selects.find(([t]) => t === 'jobs')?.[1];
    expect(jobsSelect).toBe(COLUNAS_JOB);
    expect(jobsSelect).not.toContain('saida');
    expect(jobsSelect).not.toContain('*');
    expect(selects.find(([t]) => t === 'lotes')?.[1]).not.toContain('saida');
    expect(p.lote.id).toBe('l1');
  });
});

describe('portão do conceito', () => {
  it('só aparece com texto pronto e conceito não aprovado', () => {
    const p = progresso([job({ status: 'ok' })]);
    expect(podeMostrarPortao(p, 'p1', 'Chamada')).toBe(true);
    expect(podeMostrarPortao(p, 'p1', '')).toBe(false);
    expect(podeMostrarPortao(p, 'p2', 'Chamada')).toBe(false);
    expect(podeMostrarPortao(progresso([job({ status: 'ok' })], { conceito_aprovado_em: '2026-12-04T10:00:00Z' }), 'p1', 'Chamada')).toBe(false);
    expect(podeMostrarPortao(progresso([job({ status: 'pendente' })]), 'p1', 'Chamada')).toBe(false);
  });
});

describe('ações do portão', () => {
  it('aprova_conceito com o lote certo e depois invoca a geração', async () => {
    const ordem: string[] = [];
    const r = await aprovarConceito('l1', {
      rpc: async (fn, params) => { ordem.push(`${fn}:${params.p_lote_id}`); return { error: null }; },
      invocar: async () => { ordem.push('gerar'); return { ok: true, processados: 1 }; },
    });
    expect(r.ok).toBe(true);
    expect(ordem).toEqual(['aprovar_conceito:l1', 'gerar']);
  });

  it('recusa exige motivo e não chama o banco sem ele', async () => {
    let chamou = false;
    const r = await recusarConceito('l1', '   ', {
      rpc: async () => { chamou = true; return { error: null }; },
      invocar: async () => ({ ok: true, processados: 0 }),
    });
    expect(r.ok).toBe(false);
    expect(chamou).toBe(false);
  });
});

describe('mensagem de erro', () => {
  it('limita a 200 caracteres', () => {
    expect(mensagemSeguraErro('x'.repeat(300)).length).toBe(200);
  });

  it('troca texto parecido com chave', () => {
    expect(mensagemSeguraErro('falhou com AIzaSy segredo')).toBe('Erro interno de geração');
    expect(mensagemSeguraErro('Bearer abc')).toBe('Erro interno de geração');
    expect(mensagemSeguraErro('key=123')).toBe('Erro interno de geração');
  });

  it('reconhece falha por teto', () => {
    expect(erroDeTeto('O gasto passaria do teto do dia.')).toBe(true);
    expect(erroDeTeto('Falha de rede.')).toBe(false);
  });

  it('traduz erros de acesso e de formato', () => {
    expect(erroRpc('Você não tem acesso a esta conta.')).toBe('Você não tem acesso a esta conta.');
    expect(erroRpc('Um ou mais formatos não estão ativos nesta conta.')).toBe('Um ou mais formatos não estão ativos nesta conta.');
  });
});

describe('laço de invocação', () => {
  it('respeita 1 a cada 15 s e no máximo 6 invocações', () => {
    const ciclo = criarCicloGeracao();
    expect(ciclo.podeInvocar(0)).toBe(true);
    ciclo.registrar(0);
    expect(ciclo.podeInvocar(14_999)).toBe(false);
    expect(ciclo.podeInvocar(15_000)).toBe(true);
    for (let i = 1; i <= 5; i++) {
      ciclo.registrar(i * 15_000);
    }
    expect(ciclo.invocacoes).toBe(6);
    expect(ciclo.podeInvocar(10 * 60_000)).toBe(false);
  });

  it('só continua enquanto houver job pendente ou rodando', () => {
    expect(precisaContinuar(progresso([job({ status: 'pendente' })]))).toBe(true);
    expect(precisaContinuar(progresso([job({ status: 'rodando' })]))).toBe(true);
    expect(precisaContinuar(progresso([job({ status: 'ok' }), job({ id: 'j2', status: 'erro' })]))).toBe(false);
  });
});
