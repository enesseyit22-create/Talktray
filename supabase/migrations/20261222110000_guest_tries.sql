-- "Try it before you sign up": one short voice take without an account.
-- Nothing the person said is stored. This table only counts tries, so the endpoint cannot be drained.
create table if not exists public.guest_tries (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  device_hash text not null,
  created_at timestamptz not null default now()
);
create index if not exists guest_tries_created_idx on public.guest_tries (created_at);

alter table public.guest_tries enable row level security;
revoke all on public.guest_tries from public, anon, authenticated;

-- True when this try is allowed (and counted). Limits per rolling 24 hours: 3 a phone, 15 a network, 400 in all.
create or replace function public.take_guest_try(p_ip_hash text, p_device_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  since timestamptz := now() - interval '24 hours';
begin
  if coalesce(length(p_ip_hash), 0) < 16 or coalesce(length(p_device_hash), 0) < 16 then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtext('talktray.guest_tries'));
  delete from public.guest_tries where created_at < now() - interval '2 days';
  if (select count(*) from public.guest_tries where created_at > since) >= 400
    or (select count(*) from public.guest_tries where created_at > since and ip_hash = p_ip_hash) >= 15
    or (select count(*) from public.guest_tries where created_at > since and device_hash = p_device_hash) >= 3
  then
    return false;
  end if;
  insert into public.guest_tries (ip_hash, device_hash) values (p_ip_hash, p_device_hash);
  return true;
end;
$$;
revoke all on function public.take_guest_try(text, text) from public, anon, authenticated;
grant execute on function public.take_guest_try(text, text) to service_role;
