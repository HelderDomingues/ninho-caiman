# Protótipo navegável do Ninho Caiman

Referência visual e de textos para a implementação. Rode:

```
npm install
npm run dev
```

`npm run build` gera a versão estática em `dist/`.

## Login

O login e o cadastro usam o Supabase Auth. Crie `web/.env.local` a partir de `web/.env.example` e preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` (chave publishable, nunca a secret). Sem sessão, o app mostra a tela de login.

## Notas

- Real no banco: login, Configurações em seções (Marca, Identidade visual, Redes, Personas, Formatos, Fontes, Limites e rotina), Novo tema, lista, galeria e detalhe de Peças, versões, aprovação, recusa, publicação manual, Hoje, Pautas e Calendário. O calendário navega entre meses.
- Configurações: cada seção salva sozinha, com barra "Você tem alterações não salvas". Identidade visual usa o bucket privado `marca` (caminho `{account_id}/arquivo`). O ajuste de tom e público fica por rede em `account_redes`, não mais por formato. Operador só lê.
- Galeria: consulta a view `v_galeria_pecas` com filtros de rede, estado e tema, busca por tema e paginação de 24 em 24. Arte por URL assinada do bucket privado `pecas` quando a versão tem `asset_paths`; sem arquivo, placeholder na proporção do formato. O bucket e a policy de leitura entram com `0007_galeria.sql`.
- Ainda simulado: arte e legenda geradas por IA, edição da matriz, personas dentro da matriz, avisos e geração real. Os dados de exemplo ficam em `src/data.ts`.
- O cadastro público está desligado no front (`CADASTRO_ABERTO = false` em `src/auth.tsx`). Para fechar de verdade, desligue "Allow new users to sign up" no painel do Supabase.
- O protótipo original rodava numa plataforma interna. Nesta versão o roteamento usa `react-router-dom` (HashRouter) e o botão de copiar legenda é um componente local em `src/ui.tsx`. Layout, textos e fluxo são os mesmos do original publicado.
- Versão online (somente leitura): https://files.instinct.com/vezq54qgrcqk-prototipo-do-harness-com-o-fluxo
- Testado em 04/12/2026: `npm install`, `npm run build` e montagem das telas principais sem erro.
