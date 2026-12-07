import { describe, expect, it } from 'vitest';

import type { InboxItem } from '@/domain/types';
import { recentInboxItems, todayTasks } from './home-summary';

const now = new Date('2026-06-15T12:00:00.000Z');
const zone = 'UTC';

function item(partial: Partial<InboxItem> & Pick<InboxItem, 'id' | 'type' | 'createdAt'>): InboxItem {
  return {
    title: partial.id,
    notes: null,
    dueAt: null,
    allDay: false,
    listName: null,
    reminderOffsets: null,
    completedAt: null,
    recordingId: null,
    calendarEventId: null,
    notificationId: null,
    updatedAt: partial.createdAt,
    ...partial,
  };
}

describe('home summary', () => {
  const items = [
    item({ id: 'today', type: 'task', createdAt: '2026-06-15T08:00:00.000Z', dueAt: '2026-06-15T15:00:00.000Z' }),
    item({ id: 'tomorrow', type: 'task', createdAt: '2026-06-14T08:00:00.000Z', dueAt: '2026-06-16T15:00:00.000Z' }),
    item({ id: 'done', type: 'task', createdAt: '2026-06-15T09:00:00.000Z', completedAt: '2026-06-15T10:00:00.000Z' }),
    item({ id: 'note', type: 'note', createdAt: '2026-06-15T11:00:00.000Z' }),
    item({ id: 'older', type: 'shopping', createdAt: '2026-06-10T11:00:00.000Z' }),
  ];

  it('counts open tasks that land today', () => {
    expect(todayTasks(items, now, zone).map((entry) => entry.id)).toEqual(['today']);
  });

  it('lists the newest open items that are not already in the today summary', () => {
    const skip = new Set(todayTasks(items, now, zone).map((entry) => entry.id));
    expect(recentInboxItems(items, skip, 3).map((entry) => entry.id)).toEqual(['note', 'tomorrow', 'older']);
  });
});
