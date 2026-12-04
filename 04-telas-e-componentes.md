# Telas e componentes

Produto: Ninho Caiman.

Referência visual: o protótipo (React + Vite + TypeScript), na pasta `web/` deste pacote. Rode com `npm install` e `npm run dev`. Código em `web/src/App.tsx`, `ui.tsx`, `data.ts`, `style.css`. Reproduza o layout e os textos.

## Navegação
Menu lateral no desktop: Hoje, Pautas, Calendário, Peças (com contador de pendentes), Configurações. No celular: menu inferior. Seletor de conta no topo. Botão "+ Novo tema" sempre visível.

## Telas
| Tela | Conteúdo |
|---|---|
| Hoje | cards: peças para revisar, prontas para publicar, "Precisa de conteúdo novo?" |
| Pautas | "Ideias de pauta": sugeridas, aceitas, descartadas; botão para criar tema da pauta |
| Novo tema | 3 passos: tema, redes, quem escreve. Botão "Criar N peças deste tema" |
| Calendário | mês com linhas da matriz e peças |
| Peças | abas Para revisar, Prontas para publicar, Publicadas, Todas. Alternador Lista/Galeria. Lista agrupada por tema. Detalhe da peça. |
| Configurações | Marca, personas, formatos, fontes, rotina, limites |

## Componentes
- `Art`: renderiza a arte da peça (camada de texto sobre a imagem). Reusado na lista, no detalhe e na galeria.
- `PieceCard`: card da galeria, com rótulo e borda por status.
- `ThemeGroupHeader`: "N peças neste tema, X de Y aprovadas".
- `ViewToggle`: Lista | Galeria.
- `GalleryGrid` e `GallerySummary`: grade e linha de resumo.
- `Stepper` de estado: Criada, Em revisão, Aprovada, Publicada.
- `VersionTabs`: v1 substituída, v2 em revisão.
- `DecisionBar`: Aprovar, Pedir ajuste, Recusar. No celular fica antes da arte.
- `AutoCheck`: revisão automática, "5 de 5 ok. Ver detalhes".
- `FormatPicker`: atalhos e lista de redes e formatos.
- `PublishPanel`: Baixar arte, Copiar legenda, Marcar como publicada.
- `NoticeBadge`: selo de avisos.

## Comportamentos a respeitar
- Novo tema abre com "Todos os estáticos" marcado.
- Galeria troca para a aba Todas; clicar no card abre o detalhe com "Voltar à galeria".
- Mobile primeiro: testar em 390 px.
- Estados vazios com texto de próximo passo, nunca tela em branco.
- Textos em PT-BR, simples, sem jargão.

## Mapa tela para dados
- Peças (lista e galeria): `pecas` + `lotes` + `v_galeria_pecas`.
- Detalhe: `peca_versoes`, `aprovacoes`, `publicacoes`.
- Novo tema: insere `lotes` e N `pecas` e enfileira `jobs`.
