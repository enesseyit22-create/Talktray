import {
  fallbackOffers,
  type OfferLoad,
  type PlanId,
  type PurchaseOptions,
  type PurchaseResult,
  type RestoreResult,
} from '@/services/billing-shared';

export type { PlanId, StoreOffer } from '@/services/billing-shared';
export type { OfferLoad, PurchaseOptions, PurchaseResult, RestoreResult } from '@/services/billing-shared';
export { fallbackOffers } from '@/services/billing-shared';

export async function configurePurchases(_userId?: string): Promise<boolean> {
  return false;
}

export async function readStorePro(): Promise<boolean | null> {
  return null;
}

export async function readStorePremium(): Promise<{ plan: 'monthly' | 'yearly' | null; startedAt: string | null } | null> {
  return null;
}

export async function loadStoreOffers(): Promise<OfferLoad> {
  return { available: false, offers: fallbackOffers, isPro: false, reason: 'not_configured' };
}

export async function purchaseOffer(_plan: PlanId, _options?: PurchaseOptions): Promise<PurchaseResult> {
  return { isPro: false, reason: 'not_configured' };
}

export async function restorePurchases(): Promise<RestoreResult> {
  return { isPro: false, reason: 'not_configured' };
}

export async function logOutPurchases(): Promise<void> {}

export function onProChange(_listener: (isPro: boolean) => void): () => void {
  return () => undefined;
}
