import type { ConfigContext, ExpoConfig } from 'expo/config';

import { GOOGLE_SK_AD_NETWORK_IDS, admobAppIds } from './src/ads/admob.config.js';

const TRACKING_USAGE =
  'This identifier is used to show you more relevant ads. You can decline and keep using the app.';

export default ({ config }: ConfigContext): ExpoConfig => {
  const appIds = admobAppIds();
  const plugins = [...(config.plugins ?? [])].filter((plugin) => {
    const name = Array.isArray(plugin) ? plugin[0] : plugin;
    return name !== 'react-native-google-mobile-ads' && name !== 'expo-tracking-transparency';
  });
  plugins.push(['expo-tracking-transparency', { userTrackingPermission: TRACKING_USAGE }]);
  plugins.push([
    'react-native-google-mobile-ads',
    {
      androidAppId: appIds.android,
      iosAppId: appIds.ios,
      delayAppMeasurementInit: true,
      skAdNetworkItems: [...GOOGLE_SK_AD_NETWORK_IDS],
      userTrackingUsageDescription: TRACKING_USAGE,
    },
  ]);
  return {
    ...config,
    name: config.name ?? 'Talktray',
    slug: config.slug ?? 'talktray',
    plugins,
  };
};
