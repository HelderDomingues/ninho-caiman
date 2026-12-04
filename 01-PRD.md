# PRD: Ninho Caiman (MVP)

Dono: Helder Domingues. Protótipo navegável: https://files.instinct.com/vezq54qgrcqk-prototipo-do-harness-com-o-fluxo

## 1. Objetivo
Tirar a produção de conteúdo estático da equipe (Danilo e outros). Uma pessoa que abre o produto pela primeira vez chega à peça final aprovada e pronta para publicar, sem ajuda.

Meta de sucesso: de "Novo tema" até "peça aprovada" em menos de 5 minutos, sem treinamento.

## 1.1 Como começar a construir
Abra `AGENTS.md`, seção "Próximo passo". O passo 1 (migração aplicada no Supabase de teste) já está feito. O próximo entregável é o passo 2: login, contas e RLS.

## 1.2 Endereço
Domínio de produção previsto: ninho.caimantech.com.br (subdomínio do domínio existente da Caiman Tech).

## 2. Fora do escopo do MVP
- Publicação automática nas redes (é manual).
- Aviso por WhatsApp (fica para depois, via Waha).
- Gasto com geração de imagem ou vídeo. Nenhuma geração paga roda sem um valor definido nos limites e sem OK do Helder.
- Vídeo é opcional e nunca é o padrão. O padrão é estático.

## 3. Decisões registradas
| # | Decisão | Origem |
|---|---|---|
| 1 | Aprova quem está operando. No início todos têm poder de aprovar. Há contas de time e contas pessoais. | Helder, WhatsApp, 28/11 |
| 2 | Avisos só dentro da plataforma no MVP. WhatsApp via Waha depois. | Helder, 28/11 10:40 |
| 3 | Publicação manual: baixar a arte, copiar a legenda, marcar como publicada. | Aplicada, sem objeção |
| 4 | Fontes e rotina de pesquisa ficam em Configurações, para todos. | Aplicada, sem objeção |
| 5 | Estático é o padrão. | Aplicada, sem objeção |
| 6 | Criação é em lote por tema: um tema gera uma peça por rede e formato, cada uma na linguagem do canal. Peça única é exceção. | Helder, observação 1 |
| 7 | Galeria visual em Peças, ao lado da lista, mostrando publicadas e aguardando publicação. | Helder, observação 2 |

Decisões 3 a 5 seguem valendo até o Helder dizer o contrário.

## 4. Papéis e contas
- Papéis: admin e operador. No início os dois aprovam. A conta tem `modo_aprovacao`: `quem_opera` (padrão) ou `so_admin` (para endurecer depois sem mudar código).
- Contas de time (Agropulse, Caiman, Crie Valor): compartilhadas entre membros.
- Contas pessoais (Helder Domingues, Danilo Chaves): só o dono vê.
- Só admin muda limites. Fontes e rotina são editáveis por todos que acessam a conta.

## 5. Fluxo principal
1. **Hoje**: lista o que precisa de decisão (peças para revisar, prontas para publicar) e o card "Precisa de conteúdo novo?".
2. **Novo tema** (3 passos):
   1. O que postar: escrever um tema ou usar uma pauta aceita. "Mais opções" traz origem e fonte.
   2. Em quais redes: atalhos "Todos os estáticos" (pré-seleção), "Todos, com vídeo", "Só uma peça". Lista de redes e formatos marcável. Botão: "Criar N peças deste tema".
   3. Quem escreve o texto: IA ou manual.
3. O sistema cria um **lote** e uma peça por rede e formato marcado, cada uma com texto na linguagem do canal e na proporção do formato.
4. **Peças > Para revisar**: lista agrupada por tema ("N peças neste tema, X de Y aprovadas"). Cada peça mostra a arte, a legenda, a revisão automática e a decisão: Aprovar, Pedir ajuste, Recusar.
5. **Aprovada** vira "Aguardando publicação". O usuário baixa a arte, copia a legenda, publica na rede e marca "Publicada".

## 6. Regras de negócio
### Peças e versões
- Estados da peça: Criada, Em revisão, Aprovada, Publicada, e Recusada.
- Cada ajuste cria uma nova versão. A versão anterior vira "substituída".
- Só a última versão pode ser aprovada.
- Versão aprovada é imutável (trigger no banco). A aprovação guarda um hash do conteúdo.
- Máximo de versões por peça: padrão 3 (configurável de 1 a 20). Ao chegar no limite, o botão Pedir ajuste explica e sugere recusar ou editar à mão.
### Lote
- Um tema gera um `lote` com N peças. Cada peça tem `lote_id`.
- Peça única é um lote de 1 peça (atalho "Só uma peça").
- Fora do MVP, sugestão v1.1: "Aprovar todas as prontas deste tema".
### Qualidade (barra mínima)
- Texto como camada sobre a imagem, nunca embutido na imagem gerada.
- 2 a 3 passes por peça.
- Revisão automática contra o briefing antes de chegar ao revisor (itens com ok ou não, e detalhe).
- Design system e regras de logo da marca aplicados em todo formato.
- Fato ou dado externo exige fonte com link. Ideia própria é marcada como "Ideia própria, sem fonte externa".
### Limites e custo
- `max_versoes_por_peca`, `teto_gasto_por_pauta_centavos`. Teto vazio bloqueia geração paga.
- Cada passo grava tokens e custo em `uso_eventos`, inclusive tentativas descartadas.
### Avisos
- Selo e lista dentro da plataforma. Nenhuma saída por WhatsApp ou e-mail no MVP.
### Publicação manual
- Botões: Baixar arte, Copiar legenda, Marcar como publicada (guarda quem e quando; link opcional).

## 7. Galeria de peças
- Em Peças, alternador "Ver como: Lista | Galeria". Galeria abre na aba "Todas".
- Linha de resumo: N publicadas, N aguardando publicação, N em revisão.
- Grade de cards com a arte, rótulo e borda superior colorida: Publicada (verde), Aguardando publicação (lima), Em revisão (âmbar), Recusada (vermelho).
- Clicar no card abre o detalhe, com "Voltar à galeria".
- Filtros por rede e por tema entram na v1.1.

## 8. Pautas, matriz e calendário
- Pautas: sugeridas pela rotina de pesquisa ou manuais; aceitar, descartar. Pauta aceita alimenta Novo tema.
- Matriz do mês: linhas de tema, persona, formato, objetivo, data. Aprovada por um usuário.
- Calendário: mostra linhas da matriz e peças com data de publicação.
- Configurações: Marca, personas, formatos ativos, fontes, rotina de pesquisa, limites.

## 9. Medição
- Tempo de Novo tema até aprovação.
- Peças aprovadas sem ajuste na primeira versão.
- Custo por peça (soma de `uso_eventos`).

## 10. Observações do Helder (espaço para as próximas)
- Obs. 3: ______
- Obs. 4: ______
- Obs. 5: ______
