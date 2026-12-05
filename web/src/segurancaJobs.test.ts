import { describe, expect, it } from 'vitest';

// Carrega o texto de todos os arquivos do front sem depender de tipos do Node.
const fontes = import.meta.glob('./*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe('conteúdo de jobs', () => {
  it('nenhum arquivo do front lê jobs.saida ou usa select(*) em jobs', () => {
    const entradas = Object.entries(fontes).filter(([nome]) => !/\.test\.tsx?$/.test(nome));
    expect(entradas.length).toBeGreaterThan(10);
    for (const [nome, texto] of entradas) {
      expect(texto, `${nome}: select(*) em jobs`).not.toMatch(/from\(\s*['"]jobs['"]\s*\)[\s\S]{0,300}?select\(\s*['"]\*['"]\s*\)/);
      expect(texto, `${nome}: jobs.saida`).not.toMatch(/from\(\s*['"]jobs['"]\s*\)[\s\S]{0,300}?\bsaida\b/);
    }
  });
});
