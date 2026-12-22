// One short voice take without an account, for the welcome screen.
// The audio is transcribed and dropped: nothing is written to storage or to the recordings table.
// Signed-in takes keep using process-recording.
import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  buildExtractionMessages,
  extractItems,
  localTimestamp,
  mergeSpokenOffsets,
  normalizeExtraction,
  safeTimeZone,
} from '../_shared/parse/index.ts';
import { looksSilent, whisperLanguage, whisperPrompt } from '../_shared/parse/stt.ts';

const LOCALES = new Set(['en', 'tr', 'es', 'pt-BR', 'de', 'fr', 'it', 'ja', 'ko', 'id']);
/** About 60 s at the app's bit rates, with room to spare. */
const MAX_BYTES = 1_500_000;
const MAX_SECONDS = 75;

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'METHOD' }, 405);
  try {
    const key = Deno.env.get('GROQ_API_KEY');
    if (!key) return json({ error: 'MISSING_PROVIDER_KEY' }, 501);
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES) return json({ error: 'TOO_LONG' }, 413);
    const bytes = await readCapped(req);
    if (!bytes) return json({ error: 'TOO_LONG' }, 413);
    if (bytes.byteLength < 1_000 || !isMp4(bytes)) return json({ error: 'AUDIO_REQUIRED' }, 400);

    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
    const device = (req.headers.get('x-device') ?? '').slice(0, 80) || ip;
    const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', serviceKey);
    const slot = await admin.rpc('take_guest_try', {
      p_ip_hash: await hash(`ip:${ip}`, serviceKey),
      p_device_hash: await hash(`device:${device}`, serviceKey),
    });
    if (slot.error) return json({ error: 'UNAVAILABLE' }, 503);
    if (slot.data !== true) return json({ error: 'TRY_LIMIT' }, 429);

    const asked = req.headers.get('x-locale') ?? '';
    const locale = LOCALES.has(asked) ? asked : 'en';
    const timeZone = safeTimeZone(req.headers.get('x-timezone') || 'UTC');
    const now = new Date();
    const transcript = await transcribe(bytes, locale, key);
    const items = await extract(transcript, now, timeZone, locale, key);
    return json({ transcript, items: items.map((item) => ({ ...item, repeat: null })) });
  } catch (error) {
    const code = error instanceof Error ? error.message : 'UNKNOWN';
    const silent = code === 'STT_SILENT' || code === 'STT_EMPTY';
    if (!silent) console.warn('[try-recording]', code);
    return json({ error: /^(STT|LLM)_[A-Z0-9]+$/.test(code) || code === 'TOO_LONG' ? code : 'UNKNOWN' }, silent ? 422 : 500);
  }
});

/** Reads the body but stops as soon as it is larger than a one-minute take. */
async function readCapped(req: Request): Promise<Uint8Array<ArrayBuffer> | null> {
  const reader = req.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.byteLength;
  }
  return all;
}

/** The app records m4a; its fourth to eighth bytes always read "ftyp". */
function isMp4(bytes: Uint8Array): boolean {
  return String.fromCharCode(...bytes.slice(4, 8)) === 'ftyp';
}

async function hash(value: string, salt: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}|${value}`));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function transcribe(bytes: Uint8Array<ArrayBuffer>, locale: string, key: string): Promise<string> {
  const language = whisperLanguage(locale);
  const prompt = whisperPrompt(locale);
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: 'audio/mp4' }), 'audio.m4a');
  form.append('model', Deno.env.get('STT_MODEL') ?? 'whisper-large-v3-turbo');
  form.append('response_format', 'verbose_json');
  form.append('temperature', '0');
  if (language) form.append('language', language);
  if (prompt) form.append('prompt', prompt);
  const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form,
    signal: AbortSignal.timeout(28_000),
  });
  if (!response.ok) throw new Error(`STT_${response.status}`);
  const payload = await response.json();
  const text = String(payload.text ?? '').trim();
  if (!text) throw new Error('STT_EMPTY');
  if (looksSilent(text, payload.segments, prompt)) throw new Error('STT_SILENT');
  if (Number(payload.duration) > MAX_SECONDS) throw new Error('TOO_LONG');
  return text;
}

/** The model first; the built-in parser when the model fails or finds nothing. */
async function extract(transcript: string, now: Date, timeZone: string, locale: string, key: string) {
  const model = Deno.env.get('LLM_MODEL') ?? 'openai/gpt-oss-20b';
  const stamp = localTimestamp(now, timeZone);
  const messages = buildExtractionMessages({
    transcript,
    nowIso: stamp.local,
    utcOffset: stamp.offset,
    timeZone,
    locale,
  });
  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(18_000),
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: 'json_object' },
        ...(/gpt-oss/i.test(model) ? { reasoning_effort: 'low' } : {}),
        messages: [
          { role: 'system', content: messages.system },
          { role: 'user', content: messages.user },
        ],
      }),
    });
    if (!response.ok) throw new Error(`LLM_${response.status}`);
    const payload = await response.json();
    const items = normalizeExtraction(JSON.parse(payload.choices?.[0]?.message?.content || '{}'), { now, timeZone, locale });
    if (items.length) return mergeSpokenOffsets(items, transcript);
  } catch (error) {
    console.warn('[try-recording] model split failed', error instanceof Error ? error.message : error);
  }
  return mergeSpokenOffsets(extractItems(transcript, { now, timeZone, locale }), transcript);
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
