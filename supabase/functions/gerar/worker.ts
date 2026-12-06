import { montarPromptImagem, montarPromptTexto } from "./prompts.ts";
import type {
  ConceitoVisual,
  ContextoGeracao,
  PersonaGeracao,
} from "./prompts.ts";
import {
  calcularCustoImagemCentavos,
  calcularCustoTexto,
  estimarCustoImagemCentavos,
  estimarCustoTextoCentavos,
} from "./custo.ts";
import {
  chamarGeminiImagem,
  chamarGeminiTexto,
  GeminiError,
  MAX_GEMINI_TIMEOUT_MS,
  MAX_OUTPUT_TOKENS,
  MODELOS_GEMINI,
  montarCorpoTexto,
} from "./gemini.ts";
import { parsearTexto } from "./limpeza.ts";

export type WorkerJob = {
  id: string;
  account_id: string;
  tipo: "gerar_texto" | "gerar_imagem";
  status: string;
  peca_id: string | null;
  versao_id: string | null;
  lote_id: string | null;
  tentativas: number;
  entrada: Record<string, unknown>;
};

export type RpcReply = { data: unknown; error: unknown | null };
export type VersionInfo = { n: number; asset_paths: string[] };

export type IdentidadeGeracao = {
  cor_primaria: string;
  cor_secundaria: string;
  fonte_titulo: string;
  fonte_texto: string;
  regras: string;
  logo_path: string;
  imagem_path: string;
  atualizado_em: string | null;
};

export type ConfiguracaoGeracao = {
  publico_geral: string;
  tom_de_voz: string;
  persona_id: string | null;
  persona: PersonaGeracao | null;
  personas_rede: PersonaGeracao[];
  identidade: IdentidadeGeracao | null;
};

export type ConfigUsada = {
  campos: string[];
  identidade_visual_atualizado_em: string | null;
  persona: string | null;
  avisos: string[];
};

export type ConceitoDaFonte = ConceitoVisual & {
  config_usada?: ConfigUsada;
};

export type ConceitoLido = {
  conceito: ConceitoDaFonte | null;
  motivo?: string;
};

export class ConfiguracaoError extends Error {
  constructor(message: string, readonly final: boolean) {
    super(message);
    this.name = "ConfiguracaoError";
  }
}

export interface WorkerPort {
  rpc(name: string, args?: Record<string, unknown>): Promise<RpcReply>;
  lerStatusJob(jobId: string): Promise<string | null>;
  lerVersao(versaoId: string): Promise<VersionInfo | null>;
  lerConceito(
    pecaId: string,
    versaoId: string,
  ): Promise<ConceitoLido | ConceitoDaFonte | null>;
  lerAncora(
    loteId: string,
  ): Promise<{ peca_id: string; versao_id: string } | null>;
  lerConfiguracao(
    accountId: string,
    pecaId: string,
    canal: string,
  ): Promise<ConfiguracaoGeracao>;
  lerIdentidadeVisual(accountId: string): Promise<IdentidadeGeracao | null>;
  baixarReferencia(
    path: string,
  ): Promise<{ bytes: Uint8Array; mimeType: string } | null>;
  baixarImagemApoio(
    path: string,
    timeoutMs: number,
  ): Promise<{ bytes: Uint8Array; mimeType: string } | null>;
  enviarImagem(
    path: string,
    bytes: Uint8Array,
    mimeType: string,
  ): Promise<void>;
}

export type WorkerOptions = {
  apiKey: string;
  fetcher?: typeof fetch;
  startedAt?: number;
  now?: () => number;
  log?: (event: WorkerLog) => void;
};
export type WorkerSummary =
  | { processados: 0 }
  | { processados: number; concluidos: number; falhas: number; cancelados?: number };

const MAX_JOBS = 3;
const MAX_REQUEST_MS = 100_000;
const STOP_CLAIMING_MS = 40_000;
const FINALIZE_RESERVE_MS = 10_000;
const MAX_APOIO_BYTES = 2 * 1024 * 1024;
const AVISO_ARTE_REUTILIZADA =
  "arte reaproveitada; nenhuma configuração foi enviada ao modelo";
const EXT_POR_MAGIC: Array<
  { ext: string; mime: string; magic(bytes: Uint8Array): boolean }
> = [
  {
    ext: "png",
    mime: "image/png",
    magic: (bytes) =>
      bytes.length >= 8 &&
      [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b),
  },
  {
    ext: "jpg",
    mime: "image/jpeg",
    magic: (bytes) =>
      bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 &&
      bytes[2] === 0xff,
  },
  {
    ext: "webp",
    mime: "image/webp",
    magic: (bytes) =>
      bytes.length >= 12 &&
      String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP",
  },
];
const ASPECT_RATIOS = new Set([
  "1:1",
  "1:4",
  "1:8",
  "2:3",
  "3:2",
  "3:4",
  "4:1",
  "4:3",
  "4:5",
  "5:4",
  "8:1",
  "9:16",
  "16:9",
  "21:9",
]);

export type WorkerLog = {
  job_id: string;
  tipo: string;
  duracao_ms: number;
  status: "ok" | "erro" | "cancelado" | "pendente";
};

function objeto(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertRpc(reply: RpcReply): unknown {
  if (reply.error) throw new Error("rpc");
  return reply.data;
}

async function rpc(
  port: WorkerPort,
  name: string,
  args: Record<string, unknown> = {},
) {
  return assertRpc(await port.rpc(name, args));
}

export function geminiTimeoutMs(
  startedAt: number,
  currentTime: number,
): number {
  return Math.max(
    0,
    Math.min(
      MAX_GEMINI_TIMEOUT_MS,
      MAX_REQUEST_MS - (currentTime - startedAt) - FINALIZE_RESERVE_MS,
    ),
  );
}

function mimeAndExtension(
  bytes: Uint8Array,
): { mime: string; ext: string } | null {
  return EXT_POR_MAGIC.find((type) => type.magic(bytes)) ?? null;
}

function costoError(error: unknown): { final: boolean; mensagem: string } {
  if (error instanceof GeminiError) {
    if (error.categoria === "retryable") {
      return { final: false, mensagem: error.message };
    }
    if (error.categoria === "payment") {
      return { final: true, mensagem: error.message };
    }
    return { final: true, mensagem: error.message };
  }
  return { final: false, mensagem: "Falha temporária ao processar o job." };
}

async function falhar(
  port: WorkerPort,
  job: WorkerJob,
  mensagem: string,
  final: boolean,
) {
  await rpc(port, final ? "falhar_job_final" : "falhar_job", {
    p_id: job.id,
    p_erro: mensagem.slice(0, 500),
  });
}

async function foiCancelado(port: WorkerPort, jobId: string): Promise<boolean> {
  try {
    return await port.lerStatusJob(jobId) === "cancelado";
  } catch {
    return false;
  }
}

function esperar(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function comSinalDeCancelamento<T>(
  port: WorkerPort,
  job: WorkerJob,
  acao: (sinal: AbortSignal) => Promise<T>,
): Promise<{ valor?: T; cancelado: boolean }> {
  if (await foiCancelado(port, job.id)) return { cancelado: true };
  const controller = new AbortController();
  let acompanhar = true;
  let encerrarEspera!: () => void;
  const fim = new Promise<void>((resolve) => { encerrarEspera = resolve; });
  const observador = (async () => {
    while (acompanhar && !controller.signal.aborted) {
      await Promise.race([esperar(250), fim]);
      if (acompanhar && await foiCancelado(port, job.id)) {
        controller.abort();
        return;
      }
    }
  })();
  try {
    const valor = await acao(controller.signal);
    return { valor, cancelado: await foiCancelado(port, job.id) };
  } finally {
    acompanhar = false;
    encerrarEspera();
    await observador;
  }
}

async function registrarUsoTexto(
  port: WorkerPort,
  job: WorkerJob,
  usage: GeminiTextoUsage | null,
  descartada: boolean,
) {
  const custo = calcularCustoTexto(usage);
  await rpc(port, "registrar_uso", {
    p_account_id: job.account_id,
    p_peca_id: job.peca_id,
    p_versao_id: job.versao_id,
    p_etapa: "texto",
    p_provedor: "gemini",
    p_modelo: MODELOS_GEMINI.texto,
    p_tokens_entrada: custo.tokensEntrada,
    p_tokens_saida: custo.tokensSaida,
    p_custo_centavos: custo.custoCentavos,
    p_descartada: descartada,
  });
}

type GeminiTextoUsage = Parameters<typeof calcularCustoTexto>[0];

function logGeminiFalha(
  job: WorkerJob,
  etapa: "texto" | "imagem",
  error: GeminiError,
  extras: {
    aspect_ratio: string | null;
    image_size: string | null;
    refs: number;
    bytes_pedido: number | null;
  },
) {
  console.error(JSON.stringify({
    evento: "gemini_falha",
    job_id: job.id,
    etapa,
    http: error.httpStatus,
    gemini_status: error.geminiStatus,
    categoria: error.categoria,
    detalhe: error.detalhe,
    modelo: etapa === "texto" ? MODELOS_GEMINI.texto : MODELOS_GEMINI.imagem,
    aspect_ratio: extras.aspect_ratio,
    image_size: extras.image_size,
    refs: extras.refs,
    bytes_pedido: extras.bytes_pedido,
  }));
}

async function etapaTexto(
  port: WorkerPort,
  job: WorkerJob,
  contexto: ContextoGeracao,
  apiKey: string,
  fetcher: typeof fetch,
  startedAt: number,
  now: () => number,
): Promise<"ok" | "erro" | "cancelado"> {
  if (!job.lote_id || !job.versao_id || !job.peca_id) {
    await falhar(port, job, "Job de texto sem lote, peça ou versão.", true);
    return "erro";
  }

  const config = await port.lerConfiguracao(
    job.account_id,
    job.peca_id,
    contexto.formato.canal,
  );
  const contextoCompleto: ContextoGeracao = {
    ...contexto,
    conta: {
      ...contexto.conta,
      publico_geral: config.publico_geral,
      tom_de_voz: config.tom_de_voz,
    },
    peca: { ...contexto.peca, persona_id: config.persona_id },
    persona: config.persona,
    personas_rede: config.personas_rede,
    identidade: config.identidade,
  };
  const prompt = montarPromptTexto(contextoCompleto);
  const requestBytes =
    new TextEncoder().encode(JSON.stringify(montarCorpoTexto(prompt.texto)))
      .length;
  const custoEstimado = estimarCustoTextoCentavos(
    requestBytes,
    MAX_OUTPUT_TOKENS,
  );
  const limite = await rpc(port, "pode_gastar", {
    p_lote_id: job.lote_id,
    p_custo_centavos: custoEstimado,
  });
  if (!objeto(limite) || limite.ok !== true) {
    await falhar(
      port,
      job,
      String(
        objeto(limite) && typeof limite.motivo === "string"
          ? limite.motivo
          : "Geração paga bloqueada pelos limites da conta.",
      ),
      true,
    );
    return "erro";
  }

  const timeout = geminiTimeoutMs(startedAt, now());
  if (timeout <= 0) {
    await falhar(
      port,
      job,
      "Tempo da função insuficiente para iniciar a chamada.",
      false,
    );
    return "erro";
  }

  let usage: GeminiTextoUsage | null = null;
  let saida;
  try {
    const tentativa = await comSinalDeCancelamento(port, job, (sinal) =>
      chamarGeminiTexto(prompt.texto, apiKey, fetcher, timeout, sinal)
    );
    if (tentativa.cancelado) {
      if (tentativa.valor?.usage) await registrarUsoTexto(port, job, tentativa.valor.usage, true);
      return "cancelado";
    }
    const resposta = tentativa.valor!;
    usage = resposta.usage;
    saida = parsearTexto(resposta.texto, {
      limite_chamada: contextoCompleto.formato.limite_chamada,
      limite_legenda: contextoCompleto.formato.limite_legenda,
      persona_fixa: config.persona?.nome ?? null,
      personas_disponiveis: config.personas_rede,
      regras_cadastradas: !!config.identidade?.regras.trim(),
    });
  } catch (error) {
    if (await foiCancelado(port, job.id)) {
      if (error instanceof GeminiError && error.usage) {
        await registrarUsoTexto(port, job, error.usage, true);
      }
      return "cancelado";
    }
    if (error instanceof GeminiError) {
      logGeminiFalha(job, "texto", error, {
        aspect_ratio: null,
        image_size: null,
        refs: 0,
        bytes_pedido: requestBytes,
      });
    }
    if (error instanceof GeminiError && error.usage) usage = error.usage;
    if (usage) await registrarUsoTexto(port, job, usage, true);
    const falha = costoError(error);
    await falhar(
      port,
      job,
      error instanceof Error && error.message === "Resposta JSON inválida."
        ? "Resposta de texto inválida do Gemini."
        : falha.mensagem,
      falha.final,
    );
    return "erro";
  }

  if (await foiCancelado(port, job.id)) {
    if (usage) await registrarUsoTexto(port, job, usage, true);
    return "cancelado";
  }

  let visualConceito = saida.visual_conceito;
  if (job.entrada.alvo === "texto") {
    const conceitoVersaoId = job.entrada.conceito_versao_id;
    if (job.peca_id && typeof conceitoVersaoId === "string") {
      const anterior = lerConceitoLido(
        await port.lerConceito(job.peca_id, conceitoVersaoId),
      );
      if (anterior.conceito) visualConceito = anterior.conceito;
    } else if (contexto.peca.texto_origem === "manual") {
      visualConceito = {
        cena: `Imagem que complemente a chamada “${contexto.versao_anterior?.chamada || contexto.conceito}” e represente “${contexto.tema}”.`,
        clima: "coerente com o tema e a identidade visual",
        cores_da_marca: "usar a identidade visual configurada",
      };
    }
  }

  try {
    await rpc(port, "gravar_texto_versao", {
      p_versao_id: job.versao_id,
      p_chamada: saida.chamada,
      p_legenda: saida.legenda,
      p_texto_alt: saida.texto_alternativo,
      p_slides: saida.slides,
      p_checagem: saida.checagem,
      p_autor: "IA",
    });
  } catch {
    await registrarUsoTexto(port, job, usage, true);
    await falhar(port, job, "Não foi possível gravar o texto gerado.", false);
    return "erro";
  }

  await registrarUsoTexto(port, job, usage, false);
  const configUsada: ConfigUsada = {
    campos: prompt.campos,
    identidade_visual_atualizado_em: config.identidade?.atualizado_em ?? null,
    persona: saida.persona,
    avisos: prompt.avisos,
  };
  await rpc(port, "concluir_job", {
    p_id: job.id,
    p_saida: {
      etapa: "texto",
      visual_conceito: visualConceito,
      persona: saida.persona,
      config_usada: configUsada,
    },
  });
  return "ok";
}

async function registrarUsoImagem(
  port: WorkerPort,
  job: WorkerJob,
  descartada: boolean,
  totalInputTokens: number | null = null,
) {
  await rpc(port, "registrar_uso", {
    p_account_id: job.account_id,
    p_peca_id: job.peca_id,
    p_versao_id: job.versao_id,
    p_etapa: "imagem",
    p_provedor: "gemini",
    p_modelo: MODELOS_GEMINI.imagem,
    p_tokens_entrada: totalInputTokens,
    p_tokens_saida: null,
    p_custo_centavos: calcularCustoImagemCentavos(totalInputTokens),
    p_descartada: descartada,
  });
}

function lerConceitoLido(
  valor: ConceitoLido | ConceitoDaFonte | null,
): ConceitoLido {
  if (!valor) return { conceito: null, motivo: "sem_job_texto_ok" };
  if ("conceito" in valor) {
    return valor.conceito
      ? valor
      : { conceito: null, motivo: valor.motivo ?? "saida_invalida" };
  }
  return { conceito: valor };
}

async function conceitoParaImagem(
  port: WorkerPort,
  job: WorkerJob,
  modo: "conceito" | "familia",
): Promise<ConceitoLido> {
  if (modo === "conceito") {
    if (!job.peca_id || !job.versao_id) {
      return { conceito: null, motivo: "sem_job_texto_ok" };
    }
    return lerConceitoLido(await port.lerConceito(job.peca_id, job.versao_id));
  }
  if (!job.lote_id) return { conceito: null, motivo: "sem_job_texto_ok" };
  const ancora = await port.lerAncora(job.lote_id);
  if (!ancora) return { conceito: null, motivo: "sem_job_texto_ok" };
  return lerConceitoLido(
    await port.lerConceito(ancora.peca_id, ancora.versao_id),
  );
}

async function etapaImagem(
  port: WorkerPort,
  job: WorkerJob,
  contexto: ContextoGeracao,
  apiKey: string,
  fetcher: typeof fetch,
  startedAt: number,
  now: () => number,
): Promise<"ok" | "erro" | "cancelado"> {
  if (!job.lote_id || !job.versao_id || !job.peca_id) {
    await falhar(port, job, "Job de imagem sem lote, peça ou versão.", true);
    return "erro";
  }

  const aspectRatio = contexto.formato.proporcao;
  if (!aspectRatio || !ASPECT_RATIOS.has(aspectRatio)) {
    await falhar(port, job, "Defina a proporção do formato.", true);
    return "erro";
  }

  const version = await port.lerVersao(job.versao_id);
  if (!version) {
    await falhar(port, job, "Versão da peça não encontrada.", true);
    return "erro";
  }
  const existingPrefix =
    `${job.account_id}/${job.peca_id}/v${version.n}/arte-${job.id}.`;
  const existingPath = version.asset_paths.find((path) =>
    path.startsWith(existingPrefix)
  );
  if (existingPath) {
    await rpc(port, "concluir_job", {
      p_id: job.id,
      p_saida: {
        etapa: "imagem",
        path: existingPath,
        reutilizada: true,
        config_usada: {
          campos: [],
          identidade_visual_atualizado_em: null,
          persona: null,
          avisos: [AVISO_ARTE_REUTILIZADA],
        } satisfies ConfigUsada,
      },
    });
    return "ok";
  }

  const gasto = await rpc(port, "pode_gastar", {
    p_lote_id: job.lote_id,
    p_custo_centavos: estimarCustoImagemCentavos(),
  });
  if (!objeto(gasto) || gasto.ok !== true) {
    await falhar(
      port,
      job,
      String(
        objeto(gasto) && typeof gasto.motivo === "string"
          ? gasto.motivo
          : "Geração paga bloqueada pelos limites da conta.",
      ),
      true,
    );
    return "erro";
  }

  const modo = contexto.job.entrada.modo === "familia" ? "familia" : "conceito";
  const lido = await conceitoParaImagem(port, job, modo);
  const conceitoManual: ConceitoDaFonte | null = contexto.peca.texto_origem === "manual"
    ? {
      cena: `Imagem que represente “${contexto.tema}” e complemente a chamada “${contexto.conceito}”.`,
      clima: "coerente com o tema e a identidade visual",
      cores_da_marca: "usar a identidade visual configurada",
    }
    : null;
  if (!lido.conceito && !conceitoManual) {
    const motivo = lido.motivo ?? "saida_invalida";
    console.error(JSON.stringify({
      job_id: job.id,
      peca_id: job.peca_id,
      versao_id: job.versao_id,
      motivo,
    }));
    await falhar(
      port,
      job,
      `Conceito visual não disponível (${motivo}).`,
      true,
    );
    return "erro";
  }
  const conceito: ConceitoDaFonte = lido.conceito ?? conceitoManual!;

  const referencias: Array<{ bytes: Uint8Array; mimeType: string }> = [];
  if (modo === "familia") {
    const refPath = contexto.visual_ref_path;
    if (!refPath || !refPath.startsWith(`${job.account_id}/`)) {
      await falhar(
        port,
        job,
        "Imagem de referência inválida para esta conta.",
        true,
      );
      return "erro";
    }
    const baixada = await port.baixarReferencia(refPath);
    if (!baixada) {
      await falhar(port, job, "Imagem de referência não disponível.", false);
      return "erro";
    }
    const tipoReferencia = mimeAndExtension(baixada.bytes);
    if (!tipoReferencia) {
      await falhar(port, job, "Imagem de referência inválida.", true);
      return "erro";
    }
    referencias.push({ bytes: baixada.bytes, mimeType: tipoReferencia.mime });
  }

  const identidade = await port.lerIdentidadeVisual(job.account_id);
  const contextoImagem: ContextoGeracao = { ...contexto, identidade };
  const avisosApoio: string[] = [];
  const apoio = await baixarApoio(
    port,
    job,
    identidade?.imagem_path,
    startedAt,
    now,
    avisosApoio,
  );
  if (apoio) {
    referencias.push(apoio);
  }

  const prompt = montarPromptImagem(
    contextoImagem,
    conceito,
    modo,
    apoio !== null,
  );
  const timeout = geminiTimeoutMs(startedAt, now());
  if (timeout <= 0) {
    await falhar(
      port,
      job,
      "Tempo da função insuficiente para iniciar a chamada.",
      false,
    );
    return "erro";
  }

  let imagem;
  try {
    const tentativa = await comSinalDeCancelamento(port, job, (sinal) =>
      chamarGeminiImagem(
        prompt.texto,
        aspectRatio,
        apiKey,
        fetcher,
        timeout,
        referencias,
        sinal,
      )
    );
    if (tentativa.cancelado) {
      if (tentativa.valor) await registrarUsoImagem(port, job, true, tentativa.valor.totalInputTokens);
      return "cancelado";
    }
    imagem = tentativa.valor!;
  } catch (error) {
    if (await foiCancelado(port, job.id)) {
      if (
        error instanceof GeminiError &&
        (error.imageReturned || error.totalInputTokens !== null)
      ) {
        await registrarUsoImagem(port, job, true, error.totalInputTokens);
      }
      return "cancelado";
    }
    if (error instanceof GeminiError) {
      logGeminiFalha(job, "imagem", error, {
        aspect_ratio: aspectRatio,
        image_size: "1K",
        refs: referencias.length,
        bytes_pedido: error.bytesPedido,
      });
    }
    if (
      error instanceof GeminiError &&
      (error.imageReturned || error.totalInputTokens !== null)
    ) {
      await registrarUsoImagem(
        port,
        job,
        true,
        error.totalInputTokens,
      );
    }
    const falha = costoError(error);
    await falhar(port, job, falha.mensagem, falha.final);
    return "erro";
  }

  const imagemReal = mimeAndExtension(imagem.bytes);
  if (!imagemReal) {
    await registrarUsoImagem(port, job, true, imagem.totalInputTokens);
    await falhar(
      port,
      job,
      "Formato de imagem retornado pelo Gemini não reconhecido.",
      true,
    );
    return "erro";
  }

  const path =
    `${job.account_id}/${job.peca_id}/v${version.n}/arte-${job.id}.${imagemReal.ext}`;
  if (await foiCancelado(port, job.id)) {
    await registrarUsoImagem(port, job, true, imagem.totalInputTokens);
    return "cancelado";
  }
  try {
    await port.enviarImagem(path, imagem.bytes, imagemReal.mime);
    await rpc(port, "gravar_arte_versao", {
      p_versao_id: job.versao_id,
      p_path: path,
    });
  } catch {
    await registrarUsoImagem(port, job, true, imagem.totalInputTokens);
    await falhar(port, job, "Não foi possível salvar a imagem gerada.", false);
    return "erro";
  }

  await registrarUsoImagem(port, job, false, imagem.totalInputTokens);
  const fonte: ConfigUsada = conceito.config_usada ?? {
    campos: [],
    identidade_visual_atualizado_em: null,
    persona: null,
    avisos: [],
  };
  const configUsada: ConfigUsada = {
    campos: [...new Set([...fonte.campos, ...prompt.campos])],
    identidade_visual_atualizado_em: identidade?.atualizado_em ??
      fonte.identidade_visual_atualizado_em,
    persona: fonte.persona,
    avisos: [...new Set([...fonte.avisos, ...prompt.avisos, ...avisosApoio])],
  };
  await rpc(port, "concluir_job", {
    p_id: job.id,
    p_saida: {
      etapa: "imagem",
      path,
      mime: imagemReal.mime,
      config_usada: configUsada,
    },
  });
  return "ok";
}

async function baixarApoio(
  port: WorkerPort,
  job: WorkerJob,
  imagemPath: string | null | undefined,
  startedAt: number,
  now: () => number,
  avisos: string[],
): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  const path = imagemPath?.trim();
  if (!path) {
    avisos.push("imagem de apoio não configurada");
    return null;
  }
  if (!path.startsWith(`${job.account_id}/`)) {
    avisos.push("imagem de apoio ignorada: caminho inválido");
    return null;
  }
  const timeoutMs = STOP_CLAIMING_MS - (now() - startedAt);
  if (timeoutMs <= 0) {
    avisos.push("imagem de apoio ignorada: tempo esgotado");
    return null;
  }
  const baixada = await port.baixarImagemApoio(path, timeoutMs);
  if (!baixada) {
    avisos.push("imagem de apoio indisponível");
    return null;
  }
  if (baixada.bytes.length > MAX_APOIO_BYTES) {
    avisos.push("imagem de apoio ignorada: acima de 2 MiB");
    return null;
  }
  const tipo = mimeAndExtension(baixada.bytes);
  if (!tipo) {
    avisos.push("imagem de apoio ignorada: formato inválido");
    return null;
  }
  return { bytes: baixada.bytes, mimeType: tipo.mime };
}

async function processarJob(
  port: WorkerPort,
  job: WorkerJob,
  options: WorkerOptions,
  startedAt: number,
  now: () => number,
): Promise<"ok" | "erro" | "cancelado"> {
  try {
    if (await foiCancelado(port, job.id)) return "cancelado";
    if (!options.apiKey) {
      await falhar(port, job, "Secret GEMINI_API_KEY não configurado.", true);
      return "erro";
    }
    const contextoRaw = await rpc(port, "contexto_geracao", {
      p_job_id: job.id,
    });
    if (!objeto(contextoRaw)) {
      await falhar(port, job, "Contexto de geração inválido.", true);
      return "erro";
    }
    const contexto = contextoRaw as unknown as ContextoGeracao;
    return job.tipo === "gerar_texto"
      ? await etapaTexto(
        port,
        job,
        contexto,
        options.apiKey,
        options.fetcher ?? fetch,
        startedAt,
        now,
      )
      : await etapaImagem(
        port,
        job,
        contexto,
        options.apiKey,
        options.fetcher ?? fetch,
        startedAt,
        now,
      );
  } catch (error) {
    if (await foiCancelado(port, job.id)) return "cancelado";
    if (error instanceof ConfiguracaoError) {
      await falhar(port, job, error.message, error.final);
      return "erro";
    }
    await falhar(port, job, "Falha interna ao processar o job.", false);
    return "erro";
  }
}

export async function processarFila(
  port: WorkerPort,
  options: WorkerOptions,
): Promise<WorkerSummary> {
  const now = options.now ?? Date.now;
  const startedAt = options.startedAt ?? now();
  await rpc(port, "recuperar_presos");

  let processados = 0;
  let concluidos = 0;
  let falhas = 0;
  let cancelados = 0;

  while (
    processados < MAX_JOBS && now() - startedAt < STOP_CLAIMING_MS &&
    now() - startedAt < MAX_REQUEST_MS
  ) {
    const startedJobAt = now();
    const raw = await rpc(port, "pegar_job", {
      p_tipos: ["gerar_texto", "gerar_imagem"],
    });
    if (!raw) break;
    if (!objeto(raw)) break;
    const job = raw as unknown as WorkerJob;
    processados++;

    let result: "ok" | "erro" | "cancelado";
    if (now() - startedAt >= STOP_CLAIMING_MS) {
      await falhar(port, job, "Job devolvido ao prazo de execução.", false);
      result = "erro";
    } else {
      result = await processarJob(port, job, options, startedAt, now);
    }
    if (result === "ok") concluidos++;
    else if (result === "cancelado") cancelados++;
    else falhas++;

    options.log?.({
      job_id: job.id,
      tipo: job.tipo,
      duracao_ms: Math.max(0, now() - startedJobAt),
      status: result,
    });
  }

  return processados === 0
    ? { processados: 0 }
    : { processados, concluidos, falhas, ...(cancelados ? { cancelados } : {}) };
}
