/** A check that does not answer in this time is dropped; nothing waits on it. */
export const CHECK_TIMEOUT_MS = 20_000;

/**
 * A download that finishes this soon after launch is applied right away, behind
 * the logo and "Updating" screen. Later it waits for the next open.
 */
export const STARTUP_WINDOW_MS = 4000;

/** Coming back after at least this long counts as a new open. */
export const RESUME_AFTER_MS = 60 * 1000;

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

/** When the app may restart into a downloaded update: only while it is opening, never mid-use. */
export type OpenMoment = 'startup' | 'resume' | 'in-use';

export function openMoment(input: {
  now: number;
  launchedAt: number;
  backgroundedAt: number | null;
  resuming: boolean;
}): OpenMoment {
  if (input.now - input.launchedAt < STARTUP_WINDOW_MS) return 'startup';
  if (input.resuming && input.backgroundedAt != null && input.now - input.backgroundedAt >= RESUME_AFTER_MS) {
    return 'resume';
  }
  return 'in-use';
}

export function shouldApplyPending(input: {
  enabled: boolean;
  dev: boolean;
  captureActive: boolean;
  updatePending: boolean;
  moment: OpenMoment;
}): 'skip' | 'wait' | 'reload' {
  if (!input.enabled || input.dev || !input.updatePending) return 'skip';
  if (input.captureActive || input.moment === 'in-use') return 'wait';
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
