import { supabase } from './supabase';
import type { ResultadoInvocacao } from './gerarFuncao';

export type JobLote = {
  id: string;
  tipo: string;
  status: string;
  entrada: any;
  erro: string | null;
  peca_id: string | null;
  versao_id: string | null;
  lote_id: string | null;
  tentativas: number;
  max_tentativas: number;
  executar_apos: string | null;
  iniciado_em: string | null;
  criado_em: string;
  terminado_em: string | null;
};

export type LoteProgresso = {
  id: string;
  peca_ancora_id: string | null;
  conceito_aprovado_em: string | null;
  visual_aprovado_em: string | null;
  tentativas_visual: number;
  visual_ref_path: string | null;
};

export type ProgressoLote = {
  lote: LoteProgresso;
  jobs: JobLote[];
  gastoCentavos: number | null;
};

export type Etapa = { titulo: string; estado: string };
export type DepsAcao = {
  rpc: (fn: string, params: Record<string, unknown>) => Promise<{ data?: any; error?: any }>;
  invocar: () => Promise<ResultadoInvocacao>;
};

// Colunas liberadas pela 0011. Nunca incluir saida.
export const COLUNAS_JOB =
  'id,tipo,status,entrada,erro,peca_id,versao_id,lote_id,tentativas,max_tentativas,executar_apos,iniciado_em,criado_em,terminado_em';
export const COLUNAS_LOTE =
  'id,peca_ancora_id,conceito_aprovado_em,visual_aprovado_em,tentativas_visual,visual_ref_path';

type Cliente = any;

export async function carregarProgresso(loteId: string, db: Cliente = supabase): Promise<ProgressoLote> {
  if (!db) throw new Error('Supabase não configurado.');
  const [lote, jobs, gasto] = await Promise.all([
    db.from('lotes').select(COLUNAS_LOTE).eq('id', loteId).maybeSingle(),
    db.from('jobs').select(COLUNAS_JOB).eq('lote_id', loteId).order('criado_em'),
    db.from('v_lote_progresso').select('gasto_centavos').eq('lote_id', loteId).maybeSingle(),
  ]);
  if (lote.error) throw new Error(lote.error.message || 'Não foi possível carregar o tema.');
  if (!lote.data) throw new Error('Tema não encontrado.');
  if (jobs.error) throw new Error(jobs.error.message || 'Não foi possível carregar os jobs.');
  return {
    lote: lote.data as LoteProgresso,
    jobs: (jobs.data || []) as JobLote[],
    gastoCentavos: gasto.error ? null : (gasto.data?.gasto_centavos ?? null),
  };
}

export function estadoJob(job: JobLote, agora = Date.now()): string {
  if (job.status === 'ok') return 'Pronto';
  if (job.status === 'erro') return 'Falhou';
  if (job.status === 'cancelado') return 'Cancelado';
  if (job.status === 'rodando') return 'Gerando agora';
  if (job.status === 'pendente') {
    const futuro = job.executar_apos ? new Date(job.executar_apos).getTime() > agora : false;
    return job.tentativas > 0 && futuro ? 'Nova tentativa em instantes' : 'Na fila';
  }
  return job.status;
}

// O job mais recente de cada tipo e modo. Um erro antigo não apaga um sucesso novo.
export function jobsAtuais(jobs: JobLote[]): JobLote[] {
  const mapa = new Map<string, JobLote>();
  for (const j of jobs) mapa.set(j.tipo + '|' + (j.entrada?.modo || ''), j);
  return [...mapa.values()];
}

export function precisaContinuar(p: ProgressoLote): boolean {
  return p.jobs.some(j => j.status === 'pendente' || j.status === 'rodando');
}

function estadoGrupo(jobs: JobLote[], agora: number): string {
  if (!jobs.length) return 'Aguardando';
  const atual = jobs[jobs.length - 1];
  return estadoJob(atual, agora);
}

export function etapasLote(p: ProgressoLote, agora = Date.now()): Etapa[] {
  const atuais = jobsAtuais(p.jobs);
  const texto = atuais.filter(j => j.tipo === 'gerar_texto');
  const conceito = atuais.filter(j => j.tipo === 'gerar_imagem' && j.entrada?.modo === 'conceito');
  const textoOk = texto.length > 0 && texto.every(j => j.status === 'ok');
  const imagemOk = conceito.some(j => j.status === 'ok');
  return [
    { titulo: '1 Texto', estado: estadoGrupo(texto, agora) },
    { titulo: '2 Conceito', estado: p.lote.conceito_aprovado_em ? 'Pronto' : textoOk ? 'Esperando aprovação' : 'Aguardando texto' },
    { titulo: '3 Imagem do conceito', estado: !p.lote.conceito_aprovado_em ? 'Aguardando conceito' : estadoGrupo(conceito, agora) },
    { titulo: '4 Visual aprovado', estado: p.lote.visual_aprovado_em ? 'Pronto' : imagemOk ? 'Esperando aprovação' : 'Aguardando imagem' },
    { titulo: '5 Outros formatos', estado: 'Fora do primeiro teste' },
  ];
}

export function assinaturaProgresso(p: ProgressoLote): string {
  const lote = [p.lote.conceito_aprovado_em, p.lote.visual_aprovado_em, p.lote.tentativas_visual].join('|');
  const jobs = p.jobs.map(j => [j.id, j.status, j.tentativas, j.erro].join(':')).join(';');
  return lote + '#' + jobs;
}

export function errosFinais(p: ProgressoLote): JobLote[] {
  return jobsAtuais(p.jobs).filter(j => j.status === 'erro');
}

export function textoDaAncoraPronto(p: ProgressoLote, pecaId: string): boolean {
  return p.lote.peca_ancora_id === pecaId &&
    p.jobs.some(j => j.peca_id === pecaId && j.tipo === 'gerar_texto' && j.status === 'ok');
}

export function podeMostrarPortao(p: ProgressoLote, pecaId: string, chamada: string | null | undefined): boolean {
  return !p.lote.conceito_aprovado_em && !!chamada?.trim() && textoDaAncoraPronto(p, pecaId);
}

export function podeMostrarVisual(p: ProgressoLote, pecaId: string, temImagem: boolean): boolean {
  return p.lote.peca_ancora_id === pecaId && !!p.lote.conceito_aprovado_em &&
    !p.lote.visual_aprovado_em && temImagem;
}

export function mensagemSeguraErro(erro: string | null | undefined): string {
  const texto = (erro || '').trim();
  if (!texto) return 'Erro interno de geração';
  if (/AIza|Bearer|key\s*=|api[_-]?key/i.test(texto)) return 'Erro interno de geração';
  return texto.slice(0, 200);
}

export function erroDeTeto(erro: string | null | undefined): boolean {
  return /teto/i.test(erro || '');
}

export function erroRpc(msg: string | null | undefined): string {
  const texto = (msg || '').trim();
  if (!texto) return 'Não foi possível concluir a ação.';
  if (/row-level security|permission denied/i.test(texto)) return 'Você não tem acesso a esta conta.';
  if (/não tem acesso a esta conta/i.test(texto)) return 'Você não tem acesso a esta conta.';
  if (/formatos não estão ativos/i.test(texto)) return 'Um ou mais formatos não estão ativos nesta conta.';
  return texto;
}

export type CicloGeracao = {
  podeInvocar: (agora: number) => boolean;
  registrar: (agora: number) => void;
  readonly invocacoes: number;
};

// Cada invocação processa até 3 jobs em até 100 s. O laço só insiste de 15 em 15 s,
// no máximo 6 vezes por abertura da tela.
export function criarCicloGeracao(limite = 6, intervaloMs = 15_000): CicloGeracao {
  let invocacoes = 0;
  let ultima = 0;
  let registrou = false;
  return {
    podeInvocar(agora: number) {
      if (invocacoes >= limite) return false;
      return !registrou || agora - ultima >= intervaloMs;
    },
    registrar(agora: number) {
      invocacoes += 1;
      ultima = agora;
      registrou = true;
    },
    get invocacoes() {
      return invocacoes;
    },
  };
}

export async function aprovarConceito(loteId: string, deps: DepsAcao) {
  const { error } = await deps.rpc('aprovar_conceito', { p_lote_id: loteId });
  if (error) return { ok: false as const, erro: erroRpc(error.message) };
  return disparar(deps);
}

export async function recusarConceito(loteId: string, motivo: string, deps: DepsAcao) {
  const texto = motivo.trim();
  if (!texto) return { ok: false as const, erro: 'Informe o motivo da recusa.' };
  const { error } = await deps.rpc('recusar_conceito', { p_lote_id: loteId, p_motivo: texto });
  if (error) return { ok: false as const, erro: erroRpc(error.message) };
  return { ok: true as const };
}

export async function aprovarVisual(loteId: string, deps: DepsAcao) {
  const { error } = await deps.rpc('aprovar_visual', { p_lote_id: loteId });
  if (error) return { ok: false as const, erro: erroRpc(error.message) };
  return disparar(deps);
}

export async function outroConceito(loteId: string, comentario: string, deps: DepsAcao) {
  const { error } = await deps.rpc('outro_conceito_visual', { p_lote_id: loteId, p_comentario: comentario.trim() });
  if (error) return { ok: false as const, erro: erroRpc(error.message) };
  return disparar(deps);
}

export async function repetirEtapa(pecaId: string, deps: DepsAcao) {
  const { error } = await deps.rpc('repetir_job', { p_peca_id: pecaId });
  if (error) return { ok: false as const, erro: erroRpc(error.message) };
  return disparar(deps);
}

async function disparar(deps: DepsAcao) {
  // Dispara sem segurar a tela: o acompanhamento do lote invoca de novo se precisar.
  void deps.invocar().catch(() => {});
  return { ok: true as const };
}
