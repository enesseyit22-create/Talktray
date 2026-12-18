/** Starting points for a long text. Only the title, placeholder and hint change; it stays one note. */
export const LONG_TEXT_MODES = ['story', 'book', 'diary', 'letter', 'meeting', 'free'] as const;
export type LongTextMode = (typeof LONG_TEXT_MODES)[number];

export const LONG_TEXT_EMOJI: Record<LongTextMode, string> = {
  story: '📖',
  book: '📚',
  diary: '📔',
  letter: '✉️',
  meeting: '🗂️',
  free: '✍️',
};

/** Letters, not spaces: "harf" is what the user counts, and spacing should not cost anything. */
export function letterCount(text: string): number {
  return Array.from(text.replace(/\s+/g, '')).length;
}

/**
 * Free accounts share one lifetime pool of letters across every long-text kind.
 * `used` is what earlier saves already spent; `count` is what this save would add.
 */
export function longTextOverLimit(count: number, used: number, limit: number | null, isPro: boolean): boolean {
  if (isPro || limit == null) return false;
  return used + count > limit;
}

export function lettersLeft(used: number, limit: number | null): number | null {
  return limit == null ? null : Math.max(0, limit - used);
}

/** A title for a note saved without one: its first line, cut at a word, or the kind's name. */
export function fallbackTitle(body: string, kindName: string): string {
  const first = body.trim().split(/\n/)[0]?.trim() ?? '';
  if (!first) return kindName;
  if (first.length <= 48) return first;
  const cut = first.slice(0, 48);
  const space = cut.lastIndexOf(' ');
  return `${(space > 20 ? cut.slice(0, space) : cut).trim()}…`;
}

export type LongTextDraft = { title: string; body: string };
export type LongTextDrafts = Record<LongTextMode, LongTextDraft>;

export function emptyDrafts(): LongTextDrafts {
  return Object.fromEntries(LONG_TEXT_MODES.map((key) => [key, { title: '', body: '' }])) as LongTextDrafts;
}

/** Reads stored drafts, ignoring anything malformed. */
export function parseDrafts(value: unknown): LongTextDrafts {
  const drafts = emptyDrafts();
  if (!value || typeof value !== 'object') return drafts;
  for (const key of LONG_TEXT_MODES) {
    const entry = (value as Record<string, unknown>)[key];
    if (entry && typeof entry === 'object') {
      const { title, body } = entry as Record<string, unknown>;
      drafts[key] = { title: typeof title === 'string' ? title : '', body: typeof body === 'string' ? body : '' };
    }
  }
  return drafts;
}

export function isLongTextMode(value: unknown): value is LongTextMode {
  return typeof value === 'string' && (LONG_TEXT_MODES as readonly string[]).includes(value);
}
