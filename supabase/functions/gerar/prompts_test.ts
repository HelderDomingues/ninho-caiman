import {
  montarPromptImagem,
  ZONA_LIVRE_TITULO,
  montarPromptTexto,
  SCHEMA_TEXTO,
} from "./prompts.ts";

function assert(condicao: unknown, nome: string) {
  if (!condicao) throw new Error(nome);
}

const contexto = {
  job: {
    id: "job-a",
    tipo: "gerar_texto",
    entrada: { modo: "ajuste", comentario: "Mais direto" },
  },
  conta: {
    nome: "Conta de teste",
    publico_geral: "Donos de pequenas empresas",
    tom_de_voz: "Direto e acolhedor",
  },
  peca: {
    id: "peca-a",
    formato_id: "ig_carrossel",
    texto_origem: "ia",
    exige_arte: true,
    persona_id: "persona-a",
  },
  formato: {
    id: "ig_carrossel",
    canal: "Instagram",
    formato: "Carrossel",
    proporcao: "3:4",
    limite_legenda: 2200,
    limite_chamada: 100,
  },
  tema: "Aprovar antes de gastar",
  persona: { nome: "Gestor", descricao: "Decide com pouco tempo" },
  personas_rede: [
    { id: "persona-a", nome: "Gestor", descricao: "Decide com pouco tempo" },
  ],
  rede: { perfil: "@conta", ajuste: "Tom consultivo e claro" },
  identidade: {
    cor_primaria: "#123456",
    cor_secundaria: "#abcdef",
    fonte_titulo: "Inter",
    fonte_texto: "Inter",
    regras: "Logo somente fora da arte gerada.",
    logo_path: "não usar",
  },
  comentario: "Mais direto",
  versao_anterior: {
    n: 1,
    chamada: "Antes",
    legenda: "Legenda anterior",
    texto_alternativo: "Alt anterior",
    slides: [],
  },
  visual_ref_path: "account/peca/v1/ref.png",
  conceito: "Pessoa revisando uma pauta",
};

Deno.test("prompt de texto inclui contexto de rede e versão de ajuste sem path de logo", () => {
  const prompt = montarPromptTexto(contexto).texto;
  for (
    const parte of [
      "Conta de teste",
      "Gestor",
      "Decide com pouco tempo",
      "@conta",
      "Tom consultivo e claro",
      "Logo somente fora da arte gerada.",
      "#123456",
      "Carrossel",
      "2200",
      "Aprovar antes de gastar",
      "Mais direto",
      "Legenda anterior",
    ]
  ) {
    assert(prompt.includes(parte), `prompt deve incluir ${parte}`);
  }
  assert(
    !prompt.includes("account/peca/v1/ref.png"),
    "prompt de texto não deve expor caminho de arquivo",
  );
  assert(
    !prompt.includes("GEMINI_API_KEY"),
    "prompt não deve incluir nome nem valor de secret",
  );
});

Deno.test("schema pede campos JSON de texto, conceito visual e checagem", () => {
  const schema = JSON.stringify(SCHEMA_TEXTO);
  for (
    const campo of [
      "chamada",
      "legenda",
      "texto_alternativo",
      "slides",
      "visual_conceito",
      "persona",
      "cena",
      "clima",
      "cores_da_marca",
      "checagem",
    ]
  ) {
    assert(schema.includes(campo), `schema deve incluir ${campo}`);
  }
});

Deno.test("prompt de conceito é textual e proíbe texto ou marca na arte", () => {
  const prompt = montarPromptImagem(contexto, {
    cena: "Pessoa revisando uma pauta",
    clima: "consultivo",
    cores_da_marca: "azul e branco",
  }, "conceito").texto;
  assert(prompt.includes("Pessoa revisando uma pauta"), "inclui conceito");
  assert(prompt.includes("ajuste pedido: Mais direto"), "inclui comentário");
  assert(
    prompt.includes("sem nenhum texto, letra, logotipo ou marca d'água"),
    "proíbe texto e logo",
  );
});

Deno.test("prompt de família pede recomposição e mesma cena sem prometer identidade exata", () => {
  const prompt = montarPromptImagem(contexto, {
    cena: "Pessoa revisando uma pauta",
    clima: "consultivo",
    cores_da_marca: "azul e branco",
  }, "familia").texto;
  assert(
    prompt.includes("recomponha para a proporção 3:4"),
    "inclui proporção",
  );
  assert(
    prompt.includes("mesma cena, estilo, paleta e assunto"),
    "inclui instrução de família",
  );
  assert(!prompt.includes("idêntica"), "não promete identidade exata");
});

Deno.test("prompt de texto usa a marca geral como base e prioriza o ajuste da rede", () => {
  const prompt = montarPromptTexto(contexto).texto;
  assert(
    prompt.includes("Donos de pequenas empresas"),
    "inclui público geral da conta",
  );
  assert(prompt.includes("Direto e acolhedor"), "inclui tom geral da conta");
  assert(
    prompt.includes("ajuste da rede tem prioridade"),
    "declara precedência do ajuste da rede",
  );
});

Deno.test("prompt de texto lista personas da rede e exige o nome escolhido", () => {
  const variasPersonas = {
    ...contexto,
    peca: { ...contexto.peca, persona_id: null },
    persona: null,
    personas_rede: [
      { id: "persona-a", nome: "Gestor", descricao: "Decide com pouco tempo" },
      {
        id: "persona-b",
        nome: "Operador",
        descricao: "Executa a rotina da equipe",
      },
    ],
  };
  const prompt = montarPromptTexto(variasPersonas).texto;
  assert(prompt.includes("Gestor"), "inclui primeira persona");
  assert(prompt.includes("Operador"), "inclui segunda persona");
  assert(
    prompt.includes("Escolha a persona mais adequada ao tema"),
    "pede escolha pela adequação ao tema",
  );
  assert(
    prompt.includes("retorne o nome exato no campo persona"),
    "pede que o modelo informe a persona escolhida",
  );
});

Deno.test("prompt sem personas usa só público e tom e registra ausência", () => {
  const semPersona = {
    ...contexto,
    peca: { ...contexto.peca, persona_id: null },
    persona: null,
    personas_rede: [],
  };
  const prompt = montarPromptTexto(semPersona).texto;
  assert(prompt.includes("Donos de pequenas empresas"), "mantém público geral");
  assert(prompt.includes("Direto e acolhedor"), "mantém tom geral");
  assert(prompt.includes("sem persona cadastrada"), "anota falta de persona");
});

Deno.test("prompt de imagem aceita cor curta descritiva e omite valores inválidos", () => {
  const imagemComDescricao = montarPromptImagem({
    ...contexto,
    identidade: {
      ...contexto.identidade,
      cor_primaria: "#112233",
      cor_secundaria: "azul petróleo",
    },
  }, {
    cena: "Pessoa revisando uma pauta",
    clima: "consultivo",
    cores_da_marca: "azul e branco",
  }, "conceito");
  assert(imagemComDescricao.texto.includes("#112233"), "preserva a cor hex");
  assert(
    imagemComDescricao.texto.includes("azul petróleo"),
    "usa descrição curta",
  );

  const imagemComCorInvalida = montarPromptImagem({
    ...contexto,
    identidade: {
      ...contexto.identidade,
      cor_secundaria: "azul/rosa",
    },
  }, {
    cena: "Pessoa revisando uma pauta",
    clima: "consultivo",
    cores_da_marca: "azul e branco",
  }, "conceito");
  assert(
    !imagemComCorInvalida.texto.includes("azul/rosa"),
    "omite pontuação não permitida",
  );
  assert(
    imagemComCorInvalida.avisos.some((aviso) =>
      aviso.includes("cor_secundaria")
    ),
    "anota somente o campo da cor inválida",
  );

  const imagemComCorLonga = montarPromptImagem({
    ...contexto,
    identidade: {
      ...contexto.identidade,
      cor_secundaria: "a".repeat(41),
    },
  }, {
    cena: "Pessoa revisando uma pauta",
    clima: "consultivo",
    cores_da_marca: "azul e branco",
  }, "conceito");
  assert(
    !imagemComCorLonga.texto.includes("a".repeat(41)),
    "omite descrição acima de 40 caracteres",
  );
  assert(
    imagemComCorLonga.avisos.some((aviso) => aviso.includes("cor_secundaria")),
    "anota a descrição longa inválida",
  );
});


Deno.test("prompt de conceito pede zona livre (base por padrão, topo opcional); família não", () => {
  const conceito = { cena: "Pessoa revisando uma pauta", clima: "consultivo", cores_da_marca: "azul e branco" };
  assert(montarPromptImagem(contexto, conceito, "conceito").texto.includes(ZONA_LIVRE_TITULO.base), "padrão = base");
  assert(montarPromptImagem(contexto, conceito, "conceito", false, "topo").texto.includes(ZONA_LIVRE_TITULO.topo), "topo");
  assert(!montarPromptImagem(contexto, conceito, "conceito", false, "topo").texto.includes(ZONA_LIVRE_TITULO.base), "topo não traz base");
  assert(!montarPromptImagem(contexto, conceito, "familia").texto.includes(ZONA_LIVRE_TITULO.base), "família não inclui zona livre");
});
