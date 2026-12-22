import { describe, expect, it } from 'vitest';

import { GUEST_DRAFT_MAX_AGE_MS, readGuestDraft } from './guest-draft';

const draft = { recordingId: null, transcript: 'Buy milk', language: 'en', durationMs: 900, items: [], mocked: false, audioUri: null };

describe('guest draft', () => {
  it('comes back after sign-in, until it is too old', () => {
    const raw = JSON.stringify({ savedAt: 1000, draft });
    expect(readGuestDraft(raw, 2000)).toEqual(draft);
    expect(readGuestDraft(raw, 1001 + GUEST_DRAFT_MAX_AGE_MS)).toBeNull();
  });

  it('ignores missing or broken data', () => {
    expect(readGuestDraft(null)).toBeNull();
    expect(readGuestDraft('{')).toBeNull();
    expect(readGuestDraft(JSON.stringify({ savedAt: 1, draft: { items: 'x' } }), 2)).toBeNull();
  });
});
