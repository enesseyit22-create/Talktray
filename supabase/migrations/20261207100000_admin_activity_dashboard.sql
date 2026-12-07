-- Hour buckets of app use. One row per user per hour the app was open in the foreground.
-- Lets the admin screen show who opened the app today / per day, not only who recorded.
create table if not exists public.user_activity_hours (
  user_id uuid not null references auth.users (id) on delete cascade,
  hour timestamptz not null,
  platform text,
  primary key (user_id, hour)
);
create index if not exists user_activity_hours_hour_idx on public.user_activity_hours (hour);
alter table public.user_activity_hours enable row level security;
revoke all on public.user_activity_hours from anon, authenticated;

-- Backfill from what we already know.
insert into public.user_activity_hours (user_id, hour, platform)
select r.user_id, date_trunc('hour', r.created_at), null from public.recordings r
on conflict do nothing;
insert into public.user_activity_hours (user_id, hour, platform)
select p.user_id, date_trunc('hour', p.last_seen_at), p.platform from public.user_presence p where p.last_seen_at is not null
on conflict do nothing;
insert into public.user_activity_hours (user_id, hour, platform)
select u.id, date_trunc('hour', u.last_sign_in_at), null from auth.users u where u.last_sign_in_at is not null
on conflict do nothing;

create or replace function public.touch_presence(p_platform text)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare
  uid uuid := auth.uid();
  platform text := lower(btrim(coalesce(p_platform, '')));
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if platform not in ('ios', 'android', 'web') then
    platform := 'web';
  end if;
  insert into public.user_presence (user_id, last_seen_at, platform)
  values (uid, now(), platform)
  on conflict (user_id) do update set last_seen_at = now(), platform = excluded.platform;
  insert into public.user_activity_hours (user_id, hour, platform)
  values (uid, date_trunc('hour', now()), platform)
  on conflict (user_id, hour) do nothing;
end;
$function$;

create or replace function public.touch_presence(p_platform text, p_store_pro boolean)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare
  uid uuid := auth.uid();
  platform text := lower(btrim(coalesce(p_platform, '')));
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if platform not in ('ios', 'android', 'web') then
    platform := 'web';
  end if;
  insert into public.user_presence (user_id, last_seen_at, platform, store_is_pro)
  values (uid, now(), platform, coalesce(p_store_pro, false))
  on conflict (user_id) do update
    set last_seen_at = now(), platform = excluded.platform, store_is_pro = excluded.store_is_pro;
  insert into public.user_activity_hours (user_id, hour, platform)
  values (uid, date_trunc('hour', now()), platform)
  on conflict (user_id, hour) do nothing;
end;
$function$;

-- One call for the whole admin dashboard. Days are counted in the admin's own time zone.
create or replace function public.admin_dashboard(p_tz text default 'Europe/Istanbul')
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare
  tz text := coalesce(nullif(btrim(p_tz), ''), 'Europe/Istanbul');
  day_start timestamptz;
  result jsonb;
begin
  if not public.is_admin() then
    raise exception 'NOT_ADMIN' using errcode = '42501';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = tz) then
    tz := 'Europe/Istanbul';
  end if;
  day_start := date_trunc('day', now() at time zone tz) at time zone tz;

  with days as (
    select generate_series(0, 13) as back
  ), bounds as (
    select back,
      ((date_trunc('day', now() at time zone tz) - make_interval(days => back)) at time zone tz) as d_start,
      ((date_trunc('day', now() at time zone tz) - make_interval(days => back - 1)) at time zone tz) as d_end
    from days
  ), daily as (
    select b.back, b.d_start,
      (select count(distinct a.user_id) from public.user_activity_hours a where a.hour >= date_trunc('hour', b.d_start) and a.hour < b.d_end) as opened,
      (select count(distinct r.user_id) from public.recordings r where r.created_at >= b.d_start and r.created_at < b.d_end and r.status <> 'failed') as recorders,
      (select count(*) from public.recordings r where r.created_at >= b.d_start and r.created_at < b.d_end and r.status <> 'failed') as recordings,
      (select count(*) from auth.users u where u.created_at >= b.d_start and u.created_at < b.d_end) as signups
    from bounds b
  )
  select jsonb_build_object(
    'generated_at', now(),
    'time_zone', tz,
    'online_now', (select count(*) from public.user_presence where last_seen_at >= now() - interval '150 seconds'),
    'today', jsonb_build_object(
      'opened', (select count(distinct user_id) from public.user_activity_hours where hour >= date_trunc('hour', day_start)),
      'recorders', (select count(distinct user_id) from public.recordings where created_at >= day_start and status <> 'failed'),
      'recordings', (select count(*) from public.recordings where created_at >= day_start and status <> 'failed'),
      'signups', (select count(*) from auth.users where created_at >= day_start),
      'items', (select count(*) from public.items where created_at >= day_start),
      'failures', (select count(*) from public.recordings where created_at >= day_start and status = 'failed')
    ),
    'opened_7d', (select count(distinct user_id) from public.user_activity_hours where hour >= now() - interval '7 days'),
    'opened_14d', (select count(distinct user_id) from public.user_activity_hours where hour >= now() - interval '14 days'),
    'opened_30d', (select count(distinct user_id) from public.user_activity_hours where hour >= now() - interval '30 days'),
    'recorders_7d', (select count(distinct user_id) from public.recordings where created_at >= now() - interval '7 days' and status <> 'failed'),
    'platforms_7d', (
      select coalesce(jsonb_object_agg(platform, n), '{}'::jsonb) from (
        select coalesce(p.platform, 'unknown') as platform, count(*) as n
        from public.user_presence p
        where p.last_seen_at >= now() - interval '7 days'
        group by 1
      ) x
    ),
    'users_total', (select count(*) from auth.users),
    'signups_7d', (select count(*) from auth.users where created_at >= now() - interval '7 days'),
    'pro_total', (
      select count(*) from public.profiles pr
      left join public.user_presence up on up.user_id = pr.id
      where (pr.pro_override_until is not null and pr.pro_override_until > now()) or coalesce(up.store_is_pro, false)
    ),
    'recordings_total', (select count(*) from public.recordings where status <> 'failed'),
    'failures_24h', (select count(*) from public.recordings where status = 'failed' and created_at >= now() - interval '24 hours'),
    'items_by_type', (
      select coalesce(jsonb_object_agg(type, n), '{}'::jsonb) from (select type, count(*) as n from public.items group by type) c
    ),
    'daily', (
      select jsonb_agg(jsonb_build_object(
        'day', to_char(d.d_start at time zone tz, 'YYYY-MM-DD'),
        'opened', d.opened, 'recorders', d.recorders, 'recordings', d.recordings, 'signups', d.signups
      ) order by d.back desc)
      from daily d
    )
  ) into result;
  return result;
end;
$function$;

revoke all on function public.admin_dashboard(text) from public, anon;
grant execute on function public.admin_dashboard(text) to authenticated;
