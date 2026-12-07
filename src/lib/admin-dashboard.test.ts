import { describe, expect, it } from 'vitest';

import { dashboardFromLegacy } from './admin-dashboard';

describe('dashboardFromLegacy', () => {
  it('maps the old admin_stats fields', () => {
    const dashboard = dashboardFromLegacy(
      { users_total: 17, users_today: 1, users_7d: 3, dau: 2, active_7d: 4, recordings_total: 90, recordings_today: 5, pro_active: 2, failures_24h: 1, items_by_type: { task: 3 } },
      'Europe/Istanbul',
    );
    expect(dashboard.users_total).toBe(17);
    expect(dashboard.today).toMatchObject({ opened: 2, recorders: 2, recordings: 5, signups: 1 });
    expect(dashboard.opened_7d).toBe(4);
    expect(dashboard.items_by_type.task).toBe(3);
    expect(dashboard.daily).toEqual([]);
  });

  it('survives missing or bad values', () => {
    const dashboard = dashboardFromLegacy({ users_total: 'x' }, 'UTC');
    expect(dashboard.users_total).toBe(0);
    expect(dashboard.items_by_type).toEqual({});
  });
});
