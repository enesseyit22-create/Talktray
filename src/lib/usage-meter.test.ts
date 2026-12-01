import { describe, expect, it } from 'vitest';

import { factsFromRecordings, factsFromRpc, giftUntilFromRpc, nextMonthReset, resetsAtFromRpc, usageMeter, usageProgress } from './usage-meter';

const base = {
  completedEver: 1,
  completedMonth: 1,
  trialLimit: 3,
  freeMonthLimit: 25 as number | null,
  proMonthLimit: 1000,
};

describe('usageMeter', () => {
  it('shows the monthly free cap, including during the first recordings', () => {
    expect(usageMeter(false, base)).toEqual({ kind: 'month', count: 1, limit: 25 });
    expect(usageMeter(false, { ...base, completedEver: 1, completedMonth: 1, freeMonthLimit: 10 })).toEqual({
      kind: 'month',
      count: 1,
      limit: 10,
    });
  });

  it('shows the Pro fair-use cap for the month', () => {
    expect(usageMeter(true, { ...base, completedEver: 10, completedMonth: 4 })).toEqual({
      kind: 'month',
      count: 4,
      limit: 1000,
    });
  });

  it('drops the bar when the free month is unlimited', () => {
    const meter = usageMeter(false, { ...base, completedEver: 4, freeMonthLimit: null });
    expect(meter).toEqual({ kind: 'open', count: 1, limit: null });
    expect(usageProgress(meter)).toBe(0);
    expect(usageProgress({ kind: 'trial', count: 2, limit: 3 })).toBeCloseTo(2 / 3);
  });

  it('reads the caller usage payload and falls back on junk', () => {
    expect(
      factsFromRpc(
        { completed_ever: 2, completed_month: 2, trial_limit: 3, free_month_limit: 25, pro_month_limit: 1000 },
        base,
      ).completedEver,
    ).toBe(2);
    expect(factsFromRpc({ completed_ever: 'nope', free_month_limit: null }, base).freeMonthLimit).toBeNull();
    expect(factsFromRpc({}, base).proMonthLimit).toBe(1000);
    expect(giftUntilFromRpc({ gift_until: 'infinity' })).toBe('infinity');
    expect(giftUntilFromRpc({ gift_until: null })).toBeNull();
    expect(giftUntilFromRpc({ completed_ever: 1 })).toBeUndefined();
  });

  it('resets at the next month in the user zone when the account date is unknown', () => {
    const reset = nextMonthReset(new Date('2026-11-11T12:00:00.000Z'), 'Europe/Istanbul');
    expect(reset.toISOString()).toBe('2026-11-30T21:00:00.000Z');
  });

  it('renews on the signup day and ignores earlier recordings in the calendar month', () => {
    const anchor = new Date('2026-01-25T00:00:00.000Z');
    const now = new Date('2026-02-10T00:00:00.000Z');
    expect(nextMonthReset(now, 'UTC', anchor).toISOString()).toBe('2026-02-25T00:00:00.000Z');
    const facts = factsFromRecordings(
      [
        { status: 'ready', createdAt: '2026-02-01T00:00:00.000Z' },
        { status: 'ready', createdAt: '2026-01-20T00:00:00.000Z' },
        { status: 'failed', createdAt: '2026-02-02T00:00:00.000Z' },
      ],
      'UTC',
      { free_recordings_per_month: 25 },
      now,
      anchor,
    );
    expect(facts.completedMonth).toBe(1);
    expect(facts.completedEver).toBe(2);
    expect(resetsAtFromRpc({ resets_at: '2026-02-25T00:00:00.000Z' })).toBe('2026-02-25T00:00:00.000Z');
    expect(resetsAtFromRpc({ completed_ever: 1 })).toBeNull();
  });
});
