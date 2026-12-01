import { describe, expect, it } from 'vitest';

import type { InboxItem } from '@/domain/types';
import { completedRetentionDays, isMissingRpc, itemUpdatePayload, restoreFailedWrites } from '@/lib/sync-rules';

function item(patch: Partial<InboxItem> = {}): InboxItem {
  return {
    id: 'item-1',
    type: 'task',
    title: 'Call',
    notes: null,
    dueAt: '2026-12-02T09:00:00.000Z',
    allDay: false,
    listName: null,
    category: 'home',
    reminderOffsets: [0],
    repeat: 'weekly',
    recordingId: null,
    completedAt: null,
    calendarEventId: null,
    notificationId: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...patch,
  };
}

describe('item writes', () => {
  it('persists completed_at so an archive restore clears it on the server', () => {
    const payload = itemUpdatePayload(item({ completedAt: null }));
    expect(payload).toHaveProperty('completed_at', null);
    expect(itemUpdatePayload(item({ completedAt: '2026-12-01T12:00:00.000Z' })).completed_at).toBe(
      '2026-12-01T12:00:00.000Z',
    );
  });

  it('puts a failed flush back into the pending map without clobbering a newer edit', () => {
    const failed = item({ title: 'Old' });
    const newer = item({ title: 'New' });
    const pending = new Map<string, InboxItem>([[newer.id, newer]]);
    restoreFailedWrites(pending, [failed]);
    expect(pending.get(failed.id)?.title).toBe('New');

    const empty = new Map<string, InboxItem>();
    restoreFailedWrites(empty, [failed]);
    expect(empty.get(failed.id)?.title).toBe('Old');
  });
});

describe('completed item retention', () => {
  it('does not purge until an entitlement read succeeds', () => {
    expect(completedRetentionDays({ storeRead: 'failed', gift: 'unknown' })).toBeNull();
  });

  it('uses 7 days only when Pro is confirmed false', () => {
    expect(completedRetentionDays({ storeRead: 'free', gift: 'inactive' })).toBe(7);
  });

  it('keeps 30 days when Pro is true or not fully ruled out', () => {
    expect(completedRetentionDays({ storeRead: 'pro', gift: 'inactive' })).toBe(30);
    expect(completedRetentionDays({ storeRead: 'free', gift: 'active' })).toBe(30);
    expect(completedRetentionDays({ storeRead: 'free', gift: 'unknown' })).toBe(30);
    expect(completedRetentionDays({ storeRead: 'failed', gift: 'active' })).toBe(30);
    expect(completedRetentionDays({ storeRead: 'failed', gift: 'inactive' })).toBe(30);
  });
});

describe('repeat completion rpc', () => {
  it('falls back only when the function is not deployed yet', () => {
    expect(isMissingRpc({ code: 'PGRST202' })).toBe(true);
    expect(isMissingRpc({ code: '42883' })).toBe(true);
    expect(isMissingRpc({ message: 'Could not find the function public.complete_repeating_item in the schema cache' })).toBe(
      true,
    );
    expect(isMissingRpc({ code: '42501', message: 'permission denied' })).toBe(false);
    expect(isMissingRpc(null)).toBe(false);
  });
});
