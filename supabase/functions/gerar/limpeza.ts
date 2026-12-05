export type Checagem = { item: string; ok: boolean; detalhe: string };
export type Slide = { texto: string; visual: string };
export type ConceitoVisual = {
  cena: string;
  clima: string;
  cores_da_marca: string;
};
export type TextoGerado = {
  persona: string | null;
  chamada: string;
  legenda: string;
  texto_alternativo: string;
  slides: Slide[];
  visual_conceito: ConceitoVisual;
  checagem: Checagem[];
};
export type LimitesTexto = {
  limite_chamada: number | null;
  limite_legenda: number | null;
  persona_fixa?: string | null;
  personas_disponiveis?: Array<{ nome: string; descricao: string }>;
  regras_cadastradas?: boolean;
};

export function limparTravessoes(texto: string): string {
  return texto
    .replace(/[—–]/g, ",")
    .replace(/\s*,\s*/g, ", ")
    .replace(/(?:, )+/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
}

function limitar(texto: string, limite: number | null): string {
  if (limite == null) return texto;
  if (!Number.isFinite(limite) || limite < 0) {
    throw new Error("Limite de caracteres inválido.");
  }
  return Array.from(texto).slice(0, Math.floor(limite)).join("").trimEnd();
}

function objeto(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function texto(value: unknown, campo: string): string {
  if (typeof value !== "string") throw new Error(`Campo inválido: ${campo}.`);
  return limparTravessoes(value);
}

export function parsearTexto(json: string, limites: LimitesTexto): TextoGerado {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error("Resposta JSON inválida.");
  }
  if (!objeto(raw)) throw new Error("Resposta JSON inválida.");
  if (
    !Array.isArray(raw.slides) || !Array.isArray(raw.checagem) ||
    !objeto(raw.visual_conceito)
  ) {
    throw new Error("Estrutura de resposta inválida.");
  }

  const slides = raw.slides.map((slide, index) => {
    if (!objeto(slide)) throw new Error(`Slide inválido: ${index + 1}.`);
    return {
      texto: texto(slide.texto, `slides[${index}].texto`),
      visual: texto(slide.visual, `slides[${index}].visual`),
    };
  });
  const checagem: Checagem[] = raw.checagem.map((item, index) => {
    if (!objeto(item) || typeof item.ok !== "boolean") {
      throw new Error(`Checagem inválida: ${index + 1}.`);
    }
    return {
      item: texto(item.item, `checagem[${index}].item`),
      ok: item.ok,
      detalhe: texto(item.detalhe, `checagem[${index}].detalhe`),
    };
  });
  const configuracaoInformada = limites.persona_fixa !== undefined ||
    limites.personas_disponiveis !== undefined ||
    limites.regras_cadastradas !== undefined;
  const personaResposta = texto(raw.persona, "persona").trim();
  const temContextoPersona = limites.persona_fixa !== undefined ||
    limites.personas_disponiveis !== undefined;
  const personasDisponiveis = limites.persona_fixa
    ? [limites.persona_fixa]
    : (limites.personas_disponiveis ?? []).map((persona) => persona.nome);
  if (
    temContextoPersona &&
    (personasDisponiveis.length === 0
      ? personaResposta !== ""
      : !personasDisponiveis.includes(personaResposta))
  ) {
    throw new Error("Persona retornada não corresponde às opções disponíveis.");
  }
  const persona = personaResposta || null;

  const chamada = limitar(
    texto(raw.chamada, "chamada"),
    limites.limite_chamada,
  );
  const legenda = limitar(
    texto(raw.legenda, "legenda"),
    limites.limite_legenda,
  );
  const limiteCheck: Checagem = {
    item: "Limites de caracteres",
    ok: true,
    detalhe: "Chamada e legenda respeitam os limites do formato.",
  };
  const sourceCheck: Checagem = {
    item: "Ideia própria, sem fonte externa",
    ok: true,
    detalhe: "Não foi usada pesquisa externa.",
  };
  const checksConfiguracao = configuracaoInformada
    ? [
      {
        item: "Regras da marca",
        configurada: limites.regras_cadastradas !== false,
        semConfig: "sem regras cadastradas",
      },
      {
        item: "Público e tom gerais",
        configurada: true,
        semConfig: "",
      },
      {
        item: "Ajuste da rede",
        configurada: true,
        semConfig: "",
      },
      {
        item: "Persona adequada",
        configurada: personasDisponiveis.length > 0,
        semConfig: "sem persona cadastrada",
      },
    ]
    : [];
  const checked = checksConfiguracao.map((required) => {
    if (!required.configurada) {
      return {
        item: required.item,
        ok: true,
        detalhe: required.semConfig,
      };
    }
    return checagem.find((item) => item.item === required.item) ?? {
      item: required.item,
      ok: false,
      detalhe: "Não foi possível confirmar automaticamente.",
    };
  });

  return {
    persona,
    chamada,
    legenda,
    texto_alternativo: texto(raw.texto_alternativo, "texto_alternativo"),
    slides,
    visual_conceito: {
      cena: texto(raw.visual_conceito.cena, "visual_conceito.cena"),
      clima: texto(raw.visual_conceito.clima, "visual_conceito.clima"),
      cores_da_marca: texto(
        raw.visual_conceito.cores_da_marca,
        "visual_conceito.cores_da_marca",
      ),
    },
    checagem: [
      ...checagem.filter((item) =>
        item.item !== limiteCheck.item && item.item !== sourceCheck.item &&
        !checksConfiguracao.some((check) => check.item === item.item)
      ),
      ...checked,
      limiteCheck,
      sourceCheck,
    ],
  };
}
