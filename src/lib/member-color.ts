export type MemberTone = {
  ink: string;
  onInk: string;
  tile: string;
};

/** A full shared list holds 10 people, so the palette has one color each. */
const PALETTE: MemberTone[] = [
  { ink: '#5B4FE0', onInk: '#FFFFFF', tile: '#E7E4FF' },
  { ink: '#E2547A', onInk: '#FFFFFF', tile: '#FDE4EC' },
  { ink: '#1C9B62', onInk: '#FFFFFF', tile: '#DDF6EA' },
  { ink: '#2F6FE0', onInk: '#FFFFFF', tile: '#E3EEFF' },
  { ink: '#E07A2F', onInk: '#FFFFFF', tile: '#FFE8D8' },
  { ink: '#8D3EC4', onInk: '#FFFFFF', tile: '#F3E8FF' },
  { ink: '#0C8C96', onInk: '#FFFFFF', tile: '#D9F4F6' },
  { ink: '#D13A3A', onInk: '#FFFFFF', tile: '#FDE4E4' },
  { ink: '#C49A12', onInk: '#FFFFFF', tile: '#FFF3D6' },
  { ink: '#3D5A80', onInk: '#FFFFFF', tile: '#E4EAF2' },
];

export function memberTone(id: string | null | undefined): MemberTone {
  return PALETTE[toneIndex(id)]!;
}

/**
 * One color per person on the same list. A hash picks the starting swatch, and
 * a collision walks forward so Ayşe and Mehmet are not the same gold.
 */
export function assignMemberTones(ids: readonly string[]): Map<string, MemberTone> {
  const used = new Set<number>();
  const tones = new Map<string, MemberTone>();
  for (const id of [...ids].sort()) {
    let index = toneIndex(id);
    let guard = 0;
    while (used.has(index) && guard < PALETTE.length) {
      index = (index + 1) % PALETTE.length;
      guard += 1;
    }
    used.add(index);
    tones.set(id, PALETTE[index]!);
  }
  return tones;
}

function toneIndex(id: string | null | undefined): number {
  const key = (id ?? '').trim() || '?';
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % PALETTE.length;
}

/** First letter of the first two words. A single name stays one letter. */
export function memberInitials(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 2);
  const letters = parts.map((part) => Array.from(part)[0] ?? '').join('');
  const upper = letters.toLocaleUpperCase();
  return upper || '?';
}
