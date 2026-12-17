import { describe, expect, it } from 'vitest';

import { looksSilent, whisperLanguage, whisperPrompt } from './stt';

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

describe('silent take detection', () => {
  const prompt = whisperPrompt('tr');

  it('flags the stock phrases Whisper writes for silence', () => {
    expect(looksSilent('Grazie.', [], prompt)).toBe(true);
    expect(looksSilent(' Thank you. ', [], prompt)).toBe(true);
    expect(looksSilent('Altyazı M.K.', [], prompt)).toBe(true);
    expect(looksSilent('...', [], prompt)).toBe(true);
  });

  it('flags a take where every segment is no-speech', () => {
    const segments = [{ no_speech_prob: 0.92, avg_logprob: -1.3 }];
    expect(looksSilent('Bir şey', segments, prompt)).toBe(true);
  });

  it('keeps a short real take that Whisper is only unsure about', () => {
    expect(looksSilent('Süt al.', [{ no_speech_prob: 0.7, avg_logprob: -0.8 }], prompt)).toBe(false);
  });

  it('flags a prompt echo', () => {
    expect(looksSilent(prompt ?? '', [], prompt)).toBe(true);
  });

  it('keeps real requests, including ones that share prompt words', () => {
    expect(looksSilent('Yarın bankayı ara, süt ve ekmek al.', [{ no_speech_prob: 0.02, avg_logprob: -0.2 }], prompt)).toBe(false);
    expect(looksSilent('Cuma günü annemi ara ve hediye al', [], prompt)).toBe(false);
    expect(looksSilent('Teşekkür kartı yaz ve Ayşe’ye gönder', [], prompt)).toBe(false);
  });
});

describe('more stock phrases seen in production', () => {
  it('flags them', () => {
    expect(looksSilent('İzlediğiniz için teşekkür ederim.', [], null)).toBe(true);
    expect(looksSilent('Legenda por Sônia Ruberti', [], null)).toBe(true);
    expect(looksSilent('Thank you. Thank you. Thank you.', [], null)).toBe(true);
  });
  it('keeps a real request that ends with thanks', () => {
    expect(looksSilent('Yarın saat 9 gibi başlayacak, akşam 8 gibi bitecek. Teşekkürler.', [], null)).toBe(false);
  });
});
