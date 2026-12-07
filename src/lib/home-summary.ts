import type { InboxItem } from '@/domain/types';
import { isSameZonedDay } from '../../shared/parse/time';

function onThisDay(item: InboxItem, now: Date, timeZone: string): boolean {
  const dueToday = item.dueAt ? isSameZonedDay(new Date(item.dueAt), now, timeZone) : false;
  const createdToday = isSameZonedDay(new Date(item.createdAt), now, timeZone);
  return dueToday || createdToday;
}

/** Open tasks that are due today or were captured today. */
export function todayTasks(items: readonly InboxItem[], now: Date, timeZone: string): InboxItem[] {
  return items.filter((item) => !item.completedAt && item.type === 'task' && onThisDay(item, now, timeZone));
}

/**
 * Newest open inbox items, skipping any already shown in the today summary.
 * Completed items stay in the full inbox.
 */
export function recentInboxItems(
  items: readonly InboxItem[],
  skipIds: ReadonlySet<string>,
  limit: number,
): InboxItem[] {
  const cap = limit > 0 ? limit : 0;
  return items
    .filter((item) => !item.completedAt && !skipIds.has(item.id))
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, cap);
}
