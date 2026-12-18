import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Aurora } from '@/components/Aurora';
import { AppText, Chip, EmptyState, Field, GlassCard, PrimaryButton } from '@/components/ui/primitives';
import { useApp } from '@/data/AppProvider';
import { useI18n } from '@/i18n';
import { intlLocale } from '@/i18n/locale';
import { parseFreeLimits, type FreeLimits } from '@/lib/free-limits';
import { accessView, type AccessFacts } from '@/lib/admin-access';
import { dashboardFromLegacy, type Dashboard } from '@/lib/admin-dashboard';
import type { ProPlan } from '@/lib/pro-override';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/theme/ThemeProvider';

type AccessRow = AccessFacts & {
  id: string;
  email: string | null;
  username: string | null;
  display_name?: string | null;
};

type AdminUser = AccessRow & {
  locale: string | null;
  created_at: string;
  last_activity: string | null;
  recording_count: number;
};

type ActiveUser = AccessRow & {
  platform: string | null;
  last_seen_at: string;
};

type FailedRecording = {
  id: string;
  user: string | null;
  created_at: string;
  error: string | null;
};

const ITEM_TYPES = ['task', 'reminder', 'event', 'shopping', 'note'] as const;
const PAGE = 40;
/** The phone beats every 60 s. 150 s leaves room for one missed beat. */
const ONLINE_WINDOW_SECONDS = 150;
const DASHBOARD_REFRESH_MS = 30_000;
const ONLINE_REFRESH_MS = 10_000;

function Section({
  title,
  hint,
  open = false,
  badge,
  children,
}: {
  title: string;
  hint?: string;
  open?: boolean;
  badge?: string;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(open);
  const { colors } = useTheme();
  return (
    <GlassCard style={{ gap: 12 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((value) => !value)}
        style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText size={17} weight="extrabold">
            {title}
          </AppText>
          {hint && !expanded ? (
            <AppText size={13} color={colors.muted} numberOfLines={2}>
              {hint}
            </AppText>
          ) : null}
        </View>
        {badge ? (
          <AppText size={15} weight="bold" color={colors.primary}>
            {badge}
          </AppText>
        ) : null}
        <AppText size={18} color={colors.muted}>
          {expanded ? '−' : '+'}
        </AppText>
      </Pressable>
      {expanded ? children : null}
    </GlassCard>
  );
}

function Tile({ value, label, tone }: { value: number | string; label: string; tone?: string }) {
  const { colors } = useTheme();
  return (
    <GlassCard padding={14} style={{ flexGrow: 1, flexBasis: '46%', minWidth: 0, gap: 2 }}>
      <AppText size={28} weight="extrabold" color={tone ?? colors.text}>
        {String(value)}
      </AppText>
      <AppText size={13} color={colors.muted} numberOfLines={2}>
        {label}
      </AppText>
    </GlassCard>
  );
}

/** Fourteen bars, one per day, newest on the right. Pure views, no chart library. */
function DayBars({ days, locale, timeZone }: { days: Dashboard['daily']; locale: string; timeZone: string }) {
  const { colors } = useTheme();
  const max = Math.max(1, ...days.map((day) => day.opened));
  const weekday = new Intl.DateTimeFormat(intlLocale(locale as never), { weekday: 'narrow', timeZone: 'UTC' });
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 120, gap: 4 }}>
        {days.map((day, index) => {
          const last = index === days.length - 1;
          const height = Math.max(4, Math.round((day.opened / max) * 96));
          return (
            <View key={day.day} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 2 }}>
              <AppText size={11} weight="semibold" color={last ? colors.primary : colors.muted}>
                {day.opened ? String(day.opened) : ''}
              </AppText>
              <View
                accessibilityLabel={`${day.day}: ${day.opened}`}
                style={{
                  width: '100%',
                  height,
                  borderRadius: 6,
                  backgroundColor: day.opened ? colors.primary : colors.glassBorder,
                  opacity: last ? 1 : 0.55,
                }}
              />
            </View>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {days.map((day) => (
          <AppText key={day.day} size={10} color={colors.soft} style={{ flex: 1, textAlign: 'center' }}>
            {weekday.format(new Date(`${day.day}T12:00:00Z`))}
          </AppText>
        ))}
      </View>
      <AppText size={11} color={colors.soft}>
        {timeZone}
      </AppText>
    </View>
  );
}

export function AdminScreen() {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const { profile } = useApp();
  const insets = useSafeAreaInsets();
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [failures, setFailures] = useState<FailedRecording[]>([]);
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [limits, setLimits] = useState<Record<keyof FreeLimits, string>>({
    free_recordings_per_day: '',
    free_recordings_per_month: '25',
    free_max_seconds_per_recording: '',
    free_max_items: '',
    free_long_text_chars: '3000',
  });
  const [limitMessage, setLimitMessage] = useState<string | null>(null);
  const [savingLimits, setSavingLimits] = useState(false);
  const [activeUsers, setActiveUsers] = useState<ActiveUser[]>([]);
  const [proNotice, setProNotice] = useState<string | null>(null);
  const [proFailed, setProFailed] = useState(false);
  const [busyUser, setBusyUser] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<Record<string, string>>({});
  const [families, setFamilies] = useState<{ id: string; name: string; owner: string; members: number; items: number }[]>([]);
  const [pushTitle, setPushTitle] = useState('');
  const [pushBody, setPushBody] = useState('');
  const [audience, setAudience] = useState<'all' | 'user' | 'free' | 'pro' | 'language'>('all');
  const [pushUser, setPushUser] = useState('');
  const [pushLocale, setPushLocale] = useState('tr');
  const [pushNotice, setPushNotice] = useState<string | null>(null);
  const [pushing, setPushing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const request = useRef(0);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timeZone = profile.timezone || 'Europe/Istanbul';

  const stamp = (iso: string | null) => {
    if (!iso) return '—';
    return new Intl.DateTimeFormat(intlLocale(locale), {
      timeZone,
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  };

  const clock = (date: Date) =>
    new Intl.DateTimeFormat(intlLocale(locale), { timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(date);

  const ago = (iso: string) => {
    const minutes = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
    return minutes < 1 ? t('admin.agoNow') : t('admin.agoMin', { count: minutes });
  };

  const platformName = (platform: string | null) =>
    platform === 'ios' ? 'iPhone' : platform === 'android' ? 'Android' : platform === 'web' ? 'Web' : '—';

  const applyLimits = (value: unknown) => {
    const parsed = parseFreeLimits(value);
    setLimits({
      free_recordings_per_day: parsed.free_recordings_per_day == null ? '' : String(parsed.free_recordings_per_day),
      free_recordings_per_month: parsed.free_recordings_per_month == null ? '' : String(parsed.free_recordings_per_month),
      free_max_seconds_per_recording:
        parsed.free_max_seconds_per_recording == null ? '' : String(parsed.free_max_seconds_per_recording),
      free_max_items: parsed.free_max_items == null ? '' : String(parsed.free_max_items),
      free_long_text_chars: parsed.free_long_text_chars == null ? '' : String(parsed.free_long_text_chars),
    });
  };

  const loadLimits = useCallback(async () => {
    const { data } = await supabase.from('app_settings').select('value').eq('key', 'free_limits').maybeSingle();
    if (data) applyLimits(data.value);
  }, []);

  /** The numbers at the top. Falls back to the older admin_stats if the server is not updated yet. */
  const loadDashboard = useCallback(async () => {
    const fresh = await supabase.rpc('admin_dashboard', { p_tz: timeZone });
    if (!fresh.error && fresh.data && typeof fresh.data === 'object') {
      setDashboard(fresh.data as Dashboard);
      setUpdatedAt(new Date());
      setNow(Date.now());
      return true;
    }
    const legacy = await supabase.rpc('admin_stats');
    if (legacy.error || !legacy.data) return false;
    setDashboard(dashboardFromLegacy(legacy.data as Record<string, unknown>, timeZone));
    setUpdatedAt(new Date());
    return true;
  }, [timeZone]);

  const loadActive = useCallback(async () => {
    const { data, error: activeError } = await supabase.rpc('admin_active_users', { p_within_seconds: ONLINE_WINDOW_SECONDS });
    if (!activeError) setActiveUsers((data ?? []) as ActiveUser[]);
  }, []);

  const load = useCallback(
    async (nextQuery: string, nextOffset: number, replace: boolean) => {
      const ticket = ++request.current;
      const gate = await supabase.rpc('is_admin');
      if (ticket !== request.current) return;
      if (gate.error || gate.data !== true) {
        setAllowed(false);
        setError(t('admin.denied'));
        return;
      }
      setAllowed(true);
      const [dashboardOk, usersResult, failedResult] = await Promise.all([
        replace && nextOffset === 0 ? loadDashboard() : Promise.resolve(true),
        supabase.rpc('admin_recent_users', { p_search: nextQuery, p_limit: PAGE, p_offset: nextOffset }),
        supabase.rpc('admin_failed_recordings', { p_limit: PAGE }),
      ]);
      if (ticket !== request.current) return;
      if (!dashboardOk || usersResult.error || failedResult.error) {
        setError(t('admin.error'));
        return;
      }
      setError(null);
      const page = (usersResult.data ?? []) as AdminUser[];
      setUsers((current) => (replace ? page : [...current, ...page]));
      setHasMore(page.length === PAGE);
      setOffset(nextOffset);
      setFailures((failedResult.data ?? []) as FailedRecording[]);
      void loadActive();
    },
    [loadActive, loadDashboard, t],
  );

  const grantPro = async (userId: string, plan: ProPlan) => {
    if (busyUser) return;
    setBusyUser(userId);
    setProNotice(null);
    const { data, error: grantError } = await supabase.rpc('admin_set_pro_override', { p_user_id: userId, p_plan: plan });
    setBusyUser(null);
    if (grantError) {
      setProFailed(true);
      setProNotice(t('admin.proError'));
      return;
    }
    const until = plan === 'revoke' ? null : plan === 'lifetime' ? 'infinity' : typeof data === 'string' && data.trim() ? data : null;
    const patch = { pro_override_until: until, pro_override_plan: plan === 'revoke' ? null : plan };
    setUsers((current) => current.map((user) => (user.id === userId ? { ...user, ...patch } : user)));
    setActiveUsers((current) => current.map((user) => (user.id === userId ? { ...user, ...patch } : user)));
    setProFailed(false);
    setProNotice(t('admin.proSaved'));
  };

  const setBlockedUser = async (userId: string, next: boolean) => {
    const { data, error: blockError } = await supabase.rpc('admin_set_blocked', { p_user_id: userId, p_blocked: next });
    if (blockError) {
      setProFailed(true);
      setProNotice(t('admin.proError'));
      return;
    }
    setBlocked((current) => {
      const copy = { ...current };
      if (next && typeof data === 'string') copy[userId] = data;
      else delete copy[userId];
      return copy;
    });
  };

  const deleteUser = async (userId: string) => {
    // The edge function also removes the user's audio files, which SQL cannot reach.
    const { error: deleteError } = await supabase.functions.invoke('admin-push', {
      body: { kind: 'delete-user', userId },
    });
    setConfirmDelete(null);
    if (deleteError) {
      setProFailed(true);
      setProNotice(t('admin.deleteUserError'));
      return;
    }
    setUsers((current) => current.filter((user) => user.id !== userId));
    setActiveUsers((current) => current.filter((user) => user.id !== userId));
    setProFailed(false);
    setProNotice(t('admin.deletedUser'));
  };

  const sendPush = async () => {
    setPushing(true);
    setPushNotice(null);
    const { data, error: sendError } = await supabase.functions.invoke('admin-push', {
      body: {
        kind: 'broadcast',
        title: pushTitle.trim(),
        body: pushBody.trim(),
        audience,
        userId: audience === 'user' ? pushUser.trim() : null,
        locale: audience === 'language' ? pushLocale.trim() : null,
      },
    });
    setPushing(false);
    if (sendError) {
      setPushNotice(t('admin.pushError'));
      return;
    }
    const sent = typeof data === 'object' && data && 'sent' in data ? Number((data as { sent: number }).sent) : 0;
    setPushNotice(t('admin.pushSent', { count: Number.isFinite(sent) ? sent : 0 }));
  };

  useEffect(() => {
    let active = true;
    void supabase.rpc('is_admin').then(({ data, error: gateError }) => {
      if (!active) return;
      if (gateError || data !== true) {
        setAllowed(false);
        setError(t('admin.denied'));
        return;
      }
      void load('', 0, true);
      void loadLimits();
      void supabase.rpc('admin_blocked_users').then(({ data: rows }) => {
        const map: Record<string, string> = {};
        for (const row of (rows ?? []) as { id: string; blocked_at: string }[]) map[row.id] = row.blocked_at;
        setBlocked(map);
      });
      void supabase.rpc('admin_family_groups').then(({ data: rows }) => {
        if (Array.isArray(rows)) setFamilies(rows as { id: string; name: string; owner: string; members: number; items: number }[]);
      });
    });
    return () => {
      active = false;
    };
  }, [load, loadLimits, t]);

  // The member list (with each member's usage this period) refreshes with the numbers.
  const queryRef = useRef('');
  const shownCount = useRef(PAGE);
  useEffect(() => {
    queryRef.current = query;
    shownCount.current = Math.max(PAGE, users.length);
  }, [query, users.length]);
  const refreshMembers = useCallback(async () => {
    const { data, error: membersError } = await supabase.rpc('admin_recent_users', {
      p_search: queryRef.current,
      p_limit: Math.min(100, shownCount.current),
      p_offset: 0,
    });
    if (!membersError && Array.isArray(data)) setUsers(data as AdminUser[]);
  }, []);

  // Live: who is in the app now (realtime + every 10 s), and the numbers every 30 s.
  // Paused while the admin's own app is in the background.
  useEffect(() => {
    if (!allowed) return;
    let onlineTimer: ReturnType<typeof setInterval> | undefined;
    let dashboardTimer: ReturnType<typeof setInterval> | undefined;
    let clockTimer: ReturnType<typeof setInterval> | undefined;
    const startTimers = () => {
      if (onlineTimer) return;
      void loadActive();
      void loadDashboard();
      onlineTimer = setInterval(() => void loadActive(), ONLINE_REFRESH_MS);
      dashboardTimer = setInterval(() => {
        void loadDashboard();
        void refreshMembers();
      }, DASHBOARD_REFRESH_MS);
      clockTimer = setInterval(() => setNow(Date.now()), 15_000);
    };
    const stopTimers = () => {
      if (onlineTimer) clearInterval(onlineTimer);
      if (dashboardTimer) clearInterval(dashboardTimer);
      if (clockTimer) clearInterval(clockTimer);
      onlineTimer = undefined;
      dashboardTimer = undefined;
      clockTimer = undefined;
    };
    if (AppState.currentState === 'active') startTimers();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') startTimers();
      else stopTimers();
    });
    const channel = supabase
      .channel('admin-presence')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_presence' }, () => void loadActive())
      .subscribe();
    return () => {
      stopTimers();
      sub.remove();
      void supabase.removeChannel(channel);
    };
  }, [allowed, loadActive, loadDashboard, refreshMembers]);

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([load(query, 0, true), loadLimits()]);
    setRefreshing(false);
  };

  const personName = (person: { display_name?: string | null; email: string | null; username: string | null; id: string }) =>
    person.display_name || person.username || person.email || person.id.slice(0, 8);

  const describe = (row: AccessFacts) => {
    const view = accessView(row);
    const gift = !view.giftKnown
      ? null
      : view.gift === 'none'
        ? t('admin.proFree')
        : view.gift === 'lifetime'
          ? t('admin.giftedLifetime')
          : view.gift === 'month'
            ? `${t('admin.giftedMonth')} · ${t('admin.proUntil', { date: stamp(view.giftUntil) })}`
            : view.gift === 'year'
              ? `${t('admin.giftedYear')} · ${t('admin.proUntil', { date: stamp(view.giftUntil) })}`
              : t('admin.giftedUntil', { date: stamp(view.giftUntil) });
    const usage = !view.usage
      ? null
      : view.usage.kind === 'open'
        ? t('admin.usageOpen', { count: view.usage.count })
        : `${t(
            view.usage.kind === 'fair' ? 'admin.usageFair' : view.usage.kind === 'trial' ? 'admin.usageTrial' : 'admin.usageMonth',
            { count: view.usage.count, limit: view.usage.limit ?? 0 },
          )} · ${t('admin.usageLeft', { count: view.usage.remaining ?? 0 })}`;
    return { gift, store: view.store ? t('admin.storePro') : null, usage, isPro: view.store || (view.giftKnown && view.gift !== 'none') };
  };

  const grantChips = (userId: string) => (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {(['month', 'year', 'lifetime', 'revoke'] as const).map((plan) => (
        <Chip
          key={plan}
          label={t(
            plan === 'month' ? 'admin.grantMonth' : plan === 'year' ? 'admin.grantYear' : plan === 'lifetime' ? 'admin.grantLifetime' : 'admin.revokePro',
          )}
          onPress={() => void grantPro(userId, plan)}
        />
      ))}
    </View>
  );

  const today = dashboard?.today;
  const platforms = dashboard?.platforms_7d ?? {};

  return (
    <Aurora>
      <ScrollView
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} />}
        contentContainerStyle={{
          padding: 20,
          paddingTop: Math.max(insets.top, 16) + 8,
          paddingBottom: Math.max(insets.bottom, 16) + 24,
          gap: 14,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <AppText size={30} weight="extrabold">
              {t('admin.title')}
            </AppText>
            {updatedAt ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.success }} />
                <AppText size={13} color={colors.muted}>
                  {t('admin.liveNote', { time: clock(updatedAt) })}
                </AppText>
              </View>
            ) : null}
          </View>
          <Chip label={t('admin.refresh')} onPress={() => void refresh()} />
        </View>

        {allowed === false ? <EmptyState title={t('admin.denied')} body={t('admin.deniedBody')} /> : null}
        {error && allowed !== false ? <AppText color={colors.danger}>{error}</AppText> : null}

        {allowed ? (
          <GlassCard style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <AppText size={40} weight="extrabold" color={activeUsers.length ? colors.success : colors.text}>
                {String(activeUsers.length)}
              </AppText>
              <View style={{ flex: 1, minWidth: 0 }}>
                <AppText size={17} weight="bold">
                  {t('admin.onlineNow')}
                </AppText>
                <AppText size={13} color={colors.muted}>
                  {t('admin.onlineNowBody')}
                </AppText>
              </View>
            </View>
            {activeUsers.map((person) => {
              const access = describe(person);
              return (
                <View
                  key={person.id}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40, borderTopWidth: 1, borderTopColor: colors.glassBorder, paddingTop: 8 }}
                >
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.success }} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <AppText weight="semibold" numberOfLines={1}>
                      {personName(person)}
                      {access.isPro ? <AppText size={13} weight="bold" color={colors.primary}>{'  PRO'}</AppText> : null}
                    </AppText>
                    <AppText size={12} color={colors.muted} numberOfLines={1}>
                      {[platformName(person.platform), access.usage].filter(Boolean).join(' · ')}
                    </AppText>
                  </View>
                  <AppText size={12} color={colors.muted}>
                    {ago(person.last_seen_at)}
                  </AppText>
                </View>
              );
            })}
          </GlassCard>
        ) : null}

        {today ? (
          <View style={{ gap: 8 }}>
            <AppText size={13} weight="bold" color={colors.muted} style={{ textTransform: 'uppercase', letterSpacing: 0.6 }}>
              {t('admin.todayTitle')}
            </AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Tile value={today.opened} label={t('admin.openedToday')} />
              <Tile value={today.recorders} label={t('admin.recordersToday')} />
              <Tile value={today.recordings} label={t('admin.recordingsTodayShort')} />
              <Tile value={today.signups} label={t('admin.signupsToday')} tone={today.signups ? colors.success : undefined} />
            </View>
            {today.failures ? (
              <AppText size={13} weight="semibold" color={colors.danger}>
                {t('admin.failuresToday', { count: today.failures })}
              </AppText>
            ) : null}
          </View>
        ) : null}

        {dashboard?.daily?.length ? (
          <GlassCard style={{ gap: 10 }}>
            <View>
              <AppText size={17} weight="extrabold">
                {t('admin.last14')}
              </AppText>
              <AppText size={13} color={colors.muted}>
                {t('admin.last14Body')}
              </AppText>
            </View>
            <DayBars days={dashboard.daily} locale={locale} timeZone={dashboard.time_zone} />
            <AppText size={14} weight="semibold">
              {t('admin.openers14', { count: dashboard.opened_14d })}
            </AppText>
            <AppText size={13} color={colors.muted}>
              {[
                t('admin.openers7', { count: dashboard.opened_7d }),
                t('admin.recorders7', { count: dashboard.recorders_7d }),
                t('admin.platforms', { ios: platforms.ios ?? 0, android: platforms.android ?? 0 }),
              ].join(' · ')}
            </AppText>
          </GlassCard>
        ) : null}

        {dashboard ? (
          <View style={{ gap: 8 }}>
            <AppText size={13} weight="bold" color={colors.muted} style={{ textTransform: 'uppercase', letterSpacing: 0.6 }}>
              {t('admin.overall')}
            </AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Tile value={dashboard.users_total} label={t('admin.usersTotal')} />
              <Tile value={dashboard.pro_total} label={t('admin.proTotal')} tone={colors.primary} />
              <Tile value={dashboard.recordings_total} label={t('admin.recordingsTotal')} />
              <Tile value={dashboard.signups_7d} label={t('admin.signups7')} />
            </View>
          </View>
        ) : null}

        {allowed ? (
          <>
            <Section title={t('admin.members')} hint={t('admin.membersHint')} badge={dashboard ? String(dashboard.users_total) : undefined}>
              {proNotice ? <AppText size={13} color={proFailed ? colors.danger : colors.success}>{proNotice}</AppText> : null}
              <Field
                value={query}
                onChangeText={(value) => {
                  setQuery(value);
                  if (searchTimer.current) clearTimeout(searchTimer.current);
                  searchTimer.current = setTimeout(() => void load(value, 0, true), 300);
                }}
                autoCapitalize="none"
                placeholder={t('admin.search')}
              />
              {users.length === 0 ? <EmptyState title={t('admin.emptyUsers')} body={t('admin.emptyUsersBody')} /> : null}
              {users.map((user) => {
                const access = describe(user);
                const open = busyUser === user.id || confirmDelete === user.id;
                return (
                  <MemberRow
                    key={user.id}
                    forceOpen={open}
                    name={personName(user)}
                    pro={access.isPro}
                    blocked={Boolean(blocked[user.id])}
                    meta={[
                      access.usage,
                      t('admin.memberMeta', { count: user.recording_count, date: stamp(user.last_activity || user.created_at) }),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  >
                    {user.email ? (
                      <AppText size={13} color={colors.muted}>
                        {[user.email, user.username ? `@${user.username}` : null, user.locale].filter(Boolean).join(' · ')}
                      </AppText>
                    ) : null}
                    <AppText size={12} color={colors.muted}>
                      {t('admin.joined', { date: stamp(user.created_at) })}
                    </AppText>
                    {access.gift ? <AppText size={13}>{access.gift}</AppText> : null}
                    {access.store ? (
                      <AppText size={13} color={colors.primary}>
                        {access.store}
                      </AppText>
                    ) : null}
                    {access.usage ? (
                      <AppText size={13} color={colors.muted}>
                        {access.usage}
                      </AppText>
                    ) : null}
                    <AppText size={12} weight="bold" color={colors.muted}>
                      {t('admin.giftPro')}
                    </AppText>
                    {grantChips(user.id)}
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      <Chip
                        label={t('admin.pushUser')}
                        onPress={() => {
                          setAudience('user');
                          setPushUser(user.id);
                          setPushNotice(t('admin.pushTargetSet', { name: personName(user) }));
                        }}
                      />
                      <Chip
                        label={blocked[user.id] ? t('admin.unblock') : t('admin.block')}
                        onPress={() => void setBlockedUser(user.id, !blocked[user.id])}
                      />
                      <Chip label={t('admin.deleteUser')} onPress={() => setConfirmDelete(user.id)} />
                    </View>
                    {confirmDelete === user.id ? (
                      <View style={{ gap: 8 }}>
                        <AppText color={colors.danger}>{t('admin.deleteUserBody')}</AppText>
                        <PrimaryButton label={t('admin.deleteUser')} onPress={() => void deleteUser(user.id)} />
                        <PrimaryButton tone="glass" label={t('cancel')} onPress={() => setConfirmDelete(null)} />
                      </View>
                    ) : null}
                  </MemberRow>
                );
              })}
              {hasMore ? (
                <PrimaryButton tone="glass" label={t('admin.more')} onPress={() => void load(query, offset + PAGE, false)} />
              ) : null}
            </Section>

            <Section
              title={t('admin.pushTitle')}
              hint={t('admin.pushHint')}
              open={audience === 'user' && Boolean(pushUser)}
            >
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {(['all', 'free', 'pro', 'language', 'user'] as const).map((kind) => (
                  <Chip
                    key={kind}
                    label={t(
                      kind === 'all'
                        ? 'admin.pushAll'
                        : kind === 'user'
                          ? 'admin.pushUser'
                          : kind === 'free'
                            ? 'admin.pushFree'
                            : kind === 'pro'
                              ? 'admin.pushPro'
                              : 'admin.pushLanguage',
                    )}
                    active={audience === kind}
                    onPress={() => setAudience(kind)}
                  />
                ))}
              </View>
              {audience === 'user' ? (
                <Field label={t('admin.pushUserId')} value={pushUser} onChangeText={setPushUser} autoCapitalize="none" />
              ) : null}
              {audience === 'language' ? (
                <Field label={t('admin.locale')} value={pushLocale} onChangeText={setPushLocale} autoCapitalize="none" />
              ) : null}
              <Field label={t('admin.pushHeading')} value={pushTitle} onChangeText={setPushTitle} autoCapitalize="sentences" />
              <Field label={t('admin.pushBody')} value={pushBody} onChangeText={setPushBody} autoCapitalize="sentences" multiline />
              <View style={{ gap: 4, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.glassBorder }}>
                <AppText size={12} color={colors.muted}>
                  {t('admin.pushPreview')}
                </AppText>
                <AppText weight="bold">{pushTitle || '—'}</AppText>
                <AppText>{pushBody || '—'}</AppText>
              </View>
              {pushNotice ? <AppText size={13}>{pushNotice}</AppText> : null}
              <PrimaryButton
                label={t('admin.pushSend')}
                loading={pushing}
                disabled={!pushTitle.trim() || !pushBody.trim() || (audience === 'user' && !pushUser.trim())}
                onPress={() => void sendPush()}
              />
            </Section>

            <Section
              title={t('admin.failed')}
              hint={failures.length ? t('admin.failedHint', { count: failures.length }) : t('admin.emptyFailedBody')}
              badge={failures.length ? String(failures.length) : undefined}
            >
              {failures.length === 0 ? <EmptyState title={t('admin.emptyFailed')} body={t('admin.emptyFailedBody')} /> : null}
              {failures.map((row) => (
                <View key={row.id} style={{ gap: 2, borderTopWidth: 1, borderTopColor: colors.glassBorder, paddingTop: 8 }}>
                  <AppText weight="semibold">{row.user || row.id}</AppText>
                  <AppText size={13} color={colors.danger}>
                    {failureReason(row.error, t)}
                  </AppText>
                  <AppText size={12} color={colors.muted}>
                    {stamp(row.created_at)}
                  </AppText>
                </View>
              ))}
            </Section>

            <Section title={t('admin.limitsTitle')} hint={t('admin.limitsHint')}>
              {(
                [
                  ['free_recordings_per_month', 'admin.perMonth'],
                  ['free_recordings_per_day', 'admin.perDay'],
                  ['free_max_seconds_per_recording', 'admin.maxSeconds'],
                  ['free_max_items', 'admin.maxItems'],
                  ['free_long_text_chars', 'admin.longTextChars'],
                ] as const
              ).map(([key, label]) => (
                <Field
                  key={key}
                  label={t(label)}
                  value={limits[key]}
                  onChangeText={(value) => setLimits((current) => ({ ...current, [key]: value.replace(/[^\d]/g, '') }))}
                  autoCapitalize="none"
                  placeholder={t('admin.unlimited')}
                />
              ))}
              {limitMessage ? (
                <AppText color={limitMessage === 'saved' ? colors.success : colors.danger}>{t(`admin.${limitMessage}`)}</AppText>
              ) : null}
              <PrimaryButton
                label={t('admin.saveLimits')}
                loading={savingLimits}
                onPress={() => {
                  const payload = Object.fromEntries(
                    (Object.keys(limits) as (keyof FreeLimits)[]).map((key) => [key, limits[key] === '' ? null : Number(limits[key])]),
                  );
                  setSavingLimits(true);
                  setLimitMessage(null);
                  void supabase.rpc('admin_set_free_limits', { p: payload }).then(({ error: saveError }) => {
                    setSavingLimits(false);
                    setLimitMessage(saveError ? 'saveFailed' : 'saved');
                  });
                }}
              />
            </Section>

            {dashboard ? (
              <Section title={t('admin.itemsByType')} hint={t('admin.itemsHint')}>
                {ITEM_TYPES.map((type) => (
                  <View key={type} style={{ flexDirection: 'row', justifyContent: 'space-between', minHeight: 28 }}>
                    <AppText color={colors.muted}>{t(`types.${type}`)}</AppText>
                    <AppText weight="semibold">{String(dashboard.items_by_type?.[type] ?? 0)}</AppText>
                  </View>
                ))}
              </Section>
            ) : null}

            <Section title={t('admin.families')} hint={t('admin.familiesHint')} badge={families.length ? String(families.length) : undefined}>
              {families.length === 0 ? <AppText color={colors.muted}>{t('admin.familiesEmpty')}</AppText> : null}
              {families.map((group) => (
                <View key={group.id} style={{ gap: 2, borderTopWidth: 1, borderTopColor: colors.glassBorder, paddingTop: 8 }}>
                  <AppText weight="bold">{group.name}</AppText>
                  <AppText size={13} color={colors.muted}>
                    {t('admin.familyMeta', { owner: group.owner, members: group.members, items: group.items })}
                  </AppText>
                </View>
              ))}
            </Section>
          </>
        ) : null}
        <PrimaryButton tone="glass" label={t('admin.back')} onPress={() => router.back()} />
      </ScrollView>
    </Aurora>
  );
}

function MemberRow({
  name,
  meta,
  pro,
  blocked,
  forceOpen,
  children,
}: {
  name: string;
  meta: string;
  pro: boolean;
  blocked: boolean;
  forceOpen: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { colors } = useTheme();
  const { t } = useI18n();
  const expanded = open || forceOpen;
  return (
    <View style={{ gap: 8, borderTopWidth: 1, borderTopColor: colors.glassBorder, paddingTop: 8 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setOpen((value) => !value)}
        style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText weight="bold" numberOfLines={1}>
            {name}
          </AppText>
          <AppText size={12} color={colors.muted} numberOfLines={1}>
            {meta}
          </AppText>
        </View>
        {pro ? (
          <AppText size={12} weight="bold" color={colors.primary}>
            PRO
          </AppText>
        ) : null}
        {blocked ? (
          <AppText size={12} weight="bold" color={colors.danger}>
            {t('admin.blocked')}
          </AppText>
        ) : null}
        <AppText color={colors.muted}>{expanded ? '−' : '+'}</AppText>
      </Pressable>
      {expanded ? <View style={{ gap: 8 }}>{children}</View> : null}
    </View>
  );
}

/** Turns server error codes into a plain sentence for the admin. */
function failureReason(code: string | null, t: (path: string, vars?: Record<string, string | number>) => string): string {
  if (!code) return t('admin.failed');
  if (code === 'STT_SILENT' || code === 'STT_EMPTY') return t('admin.reasonSilent');
  if (code.startsWith('STT_') || code === 'AUDIO_NOT_FOUND') return t('admin.reasonTranscribe');
  if (code.startsWith('LLM_') || code === 'MISSING_LLM_KEY') return t('admin.reasonAnalyze');
  return `${t('admin.reasonOther')} (${code})`;
}
