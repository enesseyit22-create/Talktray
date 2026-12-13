import { describe, expect, it } from 'vitest';

import { freeTrialDays } from '@/lib/store-price';
import {
  isSecondChanceCandidate,
  isSecondChanceMarket,
  pickIosIntroDiscount,
  pickIosSecondChanceDiscount,
  pickPlaySecondChanceOption,
  playOfferPrices,
  type OptionLike,
  type SecondChanceInput,
} from '@/services/second-chance';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 13);
const base: SecondChanceInput = { platform: 'android', isPro: false, history: null, trialAvailable: false, firstPaywallAt: null, now };

describe('second chance markets', () => {
  it('accepts Turkey, the US and euro countries in both code styles', () => {
    for (const code of ['TR', 'TUR', 'US', 'usa', 'DE', 'FRA', 'IE', 'SVN']) expect(isSecondChanceMarket(code), code).toBe(true);
  });
  it('skips regional-price and non-euro markets', () => {
    for (const code of ['IN', 'BRA', 'PL', 'BG', 'GBR', 'CH', 'SRB', '', null, undefined]) expect(isSecondChanceMarket(code)).toBe(false);
  });
});

describe('second chance eligibility', () => {
  it('offers it after a trial ended without paying', () => {
    expect(isSecondChanceCandidate({ ...base, history: { isActive: false, periodType: 'TRIAL' } })).toBe(true);
    expect(isSecondChanceCandidate({ ...base, platform: 'ios', history: { isActive: false, periodType: 'TRIAL' } })).toBe(true);
  });
  it('never replaces a trial the store still offers', () => {
    expect(isSecondChanceCandidate({ ...base, trialAvailable: true, history: { isActive: false, periodType: 'TRIAL' } })).toBe(false);
    expect(isSecondChanceCandidate({ ...base, trialAvailable: true, firstPaywallAt: now - 30 * DAY })).toBe(false);
  });
  it('skips Pro, running trials and anyone who already paid or took a discount', () => {
    expect(isSecondChanceCandidate({ ...base, isPro: true })).toBe(false);
    expect(isSecondChanceCandidate({ ...base, history: { isActive: true, periodType: 'TRIAL' } })).toBe(false);
    expect(isSecondChanceCandidate({ ...base, history: { isActive: false, periodType: 'NORMAL' } })).toBe(false);
    expect(isSecondChanceCandidate({ ...base, history: { isActive: false, periodType: 'INTRO' } })).toBe(false);
  });
  it('gives never-subscribed Android users the offer after a few days of paywall views', () => {
    expect(isSecondChanceCandidate({ ...base, firstPaywallAt: now - 1 * DAY })).toBe(false);
    expect(isSecondChanceCandidate({ ...base, firstPaywallAt: now - 3 * DAY })).toBe(true);
    expect(isSecondChanceCandidate({ ...base, platform: 'ios', firstPaywallAt: now - 30 * DAY })).toBe(false);
  });
});

function phase(formatted: string, micros: number, cycles: number | null, iso = 'P1M') {
  return { billingCycleCount: cycles, billingPeriod: { iso8601: iso }, price: { formatted, amountMicros: micros } };
}

describe('store offer picking', () => {
  const offer: OptionLike = {
    id: 'monthly:first-month-30',
    tags: ['first-month-30', 'rc-ignore-offer'],
    isBasePlan: false,
    pricingPhases: [phase('₺139,99', 139_990_000, 1), phase('₺199,99', 199_990_000, null)],
  };
  const trial: OptionLike = {
    id: 'monthly:free-trial',
    tags: [],
    isBasePlan: false,
    pricingPhases: [phase('Free', 0, 1, 'P7D'), phase('₺199,99', 199_990_000, null)],
  };
  const basePlan: OptionLike = { id: 'monthly', tags: [], isBasePlan: true, pricingPhases: [phase('₺199,99', 199_990_000, null)] };

  it('finds the tagged Play offer and its prices', () => {
    expect(pickPlaySecondChanceOption([basePlan, trial, offer])).toBe(offer);
    expect(playOfferPrices(offer)).toEqual({ price: '₺139,99', renewPrice: '₺199,99' });
    expect(pickPlaySecondChanceOption([basePlan, trial])).toBeNull();
    expect(pickPlaySecondChanceOption(null)).toBeNull();
  });

  it('treats only a paid one-month App Store intro as the discounted first month', () => {
    const intro = { price: 5.49, priceString: '$5.49', cycles: 1, periodUnit: 'MONTH', periodNumberOfUnits: 1 };
    expect(pickIosIntroDiscount(intro)).toBe(intro);
    expect(pickIosIntroDiscount({ ...intro, price: 0, priceString: 'Free' })).toBeNull();
    expect(freeTrialDays({ ...intro, price: 0 })).toBe(30);
    expect(freeTrialDays(intro)).toBeNull();
    expect(pickIosIntroDiscount({ ...intro, cycles: 3 })).toBeNull();
    expect(pickIosIntroDiscount({ ...intro, periodUnit: 'WEEK' })).toBeNull();
    expect(pickIosIntroDiscount(null)).toBeNull();
  });

  it('finds the App Store promotional offer by id', () => {
    const promo = { identifier: 'first_month_30', price: 5.49, priceString: '$5.49', cycles: 1, periodUnit: 'MONTH', periodNumberOfUnits: 1 };
    expect(pickIosSecondChanceDiscount([promo])).toBe(promo);
    expect(pickIosSecondChanceDiscount([{ ...promo, identifier: 'other' }])).toBeNull();
    expect(pickIosSecondChanceDiscount(null)).toBeNull();
  });
});
