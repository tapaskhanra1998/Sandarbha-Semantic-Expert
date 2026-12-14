import { Loader2, Pause, Play, RotateCcw, Volume2 } from 'lucide-react';
import {
  clearSpeechError,
  replaySanskrit,
  setGeminiVoice,
  setSpeechSpeed,
  setTtsEnginePreference,
  speakSanskrit,
  stopSpeech,
  switchToInstantDeviceVoiceAndReplay,
  useSpeechEngineState,
  type GeminiVoiceName,
  type TtsEnginePreference,
} from '../utils/sanskritSpeech.js';

interface PronounceButtonProps {
  speechKey: string;
  text: string;
  transliteration?: string;
  language?: 'sa' | 'bn' | 'mr' | 'kn';
  label?: string;
  size?: 'sm' | 'md';
  variant?: 'primary' | 'subtle';
  className?: string;
}

export function PronounceButton({
  speechKey,
  text,
  transliteration,
  language = 'sa',
  label,
  size = 'md',
  variant = 'subtle',
  className = '',
}: PronounceButtonProps) {
  const speech = useSpeechEngineState();
  const isCurrent = speech.activeKey === speechKey && speech.phase !== 'idle';
  const isLoading = isCurrent && speech.phase === 'loading';
  const isSpeaking = isCurrent && speech.phase === 'speaking';
  const isPaused = isCurrent && speech.phase === 'paused';
  const isCachedOrLast =
    speech.lastPlayedKey === speechKey || speech.cachedKeys.includes(speechKey);
  const showReplay = isSpeaking || isPaused || isCachedOrLast;
  const langLabel =
    language === 'bn'
      ? 'Bengali'
      : language === 'mr'
      ? 'Marathi'
      : language === 'kn'
      ? 'Kannada'
      : 'Sanskrit';

  const sizeClasses =
    size === 'sm'
      ? label
        ? 'min-h-[38px] sm:min-h-[32px] px-2.5 py-1 text-xs'
        : 'min-h-[38px] min-w-[38px] sm:min-h-[30px] sm:min-w-[30px] p-1.5 text-xs'
      : 'min-h-[42px] px-3.5 py-2 text-xs font-medium';

  const replaySizeClasses =
    size === 'sm'
      ? 'min-h-[38px] min-w-[36px] sm:min-h-[30px] sm:min-w-[30px] p-1.5'
      : 'min-h-[42px] min-w-[38px] p-2';

  const variantClasses = isCurrent
    ? 'border-[#1E40AF] bg-[#EEF2FF] text-[#1E3A8A] shadow-xs'
    : variant === 'primary'
    ? 'border-[#1E40AF]/30 bg-[#EEF2FF]/70 text-[#1E3A8A] hover:bg-[#E0E7FF] hover:border-[#1E40AF]/60'
    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 hover:text-[#1E40AF]';

  const ariaLabel = isLoading
    ? `Generating ${langLabel} pronunciation of ${text}`
    : isSpeaking
    ? `Pause pronunciation of ${text}`
    : isPaused
    ? `Resume pronunciation of ${text}`
    : `Listen to ${langLabel} pronunciation of ${text}`;

  return (
    <span className={`inline-flex items-center gap-1 shrink-0 ${className}`}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          void speakSanskrit({ key: speechKey, text, transliteration, language });
        }}
        aria-label={ariaLabel}
        aria-pressed={isSpeaking || isPaused}
        title={ariaLabel}
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] ${sizeClasses} ${variantClasses}`}
      >
        {isLoading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
        ) : isSpeaking ? (
          <Pause className="h-3.5 w-3.5 shrink-0" />
        ) : isPaused ? (
          <Play className="h-3.5 w-3.5 fill-current shrink-0" />
        ) : (
          <Volume2 className="h-3.5 w-3.5 shrink-0" />
        )}
        {label && (
          <span>
            {isLoading ? 'Loading…' : isSpeaking ? 'Pause' : isPaused ? 'Resume' : label}
          </span>
        )}
      </button>

      {showReplay && !isLoading && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void replaySanskrit({ key: speechKey, text, transliteration, language });
          }}
          aria-label={`Replay ${langLabel} pronunciation of ${text}`}
          title="Replay from cache"
          className={`inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 hover:text-[#1E40AF] transition-colors shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] ${replaySizeClasses}`}
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      )}
    </span>
  );
}

interface VoiceSettingsControlProps {
  compact?: boolean;
  language?: 'sa' | 'bn' | 'mr' | 'kn';
}

const GEMINI_VOICES: { id: GeminiVoiceName; label: string }[] = [
  { id: 'Kore', label: 'Kore' },
  { id: 'Charon', label: 'Charon' },
  { id: 'Puck', label: 'Puck' },
  { id: 'Zephyr', label: 'Zephyr' },
];

export function VoiceSettingsControl({
  compact = false,
  language = 'sa',
}: VoiceSettingsControlProps) {
  const speech = useSpeechEngineState();
  const isIndicGeminiOrDevice = language === 'bn' || language === 'mr' || language === 'kn';
  const langLabel =
    language === 'bn'
      ? 'Bengali'
      : language === 'mr'
      ? 'Marathi'
      : language === 'kn'
      ? 'Kannada'
      : 'Sanskrit';
  const usingGemini = speech.enginePreference === 'gemini' && speech.geminiConfigured === true;
  const usingBrowser = speech.enginePreference === 'browser';

  const activeBrowserLang =
    language === 'bn'
      ? speech.bengaliBrowserVoiceLang
      : language === 'mr'
      ? speech.marathiBrowserVoiceLang
      : language === 'kn'
      ? speech.kannadaBrowserVoiceLang
      : speech.browserVoiceLang;

  return (
    <div className="inline-flex flex-wrap items-center gap-2 text-xs">
      {/* Pace Selector: Normal vs Slow learner cadence */}
      <div
        role="group"
        aria-label={`${langLabel} pronunciation speed`}
        className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5"
      >
        <button
          type="button"
          onClick={() => setSpeechSpeed('normal')}
          className={`min-h-[32px] rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
            speech.speed === 'normal'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          1× {langLabel}
        </button>
        <button
          type="button"
          onClick={() => setSpeechSpeed('slow')}
          className={`min-h-[32px] rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
            speech.speed === 'slow'
              ? 'bg-white text-[#1E40AF] shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          0.75× Slow
        </button>
      </div>

      {!compact && (
        <div className="inline-flex flex-wrap items-center gap-1.5">
          {isIndicGeminiOrDevice ? (
            <select
              aria-label={`${langLabel} pronunciation voice engine`}
              value={
                speech.enginePreference === 'gemini' || speech.enginePreference === 'browser'
                  ? speech.enginePreference
                  : 'auto'
              }
              onChange={(e) => setTtsEnginePreference(e.target.value as TtsEnginePreference)}
              className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 focus:border-[#1E40AF] focus:outline-none"
            >
              <option value="auto">
                Auto ({speech.geminiConfigured ? `Gemini ${langLabel} AI` : `Device ${langLabel} Voice`})
              </option>
              {speech.geminiConfigured && <option value="gemini">Gemini {langLabel} AI</option>}
              <option value="browser">Device {langLabel} Voice</option>
            </select>
          ) : (
            <select
              aria-label="Sanskrit pronunciation voice engine"
              value={speech.enginePreference}
              onChange={(e) => setTtsEnginePreference(e.target.value as TtsEnginePreference)}
              className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 focus:border-[#1E40AF] focus:outline-none"
            >
              <option value="auto">
                Auto (HF Vāgdhenu{speech.vagdhenuCached ? ' · Cached' : ''})
              </option>
              <option value="vagdhenu">
                HF Vāgdhenu (Sanskrit ONNX{speech.vagdhenuCached ? ' · Cached' : ''})
              </option>
              {speech.huggingfaceApiConfigured && (
                <option value="huggingface-api">
                  HF API ({speech.hfApiModel || 'Sanskrit_TTS'})
                </option>
              )}
              {speech.geminiConfigured && <option value="gemini">Gemini Sanskrit AI</option>}
              <option value="browser">Device Sanskrit Voice</option>
            </select>
          )}

          {usingGemini && (
            <select
              aria-label="AI voice timbre"
              value={speech.geminiVoice}
              onChange={(e) => setGeminiVoice(e.target.value as GeminiVoiceName)}
              className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 focus:border-[#1E40AF] focus:outline-none"
            >
              {GEMINI_VOICES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          )}

          {!isIndicGeminiOrDevice && !usingBrowser && !usingGemini && (
            <span className="font-mono-tabular text-[11px] text-slate-500">
              Model: gnumanth/sanskrit-tts-wasm
              {speech.vagdhenuBackend ? ` (${speech.vagdhenuBackend.toUpperCase()})` : ''}
            </span>
          )}
        </div>
      )}

      {!compact && (usingBrowser || (isIndicGeminiOrDevice && !speech.geminiConfigured)) && activeBrowserLang && (
        <span className="font-mono-tabular text-[11px] text-slate-500">
          Voice: {langLabel} ({activeBrowserLang})
        </span>
      )}
    </div>
  );
}

export function SpeechErrorBanner({
  language = 'sa',
}: {
  language?: 'sa' | 'bn' | 'mr' | 'kn';
}) {
  const speech = useSpeechEngineState();
  const langLabel =
    language === 'bn'
      ? 'Bengali'
      : language === 'mr'
      ? 'Marathi'
      : language === 'kn'
      ? 'Kannada'
      : 'Sanskrit';

  if (speech.phase === 'loading' && speech.vagdhenuProgress && language === 'sa') {
    const pct = Math.max(0, Math.min(100, Math.round(speech.vagdhenuProgress.progress)));
    return (
      <div className="mx-auto mt-3 w-full max-w-[1200px] px-4 sm:px-6">
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs text-indigo-950">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">{speech.vagdhenuProgress.message}</span>
            <div className="flex items-center gap-3">
              <span className="font-mono-tabular text-[11px] font-semibold">{pct}%</span>
              <button
                type="button"
                onClick={switchToInstantDeviceVoiceAndReplay}
                className="font-semibold text-[#1E40AF] underline cursor-pointer"
              >
                Use Instant Device Voice
              </button>
              <button
                type="button"
                onClick={stopSpeech}
                className="font-medium text-slate-600 underline cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-indigo-200">
            <div
              className="h-full rounded-full bg-[#1E40AF] transition-all duration-150"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      </div>
    );
  }

  if (!speech.error) return null;

  return (
    <div className="mx-auto mt-3 w-full max-w-[1200px] px-4 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
        <span>{speech.error}</span>
        <div className="flex items-center gap-3">
          {speech.enginePreference !== 'browser' && (
            <button
              type="button"
              onClick={() => setTtsEnginePreference('browser')}
              className="font-semibold text-[#1E40AF] underline cursor-pointer"
            >
              Use Device {langLabel} Voice
            </button>
          )}
          <button
            type="button"
            onClick={clearSpeechError}
            className="font-medium underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
}
