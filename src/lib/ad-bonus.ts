import { recordingLimit } from '../../shared/parse/quota';

/** Rewarded ads a free account can finish on one local calendar day. */
export const AD_BONUS_DAILY_CAP = 3;
/** Show the rewarded offer once this many free recordings remain in the period. */
export const AD_BONUS_LOW_REMAINING = 5;

export type AdBonusSnapshot = {
  period: number;
  today: number;
  dailyRemaining: number;
  dailyCap: number;
};

export type PlanGate = 'unknown' | 'free' | 'pro';
export type AppMode = 'signedOut' | 'demo' | 'supabase';

export function shouldShowBanner(input: { ready: boolean; mode: AppMode; plan: PlanGate }): boolean {
  if (!input.ready || input.mode === 'signedOut') return false;
  return input.plan === 'free';
}

/** A new phone sees no banner on its first day, like the full-screen ads. */
export const BANNER_GRACE_MS = 24 * 3_600_000;

export function bannerGraceOver(firstSeenAt: number | null, now = Date.now()): boolean {
  if (firstSeenAt == null || !Number.isFinite(firstSeenAt)) return false;
  return now - firstSeenAt >= BANNER_GRACE_MS;
}

export function shouldOfferRewardedRecording(input: {
  ready: boolean;
  mode: AppMode;
  plan: PlanGate;
  count: number;
  limit: number;
  dailyRemaining: number | null;
}): boolean {
  if (!shouldShowBanner(input) || input.mode !== 'supabase') return false;
  if (input.dailyRemaining == null || input.dailyRemaining <= 0) return false;
  if (!Number.isFinite(input.limit) || input.limit > 100_000) return false;
  return input.limit - Math.max(0, input.count) <= AD_BONUS_LOW_REMAINING;
}

/**
 * Free allowance after rewarded credits. Pro ignores bonuses. A null base
 * limit means the free month is uncapped. The first recordings stay uncapped
 * in freeMonthAllowsRecording, matching reserve_recording_credit.
 */
export function limitWithAdBonus(baseLimit: number | null, bonusInPeriod: number): number | null {
  if (baseLimit == null) return null;
  return baseLimit + Math.max(0, Math.floor(bonusInPeriod));
}

export function freeMonthAllowsRecording(input: {
  completedEver: number;
  monthCount: number;
  baseLimit: number | null;
  bonusInPeriod: number;
}): boolean {
  if (Math.max(0, input.completedEver) < 3) return true;
  const limit = limitWithAdBonus(input.baseLimit, input.bonusInPeriod);
  if (limit == null) return true;
  return input.monthCount < limit;
}

export function grantDecision(input: { isPro: boolean; bonusToday: number; cap?: number }): 'ok' | 'pro' | 'daily_cap' {
  if (input.isPro) return 'pro';
  const cap = input.cap ?? AD_BONUS_DAILY_CAP;
  if (Math.max(0, input.bonusToday) >= cap) return 'daily_cap';
  return 'ok';
}

export function dailyRemainingAfterGrant(bonusToday: number, cap = AD_BONUS_DAILY_CAP): number {
  return Math.max(0, cap - Math.max(0, Math.floor(bonusToday)));
}

/**
 * Number to put on the usage chip.
 * A failed settings read keeps the on-screen limit, which may already include bonuses.
 * A fresh settings cap is the base, and the period's ad credits are added on top.
 */
export function displayedRecordingLimit(input: {
  isPro: boolean;
  wasPro: boolean;
  currentLimit: number;
  settingsLimit: number | null | undefined;
  bonusInPeriod: number;
}): number {
  if (input.isPro) return recordingLimit(true);
  const bonus = Math.max(0, Math.floor(input.bonusInPeriod));
  if (input.settingsLimit === undefined) {
    return input.wasPro ? recordingLimit(false) + bonus : input.currentLimit;
  }
  if (input.settingsLimit == null) return Number.MAX_SAFE_INTEGER;
  return input.settingsLimit + bonus;
}

function whole(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}

export function adBonusFromRpc(value: unknown): AdBonusSnapshot | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (!('ad_bonus_daily_remaining' in row)) return null;
  const dailyRemaining = whole(row.ad_bonus_daily_remaining);
  const today = whole(row.ad_bonus_today);
  const period = whole(row.ad_bonus_period);
  const dailyCap = whole(row.ad_bonus_daily_cap) ?? AD_BONUS_DAILY_CAP;
  if (dailyRemaining == null || today == null || period == null) return null;
  return { period, today, dailyRemaining, dailyCap };
}

/** Undefined when this server build does not report a free cap. Null means uncapped. */
export function freeMonthLimitFromRpc(value: unknown): number | null | undefined {
  if (!value || typeof value !== 'object' || !('free_month_limit' in value)) return undefined;
  const raw = (value as Record<string, unknown>).free_month_limit;
  if (raw == null) return null;
  return whole(raw);
}

export type AdBonusGrant =
  | { kind: 'granted'; bonus: AdBonusSnapshot; freeMonthLimit: number | null }
  | { kind: 'daily_cap'; bonus: AdBonusSnapshot }
  | { kind: 'pro'; bonus: AdBonusSnapshot }
  | { kind: 'unavailable' };

export function parseAdBonusGrant(value: unknown): AdBonusGrant {
  const bonus = adBonusFromRpc(value);
  if (!bonus || !value || typeof value !== 'object') return { kind: 'unavailable' };
  const row = value as Record<string, unknown>;
  if (row.granted === true) {
    const freeMonthLimit = freeMonthLimitFromRpc(value);
    return { kind: 'granted', bonus, freeMonthLimit: freeMonthLimit === undefined ? null : freeMonthLimit };
  }
  if (row.reason === 'daily_cap') return { kind: 'daily_cap', bonus };
  if (row.reason === 'pro') return { kind: 'pro', bonus };
  return { kind: 'unavailable' };
}
