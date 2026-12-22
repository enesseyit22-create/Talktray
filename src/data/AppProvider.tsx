import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { getCalendars } from 'expo-localization';
import { AppState } from 'react-native';

import { buildPreviewDraft, buildSeed } from '@/data/seed';
import { SEED_COPY } from '@/data/seed-copy';
import { clearSnapshot, loadDemo, loadPrefs, loadSnapshot, saveDemo, savePrefs, saveSnapshot, type DemoState } from '@/data/storage';
import type { Draft, DraftItem, InboxItem, Profile, Recording, SessionUser, Usage } from '@/domain/types';
import { asLocale, deviceLocale, resolveLocalePreference, translate, useI18n, type Locale } from '@/i18n';
import { isSupabaseConfigured } from '@/lib/config';
import { processErrorKey, RecordingKeptError, SilentTakeError } from '@/lib/errors';
import { ACCESS_REFRESH_MS, subscribeAccessChanges } from '@/lib/access-sync';
import { loadFreeLimits, readFreeLimits, zonedDayStart } from '@/lib/free-limits';
import { timeZoneForRequest } from '@/lib/format';
import { fetchAllPages } from '@/lib/fetch-all';
import { completedRetentionDays, isMissingRpc, itemUpdatePayload, restoreFailedWrites, type GiftRead, type StoreRead } from '@/lib/sync-rules';
import { createId } from '@/lib/id';
import { isRetryableProcessCode, retryAsync } from '@/lib/retry';
import { overrideIsActive } from '@/lib/pro-grant';
import { readOwnProOverride } from '@/lib/pro-override';
import { displayedRecordingLimit, type AdBonusSnapshot } from '@/lib/ad-bonus';
import { mergeUsageState, nextGiftUntil } from '@/lib/pro-usage';
import { confirmedPlan, type PlanStatus } from '@/lib/usage-label';
import { supabase } from '@/lib/supabase';
import { signInWithApple, signInWithGoogle } from '@/services/auth';
import { removeAllAudio, removeAudio } from '@/services/audio-storage';
import { exportItemToDevice, removeItemFromDevice } from '@/services/calendar';
import { persistRemoteProfile } from '@/data/save-profile';
import { registerAdminPushToken, registerUserPushToken } from '@/services/admin-push';
import { markRatingAsked, noteSavedRecording, rememberFirstOpen } from '@/services/rating-store';
import { cleanLongText } from '../../shared/parse/long-text';
import { parseVoiceCommands, type VoiceAction } from '../../shared/parse/commands';
import { inferCategory } from '../../shared/parse/category';
import { grantAdBonusRecording, readAdBonusSnapshot } from '@/services/ad-bonus';
import { keepGuestDraft, sendGuestTake, takeGuestDraft } from '@/services/guest-try';
import { touchPresence } from '@/services/presence';
import { cancelRemindersForItem, ensureReminderChannel, promptExactAlarmOnce, requestReminderPermission, syncItemNotifications, syncMorningDigest, syncWeeklyDigest } from '@/services/notifications';
import { mergeReminderSources, type ReminderSource } from '@/services/reminder-schedule';
import { loadSharedReminderSources, onSharedRemindersChanged } from '@/services/shared-reminders';
import {
  configurePurchases,
  loadStoreOffers,
  logOutPurchases,
  onProChange,
  purchaseOffer,
  readStorePremium,
  readStorePro,
  restorePurchases,
} from '@/services/purchases';
import type { PlanId, PurchaseOptions, PurchaseResult, RestoreResult } from '@/services/billing-shared';
import { sendStorePremiumReport } from '@/services/store-premium-report';
import { beginStorePremiumSession, resetStorePremiumReports } from '@/services/store-premium';
import { syncWidgets } from '@/services/widget-sync';
import { useTheme } from '@/theme/ThemeProvider';
import {
  decideFreeRecording,
  evaluateQuota,
  extractItems,
  monthPeriod,
  recordingLimit,
  SAMPLE_TRANSCRIPTS,
  safeTimeZone,
  deviceTimeZone,
  isSameZonedDay,
  asRepeat,
  nextOccurrence,
} from '../../shared/parse';
import { parseUsageInstant, usageAnchor, usagePeriodStart } from '../../shared/parse/period';

type AppValue = {
  ready: boolean;
  configured: boolean;
  mode: 'signedOut' | 'demo' | 'supabase';
  onboardingDone: boolean;
  user: SessionUser | null;
  profile: Profile;
  items: InboxItem[];
  recordings: Recording[];
  usage: Usage;
  /** Pro copy waits until a store or gift read confirms it. */
  plan: PlanStatus;
  /** Active admin gift. Null when there is no gift. A failed read keeps the previous value. */
  giftUntil: string | null;
  draft: Draft | null;
  voiceActions: VoiceAction[] | null;
  clearVoiceActions: () => void;
  banner: string | null;
  finishOnboarding: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, name: string) => Promise<'session' | 'confirm'>;
  signInApple: () => Promise<void>;
  signInGoogle: () => Promise<void>;
  enterDemo: (name: string, email?: string) => Promise<void>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  deleteAllRecordings: () => Promise<void>;
  deleteRecording: (id: string) => Promise<void>;
  deleteItems: (ids: string[]) => Promise<void>;
  updateProfile: (patch: Partial<Profile>) => Promise<void>;
  processThought: (input: {
    audioUri?: string | null;
    durationMs: number;
    transcript?: string;
    recordingId?: string | null;
  }) => Promise<'review' | 'quota' | 'commands'>;
  updateDraftItem: (localId: string, patch: Partial<DraftItem>) => void;
  removeDraftItem: (localId: string) => void;
  addDraftItem: () => void;
  setDraftTranscript: (text: string) => void;
  reparseDraft: () => void;
  saveDraft: (exportCalendar: boolean) => Promise<void>;
  captureLongText: (input: {
    audioUri?: string | null;
    durationMs: number;
    transcript?: string;
  }) => Promise<{ text: string; recordingId: string | null } | 'quota'>;
  saveLongDocument: (input: { title: string; body: string; recordingId?: string | null }) => Promise<'saved' | 'quota'>;
  askRating: boolean;
  dismissRating: () => void;
  discardDraft: () => void;
  /** Brings back a take made before signing in. True when there was one to review. */
  claimGuestDraft: () => Promise<boolean>;
  toggleComplete: (id: string) => Promise<void>;
  updateItem: (id: string, patch: Partial<InboxItem>, options?: { immediate?: boolean }) => Promise<boolean>;
  deleteItem: (id: string) => Promise<boolean>;
  clearSamples: () => Promise<void>;
  simulatePro: () => Promise<void>;
  purchase: (plan: 'monthly' | 'yearly', options?: PurchaseOptions) => Promise<PurchaseResult>;
  restore: () => Promise<RestoreResult>;
  clearBanner: () => void;
  /** Rewarded-ad credits for this usage period. Null until the server reports them. */
  adBonus: AdBonusSnapshot | null;
  grantAdBonus: () => Promise<'granted' | 'daily_cap' | 'pro' | 'unavailable'>;
  /** True when the last account load failed and the banner should retry it. */
  loadFailed: boolean;
  retryLoad: () => void;
  openSample: (locale: Locale) => Promise<'review' | 'quota' | 'commands'>;
};

const AppContext = createContext<AppValue | null>(null);

function defaultProfile(locale: Locale, timeZone: string): Profile {
  return {
    displayName: '',
    username: null,
    timezone: timeZone,
    locale,
    localePreference: 'system',
    theme: 'system',
    exportToCalendar: false,
    notificationsEnabled: true,
    reminderOffsets: [0],
  };
}

function authProvider(user: {
  app_metadata?: { provider?: string };
  identities?: { provider?: string }[] | null;
}): string {
  return user.app_metadata?.provider || user.identities?.[0]?.provider || 'email';
}

function sampleTranscript(locale: string): string {
  return locale === 'tr' ? SAMPLE_TRANSCRIPTS.tr : SAMPLE_TRANSCRIPTS.en;
}

const NO_SHARED_REMINDERS: ReminderSource[] = [];

function phoneTimeZone() {
  return safeTimeZone(getCalendars()[0]?.timeZone ?? deviceTimeZone());
}

function accountAnchor(profile: Profile, isPro: boolean): Date | null {
  return usageAnchor({
    isPro,
    signupAt: parseUsageInstant(profile.createdAt),
    premiumStartedAt: parseUsageInstant(profile.premiumStartedAt),
  });
}

/** Reports store Pro once per plan this session. Returns the purchase time when the server stored it. */
async function reportObservedPremium(knownPlan: PlanId | null, knownStart: string | null, useNowIfMissing = false): Promise<string | null> {
  let plan = knownPlan;
  let startedAt = knownStart;
  if (!plan || !startedAt) {
    const snap = await readStorePremium().catch(() => null);
    plan = plan ?? snap?.plan ?? null;
    startedAt = startedAt ?? snap?.startedAt ?? null;
  }
  if (!plan) return null;
  if (!startedAt && useNowIfMissing) startedAt = new Date().toISOString();
  const stored = await sendStorePremiumReport(plan, startedAt);
  return stored ? startedAt : null;
}

function rememberPremiumStart(
  startedAt: string | null,
  timeZone: string,
  setProfileState: (updater: (current: Profile) => Profile) => void,
  setUsageState: (updater: (current: Usage) => Usage) => void,
) {
  if (!startedAt) return;
  let changed = false;
  setProfileState((current) => {
    if (current.premiumStartedAt) return current;
    changed = true;
    return { ...current, premiumStartedAt: startedAt };
  });
  if (!changed) return;
  void countMonthCredits(timeZone, new Date(startedAt)).then((count) => {
    if (count == null) return;
    setUsageState((current) => ({ ...current, count }));
  });
}

export function AppProvider({ children }: { children: ReactNode }) {
  const { setLocale } = useI18n();
  const { setMode } = useTheme();
  const [ready, setReady] = useState(false);
  const [onboardingDone, setOnboardingDone] = useState(false);
  const [mode, setAppMode] = useState<AppValue['mode']>('signedOut');
  const [user, setUser] = useState<SessionUser | null>(null);
  const [profile, setProfile] = useState<Profile>(defaultProfile(deviceLocale(), phoneTimeZone()));
  const [items, setItems] = useState<InboxItem[]>([]);
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [usage, setUsage] = useState<Usage>({
    period: monthPeriod(new Date(), phoneTimeZone()),
    count: 0,
    limit: recordingLimit(false),
    isPro: false,
  });
  const [adBonus, setAdBonus] = useState<AdBonusSnapshot | null>(null);
  const adBonusRef = useRef<AdBonusSnapshot | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [voiceActions, setVoiceActions] = useState<VoiceAction[] | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [entitlement, setEntitlement] = useState<{ storeRead: StoreRead; gift: GiftRead } | null>(null);
  const [askRating, setAskRating] = useState(false);
  const [giftUntil, setGiftUntil] = useState<string | null>(null);
  const [sharedReminders, setSharedReminders] = useState<{ userId: string; items: ReminderSource[] }>({
    userId: '',
    items: [],
  });
  const storePro = useRef(false);
  const giftUntilRef = useRef<string | null>(null);
  const giftUserRef = useRef<string | null>(null);

  const applyProfile = useCallback(
    (next: Profile) => {
      setProfile(next);
      setLocale(next.locale);
      setMode(next.theme);
    },
    [setLocale, setMode],
  );

  const persistDemo = useCallback(
    async (next: Omit<DemoState, 'user' | 'profile'> & { user: SessionUser; profile: Profile }) => {
      await saveDemo(next);
    },
    [],
  );

  const loadRemote = useCallback(
    async (sessionUser: {
      id: string;
      email?: string | null;
      app_metadata?: { provider?: string };
      identities?: { provider?: string }[] | null;
    }) => {
      const userId = sessionUser.id;
      const email = sessionUser.email ?? '';
      const prefs = await loadPrefs();
      const localePreference = prefs.localePreference;
      const [profileResult, itemPage, recordingPage] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
        fetchAllPages((from, to) =>
          supabase.from('items').select('*').order('created_at', { ascending: false }).order('id').range(from, to),
        ),
        fetchAllPages((from, to) =>
          supabase.from('recordings').select('*').order('created_at', { ascending: false }).order('id').range(from, to),
        ),
      ]);
      if (itemPage.error || recordingPage.error) {
        setLoadFailed(true);
        setBanner(translate(deviceLocale(), 'errors.network'));
        throw new Error('remote-fetch');
      }
      const profileRow = profileResult.data;
      const itemRows = itemPage.data ?? [];
      const recordingRows = recordingPage.data ?? [];
      if (typeof profileRow?.blocked_at === 'string' && profileRow.blocked_at) {
        await supabase.auth.signOut();
        setBanner(translate(deviceLocale(), 'errors.blocked'));
        return;
      }
      const nextProfile: Profile = {
        displayName: profileRow?.display_name || email.split('@')[0] || 'TalkTray',
        username: typeof profileRow?.username === 'string' ? profileRow.username : null,
        timezone: timeZoneForRequest(safeTimeZone(profileRow?.timezone || phoneTimeZone()), phoneTimeZone()),
        locale: resolveLocalePreference(localePreference, deviceLocale()),
        localePreference,
        theme: profileRow?.theme === 'light' || profileRow?.theme === 'dark' ? profileRow.theme : 'system',
        exportToCalendar: Boolean(profileRow?.export_to_calendar),
        notificationsEnabled: profileRow?.notifications_enabled !== false,
        reminderOffsets: readReminderOffsets(profileRow?.reminder_offsets),
        createdAt: typeof profileRow?.created_at === 'string' ? profileRow.created_at : null,
        premiumStartedAt: typeof profileRow?.premium_started_at === 'string' ? profileRow.premium_started_at : null,
      };
      const deviceZone = phoneTimeZone();
      const profileFix: { timezone?: string; locale?: string } = {};
      if (profileRow?.timezone === 'UTC' && deviceZone !== 'UTC' && nextProfile.timezone === deviceZone) {
        profileFix.timezone = deviceZone;
      }
      // Apple and Google accounts start as "en" on the server. Broadcasts are sent in this
      // language, so it has to follow the app before the push token is saved.
      if (profileRow && profileRow.locale !== nextProfile.locale) profileFix.locale = nextProfile.locale;
      if (Object.keys(profileFix).length) {
        await supabase.from('profiles').update(profileFix).eq('id', userId);
      }
      applyProfile(nextProfile);
      const previousGift = giftUserRef.current === userId ? giftUntilRef.current : null;
      giftUserRef.current = userId;
      // These three answers do not depend on each other; ask for them together so launch waits once, not three times.
      const [store, grant, limits] = await Promise.all([
        configurePurchases(userId).then(() => loadStoreOffers().catch(() => null)),
        readOwnProOverride(userId),
        loadFreeLimits().catch(() => null),
      ]);
      const storeIsPro = store?.isPro ?? false;
      const storeRead: StoreRead = store ? (store.isPro ? 'pro' : 'free') : 'failed';
      storePro.current = storeIsPro;
      const giftRead: GiftRead = grant.status === 'active' ? 'active' : grant.status === 'inactive' ? 'inactive' : 'unknown';
      if (giftUserRef.current !== userId) return;
      const until = nextGiftUntil(previousGift, grant);
      giftUntilRef.current = until;
      const isPro = storeIsPro || overrideIsActive(until);
      const anchor = usageAnchor({
        isPro,
        signupAt: parseUsageInstant(nextProfile.createdAt),
        premiumStartedAt: parseUsageInstant(nextProfile.premiumStartedAt),
      });
      const periodStart = usagePeriodStart(new Date(), nextProfile.timezone, anchor);
      const period = monthPeriod(new Date(), nextProfile.timezone);
      const count =
        (await countMonthCredits(nextProfile.timezone, anchor)) ??
        (recordingRows ?? []).filter((row) => {
          if (row.status === 'failed') return false;
          return new Date(String(row.created_at)).getTime() >= periodStart.getTime();
        }).length;
      beginStorePremiumSession(userId);
      if (storeIsPro) {
        await touchPresence(true);
        const premium = store?.premium;
        void reportObservedPremium(premium?.plan ?? null, premium?.startedAt ?? null).then((startedAt) => {
          rememberPremiumStart(startedAt, nextProfile.timezone, setProfile, setUsage);
        });
      }
      const bonusRead = isPro ? null : await readAdBonusSnapshot().catch(() => null);
      adBonusRef.current = bonusRead?.bonus ?? null;
      const settingsLimit = limits ? limits.free_recordings_per_month : undefined;
      let limit = displayedRecordingLimit({
        isPro,
        wasPro: false,
        currentLimit: recordingLimit(false),
        settingsLimit: isPro ? undefined : settingsLimit,
        bonusInPeriod: bonusRead?.bonus.period ?? 0,
      });
      if (!isPro && settingsLimit === undefined && bonusRead && bonusRead.freeMonthLimit !== undefined) {
        limit = bonusRead.freeMonthLimit == null ? Number.MAX_SAFE_INTEGER : bonusRead.freeMonthLimit;
      }
      flushSync(() => {
        setUser({ id: userId, email, provider: authProvider(sessionUser) });
        setItems(itemRows.map(mapItem));
        setRecordings(recordingRows.map(mapRecording));
        setLoadFailed(false);
        setEntitlement({ storeRead, gift: giftRead });
        setGiftUntil(until);
        setAdBonus(bonusRead?.bonus ?? null);
        setUsage({
          period,
          count,
          limit,
          isPro,
        });
        setAppMode('supabase');
      });
    },
    [applyProfile],
  );

  // Keep the launch snapshot current, a moment after things settle.
  useEffect(() => {
    if (!ready || mode !== 'supabase' || !user) return;
    const timer = setTimeout(() => {
      void saveSnapshot({
        userId: user.id,
        user,
        profile,
        items,
        recordings: recordings.slice(0, 200),
        usage,
        savedAt: new Date().toISOString(),
      });
    }, 1500);
    return () => clearTimeout(timer);
  }, [items, mode, profile, ready, recordings, usage, user]);

  useEffect(() => {
    let active = true;
    (async () => {
      const prefs = await loadPrefs();
      if (!active) return;
      setOnboardingDone(prefs.onboardingDone);
      const locale = resolveLocalePreference(prefs.localePreference, deviceLocale());
      setLocale(locale);
      setMode(prefs.theme);
      const preview = process.env.EXPO_PUBLIC_PREVIEW === '1';
      const previewLocale = asLocale(process.env.EXPO_PUBLIC_PREVIEW_LOCALE || locale);
      if (preview) {
        const name = process.env.EXPO_PUBLIC_PREVIEW_NAME || SEED_COPY[previewLocale]?.name || 'TalkTray';
        const timeZone = phoneTimeZone();
        const seeded = buildSeed(new Date(), timeZone, previewLocale);
        const nextProfile = {
          ...defaultProfile(previewLocale, timeZone),
          displayName: name,
          localePreference: prefs.localePreference,
        };
        applyProfile(nextProfile);
        setUser({ id: 'preview', email: 'preview@example.com' });
        setItems(seeded.items);
        setRecordings(seeded.recordings);
        setUsage({
          period: seeded.period,
          count: seeded.usageCount,
          limit: seeded.usageLimit,
          isPro: false,
        });
        setAppMode('demo');
        setOnboardingDone(true);
        setReady(true);
        return;
      }
      if (isSupabaseConfigured) {
        const { data } = await supabase.auth.getSession();
        if (data.session?.user) {
          const sessionUser = data.session.user;
          // Show the last saved state at once, then refresh from the server in the
          // background. Only a first launch on this phone waits for the network.
          const cached = await loadSnapshot(sessionUser.id);
          if (cached && active) {
            applyProfile({
              ...cached.profile,
              localePreference: prefs.localePreference,
              locale: resolveLocalePreference(prefs.localePreference, deviceLocale()),
            });
            setUser(cached.user);
            setItems(cached.items);
            setRecordings(cached.recordings);
            setUsage(cached.usage);
            setAppMode('supabase');
            setReady(true);
            void loadRemote(sessionUser).catch(() => {
              if (!active) return;
              setLoadFailed(true);
              setBanner(translate(locale, 'errors.network'));
            });
            return;
          }
          try {
            await loadRemote(sessionUser);
          } catch {
            if (!active) return;
            setUser({
              id: sessionUser.id,
              email: sessionUser.email ?? '',
              provider: authProvider(sessionUser),
            });
            setAppMode('supabase');
            setLoadFailed(true);
            setBanner(translate(locale, 'errors.network'));
          }
        }
      } else {
        const demo = await loadDemo();
        if (demo) {
          applyProfile({
            ...demo.profile,
            localePreference: prefs.localePreference,
            locale: resolveLocalePreference(prefs.localePreference, deviceLocale()),
          });
          setUser(demo.user);
          setItems(demo.items);
          setRecordings(demo.recordings);
          const period = monthPeriod(new Date(), demo.profile.timezone);
          const count = demo.usagePeriod === period ? demo.usageCount : 0;
          setUsage({ period, count, limit: recordingLimit(demo.isPro), isPro: demo.isPro });
          setAppMode('demo');
        }
      }
      if (active) setReady(true);
    })().catch(() => {
      if (active) setReady(true);
    });
    if (!isSupabaseConfigured) return () => {
      active = false;
    };
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session?.user) return;
      loadRemote(session.user).catch(() => {
        setLoadFailed(true);
        setBanner(translate(deviceLocale(), 'errors.network'));
      });
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [applyProfile, loadRemote, setLocale, setMode]);

  useEffect(() => {
    if (mode !== 'supabase' || !user) return;
    void registerAdminPushToken();
    void registerUserPushToken(profile.locale);
  }, [mode, profile.locale, user]);

  useEffect(() => {
    if (mode !== 'supabase' || !user) return;
    const userId = user.id;
    let stopped = false;
    let accessTimer: ReturnType<typeof setInterval> | undefined;
    let presenceTimer: ReturnType<typeof setInterval> | undefined;

    const refreshAccess = () => {
      void (async () => {
        const [grant, limits] = await Promise.all([
          readOwnProOverride(userId),
          readFreeLimits().catch(() => null),
        ]);
        if (stopped || giftUserRef.current !== userId) return;
        const until = nextGiftUntil(giftUntilRef.current, grant);
        if (giftUntilRef.current !== until) {
          giftUntilRef.current = until;
          setGiftUntil(until);
        }
        if (grant.status === 'unknown' && !limits) return;
        setUsage((current) => {
          const isPro = storePro.current || overrideIsActive(until);
          const limit = displayedRecordingLimit({
            isPro,
            wasPro: current.isPro,
            currentLimit: current.limit,
            settingsLimit: limits ? limits.free_recordings_per_month : undefined,
            bonusInPeriod: isPro ? 0 : (adBonusRef.current?.period ?? 0),
          });
          if (current.isPro === isPro && current.limit === limit) return current;
          return { ...current, isPro, limit };
        });
      })();
    };

    const beatPresence = () => {
      void (async () => {
        const store = await readStorePro();
        if (stopped || giftUserRef.current !== userId) return;
        if (typeof store === 'boolean') storePro.current = store;
        void touchPresence(storePro.current);
        refreshAccess();
      })();
    };

    const start = () => {
      if (accessTimer) return;
      beatPresence();
      accessTimer = setInterval(refreshAccess, ACCESS_REFRESH_MS);
      // The admin screen counts someone as "in the app" for 150 s after a beat.
      presenceTimer = setInterval(beatPresence, 60_000);
    };
    const stop = () => {
      if (accessTimer) clearInterval(accessTimer);
      if (presenceTimer) clearInterval(presenceTimer);
      accessTimer = undefined;
      presenceTimer = undefined;
    };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') start();
      else stop();
    });
    const unsubscribe = subscribeAccessChanges(userId, refreshAccess);
    return () => {
      stopped = true;
      stop();
      sub.remove();
      unsubscribe();
    };
  }, [mode, user]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      setProfile((current) => {
        if (current.localePreference !== 'system') return current;
        const next = deviceLocale();
        if (next === current.locale) return current;
        setLocale(next);
        return { ...current, locale: next };
      });
    });
    return () => sub.remove();
  }, [setLocale]);

  useEffect(() => {
    if (!user) return;
    const now = new Date();
    const todayCount = recordings.filter((recording) =>
      isSameZonedDay(new Date(recording.createdAt), now, profile.timezone),
    ).length;
    const openTasks = items.filter((item) => item.type === 'task' && !item.completedAt).length;
    syncWidgets({ todayCount, openTasks });
  }, [items, recordings, user, profile.timezone]);

  // Renewals, expiries, and purchases made elsewhere update the plan without a restart.
  useEffect(() => {
    if (mode !== 'supabase') return;
    return onProChange((reported) => {
      void (async () => {
        // A renewal listener can fire with a stale customer before the real one arrives.
        // Upgrade only after a fresh read agrees, so a free account does not flash Pro.
        const confirmed = reported ? await readStorePro() : false;
        if (confirmed == null) return;
        const isPro = confirmed === true;
        storePro.current = isPro;
        setEntitlement((current) => ({
          storeRead: isPro ? 'pro' : 'free',
          gift: current?.gift ?? 'unknown',
        }));
        setUsage((current) =>
          current.isPro === isPro ? current : { ...current, isPro, limit: isPro ? recordingLimit(true) : current.limit },
        );
        if (!isPro) return;
        void reportObservedPremium(null, null).then((startedAt) => {
          rememberPremiumStart(startedAt, profile.timezone, setProfile, setUsage);
        });
      })();
    });
  }, [mode, profile.timezone]);

  useEffect(() => {
    void ensureReminderChannel(profile.locale);
  }, [profile.locale]);

  useEffect(() => {
    void rememberFirstOpen();
  }, []);

  useEffect(() => {
    if (mode !== 'supabase' || !user || !entitlement) return;
    const days = completedRetentionDays(entitlement);
    if (days == null) return;
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    let alive = true;
    void supabase
      .from('items')
      .delete()
      .not('completed_at', 'is', null)
      .lt('completed_at', cutoff)
      .then(({ error }) => {
        if (!alive || error) return;
        setItems((current) => current.filter((item) => !item.completedAt || item.completedAt >= cutoff));
      });
    return () => {
      alive = false;
    };
  }, [entitlement, mode, user]);

  const familyReminders = sharedReminders.userId === user?.id ? sharedReminders.items : NO_SHARED_REMINDERS;

  useEffect(() => {
    if (!user || mode !== 'supabase') return;
    const userId = user.id;
    let alive = true;
    const load = () => {
      void loadSharedReminderSources().then((next) => {
        if (alive) setSharedReminders({ userId, items: next });
      });
    };
    load();
    const stop = onSharedRemindersChanged(load);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') load();
    });
    return () => {
      alive = false;
      stop();
      sub.remove();
    };
  }, [user, mode]);

  useEffect(() => {
    if (!user) return;
    let followed = phoneTimeZone();
    const run = () => {
      const device = phoneTimeZone();
      if (device !== followed) {
        const previous = followed;
        followed = device;
        setProfile((current) => {
          if (current.timezone !== previous && current.timezone !== 'UTC') return current;
          if (current.timezone === device) return current;
          if (mode === 'supabase') {
            void supabase.from('profiles').update({ timezone: device }).eq('id', user.id);
          }
          return { ...current, timezone: device };
        });
      }
      void syncItemNotifications(
        profile.notificationsEnabled ? mergeReminderSources(items, familyReminders) : [],
        profile.locale,
        profile.reminderOffsets,
      );
      void syncWeeklyDigest(items, profile.locale, profile.timezone, profile.notificationsEnabled);
      void syncMorningDigest(items, profile.locale, profile.timezone, profile.notificationsEnabled);
    };
    // Typing in an item changes it on every key. Reschedule once the edits settle.
    const timer = setTimeout(run, 800);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') run();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [user, items, familyReminders, mode, profile.notificationsEnabled, profile.locale, profile.reminderOffsets, profile.timezone]);

  const snapshotDemo = useCallback(
    async (overrides: Partial<DemoState> = {}) => {
      if (!user) return;
      const next: DemoState = {
        user,
        profile,
        items,
        recordings,
        usageCount: usage.count,
        usagePeriod: usage.period,
        isPro: usage.isPro,
        ...overrides,
      };
      await persistDemo(next);
    },
    [items, persistDemo, profile, recordings, usage.count, usage.isPro, usage.period, user],
  );

  const actions = useRef<Pick<AppValue, 'enterDemo' | 'updateProfile' | 'processThought'> | null>(null);

  // Item edits are saved to the server after typing pauses, one write per item, newest state wins.
  const pendingWrites = useRef(new Map<string, InboxItem>());
  const writeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localeRef = useRef(profile.locale);
  useEffect(() => {
    localeRef.current = profile.locale;
  }, [profile.locale]);

  const flushWrites = useCallback(async function flush() {
    if (writeTimer.current) clearTimeout(writeTimer.current);
    writeTimer.current = null;
    const batch = [...pendingWrites.current.values()];
    pendingWrites.current.clear();
    const failed: InboxItem[] = [];
    for (const updated of batch) {
      const { error } = await supabase.from('items').update(itemUpdatePayload(updated)).eq('id', updated.id);
      if (error) failed.push(updated);
    }
    if (failed.length) {
      restoreFailedWrites(pendingWrites.current, failed);
      setBanner(translate(localeRef.current, 'errors.saveFailed'));
      if (!writeTimer.current) writeTimer.current = setTimeout(() => void flush(), 1500);
    }
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') void flushWrites();
    });
    return () => {
      sub.remove();
      void flushWrites();
    };
  }, [flushWrites]);

  const value = useMemo<AppValue>(() => {
    const refreshUsage = (count: number, isPro: boolean, period = usage.period, limit = recordingLimit(isPro)) => {
      setUsage({ period, count, limit, isPro });
    };

    return {
      ready,
      configured: isSupabaseConfigured,
      mode,
      onboardingDone,
      user,
      profile,
      items,
      recordings,
      usage,
      adBonus,
      grantAdBonus: async () => {
        const planNow = confirmedPlan({
          mode,
          usageIsPro: usage.isPro,
          storeRead: entitlement?.storeRead ?? null,
          gift: entitlement?.gift ?? null,
        });
        if (planNow !== 'free' || mode !== 'supabase') return 'pro';
        await touchPresence(false);
        const result = await grantAdBonusRecording();
        if (result.kind === 'unavailable') return 'unavailable';
        adBonusRef.current = result.bonus;
        setAdBonus(result.bonus);
        if (result.kind === 'granted') {
          setUsage((current) => {
            if (current.isPro) return current;
            const limit = result.freeMonthLimit == null ? Number.MAX_SAFE_INTEGER : result.freeMonthLimit;
            return { ...current, limit };
          });
        }
        return result.kind;
      },
      plan: confirmedPlan({
        mode,
        usageIsPro: usage.isPro,
        storeRead: entitlement?.storeRead ?? null,
        gift: entitlement?.gift ?? null,
      }),
      giftUntil,
      draft,
      voiceActions,
      clearVoiceActions: () => setVoiceActions(null),
      banner,
      loadFailed,
      retryLoad: () => {
        if (!user) {
          setLoadFailed(false);
          setBanner(null);
          return;
        }
        setBanner(null);
        void loadRemote({ id: user.id, email: user.email, app_metadata: { provider: user.provider } }).catch(() => {
          setLoadFailed(true);
          setBanner(translate(profile.locale, 'errors.network'));
        });
      },
      askRating,
      dismissRating: () => {
        setAskRating(false);
        void markRatingAsked();
      },
      clearBanner: () => setBanner(null),
      finishOnboarding: async () => {
        setOnboardingDone(true);
        const prefs = await loadPrefs();
        await savePrefs({
          ...prefs,
          onboardingDone: true,
          locale: profile.locale,
          localePreference: profile.localePreference,
          theme: profile.theme,
        });
      },
      updateProfile: async (patch) => {
        const next = { ...profile, ...patch };
        if (next.localePreference === 'system') next.locale = deviceLocale();
        const prefs = await loadPrefs();
        const writePrefs = () =>
          savePrefs({
            ...prefs,
            onboardingDone,
            locale: next.locale,
            localePreference: next.localePreference,
            theme: next.theme,
          });
        if (mode === 'supabase' && user) {
          const saved = await persistRemoteProfile(user.id, next);
          const confirmed = { ...next, displayName: saved.displayName, username: saved.username };
          await writePrefs();
          applyProfile(confirmed);
          if (patch.notificationsEnabled === true) void promptExactAlarmOnce();
          return;
        }
        await writePrefs();
        applyProfile(next);
        if (patch.notificationsEnabled === true) void promptExactAlarmOnce();
        if (mode === 'demo' && user) {
          await persistDemo({
            user,
            profile: next,
            items,
            recordings,
            usageCount: usage.count,
            usagePeriod: usage.period,
            isPro: usage.isPro,
          });
        }
      },
      enterDemo: async (name, email) => {
        const timeZone = phoneTimeZone();
        const locale = profile.locale || deviceLocale();
        const existing = await loadDemo();
        const seeded = existing ?? null;
        const nextProfile: Profile = {
          ...(seeded?.profile ?? defaultProfile(locale, timeZone)),
          displayName: name.trim() || seeded?.profile.displayName || 'TalkTray',
          timezone: timeZone,
          locale,
          localePreference: profile.localePreference,
          reminderOffsets: seeded?.profile.reminderOffsets?.length ? seeded.profile.reminderOffsets : [0],
        };
        const nextUser = seeded?.user ?? { id: createId(), email: email?.trim() || 'demo@talktray.app' };
        const seed = seeded ? null : buildSeed(new Date(), timeZone, locale);
        const nextItems = seeded?.items ?? seed?.items ?? [];
        const nextRecordings = seeded?.recordings ?? seed?.recordings ?? [];
        const period = monthPeriod(new Date(), timeZone);
        const count = seeded && seeded.usagePeriod === period ? seeded.usageCount : seed?.usageCount ?? 0;
        const isPro = seeded?.isPro ?? false;
        applyProfile(nextProfile);
        flushSync(() => {
          setUser(nextUser);
          setItems(nextItems);
          setRecordings(nextRecordings);
          refreshUsage(count, isPro, period);
          setAppMode('demo');
        });
        await persistDemo({
          user: nextUser,
          profile: nextProfile,
          items: nextItems,
          recordings: nextRecordings,
          usageCount: count,
          usagePeriod: period,
          isPro,
        });
      },
      signIn: async (email, password) => {
        if (!isSupabaseConfigured) {
          await actions.current?.enterDemo(email.split('@')[0] || 'TalkTray', email);
          return;
        }
        const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        if (data.user) await loadRemote(data.user);
      },
      signUp: async (email, password, name) => {
        if (isSupabaseConfigured) {
          const { data, error } = await supabase.auth.signUp({
            email: email.trim(),
            password,
            options: { data: { display_name: name, locale: profile.locale } },
          });
          if (error) throw error;
          if (data.session?.user) {
            await loadRemote(data.session.user);
            return 'session';
          }
          return 'confirm';
        }
        await actions.current?.enterDemo(name || email.split('@')[0] || 'TalkTray', email);
        return 'session';
      },
      signInApple: async () => {
        if (!isSupabaseConfigured) throw new Error('OAUTH');
        const name = await signInWithApple();
        if (name) await actions.current?.updateProfile({ displayName: name });
      },
      signInGoogle: async () => {
        if (!isSupabaseConfigured) throw new Error('OAUTH');
        await signInWithGoogle();
      },
      signOut: async () => {
        await clearSnapshot();
        if (mode === 'supabase') await supabase.auth.signOut();
        await logOutPurchases();
        resetStorePremiumReports();
        storePro.current = false;
        giftUntilRef.current = null;
        giftUserRef.current = null;
        setGiftUntil(null);
        setEntitlement(null);
        setLoadFailed(false);
        adBonusRef.current = null;
        setAdBonus(null);
        setUser(null);
        setItems([]);
        setRecordings([]);
        setDraft(null);
        setAppMode('signedOut');
        refreshUsage(0, false, monthPeriod(new Date(), profile.timezone));
      },
      deleteAccount: async () => {
        await clearSnapshot();
        if (mode === 'supabase') {
          // Audio first, through the Storage API. The database function only removes the account rows.
          if (user) await removeAllAudio(user.id);
          const { error } = await supabase.rpc('delete_own_account');
          if (error) throw error;
          await supabase.auth.signOut();
        }
        await purgeFromDevice(items);
        await logOutPurchases();
        await saveDemo(null);
        storePro.current = false;
        giftUntilRef.current = null;
        giftUserRef.current = null;
        setGiftUntil(null);
        setEntitlement(null);
        adBonusRef.current = null;
        setAdBonus(null);
        setUser(null);
        setItems([]);
        setRecordings([]);
        setDraft(null);
        setBanner(null);
        setAppMode('signedOut');
        refreshUsage(0, false, monthPeriod(new Date(), profile.timezone));
      },
      deleteAllRecordings: async () => {
        // Everything that came from a recording goes with it: items, reminders, calendar entries.
        const linked = items.filter((item) => item.recordingId);
        const linkedIds = new Set(linked.map((item) => item.id));
        const nextItems = items.filter((item) => !linkedIds.has(item.id));
        if (mode === 'supabase' && user) {
          // Recordings first. Deleting items first would drop tasks if the recording delete then failed.
          // The foreign key only nulls recording_id, so a later item delete still removes them by id.
          const removedRecordings = await supabase.from('recordings').delete().eq('user_id', user.id);
          if (removedRecordings.error) throw removedRecordings.error;
          if (linkedIds.size) {
            const removedItems = await supabase.from('items').delete().in('id', [...linkedIds]);
            if (removedItems.error) {
              setRecordings([]);
              throw removedItems.error;
            }
          }
          await removeAllAudio(user.id);
        }
        setItems(nextItems);
        setRecordings([]);
        await purgeFromDevice(linked);
        if (mode === 'demo' && user) {
          await persistDemo({
            user,
            profile,
            items: nextItems,
            recordings: [],
            usageCount: 0,
            usagePeriod: usage.period,
            isPro: usage.isPro,
          });
        }
        // Used recordings stay used. Only the on-device demo resets.
        if (mode !== 'supabase') refreshUsage(0, usage.isPro);
      },
      deleteRecording: async (id) => {
        const linked = items.filter((item) => item.recordingId === id);
        const nextRecordings = recordings.filter((recording) => recording.id !== id);
        const nextItems = items.filter((item) => item.recordingId !== id);
        setRecordings(nextRecordings);
        setItems(nextItems);
        const counts = countCompleted(nextRecordings, profile.timezone, accountAnchor(profile, usage.isPro));
        if (mode !== 'supabase') refreshUsage(counts.month, usage.isPro);
        if (mode === 'supabase' && user) {
          const { data } = await supabase.from('recordings').select('storage_path').eq('id', id).maybeSingle();
          const path = (data?.storage_path as string | null) || `${user.id}/${id}.m4a`;
          // Items first: the foreign key would otherwise only unlink them.
          const removedItems = await supabase.from('items').delete().eq('recording_id', id);
          if (removedItems.error) {
            setRecordings(recordings);
            setItems(items);
            throw removedItems.error;
          }
          await removeAudio(path).catch(() => undefined);
          const { error } = await supabase.from('recordings').delete().eq('id', id);
          if (error) {
            setRecordings(recordings);
            throw error;
          }
        } else if (user) {
          await persistDemo({
            user,
            profile,
            items: nextItems,
            recordings: nextRecordings,
            usageCount: counts.month,
            usagePeriod: usage.period,
            isPro: usage.isPro,
          });
        }
        await purgeFromDevice(linked);
      },
      deleteItems: async (ids) => {
        if (!ids.length) return;
        const idSet = new Set(ids);
        const nextItems = items.filter((item) => !idSet.has(item.id));
        setItems(nextItems);
        await Promise.all(ids.map((itemId) => cancelRemindersForItem(itemId)));
        if (mode === 'supabase') {
          const { error } = await supabase.from('items').delete().in('id', ids);
          if (error) {
            setItems(items);
            throw error;
          }
        } else if (user) {
          await snapshotDemo({ items: nextItems });
        }
        await purgeFromDevice(items.filter((item) => idSet.has(item.id)));
      },
      processThought: async (input) => {
        if (isSupabaseConfigured && !user) {
          // The welcome screen: one short take without an account.
          if (!input.audioUri) throw new Error(translate(profile.locale, 'errors.process'));
          const take = await sendGuestTake(input.audioUri, profile.locale, phoneTimeZone());
          if (take.code !== null) {
            if (take.code === 'TRY_LIMIT') return 'quota';
            if (take.code === 'STT_SILENT' || take.code === 'STT_EMPTY') {
              throw new SilentTakeError(translate(profile.locale, 'record.silent'));
            }
            throw new RecordingKeptError(translate(profile.locale, processErrorKey(take.code)), null);
          }
          const guestDraft: Draft = {
            recordingId: null,
            transcript: take.transcript,
            language: profile.locale,
            durationMs: input.durationMs,
            items: take.items.map((item) => ({ ...item, category: item.category ?? inferCategory(item), localId: createId() })),
            mocked: false,
            audioUri: null,
          };
          setDraft(guestDraft);
          await keepGuestDraft(guestDraft).catch(() => undefined);
          return 'review';
        }
        if (mode !== 'supabase' || !user) {
          const gate = evaluateQuota(usage.count, usage.isPro);
          if (!gate.allowed) return 'quota';
        } else if (!usage.isPro) {
          const limits = await loadFreeLimits().catch(() => null);
          const counts = countCompleted(recordings, profile.timezone, accountAnchor(profile, false));
          const decision = decideFreeRecording({
            isPro: false,
            completedEver: counts.ever,
            completedToday: counts.today,
            completedMonth: counts.month,
            durationSeconds: Math.floor(input.durationMs / 1000),
            itemCount: items.length,
            limits,
          });
          if (!decision.allowed) return 'quota';
        }
        const now = new Date().toISOString();
        const spoken = input.transcript?.trim() ?? '';
        if (mode !== 'supabase' || !user) {
          const transcript = spoken || sampleTranscript(profile.locale);
          const parsed = extractItems(transcript, {
            now: new Date(),
            timeZone: profile.timezone,
            locale: profile.locale,
          });
          const recording: Recording = {
            id: createId(),
            transcript,
            language: profile.locale,
            durationMs: input.durationMs,
            status: 'ready',
            storagePath: null,
            createdAt: now,
          };
          const nextRecordings = [recording, ...recordings];
          const count = usage.count + 1;
          setRecordings(nextRecordings);
          refreshUsage(count, usage.isPro);
          setDraft({
            recordingId: recording.id,
            transcript,
            language: profile.locale,
            durationMs: input.durationMs,
            items: parsed.map((item) => ({ ...item, localId: createId() })),
            mocked: !spoken,
            audioUri: input.audioUri ?? null,
          });
          if (user) {
            await persistDemo({
              user,
              profile,
              items,
              recordings: nextRecordings,
              usageCount: count,
              usagePeriod: usage.period,
              isPro: usage.isPro,
            });
          }
          return 'review';
        }

        let recordingId = input.recordingId || createId();
        let storagePath: string | null = null;
        let reused = false;
        if (input.recordingId) {
          const existing = await supabase
            .from('recordings')
            .select('id, storage_path')
            .eq('id', input.recordingId)
            .maybeSingle();
          if (existing.data?.storage_path) {
            storagePath = existing.data.storage_path;
            reused = true;
            await supabase
              .from('recordings')
              .update({ status: 'processing', duration_ms: input.durationMs })
              .eq('id', recordingId);
          } else {
            recordingId = createId();
          }
        }
        if (!reused && input.audioUri) {
          const response = await fetch(input.audioUri);
          if (!response.ok) throw new Error('AUDIO_NOT_FOUND');
          const bytes = await response.arrayBuffer();
          storagePath = `${user.id}/${recordingId}.m4a`;
          try {
            await retryAsync(async () => {
              const upload = await supabase.storage.from('recordings').upload(storagePath!, bytes, {
                contentType: 'audio/mp4',
                upsert: true,
              });
              if (upload.error) throw upload.error;
            });
          } catch {
            throw new RecordingKeptError(translate(profile.locale, 'errors.transcription'), null);
          }
        }
        if (!reused) {
          const inserted = await supabase.from('recordings').insert({
            id: recordingId,
            user_id: user.id,
            storage_path: storagePath,
            transcript: spoken || null,
            duration_ms: input.durationMs,
            status: 'processing',
            language: profile.locale,
          });
          if (inserted.error) {
            await removeAudio(storagePath).catch(() => undefined);
            throw new RecordingKeptError(translate(profile.locale, 'errors.process'), input.audioUri ? null : recordingId);
          }
        }
        const invoked = await invokeProcessRecording({
          recordingId,
          timezone: timeZoneForRequest(profile.timezone, phoneTimeZone()),
          locale: profile.locale,
          now: new Date().toISOString(),
          useStoredTranscript: !input.audioUri && !storagePath,
          openItems: items
            .filter((item) => !item.completedAt)
            .slice(0, 40)
            .map((item) => ({ id: item.id, title: item.title, dueAt: item.dueAt })),
        });
        if (invoked.code) {
          if (invoked.code === 'QUOTA_EXCEEDED' || invoked.code === 'quota_exceeded') return 'quota';
          if (invoked.code === 'STT_SILENT' || invoked.code === 'STT_EMPTY') throw new SilentTakeError(translate(profile.locale, 'record.silent'));
          throw new RecordingKeptError(translate(profile.locale, processErrorKey(invoked.code)), recordingId);
        }
        const data = invoked.data;
        if (!data || typeof data !== 'object') {
          throw new RecordingKeptError(translate(profile.locale, 'errors.process'), recordingId);
        }
        const payload = data as {
          transcript?: string;
          language?: string | null;
          items?: Omit<DraftItem, 'localId'>[];
          actions?: VoiceAction[];
          usage?: { count: number; limit: number | null; isPro: boolean };
        };
        if (payload.usage) {
          const gifted = overrideIsActive(giftUntilRef.current);
          if (payload.usage.isPro && !gifted) storePro.current = true;
          const merged = mergeUsageState({
            count: payload.usage.count,
            serverIsPro: Boolean(payload.usage.isPro),
            serverLimit: payload.usage.limit ?? null,
            storeIsPro: storePro.current,
            giftUntil: giftUntilRef.current,
            proLimit: recordingLimit(true),
          });
          refreshUsage(merged.count, merged.isPro, usage.period, merged.limit);
        }
        const spokenText = payload.transcript || spoken;
        const localActions = parseVoiceCommands(
          spokenText,
          items.filter((item) => !item.completedAt).slice(0, 40).map((item) => ({ id: item.id, title: item.title, dueAt: item.dueAt })),
          { now: new Date(), timeZone: profile.timezone },
        );
        const voice = payload.actions?.length ? payload.actions : localActions;
        if (voice.length) {
          setVoiceActions(voice);
          setRecordings((current) => [
            {
              id: recordingId,
              transcript: spokenText,
              language: payload.language ?? profile.locale,
              durationMs: input.durationMs,
              status: 'ready',
              storagePath,
              createdAt: now,
            },
            ...current.filter((recording) => recording.id !== recordingId),
          ]);
          return 'commands';
        }
        setDraft({
          recordingId,
          transcript: spokenText,
          language: payload.language ?? profile.locale,
          durationMs: input.durationMs,
          items: (payload.items ?? []).map((item) => ({
            ...item,
            category: item.category ?? inferCategory(item),
            localId: createId(),
          })),
          mocked: false,
          audioUri: input.audioUri ?? null,
        });
        setRecordings((current) => [
          {
            id: recordingId,
            transcript: payload.transcript || spoken,
            language: payload.language ?? profile.locale,
            durationMs: input.durationMs,
            status: 'ready',
            storagePath,
            createdAt: now,
          },
          ...current.filter((recording) => recording.id !== recordingId),
        ]);
        return 'review';
      },
      openSample: async (locale) => {
        if (process.env.EXPO_PUBLIC_PREVIEW === '1') {
          // Store screenshots: a fixed, natively written sample in the app's language.
          const sample = buildPreviewDraft(new Date(), profile.timezone, profile.locale);
          setDraft({
            recordingId: null,
            transcript: sample.transcript,
            language: profile.locale,
            durationMs: 14000,
            items: sample.items,
            mocked: false,
            audioUri: null,
          });
          return 'review';
        }
        if (mode !== 'supabase') {
          return (
            actions.current?.processThought({ durationMs: 12000, transcript: sampleTranscript(locale) }) ??
            'quota'
          );
        }
        // Signed-in accounts try samples on the device. Nothing is sent and no recording is used.
        const transcript = sampleTranscript(locale);
        const parsed = extractItems(transcript, { now: new Date(), timeZone: profile.timezone, locale });
        setDraft({
          recordingId: null,
          transcript,
          language: locale,
          durationMs: 0,
          items: parsed.map((item) => ({ ...item, localId: createId() })),
          mocked: false,
          audioUri: null,
        });
        return 'review';
      },
      updateDraftItem: (localId, patch) => {
        setDraft((current) =>
          current
            ? { ...current, items: current.items.map((item) => (item.localId === localId ? { ...item, ...patch } : item)) }
            : current,
        );
      },
      removeDraftItem: (localId) => {
        setDraft((current) =>
          current ? { ...current, items: current.items.filter((item) => item.localId !== localId) } : current,
        );
      },
      addDraftItem: () => {
        setDraft((current) =>
          current
            ? {
                ...current,
                items: [
                  ...current.items,
                  { localId: createId(), type: 'task', title: '', notes: null, dueAt: null, allDay: false, listName: null, reminderOffsets: null, repeat: null },
                ],
              }
            : current,
        );
      },
      setDraftTranscript: (text) => setDraft((current) => (current ? { ...current, transcript: text } : current)),
      reparseDraft: () => {
        setDraft((current) => {
          if (!current) return current;
          const parsed = extractItems(current.transcript, {
            now: new Date(),
            timeZone: profile.timezone,
            locale: profile.locale,
          });
          return { ...current, items: parsed.map((item) => ({ ...item, localId: createId() })) };
        });
      },
      saveDraft: async (exportCalendar) => {
        if (!draft || !user) return;
        const now = new Date().toISOString();
        const saved: InboxItem[] = [];
        for (const entry of draft.items) {
          if (!entry.title.trim()) continue;
          const next: InboxItem = {
            id: createId(),
            recordingId: draft.recordingId,
            type: entry.type,
            title: entry.title.trim(),
            notes: entry.notes,
            dueAt: entry.dueAt,
            allDay: entry.allDay,
            listName: entry.listName,
            reminderOffsets: entry.reminderOffsets,
            repeat: usage.isPro && entry.dueAt ? entry.repeat ?? null : null,
            completedAt: null,
            calendarEventId: null,
            notificationId: null,
            createdAt: now,
            updatedAt: now,
          };
          if (exportCalendar && next.dueAt) {
            next.calendarEventId = await exportItemToDevice(next, profile.timezone).catch(() => null);
          }
          saved.push(next);
        }
        const nextItems = [...saved, ...items];
        if (profile.notificationsEnabled && saved.some((item) => item.dueAt)) {
          const allowed = await requestReminderPermission();
          if (allowed && mode === 'supabase') void registerUserPushToken(profile.locale);
        }
        if (mode === 'supabase') {
          if (saved.length) {
            const rows = saved.map((item) => ({
              id: item.id,
              user_id: user.id,
              recording_id: item.recordingId,
              type: item.type,
              title: item.title,
              notes: item.notes,
              due_at: item.dueAt,
              all_day: item.allDay,
              list_name: item.listName,
              category: item.category ?? inferCategory(item),
              reminder_offsets: item.reminderOffsets,
              repeat: item.repeat ?? null,
              notification_id: item.notificationId,
              calendar_event_id: item.calendarEventId,
            }));
            let inserted = await supabase.from('items').insert(rows);
            if (inserted.error && /category/i.test(inserted.error.message ?? '')) {
              inserted = await supabase.from('items').insert(rows.map(({ category: _drop, ...rest }) => rest));
            }
            if (inserted.error) throw inserted.error;
          }
        } else {
          await persistDemo({
            user,
            profile,
            items: nextItems,
            recordings,
            usageCount: usage.count,
            usagePeriod: usage.period,
            isPro: usage.isPro,
          });
        }
        setItems(nextItems);
        setDraft(null);
        setBanner(translate(profile.locale, 'review.saved'));
        if (saved.length && draft.recordingId) {
          void noteSavedRecording().then((ask) => {
            if (ask) setAskRating(true);
          });
        }
      },
      captureLongText: async (input) => {
        const spoken = input.transcript?.trim() ?? '';
        if (mode !== 'supabase' || !user) {
          const gate = evaluateQuota(usage.count, usage.isPro);
          if (!gate.allowed && !spoken) return 'quota';
          return { text: cleanLongText(spoken || sampleTranscript(profile.locale)).body, recordingId: null };
        }
        if (!usage.isPro) {
          const limits = await loadFreeLimits().catch(() => null);
          const counts = countCompleted(recordings, profile.timezone, accountAnchor(profile, false));
          const decision = decideFreeRecording({
            isPro: false,
            completedEver: counts.ever,
            completedToday: counts.today,
            completedMonth: counts.month,
            durationSeconds: Math.floor(input.durationMs / 1000),
            itemCount: items.length,
            limits,
          });
          if (!decision.allowed) return 'quota';
        }
        const recordingId = createId();
        let storagePath: string | null = null;
        if (input.audioUri) {
          const response = await fetch(input.audioUri);
          if (!response.ok) throw new Error('AUDIO_NOT_FOUND');
          const bytes = await response.arrayBuffer();
          storagePath = `${user.id}/${recordingId}.m4a`;
          const upload = await supabase.storage.from('recordings').upload(storagePath, bytes, {
            contentType: 'audio/mp4',
            upsert: true,
          });
          if (upload.error) throw upload.error;
        }
        const inserted = await supabase.from('recordings').insert({
          id: recordingId,
          user_id: user.id,
          storage_path: storagePath,
          transcript: spoken || null,
          duration_ms: input.durationMs,
          status: 'processing',
          language: profile.locale,
        });
        if (inserted.error) {
          await removeAudio(storagePath).catch(() => undefined);
          throw inserted.error;
        }
        const invoked = await invokeProcessRecording({
          recordingId,
          timezone: timeZoneForRequest(profile.timezone, phoneTimeZone()),
          locale: profile.locale,
          now: new Date().toISOString(),
          useStoredTranscript: !input.audioUri,
          mode: 'long',
        });
        if (invoked.code === 'QUOTA_EXCEEDED' || invoked.code === 'quota_exceeded') return 'quota';
        if (invoked.code) throw new Error(translate(profile.locale, processErrorKey(invoked.code)));
        const payload = (invoked.data ?? {}) as { transcript?: string };
        const text = payload.transcript || spoken;
        if (!text.trim()) throw new Error(translate(profile.locale, 'errors.transcription'));
        const cleaned = cleanLongText(text);
        setRecordings((current) => [
          {
            id: recordingId,
            transcript: text,
            language: profile.locale,
            durationMs: input.durationMs,
            status: 'ready',
            storagePath,
            createdAt: new Date().toISOString(),
          },
          ...current.filter((recording) => recording.id !== recordingId),
        ]);
        return { text: cleaned.body || text, recordingId };
      },
      saveLongDocument: async (input) => {
        if (!user) return 'saved';
        const title = input.title.trim();
        const body = input.body.trim();
        if (!title || !body) return 'saved';
        let recordingId = input.recordingId ?? null;
        if (mode === 'supabase' && !recordingId) {
          const fresh = createId();
          const inserted = await supabase.from('recordings').insert({
            id: fresh,
            user_id: user.id,
            transcript: body,
            duration_ms: 0,
            status: 'processing',
            language: profile.locale,
          });
          if (inserted.error) throw inserted.error;
          const invoked = await invokeProcessRecording({
            recordingId: fresh,
            timezone: timeZoneForRequest(profile.timezone, phoneTimeZone()),
            locale: profile.locale,
            now: new Date().toISOString(),
            useStoredTranscript: true,
            mode: 'long',
          });
          if (invoked.code === 'QUOTA_EXCEEDED' || invoked.code === 'quota_exceeded') return 'quota';
          if (invoked.code) throw new Error(translate(profile.locale, processErrorKey(invoked.code)));
          recordingId = fresh;
          setRecordings((current) => [
            {
              id: fresh,
              transcript: body,
              language: profile.locale,
              durationMs: 0,
              status: 'ready',
              storagePath: null,
              createdAt: new Date().toISOString(),
            },
            ...current,
          ]);
        }
        const now = new Date().toISOString();
        const item: InboxItem = {
          id: createId(),
          recordingId,
          type: 'note',
          title,
          notes: body,
          dueAt: null,
          allDay: false,
          listName: null,
          reminderOffsets: null,
          repeat: null,
          completedAt: null,
          calendarEventId: null,
          notificationId: null,
          createdAt: now,
          updatedAt: now,
        };
        if (mode === 'supabase') {
          const { error } = await supabase.from('items').insert({
            id: item.id,
            user_id: user.id,
            recording_id: item.recordingId,
            type: 'note',
            title: item.title,
            notes: item.notes,
            due_at: null,
            all_day: false,
            list_name: null,
            reminder_offsets: null,
            repeat: null,
          });
          if (error) throw error;
        } else {
          await persistDemo({
            user,
            profile,
            items: [item, ...items],
            recordings,
            usageCount: usage.count,
            usagePeriod: usage.period,
            isPro: usage.isPro,
          });
        }
        setItems((current) => [item, ...current]);
        void noteSavedRecording().then((ask) => {
          if (ask) setAskRating(true);
        });
        return 'saved';
      },
      discardDraft: () => {
        setDraft(null);
        if (mode === 'signedOut') void keepGuestDraft(null).catch(() => undefined);
      },
      claimGuestDraft: async () => {
        const kept = await takeGuestDraft().catch(() => null);
        if (!kept) return false;
        setDraft(kept);
        return kept.items.length > 0;
      },
      toggleComplete: async (id) => {
        const current = items.find((item) => item.id === id);
        if (!current) return;
        if (current.repeat && current.dueAt && !current.completedAt) {
          const dueAt = nextOccurrence(current.dueAt, current.repeat, profile.timezone, new Date());
          const completedAt = new Date().toISOString();
          const done = { ...current, completedAt, updatedAt: completedAt };
          const nextItem: InboxItem = {
            ...current,
            id: createId(),
            completedAt: null,
            dueAt,
            calendarEventId: null,
            notificationId: null,
            createdAt: completedAt,
            updatedAt: completedAt,
          };
          const nextItems = [nextItem, ...items.map((item) => (item.id === id ? done : item))];
          setItems(nextItems);
          if (mode === 'supabase' && user) {
            const rpc = await supabase.rpc('complete_repeating_item', {
              p_item_id: id,
              p_completed_at: completedAt,
              p_next_id: nextItem.id,
              p_next_due: dueAt,
            });
            let failed = Boolean(rpc.error) && !isMissingRpc(rpc.error);
            if (rpc.error && isMissingRpc(rpc.error)) {
              const updated = await supabase.from('items').update({ completed_at: completedAt }).eq('id', id);
              const inserted = updated.error
                ? updated
                : await supabase.from('items').insert({
                    id: nextItem.id,
                    user_id: user.id,
                    recording_id: nextItem.recordingId,
                    type: nextItem.type,
                    title: nextItem.title,
                    notes: nextItem.notes,
                    due_at: nextItem.dueAt,
                    all_day: nextItem.allDay,
                    list_name: nextItem.listName,
                    category: nextItem.category ?? null,
                    reminder_offsets: nextItem.reminderOffsets,
                    repeat: nextItem.repeat,
                  });
              failed = Boolean(updated.error || inserted.error);
            }
            if (failed) {
              setItems(items);
              setBanner(translate(profile.locale, 'errors.saveFailed'));
            } else {
              setBanner(translate(profile.locale, 'repeat.moved'));
            }
          } else if (user) {
            await snapshotDemo({ items: nextItems });
            setBanner(translate(profile.locale, 'repeat.moved'));
          }
          return;
        }
        const completedAt = current.completedAt ? null : new Date().toISOString();
        const nextItems = items.map((item) =>
          item.id === id ? { ...item, completedAt, updatedAt: new Date().toISOString() } : item,
        );
        setItems(nextItems);
        if (mode === 'supabase') {
          const { error } = await supabase.from('items').update({ completed_at: completedAt }).eq('id', id);
          if (error) {
            setItems((list) => list.map((item) => (item.id === id ? { ...item, completedAt: current.completedAt } : item)));
            setBanner(translate(profile.locale, 'errors.saveFailed'));
          }
        } else if (user) {
          await persistDemo({
            user,
            profile,
            items: nextItems,
            recordings,
            usageCount: usage.count,
            usagePeriod: usage.period,
            isPro: usage.isPro,
          });
        }
      },
      updateItem: async (id, patch, options) => {
        const nextItems = items.map((item) =>
          item.id === id ? { ...item, ...patch, updatedAt: new Date().toISOString() } : item,
        );
        setItems(nextItems);
        const updated = nextItems.find((item) => item.id === id);
        if (updated && 'dueAt' in patch && profile.notificationsEnabled && updated.dueAt && !updated.completedAt) {
          await requestReminderPermission();
        }
        if (mode === 'supabase' && updated) {
          if (options?.immediate) {
            pendingWrites.current.delete(id);
            const { error } = await supabase.from('items').update(itemUpdatePayload(updated)).eq('id', id);
            if (error) {
              setItems(items);
              setBanner(translate(profile.locale, 'errors.saveFailed'));
              return false;
            }
            return true;
          }
          pendingWrites.current.set(id, updated);
          if (writeTimer.current) clearTimeout(writeTimer.current);
          writeTimer.current = setTimeout(() => void flushWrites(), 700);
        } else if (user) {
          await snapshotDemo({ items: nextItems });
        }
        return true;
      },
      deleteItem: async (id) => {
        const nextItems = items.filter((item) => item.id !== id);
        setItems(nextItems);
        await cancelRemindersForItem(id);
        pendingWrites.current.delete(id);
        if (mode === 'supabase') {
          const { data, error } = await supabase.from('items').delete().eq('id', id).select('id');
          if (error || !data?.length) {
            setItems(items);
            setBanner(translate(profile.locale, 'confirmDelete.failed'));
            return false;
          }
        } else if (user) {
          await snapshotDemo({ items: nextItems });
        }
        await purgeFromDevice(items.filter((item) => item.id === id));
        return true;
      },
      clearSamples: async () => {
        setItems([]);
        setRecordings([]);
        refreshUsage(0, usage.isPro);
        if (user && mode === 'demo') {
          await persistDemo({
            user,
            profile,
            items: [],
            recordings: [],
            usageCount: 0,
            usagePeriod: usage.period,
            isPro: usage.isPro,
          });
        }
      },
      simulatePro: async () => {
        refreshUsage(usage.count, true);
        if (user && mode === 'demo') {
          await persistDemo({
            user,
            profile,
            items,
            recordings,
            usageCount: usage.count,
            usagePeriod: usage.period,
            isPro: true,
          });
        }
      },
      purchase: async (plan, options) => {
        const result = await purchaseOffer(plan, options);
        if (result.isPro) {
          storePro.current = true;
          setEntitlement((current) => ({ storeRead: 'pro', gift: current?.gift ?? 'inactive' }));
          refreshUsage(usage.count, true);
          if (mode === 'supabase') {
            void reportObservedPremium(plan, null, true).then((startedAt) => {
              rememberPremiumStart(startedAt, profile.timezone, setProfile, setUsage);
            });
          }
        }
        return result;
      },
      restore: async () => {
        const result = await restorePurchases();
        if (result.isPro) {
          storePro.current = true;
          setEntitlement((current) => ({ storeRead: 'pro', gift: current?.gift ?? 'inactive' }));
          refreshUsage(usage.count, true);
          if (mode === 'supabase') {
            void reportObservedPremium(null, null).then((startedAt) => {
              rememberPremiumStart(startedAt, profile.timezone, setProfile, setUsage);
            });
          }
        }
        return result;
      },
    };
  }, [
    applyProfile,
    askRating,
    voiceActions,
    banner,
    loadFailed,
    draft,
    flushWrites,
    items,
    mode,
    loadRemote,
    onboardingDone,
    persistDemo,
    profile,
    ready,
    recordings,
    snapshotDemo,
    adBonus,
    entitlement,
    giftUntil,
    usage,
    user,
  ]);

  useEffect(() => {
    actions.current = value;
  }, [value]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp must be used within AppProvider');
  return value;
}

/** This month's used recordings from the credit ledger. Null when the ledger is not deployed yet. */
async function countMonthCredits(timeZone: string, anchor: Date | null): Promise<number | null> {
  const start = usagePeriodStart(new Date(), timeZone, anchor).toISOString();
  const { count, error } = await supabase
    .from('recording_credits')
    .select('recording_id', { count: 'exact', head: true })
    .gte('created_at', start);
  return error ? null : count ?? 0;
}

/** Removes an item's scheduled reminders and its phone calendar entry. Best effort, never throws. */
async function purgeFromDevice(removed: InboxItem[]): Promise<void> {
  await Promise.all(
    removed.map(async (item) => {
      await cancelRemindersForItem(item.id).catch(() => undefined);
      await removeItemFromDevice(item.calendarEventId).catch(() => undefined);
    }),
  );
}

function countCompleted(recordings: Recording[], timeZone: string, anchor: Date | null = null) {
  const now = new Date();
  const active = recordings.filter((recording) => recording.status !== 'failed');
  const day = zonedDayStart(now, timeZone).getTime();
  const month = usagePeriodStart(now, timeZone, anchor).getTime();
  return {
    ever: active.length,
    today: active.filter((recording) => new Date(recording.createdAt).getTime() >= day).length,
    month: active.filter((recording) => new Date(recording.createdAt).getTime() >= month).length,
  };
}

function mapItem(row: Record<string, unknown>): InboxItem {
  return {
    id: String(row.id),
    recordingId: (row.recording_id as string | null) ?? null,
    type: row.type as InboxItem['type'],
    title: String(row.title ?? ''),
    notes: (row.notes as string | null) ?? null,
    dueAt: (row.due_at as string | null) ?? null,
    allDay: Boolean(row.all_day),
    listName: (row.list_name as string | null) ?? null,
    category: (row.category as InboxItem['category']) ?? null,
    reminderOffsets: Array.isArray(row.reminder_offsets) ? row.reminder_offsets.map((value) => Number(value)) : null,
    repeat: asRepeat(row.repeat),
    completedAt: (row.completed_at as string | null) ?? null,
    calendarEventId: (row.calendar_event_id as string | null) ?? null,
    notificationId: (row.notification_id as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

const PRESET_OFFSETS = [0, 5, 10, 15, 30, 60, 1440];

function readReminderOffsets(value: unknown): number[] {
  if (!Array.isArray(value)) return [0];
  const offsets = [...new Set(value.map((entry) => Number(entry)).filter((entry) => PRESET_OFFSETS.includes(entry)))].sort(
    (a, b) => a - b,
  );
  return offsets.length > 0 ? offsets : [0];
}

function mapRecording(row: Record<string, unknown>): Recording {
  return {
    id: String(row.id),
    transcript: String(row.transcript ?? ''),
    language: (row.language as string | null) ?? null,
    durationMs: Number(row.duration_ms ?? 0),
    status: (row.status as Recording['status']) ?? 'ready',
    storagePath: typeof row.storage_path === 'string' ? row.storage_path : null,
    createdAt: String(row.created_at),
  };
}

async function invokeProcessRecording(body: {
  recordingId: string;
  timezone: string;
  locale: string;
  now: string;
  useStoredTranscript: boolean;
  mode?: 'long';
  openItems?: { id: string; title: string; dueAt: string | null }[];
}): Promise<{ data: unknown; code: string | null }> {
  let lastCode = '';
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { data, error } = await supabase.functions.invoke('process-recording', { body });
    if (!error) return { data, code: null };
    lastCode = await readFunctionError(error);
    if (!isRetryableProcessCode(lastCode) || attempt === 2) return { data: null, code: lastCode || 'UNKNOWN' };
    await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
  }
  return { data: null, code: lastCode || 'UNKNOWN' };
}

async function readFunctionError(error: { context?: { json?: () => Promise<{ error?: string }> } }): Promise<string> {
  try {
    const body = await error.context?.json?.();
    return body?.error ?? '';
  } catch {
    return '';
  }
}
