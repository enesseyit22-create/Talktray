import type { InboxItem } from '@/domain/types';

/** Columns written when an edit is flushed. `completed_at` must be included or archive restore never sticks. */
export function itemUpdatePayload(updated: InboxItem) {
  return {
    type: updated.type,
    title: updated.title,
    notes: updated.notes,
    due_at: updated.dueAt,
    all_day: updated.allDay,
    list_name: updated.listName,
    category: updated.category ?? null,
    reminder_offsets: updated.reminderOffsets,
    repeat: updated.dueAt ? updated.repeat ?? null : null,
    notification_id: updated.notificationId,
    completed_at: updated.completedAt,
  };
}

/**
 * A failed flush must not drop the edit. A newer write that arrived during the
 * request wins; otherwise the failed snapshot goes back into the pending map.
 */
export function restoreFailedWrites(pending: Map<string, InboxItem>, failed: InboxItem[]) {
  for (const item of failed) {
    if (!pending.has(item.id)) pending.set(item.id, item);
  }
}

export type StoreRead = 'pro' | 'free' | 'failed';
export type GiftRead = 'active' | 'inactive' | 'unknown';

/**
 * Days to keep completed items. Null means "do not purge": entitlement was not
 * read. 7 days only when Pro is confirmed false. Anything else keeps 30 days.
 */
export function completedRetentionDays(input: { storeRead: StoreRead; gift: GiftRead }): number | null {
  const storeKnown = input.storeRead !== 'failed';
  const giftKnown = input.gift !== 'unknown';
  if (!storeKnown && !giftKnown) return null;
  const confirmedFree = input.storeRead === 'free' && input.gift === 'inactive';
  return confirmedFree ? 7 : 30;
}

/** PostgREST / Postgres codes for "this function is not deployed yet". */
export function isMissingRpc(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === 'PGRST202' || error.code === '42883') return true;
  return /could not find the function|schema cache/i.test(error.message ?? '');
}
