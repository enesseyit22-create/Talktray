import type { ConfigContext, ExpoConfig } from 'expo/config';

import { GOOGLE_SK_AD_NETWORK_IDS, admobAppIds } from './src/ads/admob.config.js';

export default ({ config }: ConfigContext): ExpoConfig => {
  const appIds = admobAppIds();
  const plugins = [...(config.plugins ?? [])].filter((plugin) => {
    const name = Array.isArray(plugin) ? plugin[0] : plugin;
    return name !== 'react-native-google-mobile-ads';
  });
  plugins.push([
    'react-native-google-mobile-ads',
    {
      androidAppId: appIds.android,
      iosAppId: appIds.ios,
      delayAppMeasurementInit: true,
      skAdNetworkItems: [...GOOGLE_SK_AD_NETWORK_IDS],
    },
  ]);
  plugins.push('./plugins/without-app-tracking-transparency.js');
  return {
    ...config,
    name: config.name ?? 'Talktray',
    slug: config.slug ?? 'talktray',
    plugins,
  };
};
