/** Cold-start check gives up so a slow network cannot hold the splash. */
export const COLD_START_TIMEOUT_MS = 3500;

/** Foreground checks are at most about once every 10 minutes. */
export const FOREGROUND_INTERVAL_MS = 10 * 60 * 1000;

/** Long enough for the updating screen to paint before reload. */
export const PENDING_RELOAD_DELAY_MS = 600;

export type UpdateReason = 'cold' | 'foreground' | 'manual';

export function shouldCheckForUpdate(input: {
  enabled: boolean;
  dev: boolean;
  captureActive: boolean;
  reason: UpdateReason;
  now: number;
  lastCheckAt: number | null;
}): 'skip' | 'defer' | 'check' {
  if (!input.enabled || input.dev) return 'skip';
  if (input.captureActive) return 'defer';
  if (
    input.reason === 'foreground' &&
    input.lastCheckAt != null &&
    input.now - input.lastCheckAt < FOREGROUND_INTERVAL_MS
  ) {
    return 'skip';
  }
  return 'check';
}

export function shouldApplyPending(input: {
  enabled: boolean;
  dev: boolean;
  captureActive: boolean;
  updatePending: boolean;
}): 'skip' | 'defer' | 'reload' {
  if (!input.enabled || input.dev || !input.updatePending) return 'skip';
  if (input.captureActive) return 'defer';
  return 'reload';
}

export function settleWithin<T>(
  work: Promise<T>,
  ms: number,
): Promise<{ status: 'ok'; value: T } | { status: 'timeout' } | { status: 'error' }> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: { status: 'ok'; value: T } | { status: 'timeout' } | { status: 'error' }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => finish({ status: 'timeout' }), ms);
    work.then(
      (value) => finish({ status: 'ok', value }),
      () => finish({ status: 'error' }),
    );
  });
}
