import { parseAdBonusGrant, type AdBonusGrant, type AdBonusSnapshot, adBonusFromRpc, freeMonthLimitFromRpc } from '@/lib/ad-bonus';
import { supabase } from '@/lib/supabase';

export type AdBonusRead = {
  bonus: AdBonusSnapshot;
  freeMonthLimit: number | null | undefined;
};

/** Null when this database has not applied the ad-bonus migration yet. */
export async function readAdBonusSnapshot(): Promise<AdBonusRead | null> {
  const { data, error } = await supabase.rpc('my_recording_usage', {
    p_period_start: new Date().toISOString(),
  });
  if (error || data == null) return null;
  const bonus = adBonusFromRpc(data);
  if (!bonus) return null;
  return { bonus, freeMonthLimit: freeMonthLimitFromRpc(data) };
}

export async function grantAdBonusRecording(): Promise<AdBonusGrant> {
  const { data, error } = await supabase.rpc('grant_ad_bonus_recording');
  if (error) return { kind: 'unavailable' };
  return parseAdBonusGrant(data);
}
