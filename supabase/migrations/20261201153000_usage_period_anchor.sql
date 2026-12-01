-- Per-user usage periods.
--
-- Free accounts renew on the signup day (profiles.created_at, or auth.users.created_at
-- when the profile row has no timestamp). Premium accounts renew on the day premium
-- began: the store purchase time recorded by report_store_premium / the RevenueCat
-- webhook, or the moment an admin gift becomes active. A new premium spell starts
-- a new period that day. The anchor day is a calendar day in the user's timezone.
-- A 31st (and any day the month does not have) falls on that month's last day.
--
-- Old app builds keep calling the same RPCs. my_recording_usage still takes
-- p_period_start and ignores it, so a calendar-month timestamp from an old build
-- cannot move the window. report_store_premium gains an optional p_started_at;
-- a call that only sends p_plan still works.
--
-- The client may fill premium_started_at only while it is empty. Repeating the
-- report cannot restart the allowance. A later INITIAL_PURCHASE webhook, or a
-- new admin gift while the account is not store Pro, moves the anchor forward.
--
-- Apply this before the matching app update and before deploying
-- process-recording and admin-push. Do not put secrets in this file.

alter table public.profiles
  add column if not exists premium_started_at timestamptz;

comment on column public.profiles.premium_started_at is
  'Start of the current premium spell. Usage periods for Pro renew on this calendar day.';

revoke update (premium_started_at) on table public.profiles from anon, authenticated;

create or replace function private.local_anniversary(
  p_year integer,
  p_month integer,
  p_day integer
)
returns timestamp
language sql
immutable
set search_path = ''
as $$
  select make_timestamp(
    p_year,
    p_month,
    least(
      p_day,
      extract(day from (make_date(p_year, p_month, 1) + interval '1 month' - interval '1 day'))::integer
    ),
    0,
    0,
    0::double precision
  );
$$;

revoke all on function private.local_anniversary(integer, integer, integer) from public, anon, authenticated;

-- Local midnight of the anchor day through the next one. p_now is the instant
-- the period must contain. The returned end is the following renewal.
create or replace function private.anchored_period(
  p_anchor timestamptz,
  p_zone text,
  p_now timestamptz
)
returns table (period_start timestamptz, period_end timestamptz)
language plpgsql
stable
set search_path = ''
as $$
declare
  zone text := coalesce(nullif(btrim(coalesce(p_zone, '')), ''), 'UTC');
  anchor_at timestamptz := coalesce(p_anchor, p_now, now());
  moment timestamptz := coalesce(p_now, now());
  local_anchor timestamp;
  local_now timestamp;
  anchor_day integer;
  y integer;
  m integer;
  candidate timestamp;
  next_local timestamp;
  anchor_midnight timestamp;
begin
  begin
    local_anchor := anchor_at at time zone zone;
    local_now := moment at time zone zone;
  exception
    when invalid_parameter_value then
      zone := 'UTC';
      local_anchor := anchor_at at time zone 'UTC';
      local_now := moment at time zone 'UTC';
  end;

  anchor_day := extract(day from local_anchor)::integer;
  y := extract(year from local_now)::integer;
  m := extract(month from local_now)::integer;
  candidate := private.local_anniversary(y, m, anchor_day);

  if local_now < candidate then
    if m = 1 then
      y := y - 1;
      m := 12;
    else
      m := m - 1;
    end if;
    candidate := private.local_anniversary(y, m, anchor_day);
  end if;

  anchor_midnight := date_trunc('day', local_anchor);
  if candidate < anchor_midnight then
    candidate := anchor_midnight;
    y := extract(year from candidate)::integer;
    m := extract(month from candidate)::integer;
  end if;

  if m = 12 then
    y := y + 1;
    m := 1;
  else
    m := m + 1;
  end if;
  next_local := private.local_anniversary(y, m, anchor_day);

  period_start := candidate at time zone zone;
  period_end := next_local at time zone zone;
  return next;
end;
$$;

revoke all on function private.anchored_period(timestamptz, text, timestamptz) from public, anon, authenticated;

-- p_is_pro true: caller already decided (RevenueCat). false: still honor an
-- active gift. null: gift or the presence flag, which is what the admin list
-- and the usage card can see.
create or replace function private.usage_anchor(p_user_id uuid, p_is_pro boolean)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  signup timestamptz;
  premium timestamptz;
  gift timestamptz;
  store boolean := false;
  is_premium boolean;
begin
  if p_user_id is null then
    return now();
  end if;

  select p.created_at, p.premium_started_at, p.pro_override_until
    into signup, premium, gift
  from public.profiles as p
  where p.id = p_user_id;

  if signup is null then
    select u.created_at into signup from auth.users as u where u.id = p_user_id;
  end if;

  if p_is_pro is null then
    select coalesce(up.store_is_pro, false) into store
    from public.user_presence as up
    where up.user_id = p_user_id;
  end if;

  is_premium := case
    when p_is_pro is true then true
    when p_is_pro is false then gift is not null and gift > now()
    else (gift is not null and gift > now()) or coalesce(store, false)
  end;

  if is_premium then
    return coalesce(premium, signup, now());
  end if;
  return coalesce(signup, now());
end;
$$;

revoke all on function private.usage_anchor(uuid, boolean) from public, anon, authenticated;

create or replace function private.user_period_start(p_user_id uuid, p_zone text)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select ap.period_start
  from private.anchored_period(private.usage_anchor(p_user_id, null), p_zone, now()) as ap;
$$;

revoke all on function private.user_period_start(uuid, text) from public, anon, authenticated;

create or replace function public.usage_period_start(
  p_user_id uuid,
  p_time_zone text,
  p_is_pro boolean
)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select ap.period_start
  from private.anchored_period(private.usage_anchor(p_user_id, p_is_pro), p_time_zone, now()) as ap;
$$;

revoke all on function public.usage_period_start(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.usage_period_start(uuid, text, boolean) to service_role;

create or replace function public.my_usage_period()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  zone text;
  anchor timestamptz;
  bounds record;
begin
  if uid is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;

  select coalesce(nullif(btrim(p.timezone), ''), 'UTC') into zone
  from public.profiles as p
  where p.id = uid;
  zone := coalesce(zone, 'UTC');
  anchor := private.usage_anchor(uid, null);
  select ap.period_start, ap.period_end into bounds
  from private.anchored_period(anchor, zone, now()) as ap;

  return jsonb_build_object(
    'anchor_at', anchor,
    'period_start', bounds.period_start,
    'resets_at', bounds.period_end
  );
end;
$$;

revoke all on function public.my_usage_period() from public, anon;
grant execute on function public.my_usage_period() to authenticated;

-- Fill an empty anchor, or move it forward when a trusted caller says this
-- purchase is a new spell (RevenueCat INITIAL_PURCHASE). A repeat report
-- leaves an existing anchor where it is.
create or replace function private.apply_premium_anchor(
  p_user_id uuid,
  p_started_at timestamptz,
  p_reset boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_anchor timestamptz;
  started timestamptz;
begin
  if p_user_id is null then
    return;
  end if;

  if p_reset then
    started := coalesce(p_started_at, now());
  elsif p_started_at is null then
    return;
  else
    started := p_started_at;
  end if;

  if started > now() + interval '5 minutes' then
    started := now();
  end if;
  if started < timestamptz '2000-01-01T00:00:00Z' then
    return;
  end if;

  select p.premium_started_at into current_anchor
  from public.profiles as p
  where p.id = p_user_id
  for update;

  if not found then
    return;
  end if;

  if current_anchor is null or (p_reset and started > current_anchor + interval '1 day') then
    update public.profiles
      set premium_started_at = started
      where id = p_user_id;
  end if;
end;
$$;

revoke all on function private.apply_premium_anchor(uuid, timestamptz, boolean) from public, anon, authenticated;

create or replace function public.note_premium_anchor(
  p_user_id uuid,
  p_started_at timestamptz,
  p_reset boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.apply_premium_anchor(p_user_id, p_started_at, coalesce(p_reset, false));
end;
$$;

revoke all on function public.note_premium_anchor(uuid, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.note_premium_anchor(uuid, timestamptz, boolean) to service_role;

-- A gift that newly becomes active starts a premium period that day, unless
-- the account is already store Pro (that spell already has its own anchor).
create or replace function private.stamp_premium_anchor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  was_gift boolean;
  now_gift boolean;
  store_pro boolean := false;
begin
  if tg_op = 'INSERT' then
    was_gift := false;
  else
    was_gift := old.pro_override_until is not null and old.pro_override_until > now();
  end if;
  now_gift := new.pro_override_until is not null and new.pro_override_until > now();

  if now_gift and not was_gift then
    select coalesce(up.store_is_pro, false) into store_pro
    from public.user_presence as up
    where up.user_id = new.id;
    if not coalesce(store_pro, false) then
      new.premium_started_at := now();
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.stamp_premium_anchor() from public, anon, authenticated;

drop trigger if exists profiles_stamp_premium_anchor on public.profiles;
create trigger profiles_stamp_premium_anchor
  before insert or update of pro_override_until on public.profiles
  for each row
  execute function private.stamp_premium_anchor();

-- Two overloads, not one function with a default. PostgREST would otherwise
-- treat a one-argument call as ambiguous, and old builds only send p_plan.
create or replace function public.report_store_premium(
  p_plan text,
  p_started_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  plan text := lower(btrim(coalesce(p_plan, '')));
  email text;
  username text;
  display_name text;
begin
  if uid is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if plan not in ('monthly', 'yearly') then
    raise exception 'PLAN_INVALID' using errcode = '22023';
  end if;

  perform private.apply_premium_anchor(uid, p_started_at, false);

  select u.email into email from auth.users as u where u.id = uid;
  select p.username, p.display_name into username, display_name
  from public.profiles as p
  where p.id = uid;

  perform private.post_admin_push(
    jsonb_build_object(
      'kind', 'premium',
      'source', 'store',
      'userId', uid,
      'email', email,
      'username', username,
      'displayName', display_name,
      'plan', plan
    )
  );
end;
$$;

revoke all on function public.report_store_premium(text, timestamptz) from public, anon;
grant execute on function public.report_store_premium(text, timestamptz) to authenticated;

create or replace function public.report_store_premium(p_plan text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.report_store_premium(p_plan, null::timestamptz);
end;
$$;

revoke all on function public.report_store_premium(text) from public, anon;
grant execute on function public.report_store_premium(text) to authenticated;

-- Free month window follows the signup anchor. Pro, including a gift the
-- caller forgot to pass, follows the premium anchor. Same arguments as before.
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
  limits jsonb;
begin
  if p_user_id is null or p_recording_id is null then
    raise exception 'recording required';
  end if;

  perform 1 from public.profiles where id = p_user_id for update;

  if exists (select 1 from public.recording_credits where recording_id = p_recording_id) then
    return jsonb_build_object('allowed', false, 'reason', 'repeat');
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
  end if;
  month_limit := case when not effective_pro and ever_count < 3 then null else plan_limit end;

  if month_limit is not null and month_count >= month_limit then
    return jsonb_build_object(
      'allowed', false,
      'reason', case when effective_pro then 'pro_month' else 'month' end,
      'count', month_count,
      'limit', month_limit
    );
  end if;

  insert into public.recording_credits (recording_id, user_id) values (p_recording_id, p_user_id);

  return jsonb_build_object(
    'allowed', true,
    'reason', null,
    'count', month_count + 1,
    'limit', plan_limit
  );
end;
$$;

revoke all on function public.reserve_recording_credit(uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.reserve_recording_credit(uuid, uuid, boolean, text) to service_role;

-- Older process-recording builds pass a calendar p_period_start. The window
-- is computed here so that timestamp no longer decides the allowance.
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
    return jsonb_build_object('allowed', true, 'reason', null, 'is_pro', true, 'gift', gifted);
  end if;

  select count(*) into ever_count
  from public.recordings
  where user_id = p_user_id
    and status <> 'failed'
    and id <> p_recording_id;

  if ever_count < 3 then
    return jsonb_build_object('allowed', true, 'reason', null, 'count', ever_count, 'grace', true, 'is_pro', false);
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
    return jsonb_build_object('allowed', true, 'reason', null, 'count', ever_count, 'limit', null, 'is_pro', false);
  end if;

  select coalesce(nullif(btrim(timezone), ''), 'UTC') into user_zone
  from public.profiles
  where id = p_user_id;

  select count(*) into month_count
  from public.recordings
  where user_id = p_user_id
    and status <> 'failed'
    and id <> p_recording_id
    and created_at >= public.usage_period_start(p_user_id, coalesce(user_zone, 'UTC'), false);

  if month_count >= free_limit then
    return jsonb_build_object('allowed', false, 'reason', 'month', 'count', month_count, 'limit', free_limit, 'is_pro', false);
  end if;

  return jsonb_build_object('allowed', true, 'reason', null, 'count', month_count, 'limit', free_limit, 'is_pro', false);
end;
$$;

revoke all on function public.reserve_monthly_credit(uuid, uuid, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.reserve_monthly_credit(uuid, uuid, boolean, timestamptz) to service_role;

-- p_period_start stays in the signature for old builds and is not used.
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

  select value into limits from public.app_settings where key = 'free_limits';
  if limits is null or not (limits ? 'free_recordings_per_month') then
    free_limit := 25;
  elsif jsonb_typeof(limits -> 'free_recordings_per_month') = 'null' then
    free_limit := null;
  else
    free_limit := (limits ->> 'free_recordings_per_month')::integer;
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
    'resets_at', period -> 'resets_at'
  );
end;
$$;

revoke all on function public.my_recording_usage(timestamptz) from public, anon;
grant execute on function public.my_recording_usage(timestamptz) to authenticated;

create or replace function public.admin_active_users(p_within_seconds integer default 180)
returns table (
  id uuid,
  email text,
  username text,
  display_name text,
  platform text,
  last_seen_at timestamptz,
  pro_override_until timestamptz,
  pro_override_plan text,
  store_is_pro boolean,
  completed_ever bigint,
  completed_month bigint,
  free_month_limit integer,
  pro_month_limit integer,
  trial_limit integer
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  window_seconds integer := least(greatest(coalesce(p_within_seconds, 180), 60), 600);
  free_limit integer;
begin
  if not public.is_admin() then
    raise exception 'NOT_ADMIN' using errcode = '42501';
  end if;

  free_limit := private.free_month_limit();

  return query
  select
    u.id,
    u.email::text,
    p.username,
    p.display_name,
    presence.platform,
    presence.last_seen_at,
    p.pro_override_until,
    p.pro_override_plan,
    coalesce(presence.store_is_pro, false),
    coalesce(activity.completed_ever, 0)::bigint,
    coalesce(activity.completed_month, 0)::bigint,
    free_limit,
    300,
    3
  from public.user_presence presence
  join auth.users u on u.id = presence.user_id
  left join public.profiles p on p.id = u.id
  left join lateral (
    select
      count(*) filter (where r.status <> 'failed')::bigint as completed_ever,
      count(*) filter (
        where r.status <> 'failed'
          and r.created_at >= private.user_period_start(u.id, p.timezone)
      )::bigint as completed_month
    from public.recordings r
    where r.user_id = u.id
  ) activity on true
  where presence.last_seen_at >= now() - make_interval(secs => window_seconds)
  order by presence.last_seen_at desc
  limit 100;
end;
$$;

revoke all on function public.admin_active_users(integer) from public, anon;
grant execute on function public.admin_active_users(integer) to authenticated;

create or replace function public.admin_recent_users(
  p_search text,
  p_limit integer,
  p_offset integer
)
returns table (
  id uuid,
  email text,
  username text,
  display_name text,
  locale text,
  created_at timestamptz,
  last_activity timestamptz,
  recording_count bigint,
  pro_override_until timestamptz,
  pro_override_plan text,
  store_is_pro boolean,
  completed_ever bigint,
  completed_month bigint,
  free_month_limit integer,
  pro_month_limit integer,
  trial_limit integer
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 40), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_query text := nullif(replace(replace(btrim(coalesce(p_search, '')), '%', ''), '_', ''), '');
  free_limit integer;
begin
  if not public.is_admin() then
    raise exception 'NOT_ADMIN' using errcode = '42501';
  end if;

  free_limit := private.free_month_limit();

  return query
  select
    u.id,
    u.email::text,
    p.username,
    p.display_name,
    p.locale,
    u.created_at,
    greatest(p.updated_at, activity.last_recording) as last_activity,
    coalesce(activity.recording_count, 0)::bigint as recording_count,
    p.pro_override_until,
    p.pro_override_plan,
    coalesce(presence.store_is_pro, false),
    coalesce(activity.completed_ever, 0)::bigint,
    coalesce(activity.completed_month, 0)::bigint,
    free_limit,
    300,
    3
  from auth.users u
  left join public.profiles p on p.id = u.id
  left join public.user_presence presence on presence.user_id = u.id
  left join lateral (
    select
      count(*)::bigint as recording_count,
      max(r.created_at) as last_recording,
      count(*) filter (where r.status <> 'failed')::bigint as completed_ever,
      count(*) filter (
        where r.status <> 'failed'
          and r.created_at >= private.user_period_start(u.id, p.timezone)
      )::bigint as completed_month
    from public.recordings r
    where r.user_id = u.id
  ) activity on true
  where v_query is null
    or coalesce(u.email, '') ilike '%' || v_query || '%'
    or coalesce(p.username, '') ilike '%' || v_query || '%'
    or coalesce(p.display_name, '') ilike '%' || v_query || '%'
  order by u.created_at desc
  limit v_limit
  offset v_offset;
end;
$$;

revoke all on function public.admin_recent_users(text, integer, integer) from public, anon;
grant execute on function public.admin_recent_users(text, integer, integer) to authenticated;
