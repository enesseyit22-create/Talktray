import type { PlanId } from '@/services/billing-shared';
import { isMissingRpc } from '@/lib/sync-rules';
import { supabase } from '@/lib/supabase';

import { claimStorePremiumReport, releaseStorePremiumReport } from './store-premium';

/**
 * Tells the server that this account is store Pro.
 * One attempt per plan for the session. The server dedupes the admin push
 * (`premium:store:{userId}:{plan}`) and records the premium period anchor
 * only when that account does not have one yet.
 * Returns true when the server accepted the purchase time.
 */
export async function sendStorePremiumReport(plan: PlanId, startedAt: string | null): Promise<boolean> {
  if (!claimStorePremiumReport(plan)) return false;
  const extended = await supabase.rpc('report_store_premium', {
    p_plan: plan,
    p_started_at: startedAt,
  });
  if (!extended.error) return true;
  if (isMissingRpc(extended.error)) {
    const basic = await supabase.rpc('report_store_premium', { p_plan: plan });
    if (!basic.error || isMissingRpc(basic.error)) return false;
    releaseStorePremiumReport(plan);
    console.warn('[admin-push] store report', basic.error.code ?? '');
    return false;
  }
  releaseStorePremiumReport(plan);
  console.warn('[admin-push] store report', extended.error.code ?? '');
  return false;
}
