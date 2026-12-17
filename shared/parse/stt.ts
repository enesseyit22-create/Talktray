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

/**
 * Whisper never returns "nothing". On a silent or near-silent file it writes a stock
 * phrase from its training data ("Grazie.", "Thank you.", "Altyazı M.K.") or repeats the
 * prompt. Both turn into fake tasks. This catches them so the user is told to try again.
 */
export function looksSilent(text: string, segments: unknown, prompt: string | null): boolean {
  const list = Array.isArray(segments) ? (segments as Array<{ no_speech_prob?: number; avg_logprob?: number }>) : [];
  if (list.length) {
    // Whisper's own "no speech" rule (0.6 and -1.0). A looser cut-off threw away short real
    // takes such as "süt al", whose single segment often scores around -0.6.
    const silentSegments = list.filter(
      (segment) => Number(segment.no_speech_prob ?? 0) > 0.6 && Number(segment.avg_logprob ?? 0) < -1,
    );
    if (silentSegments.length === list.length) return true;
  }
  const plain = normalizeSpeech(text);
  if (!plain) return true;
  if (STOCK_HALLUCINATIONS.has(plain)) return true;
  // "Thank you. Thank you. Thank you." is the same stock phrase said over and over.
  const sentences = [...new Set(text.split(/[.!?。！？]+/).map((part) => normalizeSpeech(part)).filter(Boolean))];
  if (sentences.length === 1 && STOCK_HALLUCINATIONS.has(sentences[0])) return true;
  if (prompt) {
    // A real request can reuse a few prompt words ("yarın bankayı ara"). An echo reuses most of the prompt.
    const promptWords = new Set(normalizeSpeech(prompt).split(' ').filter((word) => word.length > 2));
    const words = new Set(plain.split(' ').filter((word) => word.length > 2));
    const echoed = [...words].filter((word) => promptWords.has(word)).length;
    if (words.size && echoed >= promptWords.size * 0.6 && echoed >= words.size * 0.9) return true;
  }
  return false;
}

function normalizeSpeech(text: string): string {
  return text
    .toLocaleLowerCase('tr')
    .normalize('NFKC')
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOCK_HALLUCINATIONS = new Set(
  [
    'grazie',
    'grazie mille',
    'grazie a tutti',
    'sottotitoli creati dalla comunità amara org',
    'thank you',
    'thank you very much',
    'thanks for watching',
    'thank you for watching',
    'you',
    'bye',
    'teşekkürler',
    'teşekkür ederim',
    'izlediğiniz için teşekkürler',
    'izlediğiniz için teşekkür ederim',
    'izlediğiniz için teşekkür ederiz',
    'legenda por sônia ruberti',
    'legendas pela comunidade amara org',
    'subtitles by the amara org community',
    'abone olmayı unutmayın',
    'altyazı m k',
    'merci',
    'merci beaucoup',
    'sous titres réalisés par la communauté d amara org',
    'danke',
    'vielen dank',
    'untertitel im auftrag des zdf 2017',
    'gracias',
    'muchas gracias',
    'obrigado',
    'obrigada',
    'terima kasih',
    'ご視聴ありがとうございました',
    'ありがとうございました',
    '시청해주셔서 감사합니다',
    '감사합니다',
  ].map((phrase) => normalizeSpeech(phrase)),
);
