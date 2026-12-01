/** Turns a Supabase or fetch error into a message the groups screen can show. */
export function classifyCircleError(error: unknown): 'network' | 'notFound' | 'full' {
  const record = error && typeof error === 'object' ? (error as { code?: string; message?: string }) : {};
  const code = record.code ?? '';
  const message = `${record.message ?? ''} ${error instanceof Error ? error.message : ''}`;
  if (code === 'P0002' || /not found|invite not found/i.test(message)) return 'notFound';
  if (code === 'P0001' || /too many/i.test(message)) return 'full';
  return 'network';
}
