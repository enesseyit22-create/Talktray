/**
 * When a full-screen ad may show. Google's interstitial guidance: only at a natural
 * break (after an action finishes), never at launch or while the user is mid-task,
 * and not so often that it gets in the way. Pro users never see one.
 */
export type InterstitialConfig = {
  enabled: boolean;
  iosUnitId: string | null;
  androidUnitId: string | null;
  /** Show at most on every Nth natural break. */
  everyBreaks: number;
  /** Minimum minutes between two interstitials. */
  minMinutes: number;
  /** Most interstitials per day. */
  dailyCap: number;
  /** No interstitials until the account is this many hours old on this phone. */
  graceHours: number;
};

export const DEFAULT_INTERSTITIAL: InterstitialConfig = {
  enabled: false,
  iosUnitId: null,
  androidUnitId: null,
  everyBreaks: 3,
  minMinutes: 4,
  dailyCap: 4,
  graceHours: 24,
};

export type InterstitialState = {
  breaks: number;
  lastShownAt: number | null;
  day: string;
  shownToday: number;
  firstOpenAt: number | null;
};

function num(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

function unit(value: unknown): string | null {
  return typeof value === 'string' && /^ca-app-pub-\d+\/\d+$/.test(value.trim()) ? value.trim() : null;
}

export function parseInterstitialConfig(value: unknown): InterstitialConfig {
  if (!value || typeof value !== 'object') return DEFAULT_INTERSTITIAL;
  const raw = value as Record<string, unknown>;
  return {
    enabled: raw.interstitial_enabled === true,
    iosUnitId: unit(raw.interstitial_ios),
    androidUnitId: unit(raw.interstitial_android),
    everyBreaks: num(raw.every_breaks, DEFAULT_INTERSTITIAL.everyBreaks, 2, 20),
    minMinutes: num(raw.min_minutes, DEFAULT_INTERSTITIAL.minMinutes, 2, 240),
    dailyCap: num(raw.daily_cap, DEFAULT_INTERSTITIAL.dailyCap, 1, 10),
    graceHours: num(raw.grace_hours, DEFAULT_INTERSTITIAL.graceHours, 0, 168),
  };
}

/** Counts this break and says whether an ad may show now. Returns the next state either way. */
export function decideInterstitial(input: {
  plan: 'unknown' | 'free' | 'pro';
  config: InterstitialConfig;
  unitId: string | null;
  state: InterstitialState;
  now: number;
  today: string;
}): { show: boolean; state: InterstitialState } {
  const { config, now, today } = input;
  const base = input.state.day === today ? input.state : { ...input.state, day: today, shownToday: 0 };
  const state: InterstitialState = { ...base, breaks: base.breaks + 1, firstOpenAt: base.firstOpenAt ?? now };
  if (input.plan !== 'free' || !config.enabled || !input.unitId) return { show: false, state };
  if (now - (state.firstOpenAt ?? now) < config.graceHours * 3_600_000) return { show: false, state };
  if (state.breaks % config.everyBreaks !== 0) return { show: false, state };
  if (state.lastShownAt != null && now - state.lastShownAt < config.minMinutes * 60_000) return { show: false, state };
  if (state.shownToday >= config.dailyCap) return { show: false, state };
  return { show: true, state };
}
