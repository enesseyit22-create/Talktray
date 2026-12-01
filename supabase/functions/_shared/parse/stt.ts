/** Whisper language codes for the app's locales. pt-BR is `pt`. */
const WHISPER_LANGUAGE: Record<string, string> = {
  en: 'en',
  tr: 'tr',
  es: 'es',
  de: 'de',
  fr: 'fr',
  it: 'it',
  ja: 'ja',
  ko: 'ko',
  id: 'id',
  pt: 'pt',
  'pt-BR': 'pt',
};

/**
 * ISO-639-1 hint for Groq and OpenAI Whisper.
 * Passing it skips language detection, which is both faster and much more reliable
 * for short Turkish takes. Unknown locales return null so Whisper auto-detects.
 */
export function whisperLanguage(locale: string | null | undefined): string | null {
  if (!locale) return null;
  const raw = locale.trim();
  if (WHISPER_LANGUAGE[raw]) return WHISPER_LANGUAGE[raw];
  const base = raw.toLowerCase().split(/[-_]/)[0] ?? '';
  if (base === 'pt') return 'pt';
  return WHISPER_LANGUAGE[base] ?? null;
}

/**
 * Prior-text hint. Whisper treats this as a previous transcript, not as instructions,
 * and it must be in the same language as the audio. A bilingual prompt makes Turkish
 * detection flip and can leak into the transcript.
 */
const WHISPER_PROMPT: Record<string, string> = {
  tr: 'Yarın saat onda bankayı ara, akşam çiçekleri sulamayı hatırlat, marketten süt ve ekmek al, cuma diş randevusu, toplantı notu.',
  en: 'Remind me to call the bank tomorrow at ten, buy milk and bread, dentist on Friday, meeting notes.',
  de: 'Erinnere mich, morgen um zehn die Bank anzurufen, Milch und Brot kaufen, Freitag Zahnarzt, Besprechungsnotiz.',
  es: 'Recuérdame llamar al banco mañana a las diez, comprar leche y pan, dentista el viernes, nota de la reunión.',
  fr: 'Rappelle-moi d’appeler la banque demain à dix heures, acheter du lait et du pain, dentiste vendredi, note de réunion.',
  it: 'Ricordami di chiamare la banca domani alle dieci, comprare latte e pane, dentista venerdì, nota della riunione.',
  pt: 'Lembre-me de ligar para o banco amanhã às dez, comprar leite e pão, dentista na sexta, nota da reunião.',
  ja: '明日の十時に銀行に電話、牛乳とパンを買う、金曜の歯医者、会議のメモ。',
  ko: '내일 열 시에 은행 전화, 우유랑 빵 사기, 금요일 치과, 회의 메모.',
  id: 'Ingatkan aku telepon bank besok jam sepuluh, beli susu dan roti, dokter gigi Jumat, catatan rapat.',
};

export function whisperPrompt(locale: string | null | undefined): string | null {
  const language = whisperLanguage(locale);
  if (!language) return null;
  return WHISPER_PROMPT[language] ?? null;
}
