-- Rewarded-ad recording credits.
--
-- A free account can earn one extra recording in the current usage period by
-- finishing a rewarded ad, at most three times on a local calendar day.
-- The phone cannot insert these rows. grant_ad_bonus_recording is the only
-- writer, and reserve_recording_credit counts them under the same profile lock
-- as the monthly cap. Pro, including an admin gift, does not receive credits.

create table if not exists public.ad_recording_bonuses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  granted_at timestamptz not null default now()
);

create index if not exists ad_recording_bonuses_user_granted_idx
  on public.ad_recording_bonuses (user_id, granted_at);

alter table public.ad_recording_bonuses enable row level security;

drop policy if exists ad_recording_bonuses_select on public.ad_recording_bonuses;
create policy ad_recording_bonuses_select on public.ad_recording_bonuses
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.ad_recording_bonuses from anon, authenticated;
grant select on public.ad_recording_bonuses to authenticated;

create or replace function public.grant_ad_bonus_recording()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  zone text;
  gifted boolean;
  store_pro boolean;
  period_start timestamptz;
  day_start timestamptz;
  bonus_today integer;
  bonus_period integer;
  base_limit integer;
  daily_cap integer := 3;
begin
  if uid is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;

  perform 1 from public.profiles where id = uid for update;
  if not found then
    raise exception 'profile required' using errcode = '42501';
  end if;

  select coalesce(nullif(btrim(p.timezone), ''), 'UTC') into zone
  from public.profiles as p
  where p.id = uid;
  zone := coalesce(zone, 'UTC');

  select exists (
    select 1
    from public.profiles as p
    where p.id = uid
      and p.pro_override_until is not null
      and p.pro_override_until > now()
  ) into gifted;

  select coalesce(up.store_is_pro, false) into store_pro
  from public.user_presence as up
  where up.user_id = uid;

  if coalesce(gifted, false) or coalesce(store_pro, false) then
    return jsonb_build_object(
      'granted', false,
      'reason', 'pro',
      'ad_bonus_period', 0,
      'ad_bonus_today', 0,
      'ad_bonus_daily_cap', daily_cap,
      'ad_bonus_daily_remaining', 0,
      'free_month_limit', null
    );
  end if;

  begin
    day_start := date_trunc('day', now() at time zone zone) at time zone zone;
  exception
    when invalid_parameter_value then
      zone := 'UTC';
      day_start := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  end;

  period_start := public.usage_period_start(uid, zone, false);

  select count(*)::integer into bonus_today
  from public.ad_recording_bonuses
  where user_id = uid
    and granted_at >= day_start;

  if bonus_today >= daily_cap then
    select count(*)::integer into bonus_period
    from public.ad_recording_bonuses
    where user_id = uid
      and granted_at >= period_start;
    return jsonb_build_object(
      'granted', false,
      'reason', 'daily_cap',
      'ad_bonus_period', coalesce(bonus_period, 0),
      'ad_bonus_today', bonus_today,
      'ad_bonus_daily_cap', daily_cap,
      'ad_bonus_daily_remaining', 0,
      'free_month_limit', null
    );
  end if;

  insert into public.ad_recording_bonuses (user_id) values (uid);
  bonus_today := bonus_today + 1;

  select count(*)::integer into bonus_period
  from public.ad_recording_bonuses
  where user_id = uid
    and granted_at >= period_start;

  base_limit := private.free_month_limit();

  return jsonb_build_object(
    'granted', true,
    'reason', null,
    'ad_bonus_period', coalesce(bonus_period, 0),
    'ad_bonus_today', bonus_today,
    'ad_bonus_daily_cap', daily_cap,
    'ad_bonus_daily_remaining', greatest(0, daily_cap - bonus_today),
    'free_month_limit', case
      when base_limit is null then null
      else base_limit + coalesce(bonus_period, 0)
    end,
    'period_start', period_start
  );
end;
$$;

revoke all on function public.grant_ad_bonus_recording() from public, anon;
grant execute on function public.grant_ad_bonus_recording() to authenticated;

-- Free month window follows the signup anchor. Pro, including a gift the
-- caller forgot to pass, follows the premium anchor. Ad bonuses raise only
-- the free cap, and only for the current period.
create or replace function public.reserve_recording_credit(
  p_user_id uuid,
  p_recording_id uuid,
  p_is_pro boolean,
  p_time_zone text
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  gifted boolean;
  effective_pro boolean;
  period_start timestamptz;
  ever_count integer;
  month_count integer;
  month_limit integer;
  plan_limit integer;
  bonus_period integer := 0;
  limits jsonb;
begin
  if p_user_id is null or p_recording_id is null then
    raise exception 'recording required';
  end if;

  perform 1 from public.profiles where id = p_user_id for update;

  if exists (select 1 from public.recording_credits where recording_id = p_recording_id) then
    return jsonb_build_object('allowed', false, 'reason', 'repeat', 'bonus', 0);
  end if;

  select exists (
    select 1
    from public.profiles
    where id = p_user_id
      and pro_override_until is not null
      and pro_override_until > now()
  ) into gifted;
  effective_pro := coalesce(p_is_pro, false) or coalesce(gifted, false);
  period_start := public.usage_period_start(p_user_id, p_time_zone, effective_pro);

  if not effective_pro then
    select count(*)::integer into bonus_period
    from public.ad_recording_bonuses
    where user_id = p_user_id
      and granted_at >= period_start;
  end if;

  select count(*) into ever_count from public.recording_credits where user_id = p_user_id;
  select count(*) into month_count
  from public.recording_credits
  where user_id = p_user_id and created_at >= period_start;

  if effective_pro then
    plan_limit := 1000;
  else
    select value into limits from public.app_settings where key = 'free_limits';
    if limits is null or not (limits ? 'free_recordings_per_month') then
      plan_limit := 25;
    elsif jsonb_typeof(limits -> 'free_recordings_per_month') = 'null' then
      plan_limit := null;
    else
      plan_limit := (limits ->> 'free_recordings_per_month')::integer;
    end if;
    if plan_limit is not null then
      plan_limit := plan_limit + coalesce(bonus_period, 0);
    end if;
  end if;
  month_limit := case when not effective_pro and ever_count < 3 then null else plan_limit end;

  if month_limit is not null and month_count >= month_limit then
    return jsonb_build_object(
      'allowed', false,
      'reason', case when effective_pro then 'pro_month' else 'month' end,
      'count', month_count,
      'limit', month_limit,
      'bonus', coalesce(bonus_period, 0)
    );
  end if;

  insert into public.recording_credits (recording_id, user_id) values (p_recording_id, p_user_id);

  return jsonb_build_object(
    'allowed', true,
    'reason', null,
    'count', month_count + 1,
    'limit', plan_limit,
    'bonus', coalesce(bonus_period, 0)
  );
end;
$$;

revoke all on function public.reserve_recording_credit(uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.reserve_recording_credit(uuid, uuid, boolean, text) to service_role;

-- Older process-recording builds. The free cap includes the same period bonuses.
create or replace function public.reserve_monthly_credit(
  p_user_id uuid,
  p_recording_id uuid,
  p_is_pro boolean,
  p_period_start timestamptz
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  month_count integer;
  ever_count integer;
  free_limit integer;
  gifted boolean;
  limits jsonb;
  user_zone text;
  bonus_period integer := 0;
  period_start timestamptz;
begin
  if p_user_id is null or p_recording_id is null then
    raise exception 'recording required';
  end if;

  perform 1 from public.profiles where id = p_user_id for update;

  select exists (
    select 1
    from public.profiles
    where id = p_user_id
      and pro_override_until is not null
      and pro_override_until > now()
  ) into gifted;

  if p_is_pro or gifted then
    return jsonb_build_object('allowed', true, 'reason', null, 'is_pro', true, 'gift', gifted, 'bonus', 0);
  end if;

  select count(*) into ever_count
  from public.recordings
  where user_id = p_user_id
    and status <> 'failed'
    and id <> p_recording_id;

  if ever_count < 3 then
    return jsonb_build_object('allowed', true, 'reason', null, 'count', ever_count, 'grace', true, 'is_pro', false, 'bonus', 0);
  end if;

  select value into limits
  from public.app_settings
  where key = 'free_limits';

  if limits is null or not (limits ? 'free_recordings_per_month') then
    free_limit := 25;
  elsif jsonb_typeof(limits -> 'free_recordings_per_month') = 'null' then
    free_limit := null;
  else
    free_limit := (limits ->> 'free_recordings_per_month')::integer;
  end if;

  if free_limit is null then
    return jsonb_build_object('allowed', true, 'reason', null, 'count', ever_count, 'limit', null, 'is_pro', false, 'bonus', 0);
  end if;

  select coalesce(nullif(btrim(timezone), ''), 'UTC') into user_zone
  from public.profiles
  where id = p_user_id;

  period_start := public.usage_period_start(p_user_id, coalesce(user_zone, 'UTC'), false);
  select count(*)::integer into bonus_period
  from public.ad_recording_bonuses
  where user_id = p_user_id
    and granted_at >= period_start;
  free_limit := free_limit + coalesce(bonus_period, 0);

  select count(*) into month_count
  from public.recordings
  where user_id = p_user_id
    and status <> 'failed'
    and id <> p_recording_id
    and created_at >= period_start;

  if month_count >= free_limit then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'month',
      'count', month_count,
      'limit', free_limit,
      'is_pro', false,
      'bonus', coalesce(bonus_period, 0)
    );
  end if;

  return jsonb_build_object(
    'allowed', true,
    'reason', null,
    'count', month_count,
    'limit', free_limit,
    'is_pro', false,
    'bonus', coalesce(bonus_period, 0)
  );
end;
$$;

revoke all on function public.reserve_monthly_credit(uuid, uuid, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.reserve_monthly_credit(uuid, uuid, boolean, timestamptz) to service_role;

-- p_period_start stays in the signature for old builds and is not used.
-- free_month_limit includes rewarded credits for this period.
create or replace function public.my_recording_usage(p_period_start timestamptz)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  ever_count integer;
  month_count integer;
  limits jsonb;
  free_limit integer;
  gift_until timestamptz;
  period jsonb;
  period_start timestamptz;
  zone text;
  day_start timestamptz;
  bonus_period integer := 0;
  bonus_today integer := 0;
  daily_cap integer := 3;
begin
  if uid is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if p_period_start is null then
    raise exception 'period required';
  end if;

  period := public.my_usage_period();
  period_start := (period ->> 'period_start')::timestamptz;

  select count(*) into ever_count from public.recording_credits where user_id = uid;
  select count(*) into month_count
  from public.recording_credits
  where user_id = uid and created_at >= period_start;

  select coalesce(nullif(btrim(p.timezone), ''), 'UTC') into zone
  from public.profiles as p
  where p.id = uid;
  zone := coalesce(zone, 'UTC');

  begin
    day_start := date_trunc('day', now() at time zone zone) at time zone zone;
  exception
    when invalid_parameter_value then
      day_start := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  end;

  select count(*)::integer into bonus_period
  from public.ad_recording_bonuses
  where user_id = uid
    and granted_at >= period_start;

  select count(*)::integer into bonus_today
  from public.ad_recording_bonuses
  where user_id = uid
    and granted_at >= day_start;

  select value into limits from public.app_settings where key = 'free_limits';
  if limits is null or not (limits ? 'free_recordings_per_month') then
    free_limit := 25;
  elsif jsonb_typeof(limits -> 'free_recordings_per_month') = 'null' then
    free_limit := null;
  else
    free_limit := (limits ->> 'free_recordings_per_month')::integer;
  end if;

  if free_limit is not null then
    free_limit := free_limit + coalesce(bonus_period, 0);
  end if;

  select pro_override_until into gift_until from public.profiles where id = uid;

  return jsonb_build_object(
    'completed_ever', ever_count,
    'completed_month', month_count,
    'trial_limit', 3,
    'free_month_limit', free_limit,
    'pro_month_limit', 1000,
    'gift_until', gift_until,
    'gift_active', gift_until is not null and gift_until > now(),
    'anchor_at', period -> 'anchor_at',
    'period_start', period -> 'period_start',
    'resets_at', period -> 'resets_at',
    'ad_bonus_period', coalesce(bonus_period, 0),
    'ad_bonus_today', coalesce(bonus_today, 0),
    'ad_bonus_daily_cap', daily_cap,
    'ad_bonus_daily_remaining', greatest(0, daily_cap - coalesce(bonus_today, 0))
  );
end;
$$;

revoke all on function public.my_recording_usage(timestamptz) from public, anon;
grant execute on function public.my_recording_usage(timestamptz) to authenticated;
