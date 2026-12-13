import { Check, Sparkles } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, StatusBar, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Aurora } from '@/components/Aurora';
import { RewardedRecordingOffer } from '@/components/Ads';
import { AppText, GlassCard, PrimaryButton } from '@/components/ui/primitives';
import { useApp } from '@/data/AppProvider';
import { useI18n } from '@/i18n';
import { intlLocale } from '@/i18n/locale';
import { PRIVACY_URL, TERMS_URL } from '@/lib/legal';
import { sheetTopInset } from '@/lib/layout';
import { yearlySavingsPercent } from '@/lib/store-price';
import { formatGrantDate, isLifetimeGrant } from '@/lib/pro-grant';
import { loadStoreOffers, type StoreOffer } from '@/services/purchases';
import { notePaywallSeen } from '@/services/paywall-seen';
import { fallbackOffers } from '@/services/billing-shared';
import { useTheme } from '@/theme/ThemeProvider';

function paywallMessage(reason: string): string {
  switch (reason) {
    case 'cancelled':
      return 'paywall.cancelled';
    case 'plans_missing':
    case 'no_offering':
      return 'paywall.plansMissing';
    case 'network':
      return 'paywall.network';
    case 'pending':
      return 'paywall.pending';
    case 'already_owned':
      return 'paywall.alreadyOwned';
    case 'not_allowed':
      return 'paywall.notAllowed';
    case 'entitlement_pending':
      return 'paywall.entitlementPending';
    case 'offer_unavailable':
      return 'paywall.offerUnavailable';
    case 'restore_empty':
      return 'paywall.restoreEmpty';
    case 'ok':
      return 'paywall.restored';
    default:
      return 'paywall.storeError';
  }
}

export function PaywallScreen() {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const app = useApp();
  const insets = useSafeAreaInsets();
  const [offers, setOffers] = useState<StoreOffer[]>(fallbackOffers);
  const [available, setAvailable] = useState(false);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [plan, setPlan] = useState<'monthly' | 'yearly'>('yearly');
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const applyOffers = useCallback((result: Awaited<ReturnType<typeof loadStoreOffers>>) => {
    setOffers(result.offers);
    setAvailable(result.available);
    setPhase(result.reason === 'ok' ? 'ready' : 'unavailable');
    if (result.reason === 'ok') setMessage(null);
  }, []);

  const loadPrices = useCallback(() => {
    setPhase('loading');
    void loadStoreOffers().then(applyOffers);
  }, [applyOffers]);

  useEffect(() => {
    void notePaywallSeen();
  }, []);

  useEffect(() => {
    let active = true;
    void loadStoreOffers().then((result) => {
      if (active) applyOffers(result);
    });
    return () => {
      active = false;
    };
  }, [applyOffers]);

  const selected = offers.find((offer) => offer.id === plan) ?? offers[1] ?? offers[0];
  const secondChance = app.usage.isPro ? null : offers.find((offer) => offer.id === 'monthly')?.secondChance ?? null;
  const savings = yearlySavingsPercent(
    offers.find((offer) => offer.id === 'monthly')?.amount,
    offers.find((offer) => offer.id === 'yearly')?.amount,
  );
  const buy = async () => {
    setLoading(true);
    setMessage(null);
    const result = await app.purchase(plan, { secondChance: Boolean(plan === 'monthly' && selected?.secondChance) });
    setLoading(false);
    if (result.isPro) {
      router.back();
      return;
    }
    if (result.reason === 'offer_unavailable') {
      // Show the regular prices again instead of a discount the store no longer gives this account.
      setOffers((current) => current.map((offer) => ({ ...offer, secondChance: null })));
    }
    setMessage(t(paywallMessage(result.reason)));
  };
  const giftLine = app.giftUntil
    ? isLifetimeGrant(app.giftUntil)
      ? t('paywall.giftedLifetime')
      : t('paywall.giftedCurrent', {
          date: formatGrantDate(app.giftUntil, intlLocale(locale), app.profile.timezone),
        })
    : null;

  return (
    <Aurora>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          padding: 22,
          paddingTop: sheetTopInset(insets.top, Platform.OS === 'android' ? StatusBar.currentHeight ?? 0 : 0, Platform.OS) + 8,
          paddingBottom: Math.max(insets.bottom, 16) + 28,
          gap: 14,
        }}
      >
        <Pressable onPress={() => router.back()} hitSlop={8} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
          <AppText color={colors.muted}>{t('close')}</AppText>
        </Pressable>
        <View style={{ alignItems: 'center', alignSelf: 'stretch', gap: 8 }}>
          <View
            style={{
              width: 84,
              height: 84,
              borderRadius: 42,
              backgroundColor: colors.glassStrong,
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: 1,
              borderColor: colors.glassBorder,
            }}
          >
            <Sparkles color={colors.primary} size={34} />
          </View>
          <AppText size={34} weight="extrabold" style={{ textAlign: 'center', alignSelf: 'stretch' }}>
            {t('paywall.title')}
          </AppText>
          <AppText color={colors.muted} style={{ textAlign: 'center', alignSelf: 'stretch' }}>
            {app.usage.isPro
              ? giftLine || t('paywall.current')
              : app.usage.limit > 100_000
                ? t('paywall.subtitleOpen')
                : t('paywall.subtitle', { limit: app.usage.limit })}
          </AppText>
        </View>
        {secondChance ? (
          <Pressable onPress={() => setPlan('monthly')}>
            <GlassCard style={{ gap: 4, borderColor: colors.success, borderWidth: 1 }}>
              <AppText size={12} weight="bold" color={colors.success}>
                {t('paywall.offerBadge')}
              </AppText>
              <AppText weight="bold">{t('paywall.offerBanner', { price: secondChance.price })}</AppText>
            </GlassCard>
          </Pressable>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {offers.map((offer) => {
            const discount = app.usage.isPro ? null : offer.secondChance ?? null;
            const active = offer.id === plan;
            return (
              <Pressable key={offer.id} style={{ flex: 1, minWidth: 0 }} onPress={() => setPlan(offer.id)}>
                <GlassCard
                  style={{
                    gap: 6,
                    borderColor: active ? colors.primary : colors.glassBorder,
                    borderWidth: active ? 2 : 1,
                  }}
                >
                  {offer.id === 'yearly' ? (
                    <AppText size={12} weight="bold" color={colors.primary}>
                      {savings ? t('paywall.save', { pct: savings }) : t('paywall.best')}
                    </AppText>
                  ) : discount ? (
                    <AppText size={12} weight="bold" color={colors.success}>
                      {t('paywall.offerBadge')}
                    </AppText>
                  ) : (
                    <AppText size={12}> </AppText>
                  )}
                  <AppText weight="bold">{t(offer.id === 'yearly' ? 'paywall.yearly' : 'paywall.monthly')}</AppText>
                  <AppText size={26} weight="extrabold">
                    {discount?.price ?? offer.price ?? (phase === 'loading' ? '…' : t('paywall.priceMissing'))}
                  </AppText>
                  {discount ? (
                    <AppText size={12} weight="bold" color={colors.success}>
                      {t('paywall.offerThen', { price: discount.renewPrice })}
                    </AppText>
                  ) : offer.trialDays ? (
                    <AppText size={12} weight="bold" color={colors.success}>
                      {t('paywall.trialBadge', { days: offer.trialDays })}
                    </AppText>
                  ) : null}
                  <AppText size={12} color={colors.muted}>
                    {offer.id === 'yearly' ? t('paywall.billedYearly') : t('paywall.billedMonthly')}
                  </AppText>
                  {offer.id === 'yearly' && offer.perMonth ? (
                    <AppText size={12} color={colors.muted}>
                      {t('paywall.equiv', { price: offer.perMonth })}
                    </AppText>
                  ) : (
                    <AppText size={12}> </AppText>
                  )}
                </GlassCard>
              </Pressable>
            );
          })}
        </View>
        <GlassCard style={{ gap: 12 }}>
          {['f1', 'f2', 'f5', 'f3', 'f6', 'f7', 'f4'].map((key) => (
            <View key={key} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              <Check color={colors.success} size={18} />
              <AppText style={{ flex: 1, minWidth: 0 }}>{t(`paywall.${key}`)}</AppText>
            </View>
          ))}
        </GlassCard>
        <RewardedRecordingOffer />
        {message ? <AppText color={colors.primary}>{message}</AppText> : null}
        {!app.usage.isPro && selected?.price ? (
          <View style={{ gap: 8 }}>
            <PrimaryButton
              label={
                selected.secondChance
                  ? t('paywall.offerCta', { price: selected.secondChance.price })
                  : selected.trialDays
                    ? t('paywall.trialCta', { days: selected.trialDays })
                    : `${t('paywall.cta')} · ${selected.price}`
              }
              onPress={() => void buy()}
              loading={loading || phase === 'loading'}
            />
            {selected.secondChance ? (
              <AppText size={13} color={colors.muted} style={{ textAlign: 'center' }}>
                {t('paywall.offerTerms', { price: selected.secondChance.price, renewPrice: selected.secondChance.renewPrice })}
              </AppText>
            ) : selected.trialDays ? (
              <AppText size={13} color={colors.muted} style={{ textAlign: 'center' }}>
                {t(selected.id === 'yearly' ? 'paywall.trialTermsYearly' : 'paywall.trialTermsMonthly', {
                  days: selected.trialDays,
                  price: selected.price,
                })}
              </AppText>
            ) : null}
          </View>
        ) : null}
        {!app.usage.isPro && phase !== 'loading' && !selected?.price ? (
          <PrimaryButton tone="glass" label={t('paywall.retry')} onPress={loadPrices} />
        ) : null}
        {!available && app.mode === 'demo' ? (
          <PrimaryButton
            tone="glass"
            label={t('paywall.demoPurchase')}
            onPress={() => void app.simulatePro().then(() => router.back())}
          />
        ) : null}
        <PrimaryButton
          tone="glass"
          label={t('restore')}
          onPress={() =>
            void app.restore().then((result) => setMessage(result.isPro ? t('paywall.restored') : t(paywallMessage(result.reason))))
          }
        />
        <AppText size={12} color={colors.soft} style={{ textAlign: 'center' }}>
          {t('paywall.legal')}
        </AppText>
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 18, flexWrap: 'wrap' }}>
          <Pressable onPress={() => void Linking.openURL(TERMS_URL)} style={{ minHeight: 44, justifyContent: 'center' }}>
            <AppText size={13} weight="semibold" color={colors.primary}>
              {t('paywall.terms')}
            </AppText>
          </Pressable>
          <Pressable onPress={() => void Linking.openURL(PRIVACY_URL)} style={{ minHeight: 44, justifyContent: 'center' }}>
            <AppText size={13} weight="semibold" color={colors.primary}>
              {t('paywall.privacy')}
            </AppText>
          </Pressable>
        </View>
      </ScrollView>
    </Aurora>
  );
}
