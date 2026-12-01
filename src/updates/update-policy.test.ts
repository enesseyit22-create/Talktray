import { describe, expect, it } from 'vitest';

import {
  COLD_START_TIMEOUT_MS,
  FOREGROUND_INTERVAL_MS,
  settleWithin,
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
    expect(shouldApplyPending({ enabled: false, dev: false, captureActive: false, updatePending: true })).toBe('skip');
  });

  it('defers while a recording or upload is in progress', () => {
    expect(shouldCheckForUpdate({ ...base, captureActive: true, reason: 'cold' })).toBe('defer');
    expect(shouldCheckForUpdate({ ...base, captureActive: true, reason: 'foreground' })).toBe('defer');
    expect(shouldCheckForUpdate({ ...base, captureActive: true, reason: 'manual' })).toBe('defer');
    expect(shouldApplyPending({ enabled: true, dev: false, captureActive: true, updatePending: true })).toBe('defer');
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

  it('reloads a downloaded update when nothing is recording', () => {
    expect(shouldApplyPending({ enabled: true, dev: false, captureActive: false, updatePending: true })).toBe('reload');
    expect(shouldApplyPending({ enabled: true, dev: false, captureActive: false, updatePending: false })).toBe('skip');
  });

  it('times out a cold-start check that does not answer in time', async () => {
    expect(COLD_START_TIMEOUT_MS).toBeGreaterThanOrEqual(3000);
    expect(COLD_START_TIMEOUT_MS).toBeLessThanOrEqual(4000);
    const slow = settleWithin(new Promise((resolve) => setTimeout(() => resolve('late'), 40)), 10);
    await expect(slow).resolves.toEqual({ status: 'timeout' });
    const fast = settleWithin(Promise.resolve('ok'), 30);
    await expect(fast).resolves.toEqual({ status: 'ok', value: 'ok' });
    const failed = settleWithin(Promise.reject(new Error('offline')), 30);
    await expect(failed).resolves.toEqual({ status: 'error' });
  });
});
