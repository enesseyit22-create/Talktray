import { describe, expect, it } from 'vitest';

import { classifyCircleError } from '@/lib/circle-error';

describe('classifyCircleError', () => {
  it('separates a missing code from a network failure', () => {
    expect(classifyCircleError({ code: 'P0002', message: 'invite not found' })).toBe('notFound');
    expect(classifyCircleError(new TypeError('Network request failed'))).toBe('network');
    expect(classifyCircleError({ code: 'P0001', message: 'too many members' })).toBe('full');
  });
});