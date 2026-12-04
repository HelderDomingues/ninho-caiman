import { montarPromptImagem, montarPromptTexto } from "./prompts.ts";
import type { ConceitoVisual, ContextoGeracao } from "./prompts.ts";
import {
  calcularCustoImagemCentavos,
  calcularCustoTexto,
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
export interface WorkerPort {
  rpc(name: string, args?: Record<string, unknown>): Promise<RpcReply>;
  lerVersao(versaoId: string): Promise<VersionInfo | null>;
  lerConceito(pecaId: string, versaoId: string): Promise<ConceitoVisual | null>;
  lerAncora(
    loteId: string,
  ): Promise<{ peca_id: string; versao_id: string } | null>;
  baixarReferencia(
    path: string,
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
  | { processados: number; concluidos: number; falhas: number };

const MAX_JOBS = 3;
const MAX_REQUEST_MS = 100_000;
const STOP_CLAIMING_MS = 40_000;
const FINALIZE_RESERVE_MS = 10_000;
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
  status: "ok" | "erro" | "pendente";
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

async function etapaTexto(
  port: WorkerPort,
  job: WorkerJob,
  contexto: ContextoGeracao,
  apiKey: string,
  fetcher: typeof fetch,
  startedAt: number,
  now: () => number,
): Promise<"ok" | "erro"> {
  if (!job.lote_id || !job.versao_id || !job.peca_id) {
    await falhar(port, job, "Job de texto sem lote, peça ou versão.", true);
    return "erro";
  }

  const prompt = montarPromptTexto(contexto);
  const requestBytes =
    new TextEncoder().encode(JSON.stringify(montarCorpoTexto(prompt))).length;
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
    const resposta = await chamarGeminiTexto(prompt, apiKey, fetcher, timeout);
    usage = resposta.usage;
    saida = parsearTexto(resposta.texto, {
      limite_chamada: contexto.formato.limite_chamada,
      limite_legenda: contexto.formato.limite_legenda,
    });
  } catch (error) {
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
  await rpc(port, "concluir_job", {
    p_id: job.id,
    p_saida: { etapa: "texto", visual_conceito: saida.visual_conceito },
  });
  return "ok";
}

async function registrarUsoImagem(
  port: WorkerPort,
  job: WorkerJob,
  descartada: boolean,
) {
  await rpc(port, "registrar_uso", {
    p_account_id: job.account_id,
    p_peca_id: job.peca_id,
    p_versao_id: job.versao_id,
    p_etapa: "imagem",
    p_provedor: "gemini",
    p_modelo: MODELOS_GEMINI.imagem,
    p_tokens_entrada: null,
    p_tokens_saida: null,
    p_custo_centavos: calcularCustoImagemCentavos(),
    p_descartada: descartada,
  });
}

async function conceitoParaImagem(
  port: WorkerPort,
  job: WorkerJob,
  contexto: ContextoGeracao,
  modo: "conceito" | "familia",
): Promise<ConceitoVisual | null> {
  if (modo === "conceito") {
    if (!job.peca_id || !job.versao_id) return null;
    return await port.lerConceito(job.peca_id, job.versao_id);
  }
  if (!job.lote_id) return null;
  const ancora = await port.lerAncora(job.lote_id);
  if (!ancora) return null;
  return await port.lerConceito(ancora.peca_id, ancora.versao_id);
}

async function etapaImagem(
  port: WorkerPort,
  job: WorkerJob,
  contexto: ContextoGeracao,
  apiKey: string,
  fetcher: typeof fetch,
  startedAt: number,
  now: () => number,
): Promise<"ok" | "erro"> {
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
      p_saida: { etapa: "imagem", path: existingPath, reutilizada: true },
    });
    return "ok";
  }

  const gasto = await rpc(port, "pode_gastar", {
    p_lote_id: job.lote_id,
    p_custo_centavos: calcularCustoImagemCentavos(),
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
  const conceito = await conceitoParaImagem(port, job, contexto, modo);
  if (!conceito) {
    await falhar(port, job, "Conceito visual não disponível.", true);
    return "erro";
  }

  let referencia: { bytes: Uint8Array; mimeType: string } | undefined;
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
    referencia = { bytes: baixada.bytes, mimeType: tipoReferencia.mime };
  }

  const prompt = montarPromptImagem(contexto, conceito, modo);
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
    imagem = await chamarGeminiImagem(
      prompt,
      aspectRatio,
      apiKey,
      fetcher,
      timeout,
      referencia,
    );
  } catch (error) {
    if (error instanceof GeminiError && error.imageReturned) {
      await registrarUsoImagem(port, job, true);
    }
    const falha = costoError(error);
    await falhar(port, job, falha.mensagem, falha.final);
    return "erro";
  }

  const imagemReal = mimeAndExtension(imagem.bytes);
  if (!imagemReal) {
    await registrarUsoImagem(port, job, true);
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
  try {
    await port.enviarImagem(path, imagem.bytes, imagemReal.mime);
    await rpc(port, "gravar_arte_versao", {
      p_versao_id: job.versao_id,
      p_path: path,
    });
  } catch {
    await registrarUsoImagem(port, job, true);
    await falhar(port, job, "Não foi possível salvar a imagem gerada.", false);
    return "erro";
  }

  await registrarUsoImagem(port, job, false);
  await rpc(port, "concluir_job", {
    p_id: job.id,
    p_saida: { etapa: "imagem", path, mime: imagemReal.mime },
  });
  return "ok";
}

async function processarJob(
  port: WorkerPort,
  job: WorkerJob,
  options: WorkerOptions,
  startedAt: number,
  now: () => number,
): Promise<"ok" | "erro"> {
  try {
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
  } catch {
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

    let result: "ok" | "erro";
    if (now() - startedAt >= STOP_CLAIMING_MS) {
      await falhar(port, job, "Job devolvido ao prazo de execução.", false);
      result = "erro";
    } else {
      result = await processarJob(port, job, options, startedAt, now);
    }
    if (result === "ok") concluidos++;
    else falhas++;

    options.log?.({
      job_id: job.id,
      tipo: job.tipo,
      duracao_ms: Math.max(0, now() - startedJobAt),
      status: result === "ok" ? "ok" : "erro",
    });
  }

  return processados === 0
    ? { processados: 0 }
    : { processados, concluidos, falhas };
}
