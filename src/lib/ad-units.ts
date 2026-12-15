import { PRODUCTION_ADMOB as productionIds, admobAppIds as readAppIds } from '../ads/admob.config.js';

/**
 * Production AdMob identifiers. App IDs and ad unit IDs are public client
 * values (they ship inside the binary). Env vars override them for a build
 * that should point somewhere else. Development builds ignore the unit IDs
 * and request Google's test units instead.
 */
export const PRODUCTION_ADMOB = productionIds;

export function admobAppIds(env: Record<string, string | undefined> = process.env): { android: string; ios: string } {
  return readAppIds(env as NodeJS.ProcessEnv);
}

export type AdPlatform = 'ios' | 'android';
type Env = Record<string, string | undefined>;

function read(env: Env, key: string): string | undefined {
  const value = env[key]?.trim();
  return value ? value : undefined;
}

export function productionBannerUnitId(platform: AdPlatform, env: Env = process.env): string {
  const override =
    platform === 'ios' ? read(env, 'EXPO_PUBLIC_ADMOB_IOS_BANNER_ID') : read(env, 'EXPO_PUBLIC_ADMOB_ANDROID_BANNER_ID');
  if (override) return override;
  return platform === 'ios' ? PRODUCTION_ADMOB.iosBanner : PRODUCTION_ADMOB.androidBanner;
}

export function productionRewardedUnitId(platform: AdPlatform, env: Env = process.env): string {
  const override =
    platform === 'ios'
      ? read(env, 'EXPO_PUBLIC_ADMOB_IOS_REWARDED_ID')
      : read(env, 'EXPO_PUBLIC_ADMOB_ANDROID_REWARDED_ID');
  if (override) return override;
  return platform === 'ios' ? PRODUCTION_ADMOB.iosRewarded : PRODUCTION_ADMOB.androidRewarded;
}

/**
 * Gerçek reklam anahtarı. Uygulama mağazada herkese açık yayınlanana kadar false kalır:
 * kapalı testteki kullanıcılar yalnızca Google'ın test reklamlarını görür, AdMob hesabı
 * geçersiz trafik riskine girmez. Herkese açık yayında true yapılıp güncelleme gönderilir.
 */
export const ADS_LIVE = false;

/** `__DEV__` always wins, so a local bundle cannot request a real ad unit. */
export function selectAdUnit(dev: boolean, testUnitId: string, productionUnitId: string, live: boolean = ADS_LIVE): string {
  return dev || !live ? testUnitId : productionUnitId;
}
