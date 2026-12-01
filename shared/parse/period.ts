import { safeTimeZone, zonedParts, zonedTimeToUtc } from './time';

/**
 * Monthly usage windows.
 *
 * The boundary is the anchor's calendar day in the user's timezone, at local
 * midnight. A day that does not exist in a shorter month (the 31st, or the
 * 29th in a non-leap February) falls on that month's last day.
 *
 * `private.anchored_period` in the usage-period migration implements the same
 * rules. Keep the two in step.
 */

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta;
  const shiftedYear = Math.floor(index / 12);
  return { year: shiftedYear, month: index - shiftedYear * 12 + 1 };
}

function midnight(year: number, month: number, day: number, timeZone: string): Date {
  return zonedTimeToUtc({ year, month, day, hour: 0, minute: 0 }, timeZone);
}

export function anchoredPeriod(anchor: Date, now: Date, timeZone: string): { start: Date; end: Date } {
  const zone = safeTimeZone(timeZone);
  const anchorParts = zonedParts(anchor, zone);
  const anchorDay = anchorParts.day;
  const nowParts = zonedParts(now, zone);
  const anniversary = (year: number, month: number) =>
    midnight(year, month, Math.min(anchorDay, daysInMonth(year, month)), zone);

  const thisStart = anniversary(nowParts.year, nowParts.month);
  let start: Date;
  let end: Date;
  if (now.getTime() >= thisStart.getTime()) {
    start = thisStart;
    const next = shiftMonth(nowParts.year, nowParts.month, 1);
    end = anniversary(next.year, next.month);
  } else {
    const prev = shiftMonth(nowParts.year, nowParts.month, -1);
    start = anniversary(prev.year, prev.month);
    end = thisStart;
  }

  const anchorMidnight = midnight(anchorParts.year, anchorParts.month, anchorParts.day, zone);
  if (start.getTime() < anchorMidnight.getTime()) {
    start = anchorMidnight;
    const next = shiftMonth(anchorParts.year, anchorParts.month, 1);
    end = anniversary(next.year, next.month);
  }
  return { start, end };
}

export function calendarMonthStart(now: Date, timeZone: string): Date {
  const zone = safeTimeZone(timeZone);
  const parts = zonedParts(now, zone);
  return midnight(parts.year, parts.month, 1, zone);
}

export function calendarMonthEnd(now: Date, timeZone: string): Date {
  const zone = safeTimeZone(timeZone);
  const parts = zonedParts(now, zone);
  const next = shiftMonth(parts.year, parts.month, 1);
  return midnight(next.year, next.month, 1, zone);
}

/** Signup day for a free account. Premium uses the stored premium start when we have one. */
export function usageAnchor(input: {
  isPro: boolean;
  signupAt: Date | null;
  premiumStartedAt: Date | null;
}): Date | null {
  if (input.isPro && input.premiumStartedAt) return input.premiumStartedAt;
  return input.signupAt;
}

export function usagePeriodStart(now: Date, timeZone: string, anchor: Date | null): Date {
  return anchor ? anchoredPeriod(anchor, now, timeZone).start : calendarMonthStart(now, timeZone);
}

export function usagePeriodEnd(now: Date, timeZone: string, anchor: Date | null): Date {
  return anchor ? anchoredPeriod(anchor, now, timeZone).end : calendarMonthEnd(now, timeZone);
}

export function parseUsageInstant(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
