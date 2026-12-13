import { Platform } from 'react-native';
import Purchases, {
  INTRO_ELIGIBILITY_STATUS,
  LOG_LEVEL,
  PURCHASES_ERROR_CODE,
  type PurchasesPackage,
} from 'react-native-purchases';

import { freeTrialDays } from '@/lib/store-price';

import { ENTITLEMENT_ID } from '../../shared/parse/quota';
import { planFromStoreProduct } from '@/services/store-premium';
import {
  offersFromPackages,
  offersHaveStorePrice,
  packageSummary,
  pickPlanPackage,
  resolveRevenueCatPublicKey,
  unpricedOffers,
} from '@/services/billing-offers';
import {
  REVENUECAT_ANDROID_SDK_KEY,
  REVENUECAT_IOS_SDK_KEY,
  REVENUECAT_OFFERING_ID,
  fallbackOffers,
  type OfferLoad,
  type PlanId,
  type PurchaseOptions,
  type PurchaseResult,
  type RestoreResult,
  type StoreOffer,
} from '@/services/billing-shared';
import { billingErrorParts, classifyStoreError } from '@/services/purchase-errors';
import { readFirstPaywallSeen } from '@/services/paywall-seen';
import {
  isSecondChanceCandidate,
  isSecondChanceMarket,
  pickIosIntroDiscount,
  pickIosSecondChanceDiscount,
  pickPlaySecondChanceOption,
  playOfferPrices,
} from '@/services/second-chance';

let configured = false;

/**
 * Adds trial days to offers whose product has a free intro phase this account can still use.
 * iOS asks the store; unknown eligibility shows no trial, so nobody is promised one they won't get.
 * Google Play lists the free phase only to eligible accounts.
 */
async function withTrials(offers: StoreOffer[], packages: PurchasesPackage[]): Promise<StoreOffer[]> {
  const picked = offers.map((offer) => pickPlanPackage(packages, offer.id)?.product ?? null);
  const days = picked.map((product) => (product ? freeTrialDays(product.introPrice) : null));
  if (!days.some(Boolean)) return offers;
  try {
    let eligible = picked.map(() => true);
    if (Platform.OS === 'ios') {
      const ids = picked.filter((product, index) => product && days[index]).map((product) => product!.identifier);
      const status = await Purchases.checkTrialOrIntroductoryPriceEligibility(ids);
      eligible = picked.map(
        (product) =>
          Boolean(product) &&
          status[product!.identifier]?.status === INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE,
      );
    }
    return offers.map((offer, index) => ({ ...offer, trialDays: eligible[index] ? days[index] : null }));
  } catch (error) {
    logProblem('trial', error);
    return offers;
  }
}

/** True when StoreKit says this Apple account can still take the introductory offer of the product. */
async function iosIntroEligible(product: PurchasesPackage['product']): Promise<boolean> {
  const status = await Purchases.checkTrialOrIntroductoryPriceEligibility([product.identifier]);
  return status[product.identifier]?.status === INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE;
}

/** New App Store users: the paid one-month intro offer, shown as a discounted first month and never as a free trial. */
async function iosIntroPrices(product: PurchasesPackage['product']): Promise<{ price: string; renewPrice: string } | null> {
  const intro = pickIosIntroDiscount(product.introPrice);
  const renewPrice = product.priceString?.trim();
  if (!intro || !renewPrice || !(await iosIntroEligible(product))) return null;
  return { price: intro.priceString, renewPrice };
}

/** Store labels of the second-chance offer on the monthly product, when the store returned it. */
function secondChancePrices(product: PurchasesPackage['product']): { price: string; renewPrice: string } | null {
  if (Platform.OS === 'ios') {
    const discount = pickIosSecondChanceDiscount(product.discounts);
    const renewPrice = product.priceString?.trim();
    return discount?.priceString && renewPrice ? { price: discount.priceString, renewPrice } : null;
  }
  const option = pickPlaySecondChanceOption(product.subscriptionOptions);
  return option ? playOfferPrices(option) : null;
}

/**
 * Adds the second-chance first-month price to the monthly offer for accounts that did not convert,
 * in the approved markets only. Anyone who can still take a free trial keeps seeing the trial.
 */
async function withSecondChance(offers: StoreOffer[], packages: PurchasesPackage[], isPro: boolean): Promise<StoreOffer[]> {
  if (isPro || (Platform.OS !== 'ios' && Platform.OS !== 'android')) return offers;
  const monthly = offers.find((offer) => offer.id === 'monthly');
  const pkg = pickPlanPackage(packages, 'monthly');
  if (!monthly?.price || !pkg) return offers;
  // A free trial the store still offers always wins over the discount.
  if (offers.some((offer) => Boolean(offer.trialDays))) return offers;
  try {
    const [storefront, info, firstPaywallAt] = await Promise.all([
      Purchases.getStorefront().catch(() => null),
      Purchases.getCustomerInfo(),
      readFirstPaywallSeen(),
    ]);
    if (!isSecondChanceMarket(storefront?.countryCode)) return offers;
    if (Platform.OS === 'ios') {
      const intro = await iosIntroPrices(pkg.product);
      if (intro) return offers.map((offer) => (offer.id === 'monthly' ? { ...offer, secondChance: intro } : offer));
    }
    const prices = secondChancePrices(pkg.product);
    if (!prices) return offers;
    const entry = info.entitlements.all[ENTITLEMENT_ID];
    const eligible = isSecondChanceCandidate({
      platform: Platform.OS,
      isPro,
      history: entry ? { isActive: entry.isActive, periodType: entry.periodType } : null,
      trialAvailable: offers.some((offer) => Boolean(offer.trialDays)),
      firstPaywallAt,
      now: Date.now(),
    });
    if (!eligible) return offers;
    return offers.map((offer) => (offer.id === 'monthly' ? { ...offer, secondChance: prices } : offer));
  } catch (error) {
    logProblem('second-chance', error);
    return offers;
  }
}

/** Calls back whenever the store reports a renewal, expiry, or new purchase. */
export function onProChange(listener: (isPro: boolean) => void): () => void {
  if (!configured) return () => undefined;
  const handler = (info: { entitlements: { active: Record<string, unknown> } }) =>
    listener(Boolean(info.entitlements.active[ENTITLEMENT_ID]));
  Purchases.addCustomerInfoUpdateListener(handler);
  return () => {
    Purchases.removeCustomerInfoUpdateListener(handler);
  };
}
let cachedPackages: PurchasesPackage[] = [];

function publicKey(): string | undefined {
  const fromEnv =
    Platform.OS === 'ios'
      ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY
      : process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY;
  const fallback = Platform.OS === 'ios' ? REVENUECAT_IOS_SDK_KEY : REVENUECAT_ANDROID_SDK_KEY;
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return undefined;
  return resolveRevenueCatPublicKey(Platform.OS, fromEnv, fallback);
}

function logProblem(stage: string, error: unknown) {
  const parts = billingErrorParts(error);
  console.warn('[purchases]', stage, parts.code ?? 'none', parts.readable ?? '', parts.message);
}

export async function configurePurchases(userId?: string): Promise<boolean> {
  const key = publicKey();
  if (!key) {
    console.warn('[purchases] no public sdk key');
    return false;
  }
  try {
    if (!configured) {
      Purchases.setLogLevel(__DEV__ ? LOG_LEVEL.DEBUG : LOG_LEVEL.INFO);
      Purchases.configure({ apiKey: key });
      configured = true;
    }
  } catch (error) {
    logProblem('configure', error);
    return false;
  }
  if (!userId) return true;
  try {
    await Purchases.logIn(userId);
  } catch (error) {
    // Offerings still come from the store account. A login failure must not hide local prices.
    logProblem('logIn', error);
  }
  return true;
}

type PremiumEntitlement = {
  productIdentifier?: string;
  productPlanIdentifier?: string | null;
  originalPurchaseDate?: string | null;
};

export type StorePremiumRead = {
  plan: PlanId | null;
  startedAt: string | null;
};

function premiumFromInfo(info: { entitlements: { active: Record<string, PremiumEntitlement | undefined> } }): StorePremiumRead & { isPro: boolean } {
  const entry = info.entitlements.active[ENTITLEMENT_ID];
  if (!entry) return { isPro: false, plan: null, startedAt: null };
  return {
    isPro: true,
    plan: planFromStoreProduct(entry.productIdentifier, entry.productPlanIdentifier),
    startedAt: typeof entry.originalPurchaseDate === 'string' ? entry.originalPurchaseDate : null,
  };
}

async function readPro(): Promise<boolean> {
  const info = await Purchases.getCustomerInfo();
  return Boolean(info.entitlements.active[ENTITLEMENT_ID]);
}

async function readPremium(): Promise<StorePremiumRead & { isPro: boolean }> {
  const info = await Purchases.getCustomerInfo();
  return premiumFromInfo(info);
}

async function safePremium(): Promise<StorePremiumRead & { isPro: boolean }> {
  try {
    return await readPremium();
  } catch (error) {
    logProblem('customer', error);
    return { isPro: false, plan: null, startedAt: null };
  }
}

export async function readStorePremium(): Promise<StorePremiumRead | null> {
  const ready = await configurePurchases();
  if (!ready) return null;
  try {
    const premium = await readPremium();
    if (!premium.isPro) return null;
    return { plan: premium.plan, startedAt: premium.startedAt };
  } catch (error) {
    logProblem('customer', error);
    return null;
  }
}

export async function readStorePro(): Promise<boolean | null> {
  const ready = await configurePurchases();
  if (!ready) return null;
  try {
    return await readPro();
  } catch (error) {
    logProblem('customer', error);
    return null;
  }
}

async function currentPackages(): Promise<{ packages: PurchasesPackage[]; offeringId: string | null; failed: unknown | null }> {
  try {
    const offerings = await Purchases.getOfferings();
    const offering = offerings.all[REVENUECAT_OFFERING_ID] ?? offerings.current;
    const packages = offering?.availablePackages ?? [];
    if (packages.length) cachedPackages = packages;
    if (!offering) {
      console.warn('[purchases] no offering', Object.keys(offerings.all ?? {}).join(',') || 'none');
    }
    return { packages, offeringId: offering?.identifier ?? null, failed: null };
  } catch (error) {
    logProblem('offerings', error);
    return { packages: cachedPackages, offeringId: cachedPackages.length ? 'cache' : null, failed: error };
  }
}

export async function loadStoreOffers(): Promise<OfferLoad> {
  const ready = await configurePurchases();
  if (!ready) return { available: false, offers: unpricedOffers(), isPro: false, premium: null, reason: 'not_configured' };
  const loaded = await currentPackages();
  const premium = await safePremium();
  const snapshot = premium.isPro ? { plan: premium.plan, startedAt: premium.startedAt } : null;
  if (loaded.failed && loaded.packages.length === 0) {
    const reason = classifyStoreError(billingErrorParts(loaded.failed).code, billingErrorParts(loaded.failed).readable);
    return {
      available: false,
      offers: fallbackOffers,
      isPro: premium.isPro,
      premium: snapshot,
      reason: reason === 'network' ? 'network' : reason === 'not_configured' ? 'not_configured' : 'store',
    };
  }
  const offers = await withSecondChance(
    await withTrials(offersFromPackages(loaded.packages), loaded.packages),
    loaded.packages,
    premium.isPro,
  );
  if (!loaded.offeringId) return { available: false, offers, isPro: premium.isPro, premium: snapshot, reason: 'no_offering' };
  if (!offersHaveStorePrice(offers)) {
    console.warn('[purchases] no localized price', JSON.stringify(packageSummary(loaded.packages)));
    return { available: false, offers, isPro: premium.isPro, premium: snapshot, reason: 'plans_missing' };
  }
  if (offers.some((offer) => !offer.price)) {
    console.warn('[purchases] partial prices', JSON.stringify(packageSummary(loaded.packages)));
  }
  return { available: true, offers, isPro: premium.isPro, premium: snapshot, reason: 'ok' };
}

type StorePurchase = Awaited<ReturnType<typeof Purchases.purchasePackage>>;

async function finishPurchase(run: () => Promise<StorePurchase>): Promise<PurchaseResult> {
  try {
    const result = await run();
    const isPro = Boolean(result.customerInfo.entitlements.active[ENTITLEMENT_ID]);
    if (!isPro) {
      console.warn('[purchases] entitlement inactive after purchase', ENTITLEMENT_ID);
      return { isPro: false, reason: 'entitlement_pending' };
    }
    return { isPro: true, reason: 'ok' };
  } catch (error) {
    const parts = billingErrorParts(error);
    const reason = classifyStoreError(parts.code, parts.readable);
    if (reason !== 'cancelled') logProblem('purchase', error);
    if (parts.code === PURCHASE_CANCELLED) return { isPro: false, reason: 'cancelled' };
    return { isPro: false, reason };
  }
}

const PURCHASE_CANCELLED = PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR;

/**
 * Buys the monthly plan with the second-chance discount. Never falls back to the full price:
 * the person tapped a discounted price, so a missing or refused offer is reported instead.
 */
async function purchaseSecondChance(selected: PurchasesPackage): Promise<PurchaseResult> {
  if (Platform.OS === 'ios') {
    try {
      // New App Store users: RevenueCat applies the intro price on a normal purchase, but only while Apple
      // still treats the account as intro-eligible. Otherwise the plain purchase would charge the full price.
      if (pickIosIntroDiscount(selected.product.introPrice) && (await iosIntroEligible(selected.product))) {
        return finishPurchase(() => Purchases.purchasePackage(selected));
      }
    } catch (error) {
      logProblem('intro-eligibility', error);
      return { isPro: false, reason: 'offer_unavailable' };
    }
    const discount = pickIosSecondChanceDiscount(selected.product.discounts);
    if (!discount) return { isPro: false, reason: 'offer_unavailable' };
    let promo: Awaited<ReturnType<typeof Purchases.getPromotionalOffer>>;
    try {
      // RevenueCat signs the offer with the In-App Purchase key and checks Apple's eligibility rules.
      promo = await Purchases.getPromotionalOffer(selected.product, discount);
    } catch (error) {
      logProblem('promo-offer', error);
      return { isPro: false, reason: 'offer_unavailable' };
    }
    if (!promo) return { isPro: false, reason: 'offer_unavailable' };
    return finishPurchase(() => Purchases.purchaseDiscountedPackage(selected, promo));
  }
  const option = pickPlaySecondChanceOption(selected.product.subscriptionOptions);
  if (!option) return { isPro: false, reason: 'offer_unavailable' };
  return finishPurchase(() => Purchases.purchaseSubscriptionOption(option));
}

export async function purchaseOffer(plan: PlanId, options?: PurchaseOptions): Promise<PurchaseResult> {
  const ready = await configurePurchases();
  if (!ready) return { isPro: false, reason: 'not_configured' };
  const loaded = await currentPackages();
  if (loaded.failed && loaded.packages.length === 0) {
    const parts = billingErrorParts(loaded.failed);
    const reason = classifyStoreError(parts.code, parts.readable);
    return { isPro: false, reason: reason === 'cancelled' ? 'store' : reason };
  }
  const selected = pickPlanPackage(loaded.packages, plan);
  if (!selected) {
    console.warn('[purchases] package missing', plan, JSON.stringify(packageSummary(loaded.packages)));
    return { isPro: false, reason: 'plans_missing' };
  }
  if (options?.secondChance && plan === 'monthly') return purchaseSecondChance(selected);
  return finishPurchase(() => Purchases.purchasePackage(selected));
}

export async function restorePurchases(): Promise<RestoreResult> {
  const ready = await configurePurchases();
  if (!ready) return { isPro: false, reason: 'not_configured' };
  try {
    const info = await Purchases.restorePurchases();
    const isPro = Boolean(info.entitlements.active[ENTITLEMENT_ID]);
    return { isPro, reason: isPro ? 'ok' : 'restore_empty' };
  } catch (error) {
    logProblem('restore', error);
    const parts = billingErrorParts(error);
    const reason = classifyStoreError(parts.code, parts.readable);
    return { isPro: false, reason: reason === 'network' ? 'network' : 'store' };
  }
}

export async function logOutPurchases(): Promise<void> {
  cachedPackages = [];
  if (!configured) return;
  await Purchases.logOut().catch((error) => logProblem('logOut', error));
}
