import { describe, expect, it } from 'vitest';

import { assignMemberTones, memberInitials, memberTone } from './member-color';

describe('member tones', () => {
  it('keeps one color for a person and can tell people apart', () => {
    expect(memberTone('user-ayse')).toEqual(memberTone('user-ayse'));
    const inks = ['ayse', 'mehmet', 'elif', 'noah', 'mia', 'lena', 'max', 'sofia', 'luca', 'sara'].map(
      (id) => memberTone(id).ink,
    );
    expect(new Set(inks).size).toBeGreaterThan(1);
  });

  it('gives every person on one list a different color', () => {
    const ids = ['ayse', 'mehmet', 'elif', 'noah', 'mia', 'lena', 'max', 'sofia', 'luca', 'sara'];
    const tones = assignMemberTones(ids);
    expect(new Set(ids.map((id) => tones.get(id)?.ink)).size).toBe(ids.length);
    expect(assignMemberTones(ids).get('mehmet')).toEqual(tones.get('mehmet'));
  });

  it('falls back when the id is missing', () => {
    expect(memberTone('')).toEqual(memberTone(null));
    expect(memberTone('  ').ink).toBe(memberTone('?').ink);
  });
});

describe('member initials', () => {
  it('uses the first letter of each of the first two words', () => {
    expect(memberInitials('Ayşe Yılmaz')).toBe('AY');
    expect(memberInitials('mehmet')).toBe('M');
    expect(memberInitials('  Elif   Nur  Demir ')).toBe('EN');
  });

  it('uses a question mark when there is no name', () => {
    expect(memberInitials('')).toBe('?');
    expect(memberInitials(null)).toBe('?');
    expect(memberInitials('   ')).toBe('?');
  });
});
