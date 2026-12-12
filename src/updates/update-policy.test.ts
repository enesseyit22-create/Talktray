import { describe, expect, it } from 'vitest';

import {
  CHECK_TIMEOUT_MS,
  FOREGROUND_INTERVAL_MS,
  openMoment,
  RESUME_AFTER_MS,
  settleWithin,
  STARTUP_WINDOW_MS,
  shouldApplyPending,
  shouldCheckForUpdate,
} from '@/updates/update-policy';

const base = {
  enabled: true,
  dev: false,
  captureActive: false,
  now: 1_000_000,
  lastCheckAt: null as number | null,
};

describe('update check policy', () => {
  it('skips in development and when updates are disabled', () => {
    expect(shouldCheckForUpdate({ ...base, dev: true, reason: 'cold' })).toBe('skip');
    expect(shouldCheckForUpdate({ ...base, enabled: false, reason: 'cold' })).toBe('skip');
    expect(shouldApplyPending({ enabled: false, dev: false, captureActive: false, updatePending: true, moment: 'startup' })).toBe(
      'skip',
    );
  });

  it('defers while a recording or upload is in progress', () => {
    expect(shouldCheckForUpdate({ ...base, captureActive: true, reason: 'cold' })).toBe('defer');
    expect(shouldCheckForUpdate({ ...base, captureActive: true, reason: 'foreground' })).toBe('defer');
    expect(shouldCheckForUpdate({ ...base, captureActive: true, reason: 'manual' })).toBe('defer');
    expect(shouldApplyPending({ enabled: true, dev: false, captureActive: true, updatePending: true, moment: 'startup' })).toBe(
      'wait',
    );
  });

  it('throttles foreground checks to about once every 10 minutes', () => {
    const lastCheckAt = base.now - FOREGROUND_INTERVAL_MS + 1;
    expect(shouldCheckForUpdate({ ...base, reason: 'foreground', lastCheckAt })).toBe('skip');
    expect(shouldCheckForUpdate({ ...base, reason: 'foreground', lastCheckAt: base.now - FOREGROUND_INTERVAL_MS })).toBe(
      'check',
    );
    expect(shouldCheckForUpdate({ ...base, reason: 'cold', lastCheckAt })).toBe('check');
    expect(shouldCheckForUpdate({ ...base, reason: 'manual', lastCheckAt })).toBe('check');
  });

  it('applies a downloaded update only while the app is opening, never mid-use', () => {
    const ready = { enabled: true, dev: false, captureActive: false, updatePending: true };
    expect(shouldApplyPending({ ...ready, moment: 'startup' })).toBe('reload');
    expect(shouldApplyPending({ ...ready, moment: 'resume' })).toBe('reload');
    expect(shouldApplyPending({ ...ready, moment: 'in-use' })).toBe('wait');
    expect(shouldApplyPending({ ...ready, updatePending: false, moment: 'startup' })).toBe('skip');
  });

  it('counts launch and a return after a while as opening', () => {
    const launchedAt = 0;
    expect(openMoment({ now: STARTUP_WINDOW_MS - 1, launchedAt, backgroundedAt: null, resuming: false })).toBe('startup');
    expect(openMoment({ now: STARTUP_WINDOW_MS, launchedAt, backgroundedAt: null, resuming: false })).toBe('in-use');
    const now = 10 * 60 * 1000;
    expect(openMoment({ now, launchedAt, backgroundedAt: now - RESUME_AFTER_MS, resuming: true })).toBe('resume');
    expect(openMoment({ now, launchedAt, backgroundedAt: now - 5000, resuming: true })).toBe('in-use');
    expect(openMoment({ now, launchedAt, backgroundedAt: now - RESUME_AFTER_MS, resuming: false })).toBe('in-use');
  });

  it('times out a check that does not answer in time', async () => {
    expect(CHECK_TIMEOUT_MS).toBeGreaterThan(STARTUP_WINDOW_MS);
    const slow = settleWithin(new Promise((resolve) => setTimeout(() => resolve('late'), 40)), 10);
    await expect(slow).resolves.toEqual({ status: 'timeout' });
    const fast = settleWithin(Promise.resolve('ok'), 30);
    await expect(fast).resolves.toEqual({ status: 'ok', value: 'ok' });
    const failed = settleWithin(Promise.reject(new Error('offline')), 30);
    await expect(failed).resolves.toEqual({ status: 'error' });
  });
});
