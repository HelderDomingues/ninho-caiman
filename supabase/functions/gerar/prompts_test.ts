import {
  montarPromptImagem,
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
  conta: { nome: "Conta de teste" },
  peca: {
    id: "peca-a",
    formato_id: "ig_carrossel",
    texto_origem: "ia",
    exige_arte: true,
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
  const prompt = montarPromptTexto(contexto);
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
  }, "conceito");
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
  }, "familia");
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
