-- Remote switch and unit ids for the full-screen (interstitial) ad.
insert into public.app_settings (key, value)
values ('ad_config', jsonb_build_object(
  'interstitial_enabled', true,
  'interstitial_android', 'ca-app-pub-5646915087753538/8341542214',
  'interstitial_ios', 'ca-app-pub-5646915087753538/9766304526',
  'every_breaks', 3,
  'min_minutes', 4,
  'daily_cap', 4,
  'grace_hours', 24
))
on conflict (key) do update set value = excluded.value;

drop policy if exists app_settings_select_public on public.app_settings;
create policy app_settings_select_public on public.app_settings
  for select to authenticated
  using (key in ('free_limits', 'ad_config'));
