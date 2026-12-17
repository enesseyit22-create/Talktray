import { describe, expect, it } from 'vitest';

import { DEFAULT_INTERSTITIAL, decideInterstitial, parseInterstitialConfig, type InterstitialConfig, type InterstitialState } from './interstitial-rules';

const on: InterstitialConfig = { ...DEFAULT_INTERSTITIAL, enabled: true, androidUnitId: 'ca-app-pub-1/2', graceHours: 0 };
const fresh: InterstitialState = { breaks: 0, lastShownAt: null, day: '2026-12-18', shownToday: 0, firstOpenAt: 0 };
const run = (state: InterstitialState, now = 10 * 3_600_000, plan: 'free' | 'pro' | 'unknown' = 'free', config = on) =>
  decideInterstitial({ plan, config, unitId: config.androidUnitId, state, now, today: '2026-12-18' });

describe('interstitial rules', () => {
  it('shows only on every third break', () => {
    let state = fresh;
    const shown: boolean[] = [];
    for (let i = 0; i < 3; i++) {
      const next = run(state);
      shown.push(next.show);
      state = next.state;
    }
    expect(shown).toEqual([false, false, true]);
  });

  it('never shows for Pro, unknown plan, when off, or without a unit', () => {
    const ready = { ...fresh, breaks: 2 };
    expect(run(ready, undefined, 'pro').show).toBe(false);
    expect(run(ready, undefined, 'unknown').show).toBe(false);
    expect(run(ready, undefined, 'free', { ...on, enabled: false }).show).toBe(false);
    expect(run(ready, undefined, 'free', { ...on, androidUnitId: null }).show).toBe(false);
  });

  it('respects the gap, the daily cap and the first-day grace', () => {
    const now = 10 * 3_600_000;
    expect(run({ ...fresh, breaks: 2, lastShownAt: now - 60_000 }, now).show).toBe(false);
    expect(run({ ...fresh, breaks: 2, shownToday: 4 }, now).show).toBe(false);
    expect(run({ ...fresh, breaks: 2, firstOpenAt: now - 3_600_000 }, now, 'free', { ...on, graceHours: 24 }).show).toBe(false);
  });

  it('resets the daily count on a new day', () => {
    const next = decideInterstitial({ plan: 'free', config: on, unitId: 'x', state: { ...fresh, day: '2026-12-17', shownToday: 4, breaks: 2 }, now: 10 * 3_600_000, today: '2026-12-18' });
    expect(next.state.shownToday).toBe(0);
    expect(next.show).toBe(true);
  });

  it('parses remote config safely', () => {
    expect(parseInterstitialConfig(null).enabled).toBe(false);
    const parsed = parseInterstitialConfig({ interstitial_enabled: true, interstitial_ios: 'ca-app-pub-1/9', interstitial_android: 'bad', every_breaks: 1, daily_cap: 99 });
    expect(parsed).toMatchObject({ enabled: true, iosUnitId: 'ca-app-pub-1/9', androidUnitId: null, everyBreaks: 2, dailyCap: 10 });
  });
});
