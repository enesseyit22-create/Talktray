import { classifyCircleError } from '@/lib/circle-error';
import { supabase } from '@/lib/supabase';
import { normalizeInviteCode } from '@/services/shared-lists';

export { classifyCircleError };

export type Circle = {
  id: string;
  name: string;
  emoji: string;
  ownerId: string;
  inviteCode: string;
};

export type CircleMember = {
  userId: string;
  displayName: string;
};

export type CircleList = {
  id: string;
  name: string;
};

export type CircleBoard = Circle & {
  members: CircleMember[];
  lists: CircleList[];
};

function mapCircle(row: Record<string, unknown>): Circle {
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    emoji: String(row.emoji ?? '👥'),
    ownerId: String(row.owner_id ?? ''),
    inviteCode: String(row.invite_code ?? ''),
  };
}

export async function loadCircles(): Promise<Circle[]> {
  const board = await loadCircleBoard();
  return board;
}

export async function loadCircleBoard(): Promise<CircleBoard[]> {
  const [circles, members, lists] = await Promise.all([
    supabase.from('circles').select('*').order('created_at', { ascending: true }),
    supabase.from('circle_members').select('circle_id, user_id, display_name'),
    supabase.from('shared_lists').select('id, name, circle_id').not('circle_id', 'is', null),
  ]);
  if (circles.error) throw circles.error;
  if (members.error) throw members.error;
  if (lists.error) throw lists.error;
  const people = new Map<string, CircleMember[]>();
  for (const row of members.data ?? []) {
    const circleId = String(row.circle_id);
    const list = people.get(circleId) ?? [];
    list.push({
      userId: String(row.user_id),
      displayName: String(row.display_name ?? '').trim(),
    });
    people.set(circleId, list);
  }
  const listsByCircle = new Map<string, CircleList[]>();
  for (const row of lists.data ?? []) {
    const circleId = String(row.circle_id);
    const list = listsByCircle.get(circleId) ?? [];
    list.push({ id: String(row.id), name: String(row.name ?? '') });
    listsByCircle.set(circleId, list);
  }
  return (circles.data ?? []).map((row) => {
    const circle = mapCircle(row as Record<string, unknown>);
    return {
      ...circle,
      members: people.get(circle.id) ?? [],
      lists: listsByCircle.get(circle.id) ?? [],
    };
  });
}

export async function createCircle(name: string, emoji: string): Promise<Circle> {
  const { data, error } = await supabase.rpc('create_circle', { p_name: name.trim(), p_emoji: emoji.trim() || '👥' });
  if (error) throw error;
  const row = data as Record<string, unknown>;
  return { id: String(row.id), name: String(row.name), emoji: String(row.emoji), ownerId: '', inviteCode: String(row.invite_code) };
}

export async function joinCircle(code: string): Promise<void> {
  const { error } = await supabase.rpc('join_circle', { p_code: normalizeInviteCode(code) });
  if (error) throw error;
}

export async function leaveCircle(id: string): Promise<void> {
  const { error } = await supabase.rpc('leave_circle', { p_circle_id: id });
  if (error) throw error;
}

export async function createCircleList(circleId: string, name: string): Promise<{ id: string }> {
  const { data, error } = await supabase.rpc('create_circle_list', { p_circle_id: circleId, p_name: name });
  if (error) throw error;
  return { id: String((data as { id: string }).id) };
}
