/**
 * "Second chance" first-month discount on the monthly plan.
 *
 * Shown only to people who did not convert: their free trial ended without a paid renewal, or (Android only)
 * the store no longer offers them a trial and they have looked at the paywall for a few days without buying.
 * It never replaces the free trial: anyone the store still offers a trial to sees the trial instead.
 *
 * Store setup this code expects:
 * - App Store, new users: introductory offer on `talktray_pro_monthly` (pay as you go, 1 x 1 month). It is paid, so it is
 *   shown as a discounted first month, never as a free trial, and bought with a normal purchase.
 * - App Store, lapsed subscribers: promotional offer `first_month_30` on `talktray_pro_monthly` (pay as you go, 1 x 1 month).
 *   RevenueCat signs it, so the In-App Purchase key must be uploaded in the RevenueCat app settings.
 * - Google Play: offer `first-month-30` on `talktray_pro` / `monthly`, developer-determined eligibility,
 *   tags `first-month-30` and `rc-ignore-offer` (so RevenueCat never applies it on its own).
 */

export const SECOND_CHANCE = {
  iosOfferId: 'first_month_30',
  playOfferId: 'first-month-30',
  playOfferTag: 'first-month-30',
  /** Days a never-subscribed Android user has to have seen the paywall before the offer appears. */
  paywallAgeDays: 3,
} as const;

const EURO_MARKETS: [string, string][] = [
  ['AT', 'AUT'], ['BE', 'BEL'], ['CY', 'CYP'], ['DE', 'DEU'], ['EE', 'EST'], ['ES', 'ESP'], ['FI', 'FIN'],
  ['FR', 'FRA'], ['GR', 'GRC'], ['HR', 'HRV'], ['IE', 'IRL'], ['IT', 'ITA'], ['LT', 'LTU'], ['LU', 'LUX'],
  ['LV', 'LVA'], ['MT', 'MLT'], ['NL', 'NLD'], ['PT', 'PRT'], ['SK', 'SVK'], ['SI', 'SVN'],
];

/** Full-price markets with an approved first-month price: Turkey, the US and the euro countries at 8.99 EUR. */
export const SECOND_CHANCE_MARKETS: ReadonlySet<string> = new Set(
  [['TR', 'TUR'], ['US', 'USA'], ...EURO_MARKETS].flat(),
);

/** iOS storefronts report ISO alpha-3 codes, Google Play alpha-2. Both are accepted. */
export function isSecondChanceMarket(countryCode: string | null | undefined): boolean {
  const code = countryCode?.trim().toUpperCase();
  return Boolean(code && SECOND_CHANCE_MARKETS.has(code));
}

export type EntitlementHistory = {
  /** True when the entitlement is active right now. */
  isActive: boolean;
  /** RevenueCat period type of the latest period: NORMAL, INTRO, TRIAL or PREPAID. */
  periodType: string;
} | null;

export type SecondChanceInput = {
  platform: 'ios' | 'android';
  isPro: boolean;
  /** RevenueCat entitlement record for Pro, active or expired. Null when this user never had it. */
  history: EntitlementHistory;
  /** The store still offers this account a free trial on the monthly plan. */
  trialAvailable: boolean;
  /** First time this device showed the paywall (ms). */
  firstPaywallAt: number | null;
  now: number;
};

const DAY = 24 * 60 * 60 * 1000;

/** Who may see the offer. Store and market checks come on top of this. */
export function isSecondChanceCandidate(input: SecondChanceInput): boolean {
  if (input.isPro || input.trialAvailable) return false;
  const { history } = input;
  if (history) {
    if (history.isActive) return false;
    // Only a trial that ended without a paid period. Paid or discounted history is win-back, not this offer.
    return history.periodType === 'TRIAL';
  }
  // Apple only lets existing or former subscribers redeem promotional offers.
  if (input.platform !== 'android') return false;
  if (input.firstPaywallAt == null || !Number.isFinite(input.firstPaywallAt)) return false;
  return input.now - input.firstPaywallAt >= SECOND_CHANCE.paywallAgeDays * DAY;
}

export type OptionLike = {
  id: string;
  tags: string[];
  isBasePlan: boolean;
  pricingPhases: { billingCycleCount: number | null; billingPeriod: { iso8601: string }; price: { formatted: string; amountMicros: number } }[];
};

/** The Play offer, when Google Play returned it for this account and country. */
export function pickPlaySecondChanceOption<T extends OptionLike>(options: T[] | null | undefined): T | null {
  for (const option of options ?? []) {
    if (option.isBasePlan) continue;
    const tagged = option.tags.includes(SECOND_CHANCE.playOfferTag) || option.id.endsWith(`:${SECOND_CHANCE.playOfferId}`);
    if (!tagged || option.pricingPhases.length < 2) continue;
    const first = option.pricingPhases[0];
    if (first.price.amountMicros <= 0 || first.billingCycleCount !== 1 || first.billingPeriod.iso8601 !== 'P1M') continue;
    return option;
  }
  return null;
}

/** Introductory and renewal price labels of the Play offer. */
export function playOfferPrices(option: OptionLike): { price: string; renewPrice: string } | null {
  const first = option.pricingPhases[0];
  const last = option.pricingPhases[option.pricingPhases.length - 1];
  if (!first?.price.formatted || !last?.price.formatted || first === last) return null;
  if (first.price.amountMicros >= last.price.amountMicros) return null;
  return { price: first.price.formatted, renewPrice: last.price.formatted };
}

export type IntroLike = { price: number; priceString: string; cycles: number; periodUnit: string; periodNumberOfUnits: number };

/**
 * A paid App Store introductory offer of one month, as StoreKit reports it on the monthly product.
 * A free intro (price 0) is a trial and never matches, so the trial and this discount stay separate.
 */
export function pickIosIntroDiscount<T extends IntroLike>(intro: T | null | undefined): T | null {
  if (!intro || !(intro.price > 0) || !intro.priceString?.trim()) return null;
  if (intro.cycles !== 1 || intro.periodUnit?.toUpperCase() !== 'MONTH' || intro.periodNumberOfUnits !== 1) return null;
  return intro;
}

export type DiscountLike = { identifier: string; price: number; priceString: string; cycles: number; periodUnit: string; periodNumberOfUnits: number };

/** The App Store promotional offer on the monthly product, when StoreKit lists it. */
export function pickIosSecondChanceDiscount<T extends DiscountLike>(discounts: T[] | null | undefined): T | null {
  return (
    (discounts ?? []).find(
      (discount) =>
        discount.identifier === SECOND_CHANCE.iosOfferId &&
        discount.price > 0 &&
        discount.cycles === 1 &&
        discount.periodUnit?.toUpperCase() === 'MONTH' &&
        discount.periodNumberOfUnits === 1,
    ) ?? null
  );
}
