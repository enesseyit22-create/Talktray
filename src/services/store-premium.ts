import type { PlanId } from '@/services/billing-shared';

const YEAR = /year|annual|yillik|yıllık|p1y/;
const MONTH = /month|aylik|aylık|p1m/;

/** Monthly or yearly, from a RevenueCat product id and an optional Play base plan. */
export function planFromStoreProduct(productId: string | null | undefined, planId?: string | null): PlanId | null {
  const product = (productId ?? '').trim().toLowerCase();
  const plan = (planId ?? '').trim().toLowerCase();
  const blob = `${product} ${plan}`.trim();
  if (!blob) return null;
  if (YEAR.test(blob)) return 'yearly';
  if (MONTH.test(blob)) return 'monthly';
  return null;
}

const reportedPlans = new Set<PlanId>();
let reportedUserId: string | null = null;

/** Same account keeps the claims. A different account starts clean. */
export function beginStorePremiumSession(userId: string): void {
  if (reportedUserId === userId) return;
  reportedPlans.clear();
  reportedUserId = userId;
}

export function claimStorePremiumReport(plan: PlanId): boolean {
  if (reportedPlans.has(plan)) return false;
  reportedPlans.add(plan);
  return true;
}

export function releaseStorePremiumReport(plan: PlanId): void {
  reportedPlans.delete(plan);
}

export function resetStorePremiumReports(): void {
  reportedPlans.clear();
  reportedUserId = null;
}
