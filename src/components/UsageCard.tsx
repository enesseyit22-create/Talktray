import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';

import { AppText, GlassCard } from '@/components/ui/primitives';
import { useApp } from '@/data/AppProvider';
import { useI18n } from '@/i18n';
import { intlLocale } from '@/i18n/locale';
import { loadFreeLimits } from '@/lib/free-limits';
import { supabase } from '@/lib/supabase';
import { formatGrantDate, isLifetimeGrant, overrideIsActive } from '@/lib/pro-grant';
import { factsFromRecordings, factsFromRpc, giftUntilFromRpc, nextMonthReset, resetsAtFromRpc, usageMeter, usageProgress, type UsageFacts } from '@/lib/usage-meter';
import { parseUsageInstant, usageAnchor, usagePeriodStart } from '../../shared/parse/period';
import { PRO_FAIR_USE_RECORDINGS } from '../../shared/parse/quota';
import { usageHeadline } from '@/lib/usage-label';
import { useTheme } from '@/theme/ThemeProvider';

export function UsageCard() {
  const app = useApp();
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const anchor = useMemo(
    () =>
      usageAnchor({
        isPro: app.usage.isPro || overrideIsActive(app.giftUntil),
        signupAt: parseUsageInstant(app.profile.createdAt),
        premiumStartedAt: parseUsageInstant(app.profile.premiumStartedAt),
      }),
    [app.giftUntil, app.profile.createdAt, app.profile.premiumStartedAt, app.usage.isPro],
  );
  const local = useMemo(
    () => factsFromRecordings(app.recordings, app.profile.timezone, null, new Date(), anchor),
    [anchor, app.profile.timezone, app.recordings],
  );
  const stamp = `${app.recordings.length}:${app.usage.count}:${app.usage.isPro}:${app.usage.limit}:${app.giftUntil ?? ''}:${app.profile.createdAt ?? ''}:${app.profile.premiumStartedAt ?? ''}`;
  const [remote, setRemote] = useState<{
    stamp: string;
    facts: UsageFacts;
    gift: string | null | undefined;
    resetsAt: string | null;
  } | null>(null);

  useEffect(() => {
    if (app.mode !== 'supabase') return;
    let active = true;
    const ticket = stamp;
    void (async () => {
      const limits = await loadFreeLimits().catch(() => null);
      const base = factsFromRecordings(app.recordings, app.profile.timezone, limits, new Date(), anchor);
      const periodStart = usagePeriodStart(new Date(), app.profile.timezone, anchor).toISOString();
      const { data, error } = await supabase.rpc('my_recording_usage', { p_period_start: periodStart });
      if (!active) return;
      setRemote({
        stamp: ticket,
        facts: error || data == null ? base : factsFromRpc(data, base),
        gift: error || data == null ? undefined : giftUntilFromRpc(data),
        resetsAt: error || data == null ? null : resetsAtFromRpc(data),
      });
    })();
    return () => {
      active = false;
    };
  }, [anchor, app.mode, app.profile.timezone, app.recordings, app.usage.count, app.usage.isPro, stamp]);

  const base = remote?.stamp === stamp ? remote.facts : local;
  const remoteGift = remote?.stamp === stamp ? remote.gift : undefined;
  const giftUntil = overrideIsActive(app.giftUntil) ? app.giftUntil : overrideIsActive(remoteGift) ? remoteGift : app.giftUntil ?? remoteGift ?? null;
  const gifted = overrideIsActive(giftUntil);
  const headline = usageHeadline({ plan: app.plan, count: base.completedMonth, limit: app.usage.limit });
  const pro = headline.kind === 'pro';
  const facts: UsageFacts = pro
    ? { ...base, proMonthLimit: PRO_FAIR_USE_RECORDINGS }
    : { ...base, freeMonthLimit: headline.kind === 'free' ? headline.limit : app.usage.limit > 100_000 ? null : app.usage.limit };
  const meter = usageMeter(pro, facts);
  const label = headline.kind === 'pending'
    ? null
    : pro && meter.kind === 'month'
      ? t('usage.proFair', { count: meter.count, limit: meter.limit })
      : meter.kind === 'open'
        ? t('usage.monthOpen', { count: meter.count })
        : t('usage.month', { count: meter.count, limit: meter.limit });
  const giftLine = gifted
    ? isLifetimeGrant(giftUntil)
      ? t('usage.giftedLifetime')
      : t('usage.giftedUntil', { date: formatGrantDate(giftUntil ?? '', intlLocale(locale), app.profile.timezone) })
    : null;
  const serverReset = remote?.stamp === stamp ? remote.resetsAt : null;
  const reset = serverReset ? new Date(serverReset) : nextMonthReset(new Date(), app.profile.timezone, anchor);
  const resetLabel = new Intl.DateTimeFormat(intlLocale(locale), {
    timeZone: app.profile.timezone,
    month: 'short',
    day: 'numeric',
  }).format(reset);
  const width = `${Math.round(usageProgress(meter) * 100)}%` as const;

  if (headline.kind === 'pending' || !label) {
    return (
      <GlassCard style={{ gap: 8 }}>
        <View style={{ width: 160, height: 16, borderRadius: 8, backgroundColor: colors.field }} />
        <View style={{ height: 8, borderRadius: 99, backgroundColor: colors.field }} />
      </GlassCard>
    );
  }

  return (
    <GlassCard style={{ gap: 8 }}>
      {pro && giftLine ? <AppText weight="semibold">{giftLine}</AppText> : null}
      {pro && giftLine ? (
        <AppText size={12} color={colors.muted}>
          {t('usage.giftedNote')}
        </AppText>
      ) : null}
      <AppText weight="semibold">{label}</AppText>
      {meter.kind === 'open' ? null : (
        <View style={{ height: 8, borderRadius: 99, backgroundColor: colors.soft, overflow: 'hidden' }}>
          <View style={{ width, height: 8, borderRadius: 99, backgroundColor: colors.primary }} />
        </View>
      )}
      {meter.kind === 'trial' ? null : (
        <AppText size={12} color={colors.muted}>
          {t('usage.resets', { date: resetLabel })}
        </AppText>
      )}
    </GlassCard>
  );
}
