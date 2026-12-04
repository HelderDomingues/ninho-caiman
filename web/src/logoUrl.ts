import type { SupabaseClient } from '@supabase/supabase-js';

export async function urlAssinadaLogo(
  client: SupabaseClient | null,
  caminho: string,
  segundos: number,
): Promise<string | null> {
  if (!client || !caminho) return null;
  try {
    const { data, error } = await client.storage.from('marca').createSignedUrl(caminho, segundos);
    return error ? null : data?.signedUrl || null;
  } catch {
    return null;
  }
}
