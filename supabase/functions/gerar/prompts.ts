export type ContextoGeracao = {
  job: { id: string; tipo: string; entrada: Record<string, unknown> };
  conta: { nome: string };
  peca: {
    id: string;
    formato_id: string;
    texto_origem: string;
    exige_arte: boolean;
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
  persona: { nome: string; descricao: string } | null;
  rede: { perfil: string; ajuste: string } | null;
  identidade: {
    cor_primaria: string;
    cor_secundaria: string;
    fonte_titulo: string;
    fonte_texto: string;
    regras: string;
    logo_path: string;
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
export type ModoImagem = "conceito" | "familia";

export const SCHEMA_TEXTO: Record<string, unknown> = {
  type: "object",
  properties: {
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

export function montarPromptTexto(contexto: ContextoGeracao): string {
  const ajuste = contexto.job.entrada.modo === "ajuste";
  const formato = contexto.formato;
  const identidade = contexto.identidade;
  const redes = contexto.rede;
  return [
    "Você escreve conteúdo de marketing em PT-BR simples para uma equipe que revisa cada peça.",
    "Use fatos fornecidos pelo usuário, não invente fatos, números ou fontes externas.",
    "Sem pesquisa externa disponível: crie uma ideia própria e inclua essa informação na checagem.",
    "Não use travessão nem meia-risca.",
    "Retorne somente o JSON solicitado pelo schema, sem Markdown ou texto fora do JSON.",
    "",
    linha("Conta", contexto.conta.nome),
    linha("Tema", contexto.tema),
    linha(
      "Persona",
      contexto.persona
        ? `${contexto.persona.nome}. ${contexto.persona.descricao}`
        : null,
    ),
    linha("Perfil da rede", redes?.perfil),
    linha("Tom e público desta rede", redes?.ajuste),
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
    linha("Cor primária", identidade?.cor_primaria),
    linha("Cor secundária", identidade?.cor_secundaria),
    linha("Fonte do título", identidade?.fonte_titulo),
    linha("Fonte do texto", identidade?.fonte_texto),
    linha("Regras de marca e design", identidade?.regras),
    ajuste ? linha("Comentário do ajuste", contexto.comentario) : "",
    ajuste ? `Versão anterior:\n${textoVersaoAnterior(contexto)}` : "",
    "",
    "A checagem deve avaliar: limites de caracteres, PT-BR simples e sem travessão, ausência de fatos externos sem fonte, e coerência com a persona e o tom.",
    "visual_conceito descreve cena, clima e cores da marca em palavras. Não inclua texto para ser escrito na imagem.",
  ].filter(Boolean).join("\n");
}

export function montarPromptImagem(
  contexto: ContextoGeracao,
  conceito: ConceitoVisual,
  modo: ModoImagem,
): string {
  const identidade = contexto.identidade;
  const partes = [
    modo === "familia"
      ? "Use a imagem de referência enviada."
      : "Gere um visual conceito somente a partir deste texto.",
    `Conceito visual: cena ${conceito.cena}; clima ${conceito.clima}; cores da marca ${conceito.cores_da_marca}.`,
    linha("Cor primária da marca", identidade?.cor_primaria),
    linha("Cor secundária da marca", identidade?.cor_secundaria),
    linha("Regras de marca e design", identidade?.regras),
    `Proporção de saída: ${contexto.formato.proporcao ?? "não definida"}.`,
  ];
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
  partes.push(
    "Gere sem nenhum texto, letra, logotipo ou marca d'água na imagem.",
  );
  return partes.join("\n");
}
