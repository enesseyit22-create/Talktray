import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { AdEventType, InterstitialAd, TestIds } from 'react-native-google-mobile-ads';

import { prepareMobileAds } from '@/ads/prepare-mobile-ads';
import { decideInterstitial, parseInterstitialConfig, type InterstitialConfig, type InterstitialState } from '@/lib/interstitial-rules';
import { supabase } from '@/lib/supabase';

const STATE = 'talktray.interstitial.v1';
let config: Promise<InterstitialConfig> | null = null;
let ad: InterstitialAd | null = null;
let loaded = false;
let showing = false;

/** Remote switch and unit ids live in app_settings, so the ad can be turned on or off without an update. */
function readConfig(): Promise<InterstitialConfig> {
  if (!config) {
    config = (async () => {
      const { data } = await supabase.from('app_settings').select('value').eq('key', 'ad_config').maybeSingle();
      return parseInterstitialConfig(data?.value);
    })().catch(() => parseInterstitialConfig(null));
  }
  return config;
}

function unitFor(current: InterstitialConfig): string | null {
  if (__DEV__) return TestIds.INTERSTITIAL;
  return Platform.OS === 'ios' ? current.iosUnitId : current.androidUnitId;
}

async function readState(): Promise<InterstitialState> {
  try {
    const raw = await AsyncStorage.getItem(STATE);
    if (raw) return JSON.parse(raw) as InterstitialState;
  } catch {
    // fall through
  }
  return { breaks: 0, lastShownAt: null, day: '', shownToday: 0, firstOpenAt: null };
}

function localDay(now: number) {
  const date = new Date(now);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

/** Loads the next ad in the background so a natural break can show it at once. */
async function preload(unitId: string) {
  if (ad || Platform.OS === 'web') return;
  const prepared = await prepareMobileAds();
  if (!prepared) return;
  const next = InterstitialAd.createForAdRequest(unitId, { requestNonPersonalizedAdsOnly: prepared.nonPersonalized });
  ad = next;
  loaded = false;
  next.addAdEventListener(AdEventType.LOADED, () => {
    loaded = true;
  });
  next.addAdEventListener(AdEventType.ERROR, () => {
    ad = null;
    loaded = false;
  });
  next.addAdEventListener(AdEventType.CLOSED, () => {
    showing = false;
    ad = null;
    loaded = false;
    void preload(unitId);
  });
  next.load();
}

/** Call once Home is up for a free account. Does nothing for Pro or when the ad is off. */
export async function warmInterstitial(plan: 'unknown' | 'free' | 'pro') {
  if (plan !== 'free') return;
  const current = await readConfig();
  const unitId = unitFor(current);
  if (!current.enabled || !unitId) return;
  void preload(unitId);
}

/**
 * A natural break: a recording was turned into items and saved. Counts the break and
 * shows a loaded ad only when the rules allow it.
 */
export async function atNaturalBreak(plan: 'unknown' | 'free' | 'pro') {
  if (Platform.OS === 'web' || showing) return;
  const current = await readConfig();
  const unitId = unitFor(current);
  const now = Date.now();
  const decision = decideInterstitial({
    plan,
    config: __DEV__ ? { ...current, enabled: true } : current,
    unitId,
    state: await readState(),
    now,
    today: localDay(now),
  });
  let state = decision.state;
  if (decision.show && ad && loaded) {
    showing = true;
    try {
      await ad.show();
      state = { ...state, lastShownAt: now, shownToday: state.shownToday + 1 };
    } catch {
      showing = false;
    }
  } else if (unitId && plan === 'free' && current.enabled) {
    void preload(unitId);
  }
  await AsyncStorage.setItem(STATE, JSON.stringify(state)).catch(() => undefined);
}
