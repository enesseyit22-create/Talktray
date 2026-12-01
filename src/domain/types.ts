import type { Locale, LocalePreference } from '@/i18n/locale';
import type { ItemType, ParsedItem } from '../../shared/parse/types';

export type Profile = {
  displayName: string;
  username: string | null;
  timezone: string;
  locale: Locale;
  localePreference: LocalePreference;
  theme: 'system' | 'light' | 'dark';
  exportToCalendar: boolean;
  notificationsEnabled: boolean;
  reminderOffsets: number[];
  /** Signup time. Free usage renews on this calendar day. */
  createdAt?: string | null;
  /** When the current premium spell began. Pro usage renews on this calendar day. */
  premiumStartedAt?: string | null;
};

export type InboxItem = ParsedItem & {
  id: string;
  recordingId: string | null;
  completedAt: string | null;
  calendarEventId: string | null;
  notificationId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type Recording = {
  id: string;
  transcript: string;
  language: string | null;
  durationMs: number;
  status: 'processing' | 'ready' | 'failed';
  storagePath: string | null;
  createdAt: string;
};

export type Usage = {
  period: string;
  count: number;
  limit: number;
  isPro: boolean;
};

export type DraftItem = ParsedItem & { localId: string };

export type Draft = {
  recordingId: string | null;
  transcript: string;
  language: string | null;
  durationMs: number;
  items: DraftItem[];
  mocked: boolean;
  audioUri: string | null;
};

export type SessionUser = {
  id: string;
  email: string;
  provider?: string;
};

export type ItemTypeName = ItemType;
