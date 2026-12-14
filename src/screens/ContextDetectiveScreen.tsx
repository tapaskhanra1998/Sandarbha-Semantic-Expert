import { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { CheckCircle2, Edit3, Eye, EyeOff, RotateCcw, Search } from 'lucide-react';
import type {
  HydratedMcq,
  LearnerAttempt,
  WordCorrectionRecord,
  WordRecord,
} from '../../shared/types.js';
import type { CorpusLanguage, QuizSessionConfig } from '../types/app.js';
import { useAuth } from '../contexts/AuthContext.js';
import { db } from '../firebase.js';
import { SentenceHighlight } from '../components/SentenceHighlight.js';
import { PronounceButton, VoiceSettingsControl } from '../components/PronounceButton.js';
import { WordCorrectionModal } from '../components/WordCorrectionModal.js';
import { parseWordCorrectionDoc } from '../utils/corrections.js';

import { buildQuizDeck, getDifficultWordIds } from '../utils/quizDeck.js';

interface ContextDetectiveScreenProps {
  language?: CorpusLanguage;
  words: WordRecord[];
  verifiedMcqs: HydratedMcq[];
  attempts: LearnerAttempt[];
  sessionConfig: QuizSessionConfig;
  currentIndex: number;
  onChangeSessionConfig: (config: QuizSessionConfig) => void;
  onChangeIndex: (index: number) => void;
  onSubmitAttempt: (mcq: HydratedMcq, selectedIndex: number) => void;
}

export function ContextDetectiveScreen({
  language = 'sa',
  words,
  verifiedMcqs,
  attempts,
  sessionConfig,
  currentIndex,
  onChangeSessionConfig,
  onChangeIndex,
  onSubmitAttempt,
}: ContextDetectiveScreenProps) {
  const isBn = language === 'bn';
  const isMr = language === 'mr';
  const isKn = language === 'kn';
  const scriptFont = isBn ? 'font-bn' : isMr ? 'font-mr' : isKn ? 'font-kn' : 'font-sa';
  const { user } = useAuth();
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [showTranslation, setShowTranslation] = useState(true);
  const [showClueHint, setShowClueHint] = useState(false);
  const [wordFilterSearch, setWordFilterSearch] = useState('');
  const [correctionMcq, setCorrectionMcq] = useState<HydratedMcq | null>(null);
  const [correctionBanner, setCorrectionBanner] = useState<string | null>(null);
  const [myCorrections, setMyCorrections] = useState<WordCorrectionRecord[]>([]);

  useEffect(() => {
    if (!user?.emailVerified) {
      setMyCorrections([]);
      return;
    }
    const uid = user.uid;
    let active = true;
    async function loadMyCorrections() {
      try {
        const q = query(
          collection(db, 'word_corrections'),
          where('submittedByUid', '==', uid),
          limit(50)
        );
        const snap = await getDocs(q);
        if (!active) return;
        const rows: WordCorrectionRecord[] = [];
        snap.forEach((docSnap) => {
          const parsed = parseWordCorrectionDoc(docSnap.data() as Record<string, unknown>);
          if (parsed) rows.push(parsed);
        });
        rows.sort((a, b) =>
          (b.createdAtIso ?? b.correction_id).localeCompare(a.createdAtIso ?? a.correction_id)
        );
        setMyCorrections(rows);
      } catch {
        // Ignore if user has no submitted corrections yet
      }
    }
    void loadMyCorrections();
    return () => {
      active = false;
    };
  }, [user]);

  const myCorrectionByMcqId = useMemo(() => {
    const map = new Map<string, WordCorrectionRecord>();
    for (const c of myCorrections) {
      const key = c.mcq_id || c.meaning_id;
      if (key && !map.has(key)) {
        map.set(key, c);
      }
    }
    return map;
  }, [myCorrections]);

  const difficultWordIds = useMemo(() => getDifficultWordIds(attempts), [attempts]);

  const quizWords = useMemo(() => {
    const counts = new Map<string, number>();
    for (const q of verifiedMcqs) {
      counts.set(q.word_id, (counts.get(q.word_id) ?? 0) + 1);
    }
    const q = wordFilterSearch.trim().toLowerCase();
    const list = words.filter((w) => {
      if (!counts.has(w.word_id)) return false;
      if (!q) return true;
      return (
        w.word.includes(q) ||
        w.transliteration.toLowerCase().includes(q) ||
        w.word_id.toLowerCase().includes(q)
      );
    });
    return { list: list.slice(0, 120), counts };
  }, [words, verifiedMcqs, wordFilterSearch]);

  const deck = useMemo(
    () => buildQuizDeck(verifiedMcqs, sessionConfig, attempts, language),
    [verifiedMcqs, sessionConfig, attempts, language]
  );

  const safeIndex = Math.min(currentIndex, Math.max(0, deck.length - 1));
  const activeMcq = deck[safeIndex];
  const progressPct = deck.length > 0 ? Math.round(((safeIndex + 1) / deck.length) * 100) : 0;

  const handleResetSelection = () => {
    setSelectedOption(null);
    setShowClueHint(false);
  };

  const handleCheckAnswer = () => {
    if (!activeMcq || selectedOption === null) return;
    onSubmitAttempt(activeMcq, selectedOption);
    setSelectedOption(null);
    setShowClueHint(false);
  };

  const handleSwitchMode = (nextConfig: QuizSessionConfig) => {
    setSelectedOption(null);
    setShowClueHint(false);
    onChangeSessionConfig(nextConfig);
    onChangeIndex(0);
  };

  if (!activeMcq) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        No verified questions found for this selection.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Deck Filter Controls */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">Context Detective</p>
          <h1 className="font-display text-2xl font-semibold text-slate-900 sm:text-3xl">
            Interactive Context Quiz
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Select the meaning of the highlighted word that fits the sentence&apos;s contextual and grammatical clues.
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => handleSwitchMode({ mode: 'demo10' })}
              className={`min-h-[38px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sessionConfig.mode === 'demo10'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Demo 10
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode({ mode: 'all100' })}
              className={`min-h-[38px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sessionConfig.mode === 'all100'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All {verifiedMcqs.length} MCQs
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode({ mode: 'difficult' })}
              className={`min-h-[38px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sessionConfig.mode === 'difficult'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Difficult ({difficultWordIds.size})
            </button>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
            <div className="relative w-full sm:w-40">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={wordFilterSearch}
                onChange={(e) => setWordFilterSearch(e.target.value)}
                placeholder="Search word…"
                aria-label="Filter quiz word dropdown"
                className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus:outline-none"
              />
            </div>

            <select
              aria-label={
                isBn
                  ? 'Filter quiz by Bengali word'
                  : isMr
                  ? 'Filter quiz by Marathi word'
                  : isKn
                  ? 'Filter quiz by Kannada word'
                  : 'Filter quiz by Sanskrit word'
              }
              value={sessionConfig.mode === 'word' ? sessionConfig.wordId ?? '' : ''}
              onChange={(e) => {
                const val = e.target.value;
                if (!val) {
                  handleSwitchMode({ mode: 'demo10' });
                } else {
                  handleSwitchMode({ mode: 'word', wordId: val });
                }
              }}
              className="min-h-[42px] w-full sm:w-48 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-[#1E40AF] focus:outline-none"
            >
              <option value="">Filter by Word ({quizWords.counts.size})…</option>
              {quizWords.list.map((w) => (
                <option key={w.word_id} value={w.word_id}>
                  {w.word} ({w.transliteration}) · {quizWords.counts.get(w.word_id)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Main Quiz Workspace */}
      <div className="mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-4 sm:p-8 space-y-5 sm:space-y-6">
        {/* Progress Header */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span className="font-medium text-slate-700">
              {activeMcq.mcq_id === (isBn ? 'BQ001' : isMr ? 'MQ001' : isKn ? 'KQ001' : 'Q001')
                ? 'Demo Question · '
                : ''}
              Question <span className="font-mono-tabular">{safeIndex + 1}</span> of{' '}
              <span className="font-mono-tabular">{deck.length}</span>
            </span>
            <span className="font-mono-tabular">
              {activeMcq.mcq_id} · {activeMcq.difficulty} · {progressPct}%
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-[#B45309] transition-all duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Native Script Sentence Stage */}
        <div className="space-y-3 border-y border-slate-200 py-5 sm:py-6">
          <p className="text-xl leading-relaxed text-slate-900 sm:text-[26px]">
            <SentenceHighlight
              sentence={activeMcq.sentence_sa}
              target={activeMcq.target_word}
              language={language}
            />
          </p>

          {showTranslation ? (
            <p className="text-sm sm:text-base text-slate-600">{activeMcq.translation_en}</p>
          ) : (
            <p className="text-sm italic text-slate-400">Translation hidden for self-challenge.</p>
          )}

          {correctionBanner && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-900">
              <span>{correctionBanner}</span>
              <button
                type="button"
                onClick={() => setCorrectionBanner(null)}
                className="underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => setShowTranslation((v) => !v)}
                className="inline-flex min-h-[36px] items-center gap-1.5 font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                {showTranslation ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {showTranslation ? 'Hide Translation' : 'Show Translation'}
              </button>
              <button
                type="button"
                onClick={() => setShowClueHint((v) => !v)}
                className="inline-flex min-h-[36px] items-center gap-1.5 font-medium text-[#1E40AF] hover:underline cursor-pointer"
              >
                {showClueHint ? 'Hide Context Hint' : 'Show Context Clue Hint'}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <PronounceButton
                speechKey={`quiz-sent-${language}-${activeMcq.mcq_id}`}
                language={language}
                text={activeMcq.sentence_sa}
                label="Listen Sentence"
                size="sm"
                variant="subtle"
              />
              <VoiceSettingsControl language={language} compact />
              <button
                type="button"
                onClick={() => setCorrectionMcq(activeMcq)}
                className="inline-flex min-h-[36px] sm:min-h-[30px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#1E40AF] whitespace-nowrap cursor-pointer"
              >
                <Edit3 className="h-3 w-3" />
                Correct Sentence
              </button>
            </div>
          </div>

          {(() => {
            const uc = myCorrectionByMcqId.get(activeMcq.mcq_id);
            if (!uc) return null;
            return (
              <p className="text-xs text-slate-600">
                Your correction:{' '}
                <span
                  className={`font-semibold ${
                    uc.status === 'pending'
                      ? 'text-amber-700'
                      : uc.status === 'rejected'
                      ? 'text-red-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {uc.status === 'pending'
                    ? 'Pending admin review'
                    : uc.status === 'rejected'
                    ? 'Rejected by admin'
                    : uc.status === 'edited_accepted'
                    ? 'Edited & accepted by admin'
                    : 'Accepted by admin'}
                </span>
                {(uc.reviewedByName || uc.reviewedByEmail) &&
                  ` (${
                    uc.reviewedByName && uc.reviewedByEmail
                      ? `${uc.reviewedByName} · ${uc.reviewedByEmail}`
                      : uc.reviewedByName || uc.reviewedByEmail
                  })`}
                {uc.adminComment && ` — ${uc.adminComment}`}
              </p>
            );
          })()}

          {showClueHint && (
            <div className="mt-2 rounded-lg border border-slate-200 bg-[#F8FAFC] px-4 py-3 text-xs text-slate-700">
              <span className="font-medium text-slate-900">Clue Words:</span>{' '}
              <span className={`${scriptFont} font-medium`}>
                {activeMcq.explanation.context_clue_sa}
              </span>{' '}
              — {activeMcq.explanation.context_clue_en}
            </div>
          )}
        </div>

        {/* Question Prompt & Options */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900">
              What does{' '}
              <span className={`${scriptFont} text-[#1E40AF]`}>{activeMcq.target_word}</span> mean
              in this sentence?
            </h2>
            <PronounceButton
              speechKey={`quiz-word-${language}-${activeMcq.mcq_id}`}
              language={language}
              text={activeMcq.target_word}
              transliteration={activeMcq.transliteration}
              label="Pronounce Word"
              size="sm"
              variant="primary"
            />
          </div>

          <div className="space-y-2.5" role="radiogroup" aria-label="Meaning options">
            {activeMcq.options.map((opt, idx) => {
              const isSelected = selectedOption === idx;
              const letter = ['A', 'B', 'C', 'D'][idx];
              return (
                <button
                  key={`${activeMcq.mcq_id}-opt-${idx}`}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => setSelectedOption(idx)}
                  className={`flex min-h-[52px] w-full items-center justify-between rounded-lg border px-3.5 py-3.5 sm:px-4 text-left text-sm transition-colors active:scale-[0.99] cursor-pointer ${
                    isSelected
                      ? 'border-[#1E40AF] bg-[#EEF2FF] text-[#1E3A8A] font-medium'
                      : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <span
                      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border font-mono-tabular text-xs ${
                        isSelected
                          ? 'border-[#1E40AF] bg-[#1E40AF] text-white'
                          : 'border-slate-300 text-slate-500'
                      }`}
                    >
                      {letter}
                    </span>
                    <span className="leading-snug">{opt}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Action Footer */}
        <div className="flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            disabled={selectedOption === null}
            onClick={handleCheckAnswer}
            className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-[#B45309] px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#92400E] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <CheckCircle2 className="h-4 w-4" />
            Check Answer
          </button>

          <div className="flex items-center justify-between gap-2 sm:justify-end">
            <button
              type="button"
              onClick={handleResetSelection}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                disabled={safeIndex === 0}
                onClick={() => {
                  setSelectedOption(null);
                  onChangeIndex(Math.max(0, safeIndex - 1));
                }}
                className="min-h-[44px] rounded-lg border border-slate-200 px-3.5 py-2 font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={safeIndex >= deck.length - 1}
                onClick={() => {
                  setSelectedOption(null);
                  onChangeIndex(Math.min(deck.length - 1, safeIndex + 1));
                }}
                className="min-h-[44px] rounded-lg border border-slate-200 px-3.5 py-2 font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                Skip
              </button>
            </div>
          </div>
        </div>
      </div>

      {correctionMcq && (
        <WordCorrectionModal
          key={`${language}-${correctionMcq.mcq_id}`}
          mcq={correctionMcq}
          language={language}
          initialScope="sentence_mcq"
          hideAnswerSpoilers
          onClose={() => setCorrectionMcq(null)}
          onSubmitted={(record) => {
            setMyCorrections((prev) => [record, ...prev]);
            setCorrectionBanner(
              `Sentence correction submitted for ${record.mcq_id}. The admin has been notified for review.`
            );
          }}
        />
      )}
    </div>
  );
}
