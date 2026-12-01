import { describe, expect, it } from 'vitest';

import { anchoredPeriod, daysInMonth, usageAnchor, usagePeriodEnd, usagePeriodStart } from './period';

const istanbul = 'Europe/Istanbul';

describe('anchored usage periods', () => {
  it('runs from the signup day to the same day next month', () => {
    const anchor = new Date('2026-01-25T15:00:00.000Z');
    const now = new Date('2026-02-10T12:00:00.000Z');
    const period = anchoredPeriod(anchor, now, istanbul);
    expect(period.start.toISOString()).toBe('2026-01-24T21:00:00.000Z');
    expect(period.end.toISOString()).toBe('2026-02-24T21:00:00.000Z');
  });

  it('opens the next period on the anchor day', () => {
    const anchor = new Date('2026-01-25T15:00:00.000Z');
    const now = new Date('2026-02-24T21:00:00.000Z');
    const period = anchoredPeriod(anchor, now, istanbul);
    expect(period.start.toISOString()).toBe('2026-02-24T21:00:00.000Z');
    expect(period.end.toISOString()).toBe('2026-03-24T21:00:00.000Z');
  });

  it('keeps the previous period until the anchor instant', () => {
    const anchor = new Date('2026-01-25T15:00:00.000Z');
    const now = new Date('2026-02-24T20:59:59.000Z');
    const period = anchoredPeriod(anchor, now, istanbul);
    expect(period.start.toISOString()).toBe('2026-01-24T21:00:00.000Z');
    expect(period.end.toISOString()).toBe('2026-02-24T21:00:00.000Z');
  });

  it('crosses the new year on a late-month anchor', () => {
    const anchor = new Date('2025-12-25T00:00:00.000Z');
    const now = new Date('2026-01-10T00:00:00.000Z');
    const period = anchoredPeriod(anchor, now, 'UTC');
    expect(period.start.toISOString()).toBe('2025-12-25T00:00:00.000Z');
    expect(period.end.toISOString()).toBe('2026-01-25T00:00:00.000Z');
  });

  it('puts a 31st anchor on the last day of a shorter month', () => {
    const anchor = new Date('2026-01-31T08:00:00.000Z');
    expect(daysInMonth(2026, 2)).toBe(28);
    const february = anchoredPeriod(anchor, new Date('2026-02-15T00:00:00.000Z'), 'UTC');
    expect(february.start.toISOString()).toBe('2026-01-31T00:00:00.000Z');
    expect(february.end.toISOString()).toBe('2026-02-28T00:00:00.000Z');

    const onTheShortDay = anchoredPeriod(anchor, new Date('2026-02-28T00:00:00.000Z'), 'UTC');
    expect(onTheShortDay.start.toISOString()).toBe('2026-02-28T00:00:00.000Z');
    expect(onTheShortDay.end.toISOString()).toBe('2026-03-31T00:00:00.000Z');

    const beforeMarchAnniversary = anchoredPeriod(anchor, new Date('2026-03-30T00:00:00.000Z'), 'UTC');
    expect(beforeMarchAnniversary.start.toISOString()).toBe('2026-02-28T00:00:00.000Z');
    expect(beforeMarchAnniversary.end.toISOString()).toBe('2026-03-31T00:00:00.000Z');

    const april = anchoredPeriod(anchor, new Date('2026-04-15T00:00:00.000Z'), 'UTC');
    expect(april.start.toISOString()).toBe('2026-03-31T00:00:00.000Z');
    expect(april.end.toISOString()).toBe('2026-04-30T00:00:00.000Z');

    const onAprilEnd = anchoredPeriod(anchor, new Date('2026-04-30T00:00:00.000Z'), 'UTC');
    expect(onAprilEnd.start.toISOString()).toBe('2026-04-30T00:00:00.000Z');
    expect(onAprilEnd.end.toISOString()).toBe('2026-05-31T00:00:00.000Z');
  });

  it('uses February 29 in a leap year and February 28 otherwise', () => {
    const anchor = new Date('2024-01-31T00:00:00.000Z');
    const leap = anchoredPeriod(anchor, new Date('2024-02-15T00:00:00.000Z'), 'UTC');
    expect(leap.end.toISOString()).toBe('2024-02-29T00:00:00.000Z');

    const fromLeapDay = new Date('2024-02-29T12:00:00.000Z');
    const nextYear = anchoredPeriod(fromLeapDay, new Date('2025-02-15T00:00:00.000Z'), 'UTC');
    expect(nextYear.start.toISOString()).toBe('2025-01-29T00:00:00.000Z');
    expect(nextYear.end.toISOString()).toBe('2025-02-28T00:00:00.000Z');

    const onTheClampedDay = anchoredPeriod(fromLeapDay, new Date('2025-02-28T00:00:00.000Z'), 'UTC');
    expect(onTheClampedDay.start.toISOString()).toBe('2025-02-28T00:00:00.000Z');
    expect(onTheClampedDay.end.toISOString()).toBe('2025-03-29T00:00:00.000Z');
  });

  it('does not start a period before the anchor day', () => {
    const anchor = new Date('2026-03-25T18:00:00.000Z');
    const period = anchoredPeriod(anchor, new Date('2026-03-10T00:00:00.000Z'), 'UTC');
    expect(period.start.toISOString()).toBe('2026-03-25T00:00:00.000Z');
    expect(period.end.toISOString()).toBe('2026-04-25T00:00:00.000Z');
  });

  it('falls back to the calendar month when the account date is unknown', () => {
    const now = new Date('2026-11-11T12:00:00.000Z');
    expect(usagePeriodStart(now, istanbul, null).toISOString()).toBe('2026-10-31T21:00:00.000Z');
    expect(usagePeriodEnd(now, istanbul, null).toISOString()).toBe('2026-11-30T21:00:00.000Z');
  });

  it('uses the premium start while Pro and the signup date otherwise', () => {
    const signup = new Date('2026-01-25T00:00:00.000Z');
    const premium = new Date('2026-03-10T00:00:00.000Z');
    expect(usageAnchor({ isPro: false, signupAt: signup, premiumStartedAt: premium })).toBe(signup);
    expect(usageAnchor({ isPro: true, signupAt: signup, premiumStartedAt: premium })).toBe(premium);
    expect(usageAnchor({ isPro: true, signupAt: signup, premiumStartedAt: null })).toBe(signup);
    expect(usageAnchor({ isPro: false, signupAt: null, premiumStartedAt: null })).toBeNull();

    const now = new Date('2026-03-20T00:00:00.000Z');
    const period = anchoredPeriod(premium, now, 'UTC');
    expect(period.start.toISOString()).toBe('2026-03-10T00:00:00.000Z');
    expect(period.end.toISOString()).toBe('2026-04-10T00:00:00.000Z');
  });
});
