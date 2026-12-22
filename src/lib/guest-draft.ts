import type { Draft } from '@/domain/types';

/** A try older than this is dropped: "tomorrow at 9" has gone stale by then. */
export const GUEST_DRAFT_MAX_AGE_MS = 48 * 3_600_000;

export type StoredGuestDraft = { savedAt: number; draft: Draft };

/** The saved try, or null when there is none, it is too old, or it cannot be read. */
export function readGuestDraft(raw: string | null, now = Date.now()): Draft | null {
  if (!raw) return null;
  try {
    const stored = JSON.parse(raw) as Partial<StoredGuestDraft>;
    if (typeof stored.savedAt !== 'number' || now - stored.savedAt > GUEST_DRAFT_MAX_AGE_MS) return null;
    if (!stored.draft || !Array.isArray(stored.draft.items) || typeof stored.draft.transcript !== 'string') return null;
    return stored.draft;
  } catch {
    return null;
  }
}
