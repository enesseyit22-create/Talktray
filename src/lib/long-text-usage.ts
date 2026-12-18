import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from '@/lib/supabase';
import { parseDrafts, type LongTextDrafts } from '@/lib/long-text-modes';

const DRAFTS_KEY = 'talktray.longtext.drafts.v1';
const usedKey = (userId: string | null) => `talktray.longtext.used.v1.${userId ?? 'local'}`;

/**
 * Letters this account has already spent on long texts. The server count wins; the phone keeps
 * the last known number so an offline open still shows the right allowance.
 */
export async function readLongTextUsed(userId: string | null): Promise<number> {
  const cached = Number((await AsyncStorage.getItem(usedKey(userId)).catch(() => null)) ?? 0) || 0;
  if (!userId) return cached;
  const { data, error } = await supabase.from('long_text_usage').select('chars').eq('user_id', userId).maybeSingle();
  if (error) return cached;
  const server = Number(data?.chars ?? 0) || 0;
  const best = Math.max(server, cached);
  await AsyncStorage.setItem(usedKey(userId), String(best)).catch(() => undefined);
  return best;
}

/** Adds a save's letters to the lifetime pool. Returns the new total (or the local guess offline). */
export async function addLongTextUsed(userId: string | null, letters: number, previous: number): Promise<number> {
  const guess = previous + Math.max(0, letters);
  await AsyncStorage.setItem(usedKey(userId), String(guess)).catch(() => undefined);
  if (letters <= 0 || !userId) return guess;
  const { data, error } = await supabase.rpc('add_long_text_chars', { p_chars: letters });
  if (error || typeof data !== 'number') return guess;
  const total = Math.max(data, guess);
  await AsyncStorage.setItem(usedKey(userId), String(total)).catch(() => undefined);
  return total;
}

export async function loadDrafts(): Promise<LongTextDrafts> {
  const raw = await AsyncStorage.getItem(DRAFTS_KEY).catch(() => null);
  try {
    return parseDrafts(raw ? JSON.parse(raw) : null);
  } catch {
    return parseDrafts(null);
  }
}

export async function saveDrafts(drafts: LongTextDrafts): Promise<void> {
  await AsyncStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts)).catch(() => undefined);
}
