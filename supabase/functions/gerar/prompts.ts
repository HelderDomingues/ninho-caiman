export type PersonaGeracao = {
  id?: string;
  nome: string;
  descricao: string;
};

export type PromptMontado = {
  texto: string;
  campos: string[];
  avisos: string[];
};

export type ContextoGeracao = {
  job: { id: string; tipo: string; entrada: Record<string, unknown> };
  conta: {
    nome: string;
    publico_geral?: string;
    tom_de_voz?: string;
  };
  peca: {
    id: string;
    formato_id: string;
    texto_origem: string;
    exige_arte: boolean;
    persona_id?: string | null;
  };
  formato: {
    id: string;
    canal: string;
    formato: string;
    proporcao: string | null;
    limite_legenda: number | null;
    limite_chamada: number | null;
  };
  tema: string;
  persona: PersonaGeracao | null;
  personas_rede?: PersonaGeracao[];
  rede: { perfil: string; ajuste: string } | null;
  identidade: {
    cor_primaria: string;
    cor_secundaria: string;
    fonte_titulo: string;
    fonte_texto: string;
    regras: string;
    logo_path: string;
    imagem_path?: string;
    atualizado_em?: string | null;
  } | null;
  comentario: string | null;
  versao_anterior: {
    n: number;
    chamada: string;
    legenda: string;
    texto_alternativo: string;
    slides: unknown;
  } | null;
  visual_ref_path: string;
  conceito: string;
};

export type ConceitoVisual = {
  cena: string;
  clima: string;
  cores_da_marca: string;
};
// O título e o logo são desenhados por código (renderArte.ts).
// Posição da zona livre é um estilo: "base" (padrão) ou "topo".
// Teste interno: com esta frase, as imagens saíram com a zona lisa (gradiente medido em código).
export type PosicaoZonaLivre = "base" | "topo";
export const ZONA_LIVRE_TITULO: Record<PosicaoZonaLivre, string> = {
  base:
    "Deixe o terço inferior da imagem completamente vazio e liso (apenas fundo, sem objetos nem pessoas), reservado para título e logo.",
  topo:
    "Deixe o terço superior da imagem completamente vazio e liso (apenas fundo, sem objetos nem pessoas), reservado para título e logo.",
};

export type ModoImagem = "conceito" | "familia";

export const SCHEMA_TEXTO: Record<string, unknown> = {
  type: "object",
  properties: {
    persona: {
      type: "string",
      description:
        "Nome exato da persona usada; string vazia quando não há persona cadastrada.",
    },
    chamada: { type: "string", description: "Chamada principal da peça." },
    legenda: {
      type: "string",
      description: "Legenda completa em português brasileiro.",
    },
    texto_alternativo: {
      type: "string",
      description: "Descrição acessível da imagem.",
    },
    slides: {
      type: "array",
      items: {
        type: "object",
        properties: {
          texto: { type: "string" },
          visual: { type: "string" },
        },
        required: ["texto", "visual"],
      },
    },
    visual_conceito: {
      type: "object",
      properties: {
        cena: { type: "string" },
        clima: { type: "string" },
        cores_da_marca: { type: "string" },
      },
      required: ["cena", "clima", "cores_da_marca"],
    },
    checagem: {
      type: "array",
      items: {
        type: "object",
        properties: {
          item: { type: "string" },
          ok: { type: "boolean" },
          detalhe: { type: "string" },
        },
        required: ["item", "ok", "detalhe"],
      },
    },
  },
  required: [
    "persona",
    "chamada",
    "legenda",
    "texto_alternativo",
    "slides",
    "visual_conceito",
    "checagem",
  ],
};

function linha(label: string, value: string | null | undefined) {
  return `${label}: ${value?.trim() || "não informado"}`;
}

const HEX_COR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const DESCRICAO_COR = /^[\p{L} -]+$/u;

function adicionarCampo(
  campos: string[],
  nome: string,
  valor: string | null | undefined,
) {
  if (valor?.trim()) campos.push(nome);
}

function promptCor(
  nomeCampo: "cor_primaria" | "cor_secundaria",
  rotulo: string,
  valor: string | null | undefined,
  campos: string[],
  avisos: string[],
) {
  const cor = valor?.normalize("NFC").trim() ?? "";
  if (!cor) return linha(rotulo, null);
  if (HEX_COR.test(cor)) {
    campos.push(`identidade_visual.${nomeCampo}`);
    return `${rotulo}: ${cor}`;
  }
  if (Array.from(cor).length <= 40 && DESCRICAO_COR.test(cor)) {
    campos.push(`identidade_visual.${nomeCampo}`);
    return `${rotulo} (descrição curta): ${cor}`;
  }
  avisos.push(`${nomeCampo} omitida: valor fora do formato permitido`);
  return `${rotulo}: não informada`;
}

function textoVersaoAnterior(contexto: ContextoGeracao) {
  const anterior = contexto.versao_anterior;
  if (!anterior) return "Não há versão anterior.";
  return [
    `Chamada: ${anterior.chamada}`,
    `Legenda: ${anterior.legenda}`,
    `Texto alternativo: ${anterior.texto_alternativo}`,
    `Slides: ${JSON.stringify(anterior.slides)}`,
  ].join("\n");
}

export function montarPromptTexto(
  contexto: ContextoGeracao,
): PromptMontado {
  const ajuste = contexto.job.entrada.modo === "ajuste";
  const formato = contexto.formato;
  const identidade = contexto.identidade;
  const redes = contexto.rede;
  const campos: string[] = [];
  const avisos: string[] = [];
  const personas = contexto.personas_rede ?? [];
  const personaFixa = contexto.peca.persona_id ? contexto.persona : null;
  const escolhaPersona = personaFixa
    ? [
      `Persona da peça: ${personaFixa.nome}. ${personaFixa.descricao}`,
      `Use essa persona e retorne o nome exato no campo persona: ${personaFixa.nome}.`,
    ]
    : personas.length === 1
    ? [
      `Persona disponível para esta rede: ${personas[0].nome}. ${
        personas[0].descricao
      }`,
      `Use essa persona e retorne o nome exato no campo persona: ${
        personas[0].nome
      }.`,
    ]
    : personas.length > 1
    ? [
      "Personas disponíveis para esta rede:",
      ...personas.map((persona) => `- ${persona.nome}: ${persona.descricao}`),
      "Escolha a persona mais adequada ao tema e retorne o nome exato no campo persona.",
    ]
    : [
      "Sem persona cadastrada para esta rede; use somente o público geral e o tom de voz.",
      "Retorne uma string vazia no campo persona.",
    ];
  if (personaFixa || personas.length) {
    adicionarCampo(
      campos,
      "personas.nome",
      personaFixa?.nome ?? personas.map((p) => p.nome).join(", "),
    );
    adicionarCampo(
      campos,
      "personas.descricao",
      personaFixa?.descricao ?? personas.map((p) => p.descricao).join("\n"),
    );
  }

  const texto = [
    "Você escreve conteúdo de marketing em PT-BR simples para uma equipe que revisa cada peça.",
    "Use fatos fornecidos pelo usuário, não invente fatos, números ou fontes externas.",
    "Sem pesquisa externa disponível: crie uma ideia própria e inclua essa informação na checagem.",
    "Não use travessão nem meia-risca.",
    "Retorne somente o JSON solicitado pelo schema, sem Markdown ou texto fora do JSON.",
    "O público e o tom gerais são a base. Quando houver conflito, o ajuste da rede tem prioridade.",
    "",
    linha("Conta", contexto.conta.nome),
    linha("Público geral", contexto.conta.publico_geral),
    linha("Tom de voz geral", contexto.conta.tom_de_voz),
    linha("Tema", contexto.tema),
    ...escolhaPersona,
    linha("Perfil da rede", redes?.perfil),
    linha("Ajuste desta rede", redes?.ajuste),
    linha("Nome da rede", formato.canal),
    linha("Formato", formato.formato),
    linha("Proporção", formato.proporcao),
    linha(
      "Limite da chamada",
      formato.limite_chamada == null
        ? null
        : `${formato.limite_chamada} caracteres`,
    ),
    linha(
      "Limite da legenda",
      formato.limite_legenda == null
        ? null
        : `${formato.limite_legenda} caracteres`,
    ),
    promptCor(
      "cor_primaria",
      "Cor primária",
      identidade?.cor_primaria,
      campos,
      avisos,
    ),
    promptCor(
      "cor_secundaria",
      "Cor secundária",
      identidade?.cor_secundaria,
      campos,
      avisos,
    ),
    linha("Fonte do título", identidade?.fonte_titulo),
    linha("Fonte do texto", identidade?.fonte_texto),
    linha("Regras de marca e design", identidade?.regras),
    ajuste ? linha("Comentário do ajuste", contexto.comentario) : "",
    ajuste ? `Versão anterior:\n${textoVersaoAnterior(contexto)}` : "",
    "",
    "A checagem deve avaliar separadamente: limites de caracteres, PT-BR simples e sem travessão, ausência de fatos externos sem fonte, respeito às regras de marca, aderência ao público e tom gerais, aderência ao ajuste da rede e uso da persona apropriada.",
    "Se regras de marca estiver vazio, inclua checagem com item Regras da marca, ok true e detalhe sem regras cadastradas. Se não houver persona, inclua checagem com item Persona adequada, ok true e detalhe sem persona cadastrada.",
    "visual_conceito descreve cena, clima e cores da marca em palavras. Não inclua texto para ser escrito na imagem.",
  ].filter(Boolean).join("\n");
  if (contexto.conta.publico_geral?.trim()) {
    campos.push("accounts.publico_geral");
  }
  if (contexto.conta.tom_de_voz?.trim()) campos.push("accounts.tom_de_voz");
  if (redes?.perfil.trim()) campos.push("account_redes.perfil");
  if (redes?.ajuste.trim()) campos.push("account_redes.ajuste");
  if (identidade?.fonte_titulo.trim()) {
    campos.push("identidade_visual.fonte_titulo");
  }
  if (identidade?.fonte_texto.trim()) {
    campos.push("identidade_visual.fonte_texto");
  }
  if (identidade?.regras.trim()) campos.push("identidade_visual.regras");
  return { texto, campos: [...new Set(campos)], avisos };
}

export function montarPromptImagem(
  contexto: ContextoGeracao,
  conceito: ConceitoVisual,
  modo: ModoImagem,
  imagemApoioIncluida = false,
  zonaLivre: PosicaoZonaLivre = "base",
): PromptMontado {
  const identidade = contexto.identidade;
  const campos: string[] = [];
  const avisos: string[] = [];
  const partes = [
    modo === "familia"
      ? imagemApoioIncluida
        ? "Use a primeira imagem como referência aprovada da peça."
        : "Use a imagem como referência aprovada da peça."
      : imagemApoioIncluida
      ? "Gere um visual conceito a partir do texto e da imagem de apoio."
      : "Gere um visual conceito somente a partir deste texto.",
    `Conceito visual: cena ${conceito.cena}; clima ${conceito.clima}; cores da marca ${conceito.cores_da_marca}.`,
    promptCor(
      "cor_primaria",
      "Cor primária da marca",
      identidade?.cor_primaria,
      campos,
      avisos,
    ),
    promptCor(
      "cor_secundaria",
      "Cor secundária da marca",
      identidade?.cor_secundaria,
      campos,
      avisos,
    ),
    linha("Regras de marca e design", identidade?.regras),
    linha(
      "Fonte do título (clima tipográfico, não renderizar)",
      identidade?.fonte_titulo,
    ),
    linha(
      "Fonte do texto (clima tipográfico, não renderizar)",
      identidade?.fonte_texto,
    ),
    `Proporção de saída: ${contexto.formato.proporcao ?? "não definida"}.`,
  ];
  if (identidade?.regras.trim()) campos.push("identidade_visual.regras");
  if (identidade?.fonte_titulo.trim()) {
    campos.push("identidade_visual.fonte_titulo");
  }
  if (identidade?.fonte_texto.trim()) {
    campos.push("identidade_visual.fonte_texto");
  }
  if (imagemApoioIncluida) {
    campos.push("identidade_visual.imagem_path");
    partes.push(
      "Use esta imagem como referência de estilo e assunto da marca.",
    );
  }
  if (modo === "familia") {
    campos.push("lotes.visual_ref_path");
  }
  if (modo === "familia") {
    partes.push(
      "Mantenha a mesma cena, estilo, paleta e assunto da imagem de referência.",
    );
    partes.push(
      `recomponha para a proporção ${
        contexto.formato.proporcao ?? "não definida"
      }.`,
    );
  }
  if (contexto.comentario?.trim()) {
    partes.push(`ajuste pedido: ${contexto.comentario.trim()}.`);
  }
  // Só no conceito: na família a imagem de referência já define a composição.
  if (modo === "conceito") partes.push(ZONA_LIVRE_TITULO[zonaLivre]);
  partes.push(
    "Gere sem nenhum texto, letra, logotipo ou marca d'água na imagem.",
  );
  return { texto: partes.join("\n"), campos: [...new Set(campos)], avisos };
}
