import { beforeEach, describe, expect, it } from 'vitest';

import {
  beginStorePremiumSession,
  claimStorePremiumReport,
  planFromStoreProduct,
  releaseStorePremiumReport,
  resetStorePremiumReports,
} from './store-premium';

describe('planFromStoreProduct', () => {
  it('reads monthly and yearly from store product ids', () => {
    expect(planFromStoreProduct('talktray_pro_monthly')).toBe('monthly');
    expect(planFromStoreProduct('talktray_pro_annual')).toBe('yearly');
    expect(planFromStoreProduct('talktray_pro:monthly')).toBe('monthly');
    expect(planFromStoreProduct('talktray_pro:annual')).toBe('yearly');
    expect(planFromStoreProduct('talktray_pro', 'monthly')).toBe('monthly');
    expect(planFromStoreProduct('talktray_pro', 'annual')).toBe('yearly');
    expect(planFromStoreProduct('P1Y')).toBe('yearly');
    expect(planFromStoreProduct('P1M')).toBe('monthly');
    expect(planFromStoreProduct('')).toBeNull();
    expect(planFromStoreProduct('talktray_pro')).toBeNull();
    expect(planFromStoreProduct(null)).toBeNull();
  });
});

describe('store premium report claims', () => {
  beforeEach(() => {
    resetStorePremiumReports();
  });

  it('allows one claim per plan until the session changes', () => {
    beginStorePremiumSession('user-a');
    expect(claimStorePremiumReport('monthly')).toBe(true);
    expect(claimStorePremiumReport('monthly')).toBe(false);
    expect(claimStorePremiumReport('yearly')).toBe(true);
    beginStorePremiumSession('user-a');
    expect(claimStorePremiumReport('monthly')).toBe(false);
    beginStorePremiumSession('user-b');
    expect(claimStorePremiumReport('monthly')).toBe(true);
  });

  it('releases a failed claim so a later event in the session can retry', () => {
    beginStorePremiumSession('user-a');
    expect(claimStorePremiumReport('yearly')).toBe(true);
    releaseStorePremiumReport('yearly');
    expect(claimStorePremiumReport('yearly')).toBe(true);
  });
});
