import { GoogleGenAI } from '@google/genai';

export const GEMINI_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const ALLOWED_VOICES = new Set(['Kore', 'Charon', 'Puck', 'Fenrir', 'Zephyr']);

let cachedTtsAi: GoogleGenAI | null = null;
let cachedApiKey = '';

function getTtsClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (!apiKey) return null;
  if (!cachedTtsAi || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    cachedTtsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsAi;
}

export function isGeminiTtsConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

const MAX_SERVER_TTS_CACHE = 200;
const serverAudioCache = new Map<string, string>();

function setServerCachedAudio(cacheKey: string, audioBase64: string) {
  if (serverAudioCache.size >= MAX_SERVER_TTS_CACHE) {
    const oldestKey = serverAudioCache.keys().next().value;
    if (oldestKey) {
      serverAudioCache.delete(oldestKey);
    }
  }
  serverAudioCache.set(cacheKey, audioBase64);
}

export interface TtsSynthesisInput {
  text: string;
  transliteration?: string;
  slow?: boolean;
  voice?: string;
  language?: 'sa' | 'bn' | 'mr' | 'kn';
}

export type TtsSynthesisResult =
  | { ok: true; audioBase64: string; mimeType: 'audio/wav'; voice: string; cached?: boolean }
  | { ok: false; status: number; error: string };

export async function synthesizeIndicSanskritSpeech(
  input: TtsSynthesisInput
): Promise<TtsSynthesisResult> {
  const language: 'sa' | 'bn' | 'mr' | 'kn' =
    input.language === 'bn'
      ? 'bn'
      : input.language === 'mr'
      ? 'mr'
      : input.language === 'kn'
      ? 'kn'
      : 'sa';
  const isBengali = language === 'bn';
  const isMarathi = language === 'mr';
  const isKannada = language === 'kn';
  const ttsAi = getTtsClient();
  if (!ttsAi) {
    return {
      ok: false,
      status: 503,
      error: isBengali
        ? 'Server Gemini Bengali TTS is unavailable (GEMINI_API_KEY not configured). Using Device Bengali Voice.'
        : isMarathi
        ? 'Server Gemini Marathi TTS is unavailable (GEMINI_API_KEY not configured). Using Device Marathi Voice.'
        : isKannada
        ? 'Server Gemini Kannada TTS is unavailable (GEMINI_API_KEY not configured). Using Device Kannada Voice.'
        : 'Server Gemini Sanskrit TTS is unavailable (GEMINI_API_KEY not configured). Using Device Sanskrit Phonetic Voice.',
    };
  }

  // Preserve original script, punctuation, and word order untouched
  const originalText = String(input.text ?? '').trim();
  if (!originalText) {
    return {
      ok: false,
      status: 400,
      error: isBengali
        ? 'Bengali text is required for pronunciation.'
        : isMarathi
        ? 'Marathi text is required for pronunciation.'
        : isKannada
        ? 'Kannada text is required for pronunciation.'
        : 'Sanskrit text is required for pronunciation.',
    };
  }
  if (originalText.length > 500) {
    return {
      ok: false,
      status: 400,
      error: 'Pronunciation text must be 500 characters or fewer.',
    };
  }

  const voice =
    typeof input.voice === 'string' && ALLOWED_VOICES.has(input.voice) ? input.voice : 'Kore';
  const slow = Boolean(input.slow);
  const cacheKey = `${language}|${voice}|${originalText}`;

  const cachedAudio = serverAudioCache.get(cacheKey);
  if (cachedAudio) {
    return {
      ok: true,
      audioBase64: cachedAudio,
      mimeType: 'audio/wav',
      voice,
      cached: true,
    };
  }

  const paceInstruction = slow
    ? isBengali
      ? 'Speak slowly and clearly for Bengali learners, pausing naturally at phrase boundaries.'
      : isMarathi
      ? 'Speak slowly and clearly for Marathi learners, pausing naturally at phrase boundaries.'
      : isKannada
      ? 'Speak slowly and clearly for Kannada learners, pausing naturally at phrase boundaries.'
      : 'Speak slowly and deliberately for Sanskrit learners, pausing slightly at word and sandhi boundaries.'
    : 'Speak at a calm, measured, natural scholarly cadence.';

  const style = isBengali
    ? [
        'Native Standard Colloquial Bengali (প্রমিত বাংলা / bn-IN) scholar reading pure Bengali script — NOT Hindi.',
        paceInstruction,
        'Articulate natural Bengali phonology: rounded অ (o/ô), clear dental vs retroflex stops, retroflex flaps ড়/ঢ়, nasalized candrabindu (ঁ), anusvāra (ং as ng), palatal শ/ষ/স (sh), conjuncts like ক্ষ (kkh/kh) and জ্ঞ (gg), and authentic Bengali sentence intonation without Hindi accent.',
      ].join(' ')
    : isMarathi
    ? [
        'Native Standard Marathi (प्रमाण मराठी / mr-IN) scholar reading pure Marathi Devanagari — NOT Hindi.',
        paceInstruction,
        'Articulate authentic Marathi phonology: clear retroflex lateral ळ (ḷ), distinction between dental vs retroflex stops, Marathi alveolar/palatal affricates च/ज/झ, pronounce ज्ञ strictly as Marathi dnya (never Hindi gya), natural Marathi word-final schwa deletion where appropriate, crisp anusvāra (ं), and authentic Marathi cadence.',
      ].join(' ')
    : isKannada
    ? [
        'Native Standard Kannada (ಶಿಷ್ಟ ಕನ್ನಡ / kn-IN) scholar reading pure Kannada script — NOT Hindi, Telugu, or Tamil.',
        paceInstruction,
        'Articulate authentic Kannada phonology: clearly distinguish short vs long vowels (ಎ vs ಏ, ಒ vs ಓ, ಅ vs ಆ), maintain full word-final vowels (-ಉ, -ಅ, -ಇ, -ಎ) without schwa deletion, crisp retroflex stops and retroflex lateral ಳ (ḷ), distinct aspirated stops (ಖ, ಘ, ಥ, ಧ, ಭ), anusvāra (ಂ), and clear Mysuru–Bengaluru scholarly cadence.',
      ].join(' ')
    : [
        'Classical Sanskrit (sa-IN) scholar reading pure Sanskrit Devanagari — NOT Hindi.',
        paceInstruction,
        'Strictly maintain traditional Pāṇinian Sanskrit phonology: pronounce every inherent short vowel a (अकारान्त) including word-final consonants without Hindi schwa deletion.',
        'Clearly distinguish hrasva (short) vs dīrgha (long) vowels, dental vs retroflex consonants, aspirated vs unaspirated stops, anusvāra (ं), echoed visarga (ः), avagraha (ऽ), conjunct consonants, and pronounce ज्ञ as Sanskrit jña (never Hindi gya).',
      ].join(' ');

  try {
    const response = await ttsAi.models.generateContent({
      model: GEMINI_TTS_MODEL,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: originalText,
              speechMetadata: {
                style,
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voice },
          },
        },
      },
    });

    const inlineData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    const base64Audio = inlineData?.data;
    if (!base64Audio) {
      return {
        ok: false,
        status: 502,
        error: 'Gemini Sanskrit TTS returned no audio data.',
      };
    }

    setServerCachedAudio(cacheKey, base64Audio);

    return {
      ok: true,
      audioBase64: base64Audio,
      mimeType: 'audio/wav',
      voice,
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'Failed to synthesize Sanskrit audio.',
    };
  }
}
