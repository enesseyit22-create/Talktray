-- Completing a repeating item and inserting the next occurrence must be one transaction.
-- The client computes the next due time. This function only commits both writes together.
-- security invoker: RLS still limits the row to the signed-in user.

create or replace function public.complete_repeating_item(
  p_item_id uuid,
  p_completed_at timestamptz,
  p_next_id uuid,
  p_next_due timestamptz
)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  current_row public.items%rowtype;
begin
  if p_item_id is null or p_next_id is null or p_completed_at is null then
    raise exception 'item required' using errcode = '22023';
  end if;
  if p_next_id = p_item_id then
    raise exception 'next id must differ' using errcode = '22023';
  end if;

  select * into current_row
  from public.items
  where id = p_item_id
    and user_id = (select auth.uid())
  for update;

  if not found then
    raise exception 'item not found' using errcode = 'P0002';
  end if;
  if current_row.repeat is null or current_row.due_at is null or current_row.completed_at is not null then
    raise exception 'not a repeating open item' using errcode = '22023';
  end if;

  update public.items
  set completed_at = p_completed_at
  where id = p_item_id;

  insert into public.items (
    id,
    user_id,
    recording_id,
    type,
    title,
    notes,
    due_at,
    all_day,
    list_name,
    category,
    reminder_offsets,
    repeat,
    completed_at,
    calendar_event_id,
    notification_id,
    created_at,
    updated_at
  ) values (
    p_next_id,
    current_row.user_id,
    current_row.recording_id,
    current_row.type,
    current_row.title,
    current_row.notes,
    p_next_due,
    current_row.all_day,
    current_row.list_name,
    current_row.category,
    current_row.reminder_offsets,
    current_row.repeat,
    null,
    null,
    null,
    p_completed_at,
    p_completed_at
  );
end;
$$;

revoke all on function public.complete_repeating_item(uuid, timestamptz, uuid, timestamptz) from public, anon;
grant execute on function public.complete_repeating_item(uuid, timestamptz, uuid, timestamptz) to authenticated;
