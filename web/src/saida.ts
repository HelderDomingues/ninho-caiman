// Avisa a barra lateral que há alterações não salvas em Configurações.
// O HashRouter não tem blocker de navegação, então o clique é cancelado no próprio menu.
export const saida = { ativo: false };

export function confirmarSaida(e: { preventDefault: () => void }) {
  if (!saida.ativo) return true;
  if (window.confirm('Há alterações não salvas. Sair assim mesmo?')) {
    saida.ativo = false;
    return true;
  }
  e.preventDefault();
  return false;
}
