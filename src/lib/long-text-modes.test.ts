import { describe, expect, it } from 'vitest';

import { fallbackTitle, letterCount, lettersLeft, longTextOverLimit, parseDrafts } from './long-text-modes';

describe('long-text letters', () => {
  it('counts letters, not spaces', () => {
    expect(letterCount(' a b\nç ')).toBe(3);
    expect(letterCount('')).toBe(0);
  });

  it('shares one lifetime pool for free accounts', () => {
    expect(longTextOverLimit(100, 2900, 3000, false)).toBe(false);
    expect(longTextOverLimit(101, 2900, 3000, false)).toBe(true);
    expect(longTextOverLimit(99999, 2900, 3000, true)).toBe(false);
    expect(longTextOverLimit(99999, 0, null, false)).toBe(false);
    expect(lettersLeft(3200, 3000)).toBe(0);
  });

  it('makes a title when only one letter was written', () => {
    expect(fallbackTitle('a', 'Hikâye')).toBe('a');
    expect(fallbackTitle('', 'Hikâye')).toBe('Hikâye');
    expect(fallbackTitle('x '.repeat(40), 'H').endsWith('…')).toBe(true);
  });

  it('reads stored drafts and ignores junk', () => {
    const drafts = parseDrafts({ story: { title: 'A', body: 'B' }, book: 5 });
    expect(drafts.story).toEqual({ title: 'A', body: 'B' });
    expect(drafts.book).toEqual({ title: '', body: '' });
  });
});
