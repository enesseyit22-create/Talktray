import { Redirect, Stack, router } from 'expo-router';
import { useEffect, useRef } from 'react';
import * as Linking from 'expo-linking';
import * as QuickActions from 'expo-quick-actions';
import { useQuickActionRouting } from 'expo-quick-actions/router';
import { Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CaptureProvider } from '@/capture/CaptureProvider';
import { CommandSheet } from '@/components/CommandSheet';
import { RatingSheet } from '@/components/RatingSheet';
import { AppText } from '@/components/ui/primitives';
import { useApp } from '@/data/AppProvider';
import { useI18n } from '@/i18n';
import { armAutoRecord } from '@/lib/record-signal';
import { listenForNotificationTaps, openNotificationTarget, snoozeReminder, type ReminderActions } from '@/services/notifications';
import { isRecordLink } from '../../../shared/parse/links';

export default function AppLayout() {
  const { ready, user, banner, clearBanner, loadFailed, retryLoad, items, toggleComplete, claimGuestDraft } = useApp();
  const insets = useSafeAreaInsets();
  const { t, locale } = useI18n();
  const localeRef = useRef(locale);
  // "Done" pressed on a reminder. Kept until the items have loaded (a cold start), then
  // ticked off once. An item that is already done is never reopened.
  const pendingDone = useRef(new Set<string>());
  const flushDone = useRef(() => undefined as void);
  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);
  useEffect(() => {
    flushDone.current = () => {
      if (!ready || items.length === 0) return;
      for (const id of [...pendingDone.current]) {
        pendingDone.current.delete(id);
        const item = items.find((entry) => entry.id === id);
        if (item && !item.completedAt) void toggleComplete(id);
      }
    };
    flushDone.current();
  }, [items, ready, toggleComplete]);
  // A take made on the welcome screen opens for review as soon as the account is ready.
  const claimed = useRef(false);
  const userId = user?.id;
  useEffect(() => {
    if (!ready || !userId || claimed.current) return;
    claimed.current = true;
    void claimGuestDraft().then((found) => {
      if (found) router.push('/review');
    });
  }, [claimGuestDraft, ready, userId]);
  useQuickActionRouting((action) => {
    if (action.id === 'record') armAutoRecord();
  });

  useEffect(() => {
    if (Platform.OS === 'web') return;
    void QuickActions.setItems([
      {
        id: 'record',
        title: t('quick.title'),
        subtitle: t('quick.subtitle'),
        icon: Platform.OS === 'ios' ? 'symbol:mic.fill' : undefined,
        params: { href: '/record?autostart=1' },
      },
    ]).catch(() => undefined);
  }, [t]);

  useEffect(() => {
    const open = (url: string | null) => {
      if (!isRecordLink(url)) return;
      armAutoRecord();
    };
    const actions: ReminderActions = {
      open: (itemId) => router.push(`/home?item=${itemId}`),
      done: (itemId) => {
        pendingDone.current.add(itemId);
        flushDone.current();
      },
      snooze: (request) => void snoozeReminder(request, localeRef.current),
    };
    openNotificationTarget(actions);
    const taps = listenForNotificationTaps(actions);
    void Linking.getInitialURL().then(open);
    const sub = Linking.addEventListener('url', ({ url }) => open(url));
    return () => {
      sub.remove();
      taps();
    };
  }, []);

  if (ready && !user) return <Redirect href="/sign-in" />;

  return (
    <CaptureProvider>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="review" options={{ presentation: 'transparentModal', animation: 'fade' }} />
        <Stack.Screen name="paywall" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="admin" />
        <Stack.Screen name="lists/index" />
        <Stack.Screen name="lists/[id]" />
        <Stack.Screen name="join" />
      </Stack>
      <RatingSheet />
      <CommandSheet />
      {banner ? (
        <View style={{ position: 'absolute', top: insets.top + 8, left: 16, right: 16 }}>
          <Pressable
            onPress={() => {
              if (loadFailed) retryLoad();
              else clearBanner();
            }}
            style={{ minHeight: 48, justifyContent: 'center' }}
          >
            <View style={{ padding: 12, borderRadius: 16, backgroundColor: 'rgba(225,91,115,0.92)', gap: 4 }}>
              <AppText color="#fff">{banner}</AppText>
              {loadFailed ? (
                <AppText color="#fff" weight="bold">
                  {t('retry')}
                </AppText>
              ) : null}
            </View>
          </Pressable>
        </View>
      ) : null}
    </CaptureProvider>
  );
}
