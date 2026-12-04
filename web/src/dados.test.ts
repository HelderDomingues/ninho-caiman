/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

import dadosSource from './dados.ts?raw';

describe('carregarPecas relationship hints', () => {
  it('selects the pieces through pecas.lote_id', () => {
    // Since 0010, lotes and pecas have FKs in both directions; implicit embedding is ambiguous to PostgREST.
    const match = dadosSource.match(/supabase\.from\('lotes'\)\.select\('([^']+)'\)/);
    expect(match).not.toBeNull();
    expect(match?.[1]).toContain('pecas!lote_id(');
    expect(match?.[1]).not.toContain('pecas(');
  });
});
