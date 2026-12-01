import { PRO_FAIR_USE_RECORDINGS, recordingLimit } from '../../shared/parse/quota';

export type PlanStatus = 'unknown' | 'free' | 'pro';

export type UsageHeadline =
  | { kind: 'pending' }
  | { kind: 'free'; count: number; limit: number }
  | { kind: 'open'; count: number }
  | { kind: 'pro'; count: number; limit: number };

/**
 * Pro copy is allowed only after a store or gift read says so.
 * A free store read wins over a gift that has not come back yet, so the
 * free count stays on screen instead of flashing the fair-use line.
 */
export function confirmedPlan(input: {
  mode: 'signedOut' | 'demo' | 'supabase';
  usageIsPro: boolean;
  storeRead: 'pro' | 'free' | 'failed' | null;
  gift: 'active' | 'inactive' | 'unknown' | null;
}): PlanStatus {
  if (input.mode !== 'supabase') return input.usageIsPro ? 'pro' : 'free';
  if (input.gift === 'active' || input.storeRead === 'pro') return 'pro';
  if (input.storeRead === 'free' || input.gift === 'inactive') return 'free';
  return 'unknown';
}

/** Free accounts never display the Pro cap, even if a loading blip wrote 1000 into usage. */
export function usageHeadline(input: {
  plan: PlanStatus;
  count: number;
  limit: number;
}): UsageHeadline {
  const count = Math.max(0, input.count);
  if (input.plan === 'unknown') return { kind: 'pending' };
  if (input.plan === 'pro') return { kind: 'pro', count, limit: PRO_FAIR_USE_RECORDINGS };
  if (input.limit > 100_000 || input.limit >= PRO_FAIR_USE_RECORDINGS) {
    const free = recordingLimit(false);
    if (input.limit > 100_000) return { kind: 'open', count };
    return { kind: 'free', count, limit: free };
  }
  return { kind: 'free', count, limit: input.limit };
}
