import { limparTravessoes, parsearTexto } from "./limpeza.ts";

function assertIgual<T>(obtido: T, esperado: T, nome: string) {
  if (JSON.stringify(obtido) !== JSON.stringify(esperado)) {
    throw new Error(
      `${nome}: esperado ${JSON.stringify(esperado)}, obtido ${
        JSON.stringify(obtido)
      }`,
    );
  }
}

function assert(condicao: unknown, nome: string) {
  if (!condicao) throw new Error(nome);
}

function deveLancar(acao: () => unknown, nome: string) {
  try {
    acao();
  } catch {
    return;
  }
  throw new Error(nome);
}

Deno.test("substitui travessão e meia-risca por vírgula", () => {
  assertIgual(limparTravessoes("A — B – C"), "A, B, C", "pontuação");
});

Deno.test("limpa, corta e valida saída JSON de texto", () => {
  const bruto = JSON.stringify({
    persona: "Gestor",
    chamada: "Mais — texto de chamada",
    legenda: "123456789",
    texto_alternativo: "Descrição – visual",
    slides: [{ texto: "Slide — um", visual: "Fundo – azul" }],
    visual_conceito: {
      cena: "Cena — clara",
      clima: "Calmo",
      cores_da_marca: "verde e branco",
    },
    checagem: [
      { item: "PT-BR simples e sem travessão", ok: true, detalhe: "Revisado" },
      {
        item: "Sem fato ou número externo sem fonte",
        ok: true,
        detalhe: "Ideia própria",
      },
      { item: "Coerência com persona e tom", ok: true, detalhe: "Coerente" },
    ],
  });
  const texto = parsearTexto(bruto, { limite_chamada: 8, limite_legenda: 5 });

  assertIgual(texto.chamada, "Mais, te", "limite da chamada");
  assertIgual(texto.legenda, "12345", "limite da legenda");
  assertIgual(texto.persona, "Gestor", "persona usada");
  assertIgual(texto.slides[0].texto, "Slide, um", "limpeza do slide");
  assertIgual(texto.visual_conceito.cena, "Cena, clara", "limpeza do conceito");
  assert(
    texto.checagem.some((item) =>
      item.item === "Ideia própria, sem fonte externa"
    ),
    "checagem de fonte",
  );
  assert(!JSON.stringify(texto).match(/[—–]/), "não deve sobrar travessão");
});

Deno.test("persona escolhida precisa pertencer à conta e à rede disponíveis", () => {
  const opcoes = {
    limite_chamada: 100,
    limite_legenda: 2200,
    persona_fixa: null,
    personas_disponiveis: [{
      id: "persona-a",
      nome: "Gestor",
      descricao: "Decide com pouco tempo",
    }],
    regras_cadastradas: true,
  };
  const resposta = JSON.stringify({
    persona: "Outra conta",
    chamada: "Chamada",
    legenda: "Legenda",
    texto_alternativo: "Descrição",
    slides: [],
    visual_conceito: {
      cena: "Cena",
      clima: "Clima",
      cores_da_marca: "Azul",
    },
    checagem: [],
  });
  deveLancar(
    () => parsearTexto(resposta, opcoes),
    "persona fora das opções permitidas deve falhar",
  );
});

Deno.test("sem persona e sem regras produz checks positivos com detalhe exato", () => {
  const opcoes = {
    limite_chamada: 100,
    limite_legenda: 2200,
    persona_fixa: null,
    personas_disponiveis: [],
    regras_cadastradas: false,
  };
  const resposta = JSON.stringify({
    persona: "",
    chamada: "Chamada",
    legenda: "Legenda",
    texto_alternativo: "Descrição",
    slides: [],
    visual_conceito: {
      cena: "Cena",
      clima: "Clima",
      cores_da_marca: "Azul",
    },
    checagem: [],
  });
  const parsed = parsearTexto(resposta, opcoes);
  assertIgual(parsed.persona, null, "sem persona");
  assert(
    parsed.checagem.some((check) =>
      check.item === "Persona adequada" && check.ok &&
      check.detalhe === "sem persona cadastrada"
    ),
    "check sem persona",
  );
  assert(
    parsed.checagem.some((check) =>
      check.item === "Regras da marca" && check.ok &&
      check.detalhe === "sem regras cadastradas"
    ),
    "check sem regras",
  );
});

Deno.test("checagem inclui os quatro itens de configuração quando a resposta os omite", () => {
  const opcoes = {
    limite_chamada: 100,
    limite_legenda: 2200,
    persona_fixa: null,
    personas_disponiveis: [{
      id: "persona-a",
      nome: "Gestor",
      descricao: "Decide com pouco tempo",
    }],
    regras_cadastradas: true,
  };
  const resposta = JSON.stringify({
    persona: "Gestor",
    chamada: "Chamada",
    legenda: "Legenda",
    texto_alternativo: "Descrição",
    slides: [],
    visual_conceito: {
      cena: "Cena",
      clima: "Clima",
      cores_da_marca: "Azul",
    },
    checagem: [],
  });
  const parsed = parsearTexto(resposta, opcoes);
  for (
    const item of [
      "Regras da marca",
      "Público e tom gerais",
      "Ajuste da rede",
      "Persona adequada",
    ]
  ) {
    assert(
      parsed.checagem.some((check) => check.item === item),
      `inclui check de configuração: ${item}`,
    );
  }
});

Deno.test("rejeita JSON inválido e campos obrigatórios ausentes", () => {
  deveLancar(
    () => parsearTexto("{inválido", { limite_chamada: 10, limite_legenda: 20 }),
    "JSON malformado deve falhar",
  );
  deveLancar(
    () =>
      parsearTexto(JSON.stringify({ chamada: "faltam campos" }), {
        limite_chamada: 10,
        limite_legenda: 20,
      }),
    "campos ausentes devem falhar",
  );
});
