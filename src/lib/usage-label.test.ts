import { describe, expect, it } from 'vitest';

import { confirmedPlan, usageHeadline } from './usage-label';

describe('confirmed plan', () => {
  it('keeps a free account on the free count until Pro is confirmed', () => {
    expect(confirmedPlan({ mode: 'supabase', usageIsPro: true, storeRead: null, gift: null })).toBe('unknown');
    expect(confirmedPlan({ mode: 'supabase', usageIsPro: true, storeRead: 'free', gift: 'unknown' })).toBe('free');
    expect(confirmedPlan({ mode: 'supabase', usageIsPro: true, storeRead: 'failed', gift: 'unknown' })).toBe('unknown');
    expect(confirmedPlan({ mode: 'supabase', usageIsPro: false, storeRead: 'pro', gift: 'inactive' })).toBe('pro');
    expect(confirmedPlan({ mode: 'supabase', usageIsPro: false, storeRead: 'free', gift: 'active' })).toBe('pro');
  });

  it('trusts the local flag in demo, where there is no store read', () => {
    expect(confirmedPlan({ mode: 'demo', usageIsPro: false, storeRead: null, gift: null })).toBe('free');
    expect(confirmedPlan({ mode: 'demo', usageIsPro: true, storeRead: null, gift: null })).toBe('pro');
  });
});

describe('usage headline', () => {
  it('stays pending, then the free cap, and never borrows the Pro number', () => {
    expect(usageHeadline({ plan: 'unknown', count: 11, limit: 1000 })).toEqual({ kind: 'pending' });
    expect(usageHeadline({ plan: 'free', count: 11, limit: 1000 })).toEqual({ kind: 'free', count: 11, limit: 25 });
    expect(usageHeadline({ plan: 'free', count: 11, limit: 25 })).toEqual({ kind: 'free', count: 11, limit: 25 });
    expect(usageHeadline({ plan: 'pro', count: 4, limit: 25 })).toEqual({ kind: 'pro', count: 4, limit: 1000 });
  });
});
