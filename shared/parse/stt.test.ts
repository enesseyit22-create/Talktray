import { describe, expect, it } from 'vitest';

import { whisperLanguage, whisperPrompt } from './stt';

describe('whisper language hint', () => {
  it('maps app locales to ISO-639-1 and leaves unknown languages to auto-detect', () => {
    expect(whisperLanguage('tr')).toBe('tr');
    expect(whisperLanguage('en')).toBe('en');
    expect(whisperLanguage('pt-BR')).toBe('pt');
    expect(whisperLanguage('pt-PT')).toBe('pt');
    expect(whisperLanguage('ja')).toBe('ja');
    expect(whisperLanguage('id')).toBe('id');
    expect(whisperLanguage(null)).toBeNull();
    expect(whisperLanguage('zh')).toBeNull();
  });

  it('uses a same-language vocabulary hint and skips the prompt when the language is unknown', () => {
    expect(whisperPrompt('tr')).toContain('hatırlat');
    expect(whisperPrompt('tr')).not.toMatch(/english/i);
    expect(whisperPrompt('en')).toContain('Remind me');
    expect(whisperPrompt('en')).not.toContain('hatırlat');
    expect(whisperPrompt(null)).toBeNull();
    expect(whisperPrompt('zh-Hans')).toBeNull();
  });
});
