import { requestTrackingPermissionsAsync } from 'expo-tracking-transparency';
import { Platform } from 'react-native';
import mobileAds, { MaxAdContentRating } from 'react-native-google-mobile-ads';

export type PreparedAds = { nonPersonalized: boolean };

let prepared: Promise<PreparedAds | null> | null = null;

/**
 * Ask for tracking on iOS before the Mobile Ads SDK starts. A denial still
 * loads ads, marked non-personalized. A later call reuses the same result.
 */
export function prepareMobileAds(): Promise<PreparedAds | null> {
  if (!prepared) {
    prepared = startAds().catch(() => null);
  }
  return prepared;
}

async function startAds(): Promise<PreparedAds> {
  let nonPersonalized = false;
  if (Platform.OS === 'ios') {
    const permission = await requestTrackingPermissionsAsync();
    nonPersonalized = permission.status !== 'granted';
  }
  await mobileAds().setRequestConfiguration({
    maxAdContentRating: MaxAdContentRating.PG,
    tagForChildDirectedTreatment: false,
    tagForUnderAgeOfConsent: false,
  });
  await mobileAds().initialize();
  return { nonPersonalized };
}
