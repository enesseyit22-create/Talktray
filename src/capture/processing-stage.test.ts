import { describe, expect, it } from 'vitest';

import { LISTENING_STAGE_MS, processingStage } from './processing-stage';

describe('processing stage', () => {
  it('starts on listening and moves to arranging', () => {
    expect(processingStage(0)).toBe('listening');
    expect(processingStage(LISTENING_STAGE_MS - 1)).toBe('listening');
    expect(processingStage(LISTENING_STAGE_MS)).toBe('arranging');
  });

  it('skips listening for typed text', () => {
    expect(processingStage(0, 'text')).toBe('arranging');
  });
});
