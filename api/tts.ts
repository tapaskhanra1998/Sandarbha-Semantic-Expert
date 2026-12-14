import {
  GEMINI_TTS_MODEL,
  isGeminiTtsConfigured,
  synthesizeIndicSanskritSpeech,
} from '../server/lib/geminiTts.js';
import {
  getConfiguredHuggingFaceTtsModel,
  isHuggingFaceTtsConfigured,
  synthesizeHuggingFaceSanskritSpeech,
} from '../server/lib/huggingfaceTts.js';
import type { VercelRequestLike, VercelResponseLike } from '../server/lib/vercelTypes.js';

export default async function handler(req: VercelRequestLike, res: VercelResponseLike) {
  if (req.method === 'GET') {
    const geminiConfigured = isGeminiTtsConfigured();
    const huggingfaceConfigured = isHuggingFaceTtsConfigured();
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      configured: geminiConfigured || huggingfaceConfigured,
      geminiConfigured,
      huggingfaceConfigured,
      model: GEMINI_TTS_MODEL,
      hfModel: getConfiguredHuggingFaceTtsModel(),
      vagdhenuModel: 'gnumanth/sanskrit-tts-wasm',
    });
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const body = req.body ?? {};
  const language: 'sa' | 'bn' | 'mr' | 'kn' =
    body.language === 'bn'
      ? 'bn'
      : body.language === 'mr'
      ? 'mr'
      : body.language === 'kn'
      ? 'kn'
      : 'sa';
  const input = {
    text: typeof body.text === 'string' ? body.text : '',
    transliteration: typeof body.transliteration === 'string' ? body.transliteration : undefined,
    slow: Boolean(body.slow),
    voice: typeof body.voice === 'string' ? body.voice : undefined,
    language,
  };
  const requestedProvider = typeof body.provider === 'string' ? body.provider : 'auto';

  const useHf =
    language === 'sa' &&
    (requestedProvider === 'huggingface' ||
      (requestedProvider === 'auto' && !isGeminiTtsConfigured() && isHuggingFaceTtsConfigured()));

  const result = useHf
    ? await synthesizeHuggingFaceSanskritSpeech(input)
    : await synthesizeIndicSanskritSpeech(input);

  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.status(200).json({
    audioBase64: result.audioBase64,
    mimeType: result.mimeType,
    voice: result.voice,
  });
}
