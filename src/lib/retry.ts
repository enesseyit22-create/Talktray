/** Short pauses between attempts. Attempt 0 waits 350ms. */
export function retryDelayMs(attempt: number): number {
  return 350 * (attempt + 1);
}

export function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

/** Network, timeouts, and server errors can be tried again. A bad take or a 4xx cannot. */
export function isRetryableProcessCode(code: string): boolean {
  if (!code) return true;
  if (code === 'QUOTA_EXCEEDED' || code === 'quota_exceeded') return false;
  if (code === 'UNAUTHENTICATED' || code === 'RECORDING_REQUIRED' || code === 'RECORDING_NOT_FOUND') return false;
  if (code === 'ALREADY_PROCESSED' || code === 'BLOCKED') return false;
  if (code === 'STT_EMPTY' || code === 'AUDIO_NOT_FOUND' || code === 'MISSING_PROVIDER_KEY' || code === 'MISSING_LLM_KEY') return false;
  if (code === 'STT_TIMEOUT' || code === 'CREDITS_UNAVAILABLE') return true;
  const http = /^(?:STT|LLM|SUMMARY)_(\d+)$/.exec(code);
  if (http) return isRetryableStatus(Number(http[1]));
  if (code.startsWith('STT_') || code.startsWith('LLM_') || code.startsWith('SUMMARY_')) return false;
  return true;
}

export async function retryAsync<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      last = error;
      if (attempt === attempts - 1) break;
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs(attempt)));
    }
  }
  throw last;
}
