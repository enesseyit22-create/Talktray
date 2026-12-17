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

/** Words a free account may keep in one long text. Longer stories and books are Pro. */
export const FREE_LONG_TEXT_WORDS = 300;

export function longTextOverLimit(words: number, isPro: boolean): boolean {
  return !isPro && words > FREE_LONG_TEXT_WORDS;
}

export function isLongTextMode(value: unknown): value is LongTextMode {
  return typeof value === 'string' && (LONG_TEXT_MODES as readonly string[]).includes(value);
}
