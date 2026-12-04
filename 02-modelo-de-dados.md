# Modelo de dados

Banco: Postgres (Supabase). Migração: `03-migracao-inicial.sql`. Ela já foi aplicada em 03/12/2026 no Supabase de teste, sem erro: 22 tabelas, a view `v_galeria_pecas` (23 objetos no painel) e os 7 formatos. Não rode de novo nesse banco. Mudanças no esquema entram como novas migrações (`0002_...`).

## Tabelas
| Tabela | Para que serve |
|---|---|
| profiles | usuário (liga ao auth do Supabase) |
| teams, team_members | times e papéis (admin, operador) |
| accounts | marca. `escopo` time ou pessoal, `modo_aprovacao` quem_opera ou so_admin |
| formatos, account_formatos | catálogo de 7 formatos e quais cada conta usa |
| personas, fontes, rotina_pesquisa | configuração por conta |
| pautas | sugestões e temas aceitos, com fonte e link |
| matriz_meses, matriz_linhas | plano do mês |
| lotes | um tema que gerou N peças |
| pecas | uma peça por rede e formato, `lote_id`, `estado` |
| peca_versoes | versões; imutável depois de aprovada |
| aprovacoes | quem aprovou, resumo e hash do conteúdo |
| publicacoes | marcação manual de publicada |
| limites | versões máximas e teto de gasto |
| avisos | notificações dentro da plataforma |
| uso_eventos | tokens e custo por passo, inclusive descartados |
| jobs | fila de trabalho (geração, pesquisa) |
| auditoria | trilha de ações |
| v_galeria_pecas (view) | dados da galeria: rótulo, tema, capa |

## Relações principais
- accounts 1:N pautas, lotes, pecas, matriz_meses.
- lotes 1:N pecas (`pecas.lote_id`).
- pecas 1:N peca_versoes; peca_versoes 1:1 aprovacoes; pecas 1:1 publicacoes.
- pautas 1:N lotes (um tema vem de uma pauta ou é digitado).

## Estado da peça e rótulo na galeria
| estado | rótulo |
|---|---|
| criada, em_revisao | Em revisão |
| aprovada | Aguardando publicação |
| publicada | Publicada |
| recusada | Recusada |

## Transições
- em_revisao > aprovada: insere em `aprovacoes` (exige `can_approve`), versão vira aprovada.
- em_revisao > em_revisao (v+1): Pedir ajuste cria nova versão e marca a anterior como substituída.
- aprovada > publicada: insere em `publicacoes`.
- em_revisao > recusada: guarda motivo.
Faça essas transições em funções RPC (security definer), não direto do front, para manter a regra num lugar só.

## Segurança
RLS ligado em todas as tabelas. Acesso por `can_access_account`, aprovação por `can_approve`, limites só por admin. Storage: bucket privado `pecas`, caminho `{account_id}/{peca_id}/v{n}/arquivo`.

## Pendências do modelo
- Confirmar proporções e limites marcados "a confirmar" na tabela `formatos`.
- Definir o que a conta pessoal herda de marca (hipótese: nada, cada conta tem a sua).
