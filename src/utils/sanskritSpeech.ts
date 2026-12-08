import { useSyncExternalStore } from 'react';
import {
  devanagariToIndicPhonetic,
  prepareSanskritForIndicTts,
} from '../../shared/sanskrit.js';

export type TtsEnginePreference = 'auto' | 'gemini' | 'browser';
export type SpeechSpeed = 'normal' | 'slow';
export type GeminiVoiceName = 'Kore' | 'Charon' | 'Puck' | 'Fenrir' | 'Zephyr';

export interface SpeechEngineState {
  activeKey: string | null;
  phase: 'idle' | 'loading' | 'speaking';
  enginePreference: TtsEnginePreference;
  speed: SpeechSpeed;
  geminiVoice: GeminiVoiceName;
  serverTtsConfigured: boolean | null;
  browserSpeechSupported: boolean;
  browserVoiceName: string | null;
  browserVoiceLang: string | null;
  error: string | null;
}

const STORAGE_ENGINE_KEY = 'sandarbha_tts_engine_v1';
const STORAGE_SPEED_KEY = 'sandarbha_tts_speed_v1';
const STORAGE_VOICE_KEY = 'sandarbha_tts_voice_v1';
const MAX_AUDIO_CACHE = 80;

function readStoredEngine(): TtsEnginePreference {
  try {
    const val = localStorage.getItem(STORAGE_ENGINE_KEY);
    if (val === 'auto' || val === 'gemini' || val === 'browser') return val;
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
    if (val === 'Kore' || val === 'Charon' || val === 'Puck' || val === 'Fenrir' || val === 'Zephyr') {
      return val;
    }
  } catch {
    // ignore
  }
  return 'Kore';
}

const audioCache = new Map<string, string>();
let currentAudio: HTMLAudioElement | null = null;
let serverProbeStarted = false;
let voicesInitStarted = false;

let state: SpeechEngineState = {
  activeKey: null,
  phase: 'idle',
  enginePreference: typeof window !== 'undefined' ? readStoredEngine() : 'auto',
  speed: typeof window !== 'undefined' ? readStoredSpeed() : 'normal',
  geminiVoice: typeof window !== 'undefined' ? readStoredVoice() : 'Kore',
  serverTtsConfigured: null,
  browserSpeechSupported:
    typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window,
  browserVoiceName: null,
  browserVoiceLang: null,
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

function scoreIndicVoice(voice: SpeechSynthesisVoice): number {
  const lang = (voice.lang || '').toLowerCase();
  const name = (voice.name || '').toLowerCase();
  let score = 0;

  if (lang === 'sa-in' || lang === 'sa') {
    score = 1000;
  } else if (lang === 'hi-in' || lang === 'hi') {
    score = 850;
  } else if (lang === 'mr-in' || lang === 'mr' || lang === 'ne-in' || lang === 'ne') {
    // Marathi & Nepali voices natively articulate Devanagari script with clear Indic phonology
    score = 780;
  } else if (lang === 'en-in') {
    score = 520;
  } else if (
    lang.endsWith('-in') ||
    /^(kn|te|ta|ml|bn|gu|pa|or|as)/.test(lang)
  ) {
    score = 450;
  } else if (lang.startsWith('en')) {
    score = 100;
  }

  // Boost higher-quality Indic voices across macOS, Windows, Chrome, and Android
  if (
    name.includes('google') ||
    name.includes('natural') ||
    name.includes('swara') ||
    name.includes('madhur') ||
    name.includes('hemant') ||
    name.includes('lekha') ||
    name.includes('rishi') ||
    name.includes('veena') ||
    name.includes('neerja') ||
    name.includes('prabhat') ||
    name.includes('kalpana')
  ) {
    score += 40;
  }

  return score;
}

export function pickBestIndicBrowserVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const sorted = [...voices].sort((a, b) => scoreIndicVoice(b) - scoreIndicVoice(a));
  return sorted[0] ?? null;
}

function refreshBrowserVoiceMetadata() {
  const best = pickBestIndicBrowserVoice();
  if (best) {
    updateState({
      browserVoiceName: best.name,
      browserVoiceLang: best.lang,
    });
  }
}

export function initSpeechSupport() {
  if (typeof window === 'undefined') return;

  if (!voicesInitStarted && 'speechSynthesis' in window) {
    voicesInitStarted = true;
    refreshBrowserVoiceMetadata();
    window.speechSynthesis.addEventListener('voiceschanged', refreshBrowserVoiceMetadata);
  }

  if (!serverProbeStarted) {
    serverProbeStarted = true;
    fetch('/api/tts')
      .then(async (resp) => {
        if (!resp.ok) return null;
        const ct = resp.headers.get('content-type') || '';
        if (!ct.includes('application/json')) return null;
        return (await resp.json()) as { configured?: boolean };
      })
      .then((data) => {
        if (data && typeof data.configured === 'boolean') {
          updateState({ serverTtsConfigured: data.configured });
        } else {
          updateState({ serverTtsConfigured: false });
        }
      })
      .catch(() => {
        updateState({ serverTtsConfigured: false });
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

export function setSpeechSpeed(speed: SpeechSpeed) {
  try {
    localStorage.setItem(STORAGE_SPEED_KEY, speed);
  } catch {
    // ignore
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

export function stopSpeech() {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.currentTime = 0;
    currentAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  updateState({ activeKey: null, phase: 'idle' });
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

function setCachedAudioUrl(key: string, url: string) {
  if (audioCache.size >= MAX_AUDIO_CACHE) {
    const oldestKey = audioCache.keys().next().value;
    if (oldestKey) {
      const oldUrl = audioCache.get(oldestKey);
      if (oldUrl) URL.revokeObjectURL(oldUrl);
      audioCache.delete(oldestKey);
    }
  }
  audioCache.set(key, url);
}

async function speakViaGeminiServer(
  key: string,
  text: string,
  transliteration?: string
): Promise<void> {
  const slow = state.speed === 'slow';
  const voice = state.geminiVoice;
  const cacheKey = `${voice}|${slow ? 'slow' : 'normal'}|${text}`;
  let audioUrl = audioCache.get(cacheKey);

  if (!audioUrl) {
    updateState({ activeKey: key, phase: 'loading', error: null });
    const resp = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, transliteration, slow, voice }),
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
    setCachedAudioUrl(cacheKey, audioUrl);
  }

  // Bail out cleanly if user stopped or switched before audio arrived
  if (state.activeKey !== key) return;

  const audio = new Audio(audioUrl);
  currentAudio = audio;
  updateState({ activeKey: key, phase: 'speaking', error: null });

  await new Promise<void>((resolve, reject) => {
    audio.onended = () => {
      if (currentAudio === audio) {
        currentAudio = null;
        updateState({ activeKey: null, phase: 'idle' });
      }
      resolve();
    };
    audio.onerror = () => {
      if (currentAudio === audio) {
        currentAudio = null;
        updateState({ activeKey: null, phase: 'idle' });
      }
      reject(new Error('Could not play synthesized audio stream.'));
    };
    audio.play().catch(reject);
  });
}

function speakViaBrowserIndicVoice(key: string, text: string) {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    !('SpeechSynthesisUtterance' in window)
  ) {
    updateState({
      activeKey: null,
      phase: 'idle',
      error: 'Speech playback is not supported in this browser.',
    });
    return;
  }

  window.speechSynthesis.cancel();
  const voice = pickBestIndicBrowserVoice();
  const langLower = (voice?.lang || '').toLowerCase();
  const supportsDevanagari =
    langLower.startsWith('sa') ||
    langLower.startsWith('hi') ||
    langLower.startsWith('mr') ||
    langLower.startsWith('ne');

  const spokenText = supportsDevanagari
    ? prepareSanskritForIndicTts(text)
    : devanagariToIndicPhonetic(text);

  const utterance = new SpeechSynthesisUtterance(spokenText);
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang;
  } else {
    utterance.lang = 'hi-IN';
  }

  // Measured learner pacing; slightly slower for clear Indic syllable enunciation
  utterance.rate = state.speed === 'slow' ? 0.74 : 0.92;
  utterance.pitch = 1.0;

  if (voice) {
    updateState({
      browserVoiceName: voice.name,
      browserVoiceLang: voice.lang,
    });
  }

  updateState({ activeKey: key, phase: 'speaking', error: null });

  utterance.onend = () => {
    if (state.activeKey === key) {
      updateState({ activeKey: null, phase: 'idle' });
    }
  };

  utterance.onerror = (ev) => {
    if (state.activeKey === key) {
      const msg =
        ev.error && ev.error !== 'interrupted' && ev.error !== 'canceled'
          ? `Browser voice playback error (${ev.error}).`
          : null;
      updateState({ activeKey: null, phase: 'idle', error: msg });
    }
  };

  window.speechSynthesis.speak(utterance);
}

export async function speakSanskrit(options: {
  key: string;
  text: string;
  transliteration?: string;
}) {
  initSpeechSupport();

  const cleanText = prepareSanskritForIndicTts(options.text);
  if (!cleanText) return;

  // Clicking the currently active item toggles playback off
  if (state.activeKey === options.key && state.phase !== 'idle') {
    stopSpeech();
    return;
  }

  stopSpeech();

  const shouldUseGemini =
    state.enginePreference === 'gemini' ||
    (state.enginePreference === 'auto' && state.serverTtsConfigured === true);

  if (shouldUseGemini) {
    try {
      await speakViaGeminiServer(options.key, cleanText, options.transliteration);
      return;
    } catch (err) {
      updateState({
        activeKey: null,
        phase: 'idle',
        error: err instanceof Error ? err.message : 'Unable to play Indic AI voice.',
      });
      return;
    }
  }

  speakViaBrowserIndicVoice(options.key, cleanText);
}
