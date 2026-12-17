-- Free long-text allowance: one lifetime pool of letters shared by every long-text kind.
-- The counter only grows (deleting a text does not give letters back) and only the RPC writes it.

create table if not exists public.long_text_usage (
  user_id uuid primary key references auth.users (id) on delete cascade,
  chars integer not null default 0 check (chars >= 0),
  updated_at timestamptz not null default now()
);

alter table public.long_text_usage enable row level security;

drop policy if exists long_text_usage_select_own on public.long_text_usage;
create policy long_text_usage_select_own on public.long_text_usage
  for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.add_long_text_chars(p_chars integer)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_total integer;
begin
  if auth.uid() is null then
    raise exception 'NOT_SIGNED_IN' using errcode = '42501';
  end if;
  insert into public.long_text_usage (user_id, chars, updated_at)
  values (auth.uid(), greatest(coalesce(p_chars, 0), 0), now())
  on conflict (user_id) do update
    set chars = public.long_text_usage.chars + greatest(coalesce(p_chars, 0), 0),
        updated_at = now()
  returning chars into v_total;
  return v_total;
end;
$$;

revoke all on function public.add_long_text_chars(integer) from public, anon;
grant execute on function public.add_long_text_chars(integer) to authenticated;

-- The limit itself lives with the other free limits so the admin screen can change it.
update public.app_settings
set value = value || jsonb_build_object('free_long_text_chars', 3000)
where key = 'free_limits' and not (value ? 'free_long_text_chars');

create or replace function public.admin_set_free_limits(p jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  current jsonb;
  v_next jsonb;
  keys text[] := array[
    'free_recordings_per_day',
    'free_recordings_per_month',
    'free_max_seconds_per_recording',
    'free_max_items',
    'free_long_text_chars'
  ];
  k text;
  raw text;
begin
  if not public.is_admin() then
    raise exception 'NOT_ADMIN' using errcode = '42501';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'INVALID_LIMITS';
  end if;

  select value into current
  from public.app_settings
  where key = 'free_limits';
  v_next := coalesce(current, '{}'::jsonb);

  foreach k in array keys loop
    if not (p ? k) then
      continue;
    end if;
    if jsonb_typeof(p -> k) = 'null' then
      v_next := jsonb_set(v_next, array[k], 'null'::jsonb, true);
      continue;
    end if;
    raw := p ->> k;
    if raw is null or raw !~ '^[0-9]+$' then
      raise exception 'INVALID_LIMITS';
    end if;
    v_next := jsonb_set(v_next, array[k], to_jsonb(raw::integer), true);
  end loop;

  insert into public.app_settings (key, value, updated_at, updated_by)
  values ('free_limits', v_next, now(), auth.uid())
  on conflict (key) do update
    set value = excluded.value,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by;

  return v_next;
end;
$$;

revoke all on function public.admin_set_free_limits(jsonb) from public, anon;
grant execute on function public.admin_set_free_limits(jsonb) to authenticated;
