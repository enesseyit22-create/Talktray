import { describe, expect, it } from 'vitest';

import type { InboxItem } from '@/domain/types';
import { digestStats, morningCount, nextDigestAt, nextMorningAt } from '@/lib/weekly-digest';
import { zonedParts } from '../../shared/parse/time';

const IST = 'Europe/Istanbul';

describe('weekly digest', () => {
  it('lands on the coming Sunday at 19:00 local', () => {
    // Wed 18 Nov 2026, noon Istanbul
    const at = nextDigestAt(new Date('2026-11-18T09:00:00Z'), IST);
    const p = zonedParts(at, IST);
    expect([p.weekday, p.day, p.hour, p.minute]).toEqual([0, 22, 19, 0]);
  });

  it('moves to next week once Sunday evening has passed', () => {
    // Sun 22 Nov 2026, 20:00 Istanbul
    const at = nextDigestAt(new Date('2026-11-22T17:00:00Z'), IST);
    expect(zonedParts(at, IST).day).toBe(29);
  });

  it('counts the past week and the next one', () => {
    const at = new Date('2026-11-22T16:00:00Z');
    const base = {
      recordingId: null, notes: null, allDay: false, listName: null, reminderOffsets: null,
      calendarEventId: null, notificationId: null, createdAt: '', updatedAt: '', title: 'x', type: 'task',
    } as const;
    const items: InboxItem[] = [
      { ...base, id: 'a', dueAt: null, completedAt: '2026-11-20T10:00:00Z' },
      { ...base, id: 'b', dueAt: null, completedAt: '2026-11-01T10:00:00Z' },
      { ...base, id: 'c', dueAt: '2026-11-24T10:00:00Z', completedAt: null },
      { ...base, id: 'd', dueAt: '2026-12-24T10:00:00Z', completedAt: null },
      { ...base, id: 'e', type: 'note', dueAt: '2026-11-24T10:00:00Z', completedAt: null },
    ];
    expect(digestStats(items, at)).toEqual({ done: 1, upcoming: 1 });
  });
});

describe('morning digest', () => {
  it('lands on today 08:30 before it, tomorrow after it', () => {
    const early = zonedParts(nextMorningAt(new Date('2026-11-18T04:00:00Z'), IST), IST);
    expect([early.day, early.hour, early.minute]).toEqual([18, 8, 30]);
    const late = zonedParts(nextMorningAt(new Date('2026-11-18T09:00:00Z'), IST), IST);
    expect([late.day, late.hour, late.minute]).toEqual([19, 8, 30]);
  });

  it('counts open dated items due that local day, not notes or done ones', () => {
    const at = new Date('2026-11-19T05:30:00Z');
    const base = { createdAt: '2026-11-18T09:00:00Z' } as Partial<InboxItem>;
    const items = [
      { ...base, id: 'a', type: 'task', dueAt: '2026-11-19T12:00:00Z', completedAt: null },
      { ...base, id: 'b', type: 'reminder', dueAt: '2026-11-19T20:00:00Z', completedAt: null },
      { ...base, id: 'c', type: 'note', dueAt: '2026-11-19T12:00:00Z', completedAt: null },
      { ...base, id: 'd', type: 'task', dueAt: '2026-11-19T12:00:00Z', completedAt: '2026-11-18T10:00:00Z' },
      { ...base, id: 'e', type: 'task', dueAt: '2026-11-19T22:00:00Z', completedAt: null },
    ] as InboxItem[];
    // 'e' is 01:00 on the 20th in Istanbul.
    expect(morningCount(items, at, IST)).toBe(2);
  });
});
