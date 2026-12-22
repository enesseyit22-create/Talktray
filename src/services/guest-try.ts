import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Draft, DraftItem } from '@/domain/types';
import { supabaseAnonKey, supabaseUrl } from '@/lib/config';
import { readGuestDraft } from '@/lib/guest-draft';
import { createId } from '@/lib/id';

const DRAFT = 'talktray.guest.draft';
const DEVICE = 'talktray.guest.id';
const TIMEOUT_MS = 50_000;

/** A random id made on this phone, only to count free tries. It is not a hardware id. */
async function guestId(): Promise<string> {
  const existing = await AsyncStorage.getItem(DEVICE);
  if (existing) return existing;
  const next = createId();
  await AsyncStorage.setItem(DEVICE, next);
  return next;
}

export type GuestTake =
  | { code: null; transcript: string; items: Omit<DraftItem, 'localId'>[] }
  | { code: string };

/** Sends one take without an account. The server transcribes it and keeps nothing. */
export async function sendGuestTake(audioUri: string, locale: string, timeZone: string): Promise<GuestTake> {
  const audio = await fetch(audioUri);
  if (!audio.ok) return { code: 'AUDIO_NOT_FOUND' };
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${supabaseUrl}/functions/v1/try-recording`, {
      method: 'POST',
      headers: {
        apikey: supabaseAnonKey,
        'Content-Type': 'audio/mp4',
        'x-locale': locale,
        'x-timezone': timeZone,
        'x-device': await guestId(),
      },
      body: await audio.arrayBuffer(),
      signal: abort.signal,
    });
    const data = (await response.json().catch(() => null)) as
      | { error?: string; transcript?: string; items?: Omit<DraftItem, 'localId'>[] }
      | null;
    if (!response.ok || !data?.transcript) return { code: data?.error ?? 'UNKNOWN' };
    return { code: null, transcript: data.transcript, items: data.items ?? [] };
  } finally {
    clearTimeout(timer);
  }
}

/** Kept on the phone so the try survives sign-in, even when that restarts the app. */
export async function keepGuestDraft(draft: Draft | null): Promise<void> {
  if (draft) await AsyncStorage.setItem(DRAFT, JSON.stringify({ savedAt: Date.now(), draft }));
  else await AsyncStorage.removeItem(DRAFT);
}

/** Hands the saved try over once. */
export async function takeGuestDraft(): Promise<Draft | null> {
  const raw = await AsyncStorage.getItem(DRAFT);
  if (!raw) return null;
  await AsyncStorage.removeItem(DRAFT);
  return readGuestDraft(raw);
}
