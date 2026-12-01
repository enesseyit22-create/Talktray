import { describe, expect, it } from 'vitest';
import { isRecordLink } from './links';
import { normalizeExtraction, parseModelJson } from './normalize';
import { buildExtractionMessages } from './prompt';
import { decideFreeRecording, evaluateQuota, shouldPresentPaywall } from './quota';
import { zonedParts } from './time';

const ctx = { now: new Date('2026-11-11T07:00:00.000Z'), timeZone: 'Europe/Istanbul' };

describe('normalizeExtraction', () => {
  it('strips markdown fences, resolves relative due dates, and drops invalid rows', () => {
    const payload = parseModelJson(`\`\`\`json
{"items":[
  {"type":"reminder","title":"Ara","due_at":"yarın saat 9","notes":null,"list_name":null},
  {"type":"idea","title":"Nope"},
  {"type":"task","title":"  "},
  {"type":"note","title":"Logo","due_at":null,"all_day":false}
]}
\`\`\``);
    const items = normalizeExtraction(payload, ctx);
    expect(items).toHaveLength(2);
    expect(items[0]?.type).toBe('reminder');
    const due = zonedParts(new Date(items[0]?.dueAt ?? ''), 'Europe/Istanbul');
    expect(due).toMatchObject({ day: 12, hour: 9 });
    expect(items[1]).toMatchObject({ type: 'note', title: 'Logo', dueAt: null, allDay: false });
    expect(items[0]?.reminderOffsets).toBeNull();
  });
});

describe('quota', () => {
  it('enforces 25 free recordings and a 1000 pro fair-use cap', () => {
    expect(evaluateQuota(24, false).allowed).toBe(true);
    expect(evaluateQuota(25, false)).toMatchObject({ allowed: false, limit: 25, remaining: 0 });
    expect(evaluateQuota(25, true).allowed).toBe(true);
    expect(evaluateQuota(1000, true)).toMatchObject({ allowed: false, limit: 1000, remaining: 0 });
  });

  it('lets a new free user finish three full recordings before the paywall', () => {
    const tight = {
      free_recordings_per_day: 0,
      free_recordings_per_month: 0,
      free_max_seconds_per_recording: 15,
      free_max_items: 1,
    };
    expect(
      decideFreeRecording({
        isPro: false,
        completedEver: 0,
        completedToday: 0,
        completedMonth: 0,
        durationSeconds: 600,
        itemCount: 40,
        limits: tight,
      }),
    ).toEqual({ allowed: true, reason: null, enforceDurationCap: false });
    expect(shouldPresentPaywall(2, false)).toBe(false);
    expect(shouldPresentPaywall(3, false)).toBe(true);
    expect(shouldPresentPaywall(3, true)).toBe(false);
    expect(
      decideFreeRecording({
        isPro: false,
        completedEver: 25,
        completedToday: 1,
        completedMonth: 25,
        durationSeconds: 10,
        itemCount: 0,
        limits: {
          free_recordings_per_day: null,
          free_recordings_per_month: 25,
          free_max_seconds_per_recording: null,
          free_max_items: null,
        },
      }),
    ).toMatchObject({ allowed: false, reason: 'month' });
  });
});

describe('prompt and links', () => {
  it('tells the model the timezone and to keep Turkish', () => {
    const { system } = buildExtractionMessages({
      transcript: 'yarın ara',
      nowIso: '2026-11-11T10:00:00+03:00',
      utcOffset: '+03:00',
      timeZone: 'Europe/Istanbul',
      locale: 'tr',
    });
    expect(system).toContain('Europe/Istanbul');
    expect(system).toContain('UTC offset');
    expect(system).toContain('+03:00');
    expect(system).not.toContain('Z');
    expect(system).toContain('yarın');
    expect(system).toContain('Turkish');
    expect(system).toContain('Never translate');
    expect(system).toContain('"type"');
    expect(system).toContain('reminder_offsets');
    expect(system).toContain('hatırlat');
    expect(system).toContain('Bankayı ara');
    expect(system).not.toContain('category is');
  });

  it('asks other locales to phrase inbox text in the user language', () => {
    const { system } = buildExtractionMessages({
      transcript: '明日の9時に電話',
      nowIso: '2026-11-11T10:00:00+09:00',
      utcOffset: '+09:00',
      timeZone: 'Asia/Tokyo',
      locale: 'ja',
    });
    expect(system).toContain("the user's language is ja");
    expect(system).toContain('any language');
    expect(system).toContain('Never translate');
  });

  it('recognizes record deep links', () => {
    expect(isRecordLink('talktray://record')).toBe(true);
    expect(isRecordLink('talktray://record?autostart=1')).toBe(true);
    expect(isRecordLink('https://talktray.app/record')).toBe(true);
    expect(isRecordLink('talktray://inbox')).toBe(false);
  });
});
