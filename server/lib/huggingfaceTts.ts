import type { TtsSynthesisInput, TtsSynthesisResult } from './geminiTts.js';

export const DEFAULT_HF_TTS_MODEL = 'rverma0631/Sanskrit_TTS';

export function getConfiguredHuggingFaceTtsModel(): string {
  return process.env.HF_TTS_MODEL?.trim() || DEFAULT_HF_TTS_MODEL;
}

export function isHuggingFaceTtsConfigured(): boolean {
  const token = process.env.HF_TOKEN?.trim() || process.env.HUGGINGFACE_API_TOKEN?.trim() || '';
  return Boolean(token);
}

const MAX_HF_CACHE = 200;
const hfAudioCache = new Map<string, { audioBase64: string; mimeType: 'audio/wav' }>();

export async function synthesizeHuggingFaceSanskritSpeech(
  input: TtsSynthesisInput
): Promise<TtsSynthesisResult> {
  const token = process.env.HF_TOKEN?.trim() || process.env.HUGGINGFACE_API_TOKEN?.trim() || '';
  if (!token) {
    return {
      ok: false,
      status: 503,
      error: 'Hugging Face server TTS is not configured (HF_TOKEN missing).',
    };
  }

  const originalText = String(input.text ?? '').trim();
  if (!originalText) {
    return { ok: false, status: 400, error: 'Sanskrit text is required for pronunciation.' };
  }
  if (originalText.length > 500) {
    return { ok: false, status: 400, error: 'Pronunciation text must be 500 characters or fewer.' };
  }

  const model = getConfiguredHuggingFaceTtsModel();
  const endpointUrl =
    process.env.HF_TTS_ENDPOINT_URL?.trim() ||
    `https://router.huggingface.co/hf-inference/models/${encodeURIComponent(model).replace('%2F', '/')}`;

  const cacheKey = `${model}|${originalText}`;
  const cached = hfAudioCache.get(cacheKey);
  if (cached) {
    return {
      ok: true,
      audioBase64: cached.audioBase64,
      mimeType: cached.mimeType,
      voice: model,
      cached: true,
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    const resp = await fetch(endpointUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'audio/wav, audio/mpeg, application/json',
      },
      body: JSON.stringify({
        inputs: originalText,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      return {
        ok: false,
        status: resp.status === 401 || resp.status === 403 ? 502 : resp.status,
        error: `Hugging Face TTS API returned HTTP ${resp.status}${errBody ? `: ${errBody.slice(0, 140)}` : ''}`,
      };
    }

    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('application/json')) {
      const json = (await resp.json().catch(() => ({}))) as {
        audioBase64?: string;
        audio?: string;
        error?: string;
      };
      const audioBase64 = json.audioBase64 || json.audio;
      if (!audioBase64) {
        return {
          ok: false,
          status: 502,
          error: json.error || 'Hugging Face TTS endpoint did not return audio bytes.',
        };
      }
      if (hfAudioCache.size >= MAX_HF_CACHE) {
        const oldest = hfAudioCache.keys().next().value;
        if (oldest) hfAudioCache.delete(oldest);
      }
      hfAudioCache.set(cacheKey, { audioBase64, mimeType: 'audio/wav' });
      return {
        ok: true,
        audioBase64,
        mimeType: 'audio/wav',
        voice: model,
      };
    }

    const buf = Buffer.from(await resp.arrayBuffer());
    const audioBase64 = buf.toString('base64');
    if (!audioBase64) {
      return { ok: false, status: 502, error: 'Empty audio response from Hugging Face TTS.' };
    }

    if (hfAudioCache.size >= MAX_HF_CACHE) {
      const oldest = hfAudioCache.keys().next().value;
      if (oldest) hfAudioCache.delete(oldest);
    }
    hfAudioCache.set(cacheKey, { audioBase64, mimeType: 'audio/wav' });

    return {
      ok: true,
      audioBase64,
      mimeType: 'audio/wav',
      voice: model,
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'Hugging Face TTS synthesis failed.',
    };
  }
}
