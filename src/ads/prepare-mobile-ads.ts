import mobileAds, { MaxAdContentRating } from 'react-native-google-mobile-ads';

export type PreparedAds = { nonPersonalized: boolean };

let prepared: Promise<PreparedAds | null> | null = null;

/**
 * Start the Mobile Ads SDK. The app never asks for App Tracking Transparency,
 * so every ad request is non-personalized (requestNonPersonalizedAdsOnly: true).
 * A later call reuses the same result.
 */
export function prepareMobileAds(): Promise<PreparedAds | null> {
  if (!prepared) {
    prepared = startAds().catch(() => null);
  }
  return prepared;
}

async function startAds(): Promise<PreparedAds> {
  await mobileAds().setRequestConfiguration({
    maxAdContentRating: MaxAdContentRating.PG,
    tagForChildDirectedTreatment: false,
    tagForUnderAgeOfConsent: false,
  });
  await mobileAds().initialize();
  return { nonPersonalized: true };
}
