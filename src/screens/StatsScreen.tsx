import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Aurora } from '@/components/Aurora';
import { BackHeader } from '@/components/BackHeader';
import { AppText, EmptyState, GlassCard } from '@/components/ui/primitives';
import { useApp } from '@/data/AppProvider';
import { useI18n } from '@/i18n';
import { intlLocale } from '@/i18n/locale';
import { streakCount } from '@/lib/streak';
import { useNow } from '@/lib/useNow';
import { bestDayLabel, summarizeWeek, weekDays } from '@/lib/week-summary';
import { useTheme } from '@/theme/ThemeProvider';

function Tile({ value, label, tint }: { value: string; label: string; tint: string }) {
  const { colors } = useTheme();
  return (
    <GlassCard padding={14} style={{ flexGrow: 1, flexBasis: '46%', minWidth: 0, gap: 2 }}>
      <AppText size={26} weight="extrabold" color={tint} numberOfLines={1}>
        {value}
      </AppText>
      <AppText size={13} color={colors.muted} numberOfLines={2}>
        {label}
      </AppText>
    </GlassCard>
  );
}

export function StatsScreen() {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { items, recordings, profile } = useApp();
  const now = useNow();
  const summary = summarizeWeek(items, recordings, now, profile.timezone);
  const streak = streakCount(items.map((item) => item.completedAt), now, profile.timezone);
  const best = bestDayLabel(summary.bestDay, profile.timezone, intlLocale(locale));
  const days = weekDays(items, recordings, now, profile.timezone);
  const peak = Math.max(1, ...days.map((day) => Math.max(day.done, day.recordings)));
  const weekday = new Intl.DateTimeFormat(intlLocale(locale), { weekday: 'short', timeZone: profile.timezone });
  const empty = summary.done === 0 && summary.recordings === 0;

  return (
    <Aurora>
      <ScrollView
        contentContainerStyle={{
          padding: 20,
          paddingTop: Math.max(insets.top, 16) + 8,
          paddingBottom: Math.max(insets.bottom, 16) + 28,
          gap: 14,
        }}
      >
        <BackHeader />
        <AppText size={32} weight="extrabold">
          {t('stats.title')}
        </AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Tile value={String(summary.done)} label={t('stats.doneLabel')} tint={colors.note.icon} />
          <Tile value={String(summary.recordings)} label={t('stats.recordingsLabel')} tint={colors.primary} />
          <Tile value={String(streak)} label={t('stats.streakLabel')} tint={colors.shopping.icon} />
          <Tile value={best ?? '—'} label={t('stats.bestLabel')} tint={colors.text} />
        </View>

        <GlassCard style={{ gap: 12 }}>
          <AppText size={17} weight="extrabold">
            {t('stats.daysTitle')}
          </AppText>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 120, gap: 6 }}>
            {days.map((day, index) => {
              const today = index === days.length - 1;
              return (
                <View key={day.key} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 100 }}>
                    <View
                      accessibilityLabel={t('stats.done', { count: day.done })}
                      style={{
                        width: 9,
                        height: Math.max(3, Math.round((day.done / peak) * 96)),
                        borderRadius: 5,
                        backgroundColor: day.done ? colors.note.icon : colors.glassBorder,
                      }}
                    />
                    <View
                      accessibilityLabel={t('stats.recordings', { count: day.recordings })}
                      style={{
                        width: 9,
                        height: Math.max(3, Math.round((day.recordings / peak) * 96)),
                        borderRadius: 5,
                        backgroundColor: day.recordings ? colors.primary : colors.glassBorder,
                        opacity: 0.75,
                      }}
                    />
                  </View>
                  <AppText size={11} weight={today ? 'bold' : 'regular'} color={today ? colors.text : colors.muted}>
                    {weekday.format(day.date)}
                  </AppText>
                </View>
              );
            })}
          </View>
          <View style={{ flexDirection: 'row', gap: 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.note.icon }} />
              <AppText size={12} color={colors.muted}>
                {t('stats.legendDone')}
              </AppText>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary, opacity: 0.75 }} />
              <AppText size={12} color={colors.muted}>
                {t('stats.legendRecordings')}
              </AppText>
            </View>
          </View>
        </GlassCard>

        {empty ? <EmptyState title={t('stats.emptyTitle')} body={t('stats.emptyBody')} /> : null}
      </ScrollView>
    </Aurora>
  );
}
