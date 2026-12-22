import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

import type { InboxItem } from '@/domain/types';
import { translate } from '@/i18n/translate';
import { digestStats, morningCount, nextDigestAt, nextMorningAt } from '@/lib/weekly-digest';
import {
  exactDateTrigger,
  planReminders,
  scheduledFireAt,
  type PlannedReminder,
  type ReminderSource,
} from '@/services/reminder-schedule';

const STORE = 'talktray.notificationIds';
const CHANNEL = 'reminders';
/** Reminder notifications carry "Snooze 15 min" and "Done" buttons. */
const CATEGORY = 'tt-reminder';
export const SNOOZE_MINUTES = 15;
let categoryLocale: string | null = null;

async function ensureReminderCategory(locale: string) {
  if (Platform.OS === 'web' || categoryLocale === locale) return;
  categoryLocale = locale;
  // Both buttons open the app so the action runs reliably, even if the app was closed.
  await Notifications.setNotificationCategoryAsync(CATEGORY, [
    {
      identifier: 'snooze',
      buttonTitle: translate(locale, 'notifications.snooze', { minutes: SNOOZE_MINUTES }),
      options: { opensAppToForeground: true },
    },
    {
      identifier: 'done',
      buttonTitle: translate(locale, 'notifications.done'),
      options: { opensAppToForeground: true },
    },
  ]).catch(() => {
    categoryLocale = null;
  });
}

if (Platform.OS === 'ios' || Platform.OS === 'android') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export async function ensureReminderChannel(locale: string) {
  await ensureReminderCategory(locale);
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: translate(locale, 'notifications.channel'),
    importance: Notifications.AndroidImportance.MAX,
    sound: 'default',
    vibrationPattern: [0, 250, 250, 250],
    enableVibrate: true,
  });
}

export async function requestReminderPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const next = await Notifications.requestPermissionsAsync();
  return next.granted;
}

/** True when notifications are already on. Never shows the system question. */
export async function hasReminderPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  return (await Notifications.getPermissionsAsync()).granted;
}

const EXACT_PROMPT = 'talktray.exactAlarmPrompted';

function notificationsAllowed(status: Notifications.NotificationPermissionsStatus): boolean {
  if (status.granted) return true;
  const ios = status.ios?.status;
  return (
    ios === Notifications.IosAuthorizationStatus.AUTHORIZED ||
    ios === Notifications.IosAuthorizationStatus.PROVISIONAL ||
    ios === Notifications.IosAuthorizationStatus.EPHEMERAL
  );
}

/** Opens the Android screen where the user allows exact alarms. The manifest permission is already in the installed build. */
export async function openExactAlarmSettings(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await Linking.sendIntent('android.settings.REQUEST_SCHEDULE_EXACT_ALARM');
  } catch {
    await Linking.openSettings();
  }
}

export async function promptExactAlarmOnce(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const seen = await AsyncStorage.getItem(EXACT_PROMPT);
  if (seen) return;
  await AsyncStorage.setItem(EXACT_PROMPT, '1');
  await openExactAlarmSettings();
}

function bodyFor(offset: number, title: string, locale: string) {
  if (offset <= 0) return translate(locale, 'notifications.now', { title });
  if (offset === 60) return translate(locale, 'notifications.inHour', { title });
  if (offset === 1440) return translate(locale, 'notifications.inDay', { title });
  return translate(locale, 'notifications.inMinutes', { minutes: offset, title });
}

async function loadMap(): Promise<Record<string, string[]>> {
  const raw = await AsyncStorage.getItem(STORE);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, string[]>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function saveMap(map: Record<string, string[]>) {
  await AsyncStorage.setItem(STORE, JSON.stringify(map));
}

async function scheduleOne(plan: PlannedReminder, locale: string): Promise<boolean> {
  const channelId = Platform.OS === 'android' ? CHANNEL : undefined;
  const content = {
    title: plan.title,
    body: bodyFor(plan.offset, plan.title, locale),
    data: { itemId: plan.itemId, url: `talktray://item/${plan.itemId}` },
    sound: 'default' as const,
    categoryIdentifier: CATEGORY,
    ...(Platform.OS === 'android' ? { priority: Notifications.AndroidNotificationPriority.MAX } : {}),
  };
  // DATE uses the absolute instant. An interval trigger is inexact on Android and drifts.
  const trigger = exactDateTrigger(plan.fireAt, channelId);
  try {
    await Notifications.scheduleNotificationAsync({
      identifier: plan.id,
      content,
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: trigger.date,
        ...(channelId ? { channelId } : {}),
      },
    });
    return true;
  } catch (error) {
    console.warn('[notifications] exact schedule failed', plan.id, error);
  }
  // Android refuses exact alarms when "Alarms & reminders" is off. An interval trigger can
  // fire a little late, but a late reminder beats a missing one.
  try {
    const seconds = Math.max(5, Math.round((plan.fireAt - Date.now()) / 1000));
    await Notifications.scheduleNotificationAsync({
      identifier: plan.id,
      content,
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds,
        repeats: false,
        ...(channelId ? { channelId } : {}),
      },
    });
    return true;
  } catch (error) {
    console.warn('[notifications] fallback schedule failed', plan.id, error);
    return false;
  }
}

/** Schedules the same reminder again a few minutes from now. */
export async function snoozeReminder(request: Notifications.NotificationRequest, locale: string): Promise<void> {
  if (Platform.OS === 'web') return;
  await ensureReminderChannel(locale);
  const itemId = request.content.data?.itemId;
  const channelId = Platform.OS === 'android' ? CHANNEL : undefined;
  await Notifications.scheduleNotificationAsync({
    identifier: `snz:${typeof itemId === 'string' ? itemId : 'x'}:${Date.now()}`,
    content: {
      title: request.content.title ?? translate(locale, 'notifications.reminder'),
      body: request.content.body ?? '',
      data: request.content.data ?? {},
      sound: 'default',
      categoryIdentifier: CATEGORY,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: SNOOZE_MINUTES * 60,
      repeats: false,
      ...(channelId ? { channelId } : {}),
    },
  }).catch((error) => console.warn('[notifications] snooze failed', error));
}

let syncing = false;
let pending: { items: ReminderSource[]; locale: string; defaultOffsets: number[] } | null = null;

export async function syncItemNotifications(items: ReminderSource[], locale: string, defaultOffsets: number[]) {
  if (Platform.OS === 'web') return;
  if (syncing) {
    pending = { items, locale, defaultOffsets };
    return;
  }
  syncing = true;
  try {
    await ensureReminderChannel(locale);
    const allowed = notificationsAllowed(await Notifications.getPermissionsAsync());
    const previous = await loadMap();
    for (const ids of Object.values(previous)) {
      for (const id of ids) {
        if (!id.startsWith('tt:')) await Notifications.cancelScheduledNotificationAsync(id).catch(() => undefined);
      }
    }
    if (Object.keys(previous).length) await saveMap({});

    const planned = allowed ? planReminders(items, defaultOffsets, Date.now()) : [];
    if (planned.length) void promptExactAlarmOnce();
    const existing = await Notifications.getAllScheduledNotificationsAsync();
    const plannedIds = new Set(planned.map((item) => item.id));
    for (const request of existing) {
      if (!request.identifier.startsWith('tt:')) continue;
      if (!plannedIds.has(request.identifier)) {
        await Notifications.cancelScheduledNotificationAsync(request.identifier).catch(() => undefined);
      }
    }
    const existingById = new Map(existing.map((request) => [request.identifier, request]));
    for (const item of planned) {
      const current = existingById.get(item.id);
      const when = current ? scheduledFireAt(current.trigger) : null;
      const sameTime = when != null && Math.abs(when - item.fireAt) < 1500;
      if (sameTime && current?.content.title === item.title) continue;
      if (current) await Notifications.cancelScheduledNotificationAsync(item.id).catch(() => undefined);
      await scheduleOne(item, locale);
    }
  } catch (error) {
    console.warn('[notifications] sync failed', error);
  } finally {
    syncing = false;
    const again = pending;
    pending = null;
    if (again) await syncItemNotifications(again.items, again.locale, again.defaultOffsets);
  }
}

export async function sendTestNotification(locale: string) {
  if (Platform.OS === 'web') return false;
  await ensureReminderChannel(locale);
  const granted = await requestReminderPermission();
  if (!granted) return false;
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: translate(locale, 'notifications.testTitle'),
        body: translate(locale, 'notifications.testBody'),
        sound: 'default',
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(Date.now() + 2000),
        ...(Platform.OS === 'android' ? { channelId: CHANNEL } : {}),
      },
    });
    return true;
  } catch (error) {
    console.warn('[notifications] test failed', error);
    return false;
  }
}

export function openNotificationTarget(actions: ReminderActions) {
  if (Platform.OS === 'web') return;
  const response = Notifications.getLastNotificationResponse();
  if (response) handleNotificationResponse(response, actions);
}

export type ReminderActions = {
  open: (itemId: string) => void;
  done?: (itemId: string) => void;
  snooze?: (request: Notifications.NotificationRequest) => void;
};

const handledResponses = new Set<string>();

/** Routes a tap or a button press on a reminder. Each response is handled once. */
export function handleNotificationResponse(response: Notifications.NotificationResponse, actions: ReminderActions) {
  const key = `${response.notification.request.identifier}:${response.notification.date}:${response.actionIdentifier}`;
  if (handledResponses.has(key)) return;
  handledResponses.add(key);
  const itemId = response.notification.request.content.data?.itemId;
  if (response.actionIdentifier === 'snooze') {
    actions.snooze?.(response.notification.request);
    void Notifications.dismissNotificationAsync(response.notification.request.identifier).catch(() => undefined);
    return;
  }
  if (response.actionIdentifier === 'done') {
    if (typeof itemId === 'string' && itemId) actions.done?.(itemId);
    void Notifications.dismissNotificationAsync(response.notification.request.identifier).catch(() => undefined);
    return;
  }
  if (typeof itemId === 'string' && itemId) actions.open(itemId);
}

export function listenForNotificationTaps(actions: ReminderActions) {
  if (Platform.OS === 'web') return () => undefined;
  const sub = Notifications.addNotificationResponseReceivedListener((response) => handleNotificationResponse(response, actions));
  return () => sub.remove();
}

export async function cancelRemindersForItem(itemId: string): Promise<void> {
  if (Platform.OS === 'web' || !itemId) return;
  const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  const prefix = `tt:${itemId}:`;
  await Promise.all(
    scheduled
      .filter((request) => {
        const dataId = request.content.data?.itemId;
        return request.identifier === itemId || request.identifier.startsWith(prefix) || dataId === itemId;
      })
      .map((request) => Notifications.cancelScheduledNotificationAsync(request.identifier).catch(() => undefined)),
  );
}

export async function cancelItemNotification(id: string | null) {
  if (Platform.OS === 'web' || !id) return;
  await Notifications.cancelScheduledNotificationAsync(id).catch((error) => {
    console.warn('[notifications] cancel failed', id, error);
  });
}

/** Fixed id, outside the tt: reminder namespace, so reminder syncs never touch it. */
const DIGEST_ID = 'digest:weekly';

/**
 * One notification on Sunday evening with last week's finished items and next week's plan.
 * Rescheduled with fresh numbers every time the app syncs reminders.
 */
export async function syncWeeklyDigest(items: InboxItem[], locale: string, timeZone: string, enabled: boolean) {
  if (Platform.OS === 'web') return;
  try {
    await Notifications.cancelScheduledNotificationAsync(DIGEST_ID).catch(() => undefined);
    if (!enabled || !notificationsAllowed(await Notifications.getPermissionsAsync())) return;
    const at = nextDigestAt(new Date(), timeZone);
    const { done, upcoming } = digestStats(items, at);
    if (done === 0 && upcoming === 0) return;
    const body =
      done > 0
        ? translate(locale, 'digest.body', { done, upcoming })
        : translate(locale, 'digest.bodyAhead', { upcoming });
    const channelId = Platform.OS === 'android' ? CHANNEL : undefined;
    await Notifications.scheduleNotificationAsync({
      identifier: DIGEST_ID,
      content: {
        title: translate(locale, 'digest.title'),
        body,
        sound: 'default',
        ...(Platform.OS === 'android' ? { priority: Notifications.AndroidNotificationPriority.HIGH } : {}),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: at,
        ...(channelId ? { channelId } : {}),
      },
    });
  } catch (error) {
    console.warn('[notifications] weekly digest failed', error);
  }
}

const MORNING_ID = 'digest:morning';

/**
 * One notification at 08:30 with how many items are due that day. Rescheduled with a fresh
 * count every time the app syncs reminders; skipped on a day with nothing due.
 */
export async function syncMorningDigest(items: InboxItem[], locale: string, timeZone: string, enabled: boolean) {
  if (Platform.OS === 'web') return;
  try {
    await Notifications.cancelScheduledNotificationAsync(MORNING_ID).catch(() => undefined);
    if (!enabled || !notificationsAllowed(await Notifications.getPermissionsAsync())) return;
    const at = nextMorningAt(new Date(), timeZone);
    const count = morningCount(items, at, timeZone);
    if (count === 0) return;
    const channelId = Platform.OS === 'android' ? CHANNEL : undefined;
    await Notifications.scheduleNotificationAsync({
      identifier: MORNING_ID,
      content: {
        title: translate(locale, 'digest.morningTitle'),
        body: translate(locale, 'digest.morningBody', { count }),
        sound: 'default',
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: at,
        ...(channelId ? { channelId } : {}),
      },
    });
  } catch (error) {
    console.warn('[notifications] morning digest failed', error);
  }
}
