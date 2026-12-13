/**
 * Shared by app.config.ts (Node, at prebuild) and the app bundle.
 * App IDs and ad unit IDs are public.
 */
const PRODUCTION_ADMOB = {
  androidAppId: 'ca-app-pub-5646915087753538~3718181207',
  iosAppId: 'ca-app-pub-5646915087753538~9027036565',
  androidBanner: 'ca-app-pub-5646915087753538/8707793166',
  androidRewarded: 'ca-app-pub-5646915087753538/7442812955',
  iosBanner: 'ca-app-pub-5646915087753538/9685832914',
  iosRewarded: 'ca-app-pub-5646915087753538/8655822277',
};

/** Google's advised SKAdNetwork identifiers from the current Mobile Ads Expo guide. */
const GOOGLE_SK_AD_NETWORK_IDS = [
  'cstr6suwn9.skadnetwork',
  '4fzdc2evr5.skadnetwork',
  '2fnua5tdw4.skadnetwork',
  'ydx93a7ass.skadnetwork',
  'p78axxw29g.skadnetwork',
  'v72qych5uu.skadnetwork',
  'ludvb6z3bs.skadnetwork',
  'cp8zw746q7.skadnetwork',
  '3sh42y64q3.skadnetwork',
  'c6k4g5qg8m.skadnetwork',
  's39g8k73mm.skadnetwork',
  'wg4vff78zm.skadnetwork',
  '3qy4746246.skadnetwork',
  'f38h382jlk.skadnetwork',
  'hs6bdukanm.skadnetwork',
  'mlmmfzh3r3.skadnetwork',
  'v4nxqhlyqp.skadnetwork',
  'wzmmz9fp6w.skadnetwork',
  'su67r6k2v3.skadnetwork',
  'yclnxrl5pm.skadnetwork',
  't38b2kh725.skadnetwork',
  '7ug5zh24hu.skadnetwork',
  'gta9lk7p23.skadnetwork',
  'vutu7akeur.skadnetwork',
  'y5ghdn5j9k.skadnetwork',
  'v9wttpbfk9.skadnetwork',
  'n38lu8286q.skadnetwork',
  '47vhws6wlr.skadnetwork',
  'kbd757ywx3.skadnetwork',
  '9t245vhmpl.skadnetwork',
  'a2p9lx4jpn.skadnetwork',
  '22mmun2rn5.skadnetwork',
  '44jx6755aq.skadnetwork',
  'k674qkevps.skadnetwork',
  '4468km3ulz.skadnetwork',
  '2u9pt9hc89.skadnetwork',
  '8s468mfl3y.skadnetwork',
  'klf5c3l5u5.skadnetwork',
  'ppxm28t8ap.skadnetwork',
  'kbmxgpxpgc.skadnetwork',
  'uw77j35x4d.skadnetwork',
  '578prtvx9j.skadnetwork',
  '4dzt52r2t5.skadnetwork',
  'tl55sbb4fm.skadnetwork',
  'c3frkrj4fj.skadnetwork',
  'e5fvkxwrpn.skadnetwork',
  '8c4e2ghe7u.skadnetwork',
  '3rd42ekr43.skadnetwork',
  '97r2b46745.skadnetwork',
  '3qcr597p9d.skadnetwork',
];

function read(env, key) {
  const value = env[key] && String(env[key]).trim();
  return value ? value : undefined;
}

function admobAppIds(env = process.env) {
  return {
    android: read(env, 'ADMOB_ANDROID_APP_ID') || read(env, 'EXPO_PUBLIC_ADMOB_ANDROID_APP_ID') || PRODUCTION_ADMOB.androidAppId,
    ios: read(env, 'ADMOB_IOS_APP_ID') || read(env, 'EXPO_PUBLIC_ADMOB_IOS_APP_ID') || PRODUCTION_ADMOB.iosAppId,
  };
}

module.exports = { PRODUCTION_ADMOB, GOOGLE_SK_AD_NETWORK_IDS, admobAppIds };
