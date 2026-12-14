import { useSyncExternalStore } from 'react';
import { bengaliToPhoneticVoiceFallback } from '../../shared/bengali.js';
import { kannadaToPhoneticVoiceFallback } from '../../shared/kannada.js';
import { marathiToPhoneticVoiceFallback } from '../../shared/marathi.js';
import { devanagariToIndicPhonetic } from '../../shared/sanskrit.js';
import {
  hasCachedVagdhenuModels,
  vagdhenuEngine,
  type VagdhenuProgress,
} from './vagdhenuTts.js';

export type TtsEnginePreference = 'auto' | 'vagdhenu' | 'huggingface-api' | 'gemini' | 'browser';
export type SpeechSpeed = 'normal' | 'slow';
export type GeminiVoiceName = 'Kore' | 'Charon' | 'Puck' | 'Fenrir' | 'Zephyr';

export interface SpeechEngineState {
  activeKey: string | null;
  lastPlayedKey: string | null;
  activeMode: 'audio' | 'speech' | null;
  phase: 'idle' | 'loading' | 'speaking' | 'paused';
  enginePreference: TtsEnginePreference;
  speed: SpeechSpeed;
  geminiVoice: GeminiVoiceName;
  serverTtsConfigured: boolean | null;
  geminiConfigured: boolean | null;
  huggingfaceApiConfigured: boolean | null;
  hfApiModel: string | null;
  vagdhenuCached: boolean | null;
  vagdhenuBackend: 'wasm' | 'webgpu' | null;
  vagdhenuProgress: VagdhenuProgress | null;
  browserSpeechSupported: boolean;
  browserVoiceName: string | null;
  browserVoiceLang: string | null;
  bengaliBrowserVoiceName: string | null;
  bengaliBrowserVoiceLang: string | null;
  marathiBrowserVoiceName: string | null;
  marathiBrowserVoiceLang: string | null;
  kannadaBrowserVoiceName: string | null;
  kannadaBrowserVoiceLang: string | null;
  cachedKeys: string[];
  error: string | null;
}

const STORAGE_ENGINE_KEY = 'sandarbha_tts_engine_v1';
const STORAGE_SPEED_KEY = 'sandarbha_tts_speed_v1';
const STORAGE_VOICE_KEY = 'sandarbha_tts_voice_v1';
const MAX_AUDIO_CACHE = 150;

// 1-sample silent PCM WAV used to unlock HTMLAudioElement synchronously on iOS Safari / Android Chrome
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

function readStoredEngine(): TtsEnginePreference {
  try {
    const val = localStorage.getItem(STORAGE_ENGINE_KEY);
    if (
      val === 'auto' ||
      val === 'vagdhenu' ||
      val === 'huggingface-api' ||
      val === 'gemini' ||
      val === 'browser'
    ) {
      return val;
    }
  } catch {
    // ignore
  }
  return 'auto';
}

function readStoredSpeed(): SpeechSpeed {
  try {
    const val = localStorage.getItem(STORAGE_SPEED_KEY);
    if (val === 'normal' || val === 'slow') return val;
  } catch {
    // ignore
  }
  return 'normal';
}

function readStoredVoice(): GeminiVoiceName {
  try {
    const val = localStorage.getItem(STORAGE_VOICE_KEY);
    if (
      val === 'Kore' ||
      val === 'Charon' ||
      val === 'Puck' ||
      val === 'Fenrir' ||
      val === 'Zephyr'
    ) {
      return val;
    }
  } catch {
    // ignore
  }
  return 'Kore';
}

const audioCache = new Map<string, string>();
const browserCache = new Map<
  string,
  { spokenText: string; voice: SpeechSynthesisVoice | null; lang: string }
>();

let sharedAudioEl: HTMLAudioElement | null = null;
let mobileAudioUnlocked = false;
let currentSpeechReq: {
  key: string;
  text: string;
  transliteration?: string;
  language: 'sa' | 'bn' | 'mr' | 'kn';
} | null = null;
let serverProbeStarted = false;
let vagdhenuCacheProbeStarted = false;
let voicesInitStarted = false;
let pendingSpeakTimer: number | null = null;
let playbackNonce = 0;
let currentAbortController: AbortController | null = null;

let state: SpeechEngineState = {
  activeKey: null,
  lastPlayedKey: null,
  activeMode: null,
  phase: 'idle',
  enginePreference: typeof window !== 'undefined' ? readStoredEngine() : 'auto',
  speed: typeof window !== 'undefined' ? readStoredSpeed() : 'normal',
  geminiVoice: typeof window !== 'undefined' ? readStoredVoice() : 'Kore',
  serverTtsConfigured: null,
  geminiConfigured: null,
  huggingfaceApiConfigured: null,
  hfApiModel: null,
  vagdhenuCached: null,
  vagdhenuBackend: null,
  vagdhenuProgress: null,
  browserSpeechSupported:
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    'SpeechSynthesisUtterance' in window,
  browserVoiceName: null,
  browserVoiceLang: null,
  bengaliBrowserVoiceName: null,
  bengaliBrowserVoiceLang: null,
  marathiBrowserVoiceName: null,
  marathiBrowserVoiceLang: null,
  kannadaBrowserVoiceName: null,
  kannadaBrowserVoiceLang: null,
  cachedKeys: [],
  error: null,
};

const listeners = new Set<() => void>();

function updateState(patch: Partial<SpeechEngineState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeSpeechState(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getSpeechState(): SpeechEngineState {
  return state;
}

export function useSpeechEngineState(): SpeechEngineState {
  return useSyncExternalStore(subscribeSpeechState, getSpeechState, getSpeechState);
}

function getOrCreateSharedAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedAudioEl) {
    sharedAudioEl = new Audio();
    sharedAudioEl.preload = 'auto';
    sharedAudioEl.setAttribute('playsinline', '');
  }
  return sharedAudioEl;
}

/**
 * Unlocks HTMLAudioElement synchronously inside a user tap/click gesture so mobile
 * Safari & Chrome permit audio playback even after an async synthesis/fetch.
 */
function primeMobileAudioGesture() {
  const audio = getOrCreateSharedAudio();
  if (!audio || mobileAudioUnlocked) return;
  try {
    audio.src = SILENT_WAV_DATA_URI;
    audio.muted = true;
    const p = audio.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        if (audio.src === SILENT_WAV_DATA_URI) {
          audio.pause();
          audio.currentTime = 0;
        }
        audio.muted = false;
        mobileAudioUnlocked = true;
      }).catch(() => {
        audio.muted = false;
      });
    }
  } catch {
    audio.muted = false;
  }
}

function isTrueSanskritVoice(voice: SpeechSynthesisVoice): boolean {
  const lang = (voice.lang || '').toLowerCase();
  const name = (voice.name || '').toLowerCase();
  return (
    lang === 'sa' ||
    lang === 'sa-in' ||
    name.includes('sanskrit') ||
    name.includes('samskrit')
  );
}

/**
 * Ranks available browser voices for Sanskrit pronunciation:
 * 1. Genuine Sanskrit (`sa-IN` / `sa`) receives raw Devanagari.
 * 2. Otherwise prioritize Indian English (`en-IN`) with Classical Sanskrit phonetic
 *    spelling so Hindi (`hi-IN`) voices are never given raw Devanagari.
 */
function scoreSanskritFallbackVoice(voice: SpeechSynthesisVoice): number {
  const lang = (voice.lang || '').toLowerCase();
  const name = (voice.name || '').toLowerCase();
  let score = 0;

  if (isTrueSanskritVoice(voice)) {
    score = 1200;
  } else if (lang === 'en-in') {
    score = 800;
  } else if (lang.startsWith('en-gb') || lang.startsWith('en-au')) {
    score = 480;
  } else if (lang.startsWith('en')) {
    score = 420;
  } else if (lang === 'hi-in' || lang === 'hi' || lang.endsWith('-in')) {
    score = 220;
  }

  if (
    name.includes('google') ||
    name.includes('natural') ||
    name.includes('rishi') ||
    name.includes('veena') ||
    name.includes('neerja') ||
    name.includes('prabhat') ||
    name.includes('isha') ||
    name.includes('sangeeta')
  ) {
    score += 40;
  }

  return score;
}

function isTrueBengaliVoice(voice: SpeechSynthesisVoice): boolean {
  const lang = (voice.lang || '').toLowerCase();
  const name = (voice.name || '').toLowerCase();
  return (
    lang === 'bn' ||
    lang.startsWith('bn-') ||
    name.includes('bengali') ||
    name.includes('bangla')
  );
}

function scoreBengaliFallbackVoice(voice: SpeechSynthesisVoice): number {
  const lang = (voice.lang || '').toLowerCase();
  const name = (voice.name || '').toLowerCase();
  let score = 0;

  if (isTrueBengaliVoice(voice)) {
    score = lang === 'bn-in' ? 1250 : 1200;
  } else if (lang === 'en-in') {
    score = 800;
  } else if (lang.startsWith('en-gb') || lang.startsWith('en-au')) {
    score = 480;
  } else if (lang.startsWith('en')) {
    score = 420;
  } else if (lang === 'hi-in' || lang === 'hi' || lang.endsWith('-in')) {
    score = 220;
  }

  if (
    name.includes('google') ||
    name.includes('natural') ||
    name.includes('tanishaa') ||
    name.includes('bashkar') ||
    name.includes('pradeep') ||
    name.includes('nabanita')
  ) {
    score += 40;
  }

  return score;
}

function isTrueMarathiVoice(voice: SpeechSynthesisVoice): boolean {
  const lang = (voice.lang || '').toLowerCase();
  const name = (voice.name || '').toLowerCase();
  return lang === 'mr' || lang.startsWith('mr-') || name.includes('marathi');
}

function scoreMarathiFallbackVoice(voice: SpeechSynthesisVoice): number {
  const lang = (voice.lang || '').toLowerCase();
  const name = (voice.name || '').toLowerCase();
  let score = 0;

  if (isTrueMarathiVoice(voice)) {
    score = lang === 'mr-in' ? 1250 : 1200;
  } else if (lang === 'en-in') {
    score = 800;
  } else if (lang.startsWith('en-gb') || lang.startsWith('en-au')) {
    score = 480;
  } else if (lang.startsWith('en')) {
    score = 420;
  } else if (lang === 'hi-in' || lang === 'hi' || lang.endsWith('-in')) {
    score = 220;
  }

  if (
    name.includes('google') ||
    name.includes('natural') ||
    name.includes('aarohi') ||
    name.includes('manohar')
  ) {
    score += 40;
  }

  return score;
}

function isTrueKannadaVoice(voice: SpeechSynthesisVoice): boolean {
  const lang = (voice.lang || '').toLowerCase();
  const name = (voice.name || '').toLowerCase();
  return lang === 'kn' || lang.startsWith('kn-') || name.includes('kannada');
}

function scoreKannadaFallbackVoice(voice: SpeechSynthesisVoice): number {
  const lang = (voice.lang || '').toLowerCase();
  const name = (voice.name || '').toLowerCase();
  let score = 0;

  if (isTrueKannadaVoice(voice)) {
    score = lang === 'kn-in' ? 1250 : 1200;
  } else if (lang === 'en-in') {
    score = 800;
  } else if (lang.startsWith('en-gb') || lang.startsWith('en-au')) {
    score = 480;
  } else if (lang.startsWith('en')) {
    score = 420;
  } else if (lang === 'hi-in' || lang === 'hi' || lang.endsWith('-in')) {
    score = 220;
  }

  if (
    name.includes('google') ||
    name.includes('natural') ||
    name.includes('sapna') ||
    name.includes('gagan')
  ) {
    score += 40;
  }

  return score;
}

export function pickBestKannadaBrowserVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const sorted = [...voices].sort(
    (a, b) => scoreKannadaFallbackVoice(b) - scoreKannadaFallbackVoice(a)
  );
  return sorted[0] ?? null;
}

export function pickBestMarathiBrowserVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const sorted = [...voices].sort(
    (a, b) => scoreMarathiFallbackVoice(b) - scoreMarathiFallbackVoice(a)
  );
  return sorted[0] ?? null;
}

export function pickBestBengaliBrowserVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const sorted = [...voices].sort(
    (a, b) => scoreBengaliFallbackVoice(b) - scoreBengaliFallbackVoice(a)
  );
  return sorted[0] ?? null;
}

export function pickBestSanskritBrowserVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const sorted = [...voices].sort(
    (a, b) => scoreSanskritFallbackVoice(b) - scoreSanskritFallbackVoice(a)
  );
  return sorted[0] ?? null;
}

function refreshBrowserVoiceMetadata() {
  const bestSa = pickBestSanskritBrowserVoice();
  const bestBn = pickBestBengaliBrowserVoice();
  const bestMr = pickBestMarathiBrowserVoice();
  const bestKn = pickBestKannadaBrowserVoice();
  updateState({
    browserVoiceName: bestSa?.name ?? null,
    browserVoiceLang: bestSa?.lang ?? null,
    bengaliBrowserVoiceName: bestBn?.name ?? null,
    bengaliBrowserVoiceLang: bestBn?.lang ?? null,
    marathiBrowserVoiceName: bestMr?.name ?? null,
    marathiBrowserVoiceLang: bestMr?.lang ?? null,
    kannadaBrowserVoiceName: bestKn?.name ?? null,
    kannadaBrowserVoiceLang: bestKn?.lang ?? null,
  });
}

export function initSpeechSupport() {
  if (typeof window === 'undefined') return;

  if (!voicesInitStarted && 'speechSynthesis' in window) {
    voicesInitStarted = true;
    refreshBrowserVoiceMetadata();
    window.speechSynthesis.addEventListener('voiceschanged', refreshBrowserVoiceMetadata);
  }

  if (!vagdhenuCacheProbeStarted) {
    vagdhenuCacheProbeStarted = true;
    hasCachedVagdhenuModels()
      .then((cached) => updateState({ vagdhenuCached: cached }))
      .catch(() => updateState({ vagdhenuCached: false }));
  }

  if (!serverProbeStarted) {
    serverProbeStarted = true;
    fetch('/api/tts')
      .then(async (resp) => {
        if (!resp.ok) return null;
        const ct = resp.headers.get('content-type') || '';
        if (!ct.includes('application/json')) return null;
        return (await resp.json()) as {
          configured?: boolean;
          geminiConfigured?: boolean;
          huggingfaceConfigured?: boolean;
          hfModel?: string;
        };
      })
      .then((data) => {
        if (data) {
          updateState({
            serverTtsConfigured: Boolean(data.configured),
            geminiConfigured: Boolean(data.geminiConfigured),
            huggingfaceApiConfigured: Boolean(data.huggingfaceConfigured),
            hfApiModel: typeof data.hfModel === 'string' ? data.hfModel : null,
          });
        } else {
          updateState({
            serverTtsConfigured: false,
            geminiConfigured: false,
            huggingfaceApiConfigured: false,
          });
        }
      })
      .catch(() => {
        updateState({
          serverTtsConfigured: false,
          geminiConfigured: false,
          huggingfaceApiConfigured: false,
        });
      });
  }
}

export function setTtsEnginePreference(pref: TtsEnginePreference) {
  try {
    localStorage.setItem(STORAGE_ENGINE_KEY, pref);
  } catch {
    // ignore
  }
  updateState({ enginePreference: pref, error: null });
}

export function switchToInstantDeviceVoiceAndReplay() {
  const req = currentSpeechReq;
  const wasLoading = state.phase === 'loading';
  setTtsEnginePreference('browser');
  if (wasLoading && req) {
    cancelInternalPlayback(false);
    if (req.language === 'bn') {
      speakViaBrowserBengaliVoice(req.key, req.text);
    } else if (req.language === 'mr') {
      speakViaBrowserMarathiVoice(req.key, req.text);
    } else if (req.language === 'kn') {
      speakViaBrowserKannadaVoice(req.key, req.text);
    } else {
      speakViaBrowserSanskritVoice(req.key, req.text);
    }
  } else {
    cancelInternalPlayback(true);
  }
}

export function setSpeechSpeed(speed: SpeechSpeed) {
  try {
    localStorage.setItem(STORAGE_SPEED_KEY, speed);
  } catch {
    // ignore
  }
  if (sharedAudioEl && state.activeMode === 'audio') {
    sharedAudioEl.playbackRate = speed === 'slow' ? 0.78 : 1.0;
  }
  updateState({ speed, error: null });
}

export function setGeminiVoice(voice: GeminiVoiceName) {
  try {
    localStorage.setItem(STORAGE_VOICE_KEY, voice);
  } catch {
    // ignore
  }
  updateState({ geminiVoice: voice, error: null });
}

export function clearSpeechError() {
  updateState({ error: null });
}

function cancelInternalPlayback(clearActiveKey = true) {
  playbackNonce += 1;
  if (currentAbortController) {
    currentAbortController.abort();
    currentAbortController = null;
  }
  if (pendingSpeakTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(pendingSpeakTimer);
    pendingSpeakTimer = null;
  }

  if (sharedAudioEl) {
    sharedAudioEl.onended = null;
    sharedAudioEl.onerror = null;
    sharedAudioEl.pause();
    try {
      sharedAudioEl.currentTime = 0;
    } catch {
      // ignore if media not loaded yet
    }
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    if (
      window.speechSynthesis.speaking ||
      window.speechSynthesis.pending ||
      window.speechSynthesis.paused
    ) {
      window.speechSynthesis.cancel();
    }
  }

  if (clearActiveKey) {
    updateState({ activeKey: null, activeMode: null, phase: 'idle', vagdhenuProgress: null });
  } else {
    updateState({ vagdhenuProgress: null });
  }
}

export function stopSpeech() {
  cancelInternalPlayback(true);
}

export function pauseSpeech() {
  if (state.phase !== 'speaking' || !state.activeKey) return;

  if (state.activeMode === 'audio' && sharedAudioEl) {
    sharedAudioEl.pause();
    updateState({ phase: 'paused' });
    return;
  }

  if (
    state.activeMode === 'speech' &&
    typeof window !== 'undefined' &&
    'speechSynthesis' in window
  ) {
    try {
      window.speechSynthesis.pause();
    } catch {
      // ignore
    }
    updateState({ phase: 'paused' });
  }
}

export async function resumeSpeech() {
  if (state.phase !== 'paused' || !state.activeKey) return;

  if (state.activeMode === 'audio' && sharedAudioEl) {
    try {
      sharedAudioEl.playbackRate = state.speed === 'slow' ? 0.78 : 1.0;
      await sharedAudioEl.play();
      updateState({ phase: 'speaking', error: null });
    } catch (err) {
      updateState({
        phase: 'idle',
        activeKey: null,
        activeMode: null,
        error: err instanceof Error ? err.message : 'Unable to resume Sanskrit audio.',
      });
    }
    return;
  }

  if (
    state.activeMode === 'speech' &&
    typeof window !== 'undefined' &&
    'speechSynthesis' in window
  ) {
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      updateState({ phase: 'speaking', error: null });
    } else if (currentSpeechReq && currentSpeechReq.key === state.activeKey) {
      if (currentSpeechReq.language === 'bn') {
        speakViaBrowserBengaliVoice(currentSpeechReq.key, currentSpeechReq.text);
      } else if (currentSpeechReq.language === 'mr') {
        speakViaBrowserMarathiVoice(currentSpeechReq.key, currentSpeechReq.text);
      } else if (currentSpeechReq.language === 'kn') {
        speakViaBrowserKannadaVoice(currentSpeechReq.key, currentSpeechReq.text);
      } else {
        speakViaBrowserSanskritVoice(currentSpeechReq.key, currentSpeechReq.text);
      }
    }
  }
}

function base64ToWavObjectUrl(base64: string, mimeType = 'audio/wav'): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return URL.createObjectURL(blob);
}

function setCachedAudioUrl(cacheKey: string, speechKey: string, url: string) {
  if (audioCache.size >= MAX_AUDIO_CACHE) {
    const oldestKey = audioCache.keys().next().value;
    if (oldestKey) {
      const oldUrl = audioCache.get(oldestKey);
      if (oldUrl) URL.revokeObjectURL(oldUrl);
      audioCache.delete(oldestKey);
    }
  }
  audioCache.set(cacheKey, url);
  if (!state.cachedKeys.includes(speechKey)) {
    updateState({ cachedKeys: [...state.cachedKeys, speechKey] });
  }
}

async function playAudioObjectUrl(key: string, audioUrl: string, nonce?: number): Promise<void> {
  const audio = getOrCreateSharedAudio();
  if (!audio) {
    throw new Error('Audio playback is unavailable in this browser.');
  }

  if (nonce !== undefined && playbackNonce !== nonce) return;

  audio.src = audioUrl;
  audio.currentTime = 0;
  audio.playbackRate = state.speed === 'slow' ? 0.78 : 1.0;
  if ('preservesPitch' in audio) {
    audio.preservesPitch = true;
  }

  updateState({
    activeKey: key,
    lastPlayedKey: key,
    activeMode: 'audio',
    phase: 'speaking',
    vagdhenuProgress: null,
    error: null,
  });

  await new Promise<void>((resolve, reject) => {
    audio.onended = () => {
      if (state.activeKey === key) {
        updateState({ activeKey: null, activeMode: null, phase: 'idle', lastPlayedKey: key });
      }
      resolve();
    };
    audio.onerror = () => {
      if (state.activeKey === key) {
        updateState({ activeKey: null, activeMode: null, phase: 'idle' });
      }
      reject(new Error('Could not play generated Sanskrit audio.'));
    };
    audio.play().catch(reject);
  });
}

async function speakViaVagdhenuBrowser(
  key: string,
  originalText: string,
  nonce: number,
  signal: AbortSignal
): Promise<void> {
  const cacheKey = `vagdhenu|${originalText}`;
  let audioUrl = audioCache.get(cacheKey);

  if (!audioUrl) {
    primeMobileAudioGesture();
    updateState({
      activeKey: key,
      activeMode: 'audio',
      phase: 'loading',
      vagdhenuProgress: {
        stage: vagdhenuEngine.isReady() ? 'ode' : 'bank',
        message: vagdhenuEngine.isReady()
          ? 'Synthesizing Sanskrit pronunciation…'
          : 'Loading HF Vāgdhenu Sanskrit TTS model…',
        progress: vagdhenuEngine.isReady() ? 15 : 2,
      },
      error: null,
    });

    const res = await vagdhenuEngine.synthesize(originalText, {
      speed: 0.9,
      signal,
      onProgress: (progress) => {
        if (playbackNonce === nonce) {
          updateState({ vagdhenuProgress: progress });
        }
      },
    });

    if (playbackNonce !== nonce) return;

    audioUrl = URL.createObjectURL(res.wavBlob);
    setCachedAudioUrl(cacheKey, key, audioUrl);
    updateState({
      vagdhenuCached: true,
      vagdhenuBackend: res.provider,
      vagdhenuProgress: null,
    });
  } else if (!state.cachedKeys.includes(key)) {
    updateState({ cachedKeys: [...state.cachedKeys, key] });
  }

  await playAudioObjectUrl(key, audioUrl, nonce);
}

async function speakViaServerTts(
  key: string,
  originalText: string,
  provider: 'gemini' | 'huggingface',
  transliteration?: string,
  nonce?: number,
  signal?: AbortSignal,
  language: 'sa' | 'bn' | 'mr' | 'kn' = 'sa'
): Promise<void> {
  const voice = provider === 'gemini' ? state.geminiVoice : state.hfApiModel || 'huggingface';
  const cacheKey = `${language}|${provider}|${voice}|${originalText}`;
  let audioUrl = audioCache.get(cacheKey);

  if (!audioUrl) {
    primeMobileAudioGesture();
    updateState({ activeKey: key, activeMode: 'audio', phase: 'loading', error: null });
    const resp = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        text: originalText,
        transliteration,
        slow: state.speed === 'slow',
        voice: provider === 'gemini' ? state.geminiVoice : undefined,
        provider,
        language,
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      audioBase64?: string;
      mimeType?: string;
      error?: string;
    };
    if (!resp.ok || !data.audioBase64) {
      throw new Error(data.error || `Audio request failed (HTTP ${resp.status}).`);
    }
    audioUrl = base64ToWavObjectUrl(data.audioBase64, data.mimeType || 'audio/wav');
    setCachedAudioUrl(cacheKey, key, audioUrl);
  } else if (!state.cachedKeys.includes(key)) {
    updateState({ cachedKeys: [...state.cachedKeys, key] });
  }

  await playAudioObjectUrl(key, audioUrl, nonce);
}

function speakViaBrowserBengaliVoice(key: string, originalText: string) {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    !('SpeechSynthesisUtterance' in window)
  ) {
    updateState({
      activeKey: null,
      activeMode: null,
      phase: 'idle',
      vagdhenuProgress: null,
      error: 'Speech playback is not supported in this browser.',
    });
    return;
  }

  const cached = browserCache.get(`bn|${key}`);
  const voice = cached?.voice ?? pickBestBengaliBrowserVoice();
  let spokenText = cached?.spokenText;
  let lang = cached?.lang;

  if (!spokenText) {
    const hasTrueBengali = voice ? isTrueBengaliVoice(voice) : false;
    spokenText = hasTrueBengali ? originalText : bengaliToPhoneticVoiceFallback(originalText);
    lang = hasTrueBengali ? voice?.lang || 'bn-IN' : voice?.lang || 'en-IN';
    browserCache.set(`bn|${key}`, { spokenText, voice, lang });
  }

  if (!state.cachedKeys.includes(key)) {
    updateState({ cachedKeys: [...state.cachedKeys, key] });
  }

  const wasBusy =
    window.speechSynthesis.speaking ||
    window.speechSynthesis.pending ||
    window.speechSynthesis.paused;

  if (wasBusy) {
    window.speechSynthesis.cancel();
  }

  const runSpeak = () => {
    const utterance = new SpeechSynthesisUtterance(spokenText);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else if (lang) {
      utterance.lang = lang;
    }

    utterance.rate = state.speed === 'slow' ? 0.74 : 0.92;
    utterance.pitch = 1.0;

    if (voice) {
      updateState({
        bengaliBrowserVoiceName: voice.name,
        bengaliBrowserVoiceLang: voice.lang,
      });
    }

    updateState({
      activeKey: key,
      lastPlayedKey: key,
      activeMode: 'speech',
      phase: 'speaking',
      vagdhenuProgress: null,
      error: null,
    });

    utterance.onend = () => {
      if (state.activeKey === key) {
        updateState({ activeKey: null, activeMode: null, phase: 'idle', lastPlayedKey: key });
      }
    };

    utterance.onerror = (ev) => {
      if (state.activeKey === key) {
        const msg =
          ev.error && ev.error !== 'interrupted' && ev.error !== 'canceled'
            ? `Browser voice playback error (${ev.error}).`
            : null;
        updateState({ activeKey: null, activeMode: null, phase: 'idle', error: msg });
      }
    };

    window.speechSynthesis.speak(utterance);
  };

  if (wasBusy) {
    pendingSpeakTimer = window.setTimeout(() => {
      pendingSpeakTimer = null;
      runSpeak();
    }, 60);
  } else {
    runSpeak();
  }
}

function speakViaBrowserMarathiVoice(key: string, originalText: string) {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    !('SpeechSynthesisUtterance' in window)
  ) {
    updateState({
      activeKey: null,
      activeMode: null,
      phase: 'idle',
      vagdhenuProgress: null,
      error: 'Speech playback is not supported in this browser.',
    });
    return;
  }

  const cached = browserCache.get(`mr|${key}`);
  const voice = cached?.voice ?? pickBestMarathiBrowserVoice();
  let spokenText = cached?.spokenText;
  let lang = cached?.lang;

  if (!spokenText) {
    const hasTrueMarathi = voice ? isTrueMarathiVoice(voice) : false;
    spokenText = hasTrueMarathi ? originalText : marathiToPhoneticVoiceFallback(originalText);
    lang = hasTrueMarathi ? voice?.lang || 'mr-IN' : voice?.lang || 'en-IN';
    browserCache.set(`mr|${key}`, { spokenText, voice, lang });
  }

  if (!state.cachedKeys.includes(key)) {
    updateState({ cachedKeys: [...state.cachedKeys, key] });
  }

  const wasBusy =
    window.speechSynthesis.speaking ||
    window.speechSynthesis.pending ||
    window.speechSynthesis.paused;

  if (wasBusy) {
    window.speechSynthesis.cancel();
  }

  const runSpeak = () => {
    const utterance = new SpeechSynthesisUtterance(spokenText);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else if (lang) {
      utterance.lang = lang;
    }

    utterance.rate = state.speed === 'slow' ? 0.74 : 0.92;
    utterance.pitch = 1.0;

    if (voice) {
      updateState({
        marathiBrowserVoiceName: voice.name,
        marathiBrowserVoiceLang: voice.lang,
      });
    }

    updateState({
      activeKey: key,
      lastPlayedKey: key,
      activeMode: 'speech',
      phase: 'speaking',
      vagdhenuProgress: null,
      error: null,
    });

    utterance.onend = () => {
      if (state.activeKey === key) {
        updateState({ activeKey: null, activeMode: null, phase: 'idle', lastPlayedKey: key });
      }
    };

    utterance.onerror = (ev) => {
      if (state.activeKey === key) {
        const msg =
          ev.error && ev.error !== 'interrupted' && ev.error !== 'canceled'
            ? `Browser voice playback error (${ev.error}).`
            : null;
        updateState({ activeKey: null, activeMode: null, phase: 'idle', error: msg });
      }
    };

    window.speechSynthesis.speak(utterance);
  };

  if (wasBusy) {
    pendingSpeakTimer = window.setTimeout(() => {
      pendingSpeakTimer = null;
      runSpeak();
    }, 60);
  } else {
    runSpeak();
  }
}

function speakViaBrowserKannadaVoice(key: string, originalText: string) {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    !('SpeechSynthesisUtterance' in window)
  ) {
    updateState({
      activeKey: null,
      activeMode: null,
      phase: 'idle',
      vagdhenuProgress: null,
      error: 'Speech playback is not supported in this browser.',
    });
    return;
  }

  const cached = browserCache.get(`kn|${key}`);
  const voice = cached?.voice ?? pickBestKannadaBrowserVoice();
  let spokenText = cached?.spokenText;
  let lang = cached?.lang;

  if (!spokenText) {
    const hasTrueKannada = voice ? isTrueKannadaVoice(voice) : false;
    spokenText = hasTrueKannada ? originalText : kannadaToPhoneticVoiceFallback(originalText);
    lang = hasTrueKannada ? voice?.lang || 'kn-IN' : voice?.lang || 'en-IN';
    browserCache.set(`kn|${key}`, { spokenText, voice, lang });
  }

  if (!state.cachedKeys.includes(key)) {
    updateState({ cachedKeys: [...state.cachedKeys, key] });
  }

  const wasBusy =
    window.speechSynthesis.speaking ||
    window.speechSynthesis.pending ||
    window.speechSynthesis.paused;

  if (wasBusy) {
    window.speechSynthesis.cancel();
  }

  const runSpeak = () => {
    const utterance = new SpeechSynthesisUtterance(spokenText);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else if (lang) {
      utterance.lang = lang;
    }

    utterance.rate = state.speed === 'slow' ? 0.74 : 0.92;
    utterance.pitch = 1.0;

    if (voice) {
      updateState({
        kannadaBrowserVoiceName: voice.name,
        kannadaBrowserVoiceLang: voice.lang,
      });
    }

    updateState({
      activeKey: key,
      lastPlayedKey: key,
      activeMode: 'speech',
      phase: 'speaking',
      vagdhenuProgress: null,
      error: null,
    });

    utterance.onend = () => {
      if (state.activeKey === key) {
        updateState({ activeKey: null, activeMode: null, phase: 'idle', lastPlayedKey: key });
      }
    };

    utterance.onerror = (ev) => {
      if (state.activeKey === key) {
        const msg =
          ev.error && ev.error !== 'interrupted' && ev.error !== 'canceled'
            ? `Browser voice playback error (${ev.error}).`
            : null;
        updateState({ activeKey: null, activeMode: null, phase: 'idle', error: msg });
      }
    };

    window.speechSynthesis.speak(utterance);
  };

  if (wasBusy) {
    pendingSpeakTimer = window.setTimeout(() => {
      pendingSpeakTimer = null;
      runSpeak();
    }, 60);
  } else {
    runSpeak();
  }
}

function speakViaBrowserSanskritVoice(key: string, originalText: string) {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    !('SpeechSynthesisUtterance' in window)
  ) {
    updateState({
      activeKey: null,
      activeMode: null,
      phase: 'idle',
      vagdhenuProgress: null,
      error: 'Speech playback is not supported in this browser.',
    });
    return;
  }

  const cached = browserCache.get(key);
  const voice = cached?.voice ?? pickBestSanskritBrowserVoice();
  let spokenText = cached?.spokenText;
  let lang = cached?.lang;

  if (!spokenText) {
    const hasTrueSanskrit = voice ? isTrueSanskritVoice(voice) : false;
    spokenText = hasTrueSanskrit ? originalText : devanagariToIndicPhonetic(originalText);
    lang = hasTrueSanskrit ? voice?.lang || 'sa-IN' : voice?.lang || 'en-IN';
    browserCache.set(key, { spokenText, voice, lang });
  }

  if (!state.cachedKeys.includes(key)) {
    updateState({ cachedKeys: [...state.cachedKeys, key] });
  }

  const wasBusy =
    window.speechSynthesis.speaking ||
    window.speechSynthesis.pending ||
    window.speechSynthesis.paused;

  if (wasBusy) {
    window.speechSynthesis.cancel();
  }

  const runSpeak = () => {
    const utterance = new SpeechSynthesisUtterance(spokenText);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else if (lang) {
      utterance.lang = lang;
    }

    utterance.rate = state.speed === 'slow' ? 0.72 : 0.88;
    utterance.pitch = 1.0;

    if (voice) {
      updateState({
        browserVoiceName: voice.name,
        browserVoiceLang: voice.lang,
      });
    }

    updateState({
      activeKey: key,
      lastPlayedKey: key,
      activeMode: 'speech',
      phase: 'speaking',
      vagdhenuProgress: null,
      error: null,
    });

    utterance.onend = () => {
      if (state.activeKey === key) {
        updateState({ activeKey: null, activeMode: null, phase: 'idle', lastPlayedKey: key });
      }
    };

    utterance.onerror = (ev) => {
      if (state.activeKey === key) {
        const msg =
          ev.error && ev.error !== 'interrupted' && ev.error !== 'canceled'
            ? `Browser voice playback error (${ev.error}).`
            : null;
        updateState({ activeKey: null, activeMode: null, phase: 'idle', error: msg });
      }
    };

    window.speechSynthesis.speak(utterance);
  };

  if (wasBusy) {
    pendingSpeakTimer = window.setTimeout(() => {
      pendingSpeakTimer = null;
      runSpeak();
    }, 60);
  } else {
    runSpeak();
  }
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

export async function replaySanskrit(options: {
  key: string;
  text: string;
  transliteration?: string;
  language?: 'sa' | 'bn' | 'mr' | 'kn';
}) {
  initSpeechSupport();

  const originalText = options.text.trim();
  if (!originalText) return;

  const lang: 'sa' | 'bn' | 'mr' | 'kn' =
    options.language === 'bn'
      ? 'bn'
      : options.language === 'mr'
      ? 'mr'
      : options.language === 'kn'
      ? 'kn'
      : 'sa';

  cancelInternalPlayback(false);
  const myNonce = playbackNonce;
  const abortController = new AbortController();
  currentAbortController = abortController;
  currentSpeechReq = {
    key: options.key,
    text: originalText,
    transliteration: options.transliteration,
    language: lang,
  };

  const pref = state.enginePreference;

  if (lang === 'bn' || lang === 'mr' || lang === 'kn') {
    if (pref === 'gemini' || (pref === 'auto' && state.geminiConfigured)) {
      try {
        await speakViaServerTts(
          options.key,
          originalText,
          'gemini',
          options.transliteration,
          myNonce,
          abortController.signal,
          lang
        );
        return;
      } catch (err) {
        if (isAbortError(err) || playbackNonce !== myNonce) return;
        if (pref === 'gemini') {
          const langLabel =
            lang === 'bn' ? 'Bengali' : lang === 'mr' ? 'Marathi' : 'Kannada';
          updateState({
            activeKey: null,
            activeMode: null,
            phase: 'idle',
            vagdhenuProgress: null,
            error:
              err instanceof Error
                ? err.message
                : `Unable to synthesize ${langLabel} audio.`,
          });
          return;
        }
      }
    }

    if (lang === 'bn') {
      speakViaBrowserBengaliVoice(options.key, originalText);
    } else if (lang === 'mr') {
      speakViaBrowserMarathiVoice(options.key, originalText);
    } else {
      speakViaBrowserKannadaVoice(options.key, originalText);
    }
    return;
  }

  if (pref === 'browser') {
    speakViaBrowserSanskritVoice(options.key, originalText);
    return;
  }

  if (pref === 'gemini') {
    try {
      await speakViaServerTts(
        options.key,
        originalText,
        'gemini',
        options.transliteration,
        myNonce,
        abortController.signal,
        'sa'
      );
      return;
    } catch (err) {
      if (isAbortError(err) || playbackNonce !== myNonce) return;
      updateState({
        activeKey: null,
        activeMode: null,
        phase: 'idle',
        vagdhenuProgress: null,
        error: err instanceof Error ? err.message : 'Unable to synthesize Sanskrit audio.',
      });
      return;
    }
  }

  if (pref === 'huggingface-api') {
    try {
      await speakViaServerTts(
        options.key,
        originalText,
        'huggingface',
        options.transliteration,
        myNonce,
        abortController.signal,
        'sa'
      );
      return;
    } catch (err) {
      if (isAbortError(err) || playbackNonce !== myNonce) return;
      updateState({
        activeKey: null,
        activeMode: null,
        phase: 'idle',
        vagdhenuProgress: null,
        error: err instanceof Error ? err.message : 'Unable to reach Hugging Face TTS API.',
      });
      return;
    }
  }

  // 'vagdhenu' or 'auto' (prefers Hugging Face Vāgdhenu Sanskrit ONNX/WASM model)
  try {
    await speakViaVagdhenuBrowser(options.key, originalText, myNonce, abortController.signal);
    return;
  } catch (err) {
    if (isAbortError(err) || playbackNonce !== myNonce) return;

    if (pref === 'vagdhenu') {
      updateState({
        activeKey: null,
        activeMode: null,
        phase: 'idle',
        vagdhenuProgress: null,
        error:
          err instanceof Error
            ? `HF Vāgdhenu error: ${err.message}`
            : 'Unable to run HF Vāgdhenu Sanskrit TTS in this browser.',
      });
      return;
    }

    // In 'auto' mode, gracefully fall back to configured server TTS or Device Sanskrit Voice
    if (state.geminiConfigured) {
      try {
        await speakViaServerTts(
          options.key,
          originalText,
          'gemini',
          options.transliteration,
          myNonce,
          abortController.signal,
          'sa'
        );
        return;
      } catch (serverErr) {
        if (isAbortError(serverErr) || playbackNonce !== myNonce) return;
      }
    } else if (state.huggingfaceApiConfigured) {
      try {
        await speakViaServerTts(
          options.key,
          originalText,
          'huggingface',
          options.transliteration,
          myNonce,
          abortController.signal,
          'sa'
        );
        return;
      } catch (serverErr) {
        if (isAbortError(serverErr) || playbackNonce !== myNonce) return;
      }
    }

    speakViaBrowserSanskritVoice(options.key, originalText);
  }
}

export async function speakSanskrit(options: {
  key: string;
  text: string;
  transliteration?: string;
  language?: 'sa' | 'bn' | 'mr' | 'kn';
}) {
  initSpeechSupport();

  const originalText = options.text.trim();
  if (!originalText) return;

  // Toggle Play <-> Pause when clicking the active item
  if (state.activeKey === options.key) {
    if (state.phase === 'speaking') {
      pauseSpeech();
      return;
    }
    if (state.phase === 'paused') {
      await resumeSpeech();
      return;
    }
    if (state.phase === 'loading') {
      stopSpeech();
      return;
    }
  }

  await replaySanskrit(options);
}
