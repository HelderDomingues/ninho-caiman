import { describe, expect, it } from 'vitest';
import {
  COLUNAS_JOB, aprovarConceito, carregarProgresso, criarCicloGeracao, erroDeTeto,
  erroRpc, estadoImagem, estadoJob, etapasLote, gerarImagemPeca,
  limiteVersoesAtingido, mensagemSeguraErro, pedirAjustePeca, podeAprovarPeca, podeMostrarPortao,
  precisaContinuar, recusarConceito, repetirEtapa,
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
    ], { conceito_aprovado_em: '2026-12-04T10:01:00Z' }), AGORA, 'account/p1/v1/arte.jpg');
    expect(e[2].estado).toBe('Pronta');
  });

  it('não marca imagem pronta pelo job se a versão não tem arquivo', () => {
    const p = progresso([job({ tipo: 'gerar_imagem', status: 'ok', entrada: { modo: 'conceito' } })], {
      conceito_aprovado_em: '2026-12-04T10:01:00Z',
    });
    expect(etapasLote(p, AGORA, '').find(e => e.titulo === '3 Imagem do conceito')?.estado).toBe('Falhou');
    expect(etapasLote(p, AGORA, 'account/peca/v1/arte.jpg').find(e => e.titulo === '3 Imagem do conceito')?.estado).toBe('Pronta');
  });

  it('texto manual pula a etapa e libera aprovação do conceito', () => {
    const e = etapasLote(progresso([]), AGORA, '', true);
    expect(e[0].estado).toBe('Pulado (manual)');
    expect(e[1].estado).toBe('Esperando aprovação');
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

  it('texto manual pode aprovar o conceito sem job de texto', () => {
    const p = progresso([]);
    expect(podeMostrarPortao(p, 'p1', 'Chamada', 'v1', true)).toBe(true);
    expect(podeMostrarPortao(p, 'p1', '', 'v1', true)).toBe(false);
  });

  it('não usa o job de texto antigo para liberar o conceito da versão nova', () => {
    const p = progresso([job({ status: 'ok', versao_id: 'v1' })]);
    expect(podeMostrarPortao(p, 'p1', 'Chamada nova', 'v2')).toBe(false);
    expect(podeMostrarPortao(p, 'p1', 'Chamada', 'v1')).toBe(true);
  });

  it('conceito reaberto pode voltar à aprovação usando o texto preservado', () => {
    const p = progresso([job({ status: 'ok', versao_id: 'v1' })]);
    expect(podeMostrarPortao(p, 'p1', 'Chamada preservada', 'v2', false, true)).toBe(true);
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

describe('geração da imagem da versão', () => {
  it('pede imagem da versão selecionada e inicia a fila', async () => {
    const ordem: string[] = [];
    const r = await gerarImagemPeca('l1', 'p1', 'v3', {
      rpc: async (fn, params) => { ordem.push(`${fn}:${params.p_versao_id}`); return { error: null }; },
      invocar: async () => { ordem.push('gerar'); return { ok: true, processados: 1 }; },
    });
    expect(r.ok).toBe(true);
    expect(ordem).toEqual(['aprovar_conceito:v3', 'gerar']);
  });
});

describe('intervenção na etapa', () => {
  it('repete exatamente o job escolhido', async () => {
    const chamadas: unknown[] = [];
    await repetirEtapa('job-imagem', {
      rpc: async (fn, params) => { chamadas.push([fn, params]); return { error: null }; },
      invocar: async () => ({ ok: true, processados: 1 }),
    });
    expect(chamadas).toEqual([['repetir_etapa', { p_id: 'job-imagem' }]]);
  });
});

describe('estado real da imagem', () => {
  it('só mostra pronta quando existe arquivo', () => {
    expect(estadoImagem('pecas/p1/v1.jpg', job({ status: 'ok' }))).toBe('Pronta');
    expect(estadoImagem('', job({ status: 'ok' }))).toBe('Falhou');
    expect(estadoImagem('', undefined)).toBe('Não gerada');
    expect(estadoImagem('', job({ status: 'rodando' }))).toBe('Gerando');
  });
});

describe('alvo do ajuste', () => {
  it('ajuste de texto usa só a RPC de texto', async () => {
    const chamadas: string[] = [];
    await pedirAjustePeca('texto', 'l1', 'p1', 'Troque a chamada', {
      rpc: async (fn) => { chamadas.push(fn); return { error: null }; },
      invocar: async () => { chamadas.push('fila'); return { ok: true, processados: 1 }; },
    });
    expect(chamadas).toEqual(['pedir_ajuste_peca', 'fila']);
  });

  it('ajuste de imagem usa só a RPC de imagem e inicia a fila', async () => {
    const chamadas: string[] = [];
    await pedirAjustePeca('imagem', 'l1', 'p1', 'Mesa organizada', {
      rpc: async (fn, params) => { chamadas.push(`${fn}:${params.p_alvo}`); return { error: null }; },
      invocar: async () => { chamadas.push('fila'); return { ok: true, processados: 1 }; },
    });
    expect(chamadas).toEqual(['outro_conceito_visual:imagem', 'fila']);
  });

  it('ajuste de conceito reabre a etapa sem regerar texto ou imagem', async () => {
    const chamadas: string[] = [];
    await pedirAjustePeca('conceito', 'l1', 'p1', 'Rever a direção', {
      rpc: async (fn) => { chamadas.push(fn); return { error: null }; },
      invocar: async () => { chamadas.push('fila'); return { ok: true, processados: 1 }; },
    });
    expect(chamadas).toEqual(['reabrir_conceito']);
  });
});

describe('chave do limite de versões', () => {
  it('não bloqueia a 4ª versão por padrão e bloqueia quando a chave está ligada', () => {
    expect(limiteVersoesAtingido(false, 3, 3)).toBe(false);
    expect(limiteVersoesAtingido(false, 4, 3)).toBe(false);
    expect(limiteVersoesAtingido(true, 2, 3)).toBe(false);
    expect(limiteVersoesAtingido(true, 3, 3)).toBe(true);
  });
});

describe('aprovação exige imagem', () => {
  it('bloqueia peça sem arquivo e libera quando a imagem existe', () => {
    const versao = { id: 'v1', status: 'aguardando' };
    expect(podeAprovarPeca('em_revisao', versao, versao, true, false)).toBe(false);
    expect(podeAprovarPeca('em_revisao', versao, versao, true, true)).toBe(true);
    expect(podeAprovarPeca('em_revisao', versao, versao, false, false)).toBe(true);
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
