import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, useWindowDimensions, View } from 'react-native';
import {
  AdEventType,
  BannerAd,
  BannerAdSize,
  RewardedAd,
  RewardedAdEventType,
  TestIds,
} from 'react-native-google-mobile-ads';

import { prepareMobileAds, type PreparedAds } from '@/ads/prepare-mobile-ads';
import { AppText } from '@/components/ui/primitives';
import { useApp } from '@/data/AppProvider';
import { useI18n } from '@/i18n';
import { bannerGraceOver, shouldOfferRewardedRecording, shouldShowBanner } from '@/lib/ad-bonus';
import { productionBannerUnitId, productionRewardedUnitId, selectAdUnit, type AdPlatform } from '@/lib/ad-units';
import { readFirstOpen } from '@/services/rating-store';
import { useTheme } from '@/theme/ThemeProvider';

function adPlatform(): AdPlatform {
  return Platform.OS === 'ios' ? 'ios' : 'android';
}

/**
 * Anchored adaptive banner for free accounts, at the very top of Home with no extra
 * space around it, away from the record button. A failed load removes it.
 */
export function HomeBanner() {
  const { ready, mode, plan } = useApp();
  const { width } = useWindowDimensions();
  const show = shouldShowBanner({ ready, mode, plan });
  const [ads, setAds] = useState<PreparedAds | null>(null);
  const [failed, setFailed] = useState(false);
  const [height, setHeight] = useState(0);

  useEffect(() => {
    if (!show) return;
    let alive = true;
    void readFirstOpen().then(async (firstSeenAt) => {
      if (!alive || !bannerGraceOver(firstSeenAt)) return;
      const next = await prepareMobileAds();
      if (alive) setAds(next);
    });
    return () => {
      alive = false;
    };
  }, [show]);

  if (!show || failed || !ads) return null;

  const loaded = height > 0;
  const bannerWidth = Math.max(0, width - 40);
  return (
    <View
      style={
        loaded
          ? { alignSelf: 'stretch', height, borderRadius: 12, overflow: 'hidden' }
          : { height: 0, overflow: 'hidden' }
      }
    >
      <View style={loaded ? undefined : { position: 'absolute', width: bannerWidth, opacity: 0 }}>
        <BannerAd
          unitId={selectAdUnit(__DEV__, TestIds.ADAPTIVE_BANNER, productionBannerUnitId(adPlatform()))}
          size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
          width={bannerWidth}
          requestOptions={{ requestNonPersonalizedAdsOnly: ads.nonPersonalized }}
          onAdLoaded={(dimensions) => setHeight(dimensions.height)}
          onAdFailedToLoad={() => {
            setFailed(true);
            setHeight(0);
          }}
        />
      </View>
    </View>
  );
}

type OfferMessage = 'earned' | 'dailyCap' | 'unavailable';

/** Text button for one extra free recording. Hidden for Pro and while the plan is unknown. */
export function RewardedRecordingOffer() {
  const app = useApp();
  const { t } = useI18n();
  const { colors } = useTheme();
  const [message, setMessage] = useState<OfferMessage | null>(null);
  const [loading, setLoading] = useState(false);
  const busy = useRef(false);
  const offer = shouldOfferRewardedRecording({
    ready: app.ready,
    mode: app.mode,
    plan: app.plan,
    count: app.usage.count,
    limit: app.usage.limit,
    dailyRemaining: app.adBonus?.dailyRemaining ?? null,
  });

  const watch = () => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setMessage(null);
    void (async () => {
      const ads = await prepareMobileAds();
      if (!ads) {
        busy.current = false;
        setLoading(false);
        setMessage('unavailable');
        return;
      }
      const rewarded = RewardedAd.createForAdRequest(
        selectAdUnit(__DEV__, TestIds.REWARDED, productionRewardedUnitId(adPlatform())),
        { requestNonPersonalizedAdsOnly: ads.nonPersonalized },
      );
      let earned = false;
      let settled = false;
      const unsubscribers: (() => void)[] = [];
      const stop = () => {
        if (settled) return;
        settled = true;
        unsubscribers.forEach((unsubscribe) => unsubscribe());
        busy.current = false;
        setLoading(false);
      };
      unsubscribers.push(
        rewarded.addAdEventListener(RewardedAdEventType.LOADED, () => {
          rewarded.show().catch(() => {
            setMessage('unavailable');
            stop();
          });
        }),
        rewarded.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => {
          earned = true;
        }),
        rewarded.addAdEventListener(AdEventType.ERROR, () => {
          if (earned) return;
          setMessage('unavailable');
          stop();
        }),
        rewarded.addAdEventListener(AdEventType.CLOSED, () => {
          if (!earned) {
            stop();
            return;
          }
          void app.grantAdBonus().then((kind) => {
            if (kind === 'granted') setMessage('earned');
            else if (kind === 'daily_cap') setMessage('dailyCap');
            else if (kind === 'unavailable') setMessage('unavailable');
            stop();
          });
        }),
      );
      rewarded.load();
    })();
  };

  if (!offer && !message) return null;

  return (
    <View style={{ alignItems: 'center', gap: 2 }}>
      {offer ? (
        <Pressable
          accessibilityRole="button"
          disabled={loading}
          onPress={watch}
          style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 12 }}
        >
          <AppText size={14} weight="semibold" color={colors.primary} style={{ textAlign: 'center' }}>
            {loading ? t('ads.loading') : t('ads.rewarded')}
          </AppText>
        </Pressable>
      ) : null}
      {offer ? (
        <AppText size={12} color={colors.muted}>
          {t('ads.cap')}
        </AppText>
      ) : null}
      {message ? (
        <AppText size={13} color={message === 'earned' ? colors.primary : colors.muted} style={{ textAlign: 'center' }}>
          {t(`ads.${message}`)}
        </AppText>
      ) : null}
    </View>
  );
}
