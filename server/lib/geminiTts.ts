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

export interface TtsSynthesisInput {
  text: string;
  transliteration?: string;
  slow?: boolean;
  voice?: string;
}

export type TtsSynthesisResult =
  | { ok: true; audioBase64: string; mimeType: 'audio/wav'; voice: string }
  | { ok: false; status: number; error: string };

export async function synthesizeIndicSanskritSpeech(
  input: TtsSynthesisInput
): Promise<TtsSynthesisResult> {
  const ttsAi = getTtsClient();
  if (!ttsAi) {
    return {
      ok: false,
      status: 503,
      error:
        'Server Gemini TTS is not configured (GEMINI_API_KEY missing). Switch to Indic Browser Voice for offline listening.',
    };
  }

  const cleanText = String(input.text ?? '').trim();
  if (!cleanText) {
    return { ok: false, status: 400, error: 'Text is required for pronunciation.' };
  }
  if (cleanText.length > 350) {
    return {
      ok: false,
      status: 400,
      error: 'Pronunciation text must be 350 characters or fewer.',
    };
  }

  const voice =
    typeof input.voice === 'string' && ALLOWED_VOICES.has(input.voice) ? input.voice : 'Kore';
  const slow = Boolean(input.slow);

  const style = slow
    ? 'Authentic classical Indic Sanskrit accent spoken slowly and deliberately for language learners, clearly articulating every syllable, vowel length, retroflex consonant, visarga, and final short vowel without dropping schwas.'
    : 'Authentic classical Indic Sanskrit accent, clear natural Indian scholarly pronunciation preserving every syllable, vowel length, visarga, and final short vowel.';

  try {
    const response = await ttsAi.models.generateContent({
      model: GEMINI_TTS_MODEL,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: cleanText,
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
        error: 'Gemini TTS returned no audio data.',
      };
    }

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
      error: err instanceof Error ? err.message : 'Failed to synthesize Indic audio.',
    };
  }
}
