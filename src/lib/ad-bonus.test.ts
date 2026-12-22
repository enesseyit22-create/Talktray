import { describe, expect, it } from 'vitest';

import {
  AD_BONUS_DAILY_CAP,
  adBonusFromRpc,
  dailyRemainingAfterGrant,
  displayedRecordingLimit,
  freeMonthAllowsRecording,
  grantDecision,
  limitWithAdBonus,
  parseAdBonusGrant,
  shouldOfferRewardedRecording,
  bannerGraceOver,
  shouldShowBanner,
} from './ad-bonus';
import { PRODUCTION_ADMOB, admobAppIds, productionBannerUnitId, productionRewardedUnitId, selectAdUnit } from './ad-units';
import { IOS_SPEECH_BIT_RATE, IOS_SPEECH_SAMPLE_RATE, SPEECH_BIT_RATE, SPEECH_SAMPLE_RATE, speechRecordingCore } from '@/capture/speech-recording';

const free = { ready: true, mode: 'supabase' as const, plan: 'free' as const };

describe('first-day banner', () => {
  it('stays hidden for the first 24 hours and when the first open is unknown', () => {
    const first = 1_000_000;
    expect(bannerGraceOver(null)).toBe(false);
    expect(bannerGraceOver(first, first + 23 * 3_600_000)).toBe(false);
    expect(bannerGraceOver(first, first + 24 * 3_600_000)).toBe(true);
  });
});

describe('ad bonus quota', () => {
  it('adds period credits to a finite free cap and leaves an open cap open', () => {
    expect(limitWithAdBonus(25, 2)).toBe(27);
    expect(limitWithAdBonus(25, 0)).toBe(25);
    expect(limitWithAdBonus(null, 3)).toBeNull();
  });

  it('lets the first recordings through, then enforces base plus bonus', () => {
    expect(freeMonthAllowsRecording({ completedEver: 2, monthCount: 2, baseLimit: 25, bonusInPeriod: 0 })).toBe(true);
    expect(freeMonthAllowsRecording({ completedEver: 25, monthCount: 25, baseLimit: 25, bonusInPeriod: 0 })).toBe(false);
    expect(freeMonthAllowsRecording({ completedEver: 25, monthCount: 25, baseLimit: 25, bonusInPeriod: 1 })).toBe(true);
    expect(freeMonthAllowsRecording({ completedEver: 26, monthCount: 26, baseLimit: 25, bonusInPeriod: 1 })).toBe(false);
    expect(freeMonthAllowsRecording({ completedEver: 40, monthCount: 40, baseLimit: null, bonusInPeriod: 0 })).toBe(true);
  });

  it('refuses Pro and stops at three rewarded credits in a day', () => {
    expect(grantDecision({ isPro: true, bonusToday: 0 })).toBe('pro');
    expect(grantDecision({ isPro: false, bonusToday: 2 })).toBe('ok');
    expect(grantDecision({ isPro: false, bonusToday: AD_BONUS_DAILY_CAP })).toBe('daily_cap');
    expect(dailyRemainingAfterGrant(1)).toBe(2);
    expect(dailyRemainingAfterGrant(3)).toBe(0);
  });

  it('keeps a bonus already on screen when the settings read fails', () => {
    expect(
      displayedRecordingLimit({
        isPro: false,
        wasPro: false,
        currentLimit: 27,
        settingsLimit: undefined,
        bonusInPeriod: 2,
      }),
    ).toBe(27);
    expect(
      displayedRecordingLimit({
        isPro: false,
        wasPro: false,
        currentLimit: 25,
        settingsLimit: 25,
        bonusInPeriod: 2,
      }),
    ).toBe(27);
    expect(
      displayedRecordingLimit({
        isPro: true,
        wasPro: false,
        currentLimit: 27,
        settingsLimit: 25,
        bonusInPeriod: 2,
      }),
    ).toBe(1000);
  });

  it('hides ads until the plan is known, and never shows them to Pro', () => {
    expect(shouldShowBanner({ ready: false, mode: 'supabase', plan: 'free' })).toBe(false);
    expect(shouldShowBanner({ ready: true, mode: 'supabase', plan: 'unknown' })).toBe(false);
    expect(shouldShowBanner({ ready: true, mode: 'supabase', plan: 'pro' })).toBe(false);
    expect(shouldShowBanner(free)).toBe(true);
    expect(
      shouldOfferRewardedRecording({ ...free, count: 20, limit: 25, dailyRemaining: 3 }),
    ).toBe(true);
    expect(
      shouldOfferRewardedRecording({ ...free, count: 10, limit: 25, dailyRemaining: 3 }),
    ).toBe(false);
    expect(
      shouldOfferRewardedRecording({ ...free, count: 25, limit: 25, dailyRemaining: 0 }),
    ).toBe(false);
    expect(
      shouldOfferRewardedRecording({ ...free, plan: 'pro', count: 25, limit: 25, dailyRemaining: 3 }),
    ).toBe(false);
    expect(
      shouldOfferRewardedRecording({ ...free, mode: 'demo', count: 25, limit: 25, dailyRemaining: 3 }),
    ).toBe(false);
  });

  it('reads the grant payload and ignores a server that has no bonus fields', () => {
    expect(adBonusFromRpc({ completed_month: 1 })).toBeNull();
    const row = {
      granted: true,
      free_month_limit: 26,
      ad_bonus_period: 1,
      ad_bonus_today: 1,
      ad_bonus_daily_remaining: 2,
      ad_bonus_daily_cap: 3,
    };
    expect(parseAdBonusGrant(row)).toEqual({
      kind: 'granted',
      freeMonthLimit: 26,
      bonus: { period: 1, today: 1, dailyRemaining: 2, dailyCap: 3 },
    });
    expect(parseAdBonusGrant({ ...row, granted: false, reason: 'daily_cap' }).kind).toBe('daily_cap');
    expect(parseAdBonusGrant({ ...row, granted: false, reason: 'pro' }).kind).toBe('pro');
    expect(parseAdBonusGrant(null).kind).toBe('unavailable');
  });
});

describe('ad units', () => {
  it('uses the production ids unless an env override or dev mode replaces them', () => {
    expect(admobAppIds({})).toEqual({
      android: PRODUCTION_ADMOB.androidAppId,
      ios: PRODUCTION_ADMOB.iosAppId,
    });
    expect(admobAppIds({ ADMOB_ANDROID_APP_ID: 'ca-app-pub-1~2' }).android).toBe('ca-app-pub-1~2');
    expect(productionBannerUnitId('android', {})).toBe(PRODUCTION_ADMOB.androidBanner);
    expect(productionBannerUnitId('ios', {})).toBe(PRODUCTION_ADMOB.iosBanner);
    expect(productionRewardedUnitId('android', {})).toBe(PRODUCTION_ADMOB.androidRewarded);
    expect(productionRewardedUnitId('ios', { EXPO_PUBLIC_ADMOB_IOS_REWARDED_ID: 'ca-app-pub-9/9' })).toBe(
      'ca-app-pub-9/9',
    );
    expect(selectAdUnit(true, 'test-banner', PRODUCTION_ADMOB.androidBanner)).toBe('test-banner');
    expect(selectAdUnit(false, 'test-banner', PRODUCTION_ADMOB.androidBanner)).toBe(PRODUCTION_ADMOB.androidBanner);
  });
});

describe('ios speech recording', () => {
  it('keeps Android at 16 kHz / 64 kbps and iOS at 44.1 kHz / 96 kbps', () => {
    expect(SPEECH_SAMPLE_RATE).toBe(16_000);
    expect(SPEECH_BIT_RATE).toBe(64_000);
    expect(IOS_SPEECH_SAMPLE_RATE).toBe(44_100);
    expect(IOS_SPEECH_BIT_RATE).toBe(96_000);
    const core = speechRecordingCore();
    expect(core.sampleRate).toBe(16_000);
    expect(core.bitRate).toBe(64_000);
    expect(core.android.sampleRate).toBe(16_000);
  });
});
