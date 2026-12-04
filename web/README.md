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

- Real no banco: login, Configurações, Novo tema e a lista de Peças criadas. A RPC `criar_tema` grava lote, peças, primeira versão simulada e jobs pendentes, sem custo.
- Ainda simulado: Pautas, matriz, calendário, detalhe de peça, versões, aprovação, publicação e galeria. Os dados de exemplo ficam em `src/data.ts`.
- O protótipo original rodava numa plataforma interna. Nesta versão o roteamento usa `react-router-dom` (HashRouter) e o botão de copiar legenda é um componente local em `src/ui.tsx`. Layout, textos e fluxo são os mesmos do original publicado.
- Versão online (somente leitura): https://files.instinct.com/vezq54qgrcqk-prototipo-do-harness-com-o-fluxo
- Testado em 03/12/2026: `npm install`, `npm run build` e montagem das telas principais sem erro.
