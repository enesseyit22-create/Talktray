/** Shape returned by the admin_dashboard RPC. */
export type Dashboard = {
  generated_at: string;
  time_zone: string;
  online_now: number;
  today: {
    opened: number;
    recorders: number;
    recordings: number;
    signups: number;
    items: number;
    failures: number;
  };
  opened_7d: number;
  opened_14d: number;
  opened_30d: number;
  recorders_7d: number;
  platforms_7d: Record<string, number>;
  users_total: number;
  signups_7d: number;
  pro_total: number;
  recordings_total: number;
  failures_24h: number;
  items_by_type: Record<string, number>;
  daily: { day: string; opened: number; recorders: number; recordings: number; signups: number }[];
};

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * The older admin_stats RPC only knows who recorded. Used until the server has admin_dashboard,
 * so the screen still shows numbers instead of an error. "Opened" falls back to "recorded".
 */
export function dashboardFromLegacy(stats: Record<string, unknown>, timeZone: string): Dashboard {
  const items = (stats.items_by_type && typeof stats.items_by_type === 'object' ? stats.items_by_type : {}) as Record<string, number>;
  return {
    generated_at: new Date().toISOString(),
    time_zone: timeZone,
    online_now: 0,
    today: {
      opened: num(stats.dau),
      recorders: num(stats.dau),
      recordings: num(stats.recordings_today),
      signups: num(stats.users_today),
      items: 0,
      failures: 0,
    },
    opened_7d: num(stats.active_7d),
    opened_14d: num(stats.active_7d),
    opened_30d: num(stats.active_7d),
    recorders_7d: num(stats.active_7d),
    platforms_7d: {},
    users_total: num(stats.users_total),
    signups_7d: num(stats.users_7d),
    pro_total: num(stats.pro_active),
    recordings_total: num(stats.recordings_total),
    failures_24h: num(stats.failures_24h),
    items_by_type: items,
    daily: [],
  };
}
