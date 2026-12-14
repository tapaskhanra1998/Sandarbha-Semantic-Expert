import { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import {
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eye,
  EyeOff,
  HelpCircle,
  Compass,
  Search,
} from 'lucide-react';
import type { HydratedMcq, WordCorrectionRecord, WordRecord } from '../../shared/types.js';
import type { CorpusLanguage } from '../types/app.js';
import { useAuth } from '../contexts/AuthContext.js';
import { db } from '../firebase.js';
import { SentenceHighlight } from '../components/SentenceHighlight.js';
import { PronounceButton, VoiceSettingsControl } from '../components/PronounceButton.js';
import { WordCorrectionModal } from '../components/WordCorrectionModal.js';
import { parseWordCorrectionDoc } from '../utils/corrections.js';

interface LearnByContextScreenProps {
  language?: CorpusLanguage;
  words: WordRecord[];
  verifiedMcqs: HydratedMcq[];
  selectedWordId: string;
  onSelectWord: (wordId: string) => void;
  onPracticeWordQuiz: (wordId: string, startMcqId?: string) => void;
  onExploreWord: (wordId: string) => void;
}

export function LearnByContextScreen({
  language = 'sa',
  words,
  verifiedMcqs,
  selectedWordId,
  onSelectWord,
  onPracticeWordQuiz,
  onExploreWord,
}: LearnByContextScreenProps) {
  const isBn = language === 'bn';
  const isMr = language === 'mr';
  const isKn = language === 'kn';
  const scriptFont = isBn ? 'font-bn' : isMr ? 'font-mr' : isKn ? 'font-kn' : 'font-sa';
  const { user } = useAuth();
  const [clueVisible, setClueVisible] = useState(true);
  const [wordSearch, setWordSearch] = useState('');
  const [indexByWord, setIndexByWord] = useState<Record<string, number>>({});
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

  const mcqWordsSet = useMemo(
    () => new Set(verifiedMcqs.map((q) => q.word_id)),
    [verifiedMcqs]
  );

  const visibleWordChips = useMemo(() => {
    const q = wordSearch.trim().toLowerCase();
    const withMcqs = words.filter((w) => mcqWordsSet.has(w.word_id));
    const pool = q
      ? withMcqs.filter(
          (w) =>
            w.word.includes(q) ||
            w.transliteration.toLowerCase().includes(q) ||
            w.word_id.toLowerCase().includes(q)
        )
      : withMcqs;

    const sliced = pool.slice(0, 24);
    const activeObj = words.find((w) => w.word_id === selectedWordId);
    if (activeObj && !sliced.some((w) => w.word_id === selectedWordId)) {
      return [activeObj, ...sliced.slice(0, 23)];
    }
    return sliced;
  }, [words, mcqWordsSet, wordSearch, selectedWordId]);

  const wordExamples = useMemo(() => {
    const filtered = verifiedMcqs.filter((q) => q.word_id === selectedWordId);
    return filtered.length > 0 ? filtered : verifiedMcqs.slice(0, 10);
  }, [verifiedMcqs, selectedWordId]);

  const currentIndex = Math.min(
    indexByWord[selectedWordId] ?? 0,
    Math.max(0, wordExamples.length - 1)
  );
  const activeItem = wordExamples[currentIndex];
  const activeWord = words.find((w) => w.word_id === (activeItem?.word_id ?? selectedWordId));

  const setCurrentIndex = (next: number) => {
    setIndexByWord((prev) => ({ ...prev, [selectedWordId]: next }));
  };

  if (!activeItem) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        No verified contextual examples available yet.
      </div>
    );
  }

  const correctMeaning = activeItem.options[activeItem.correct_index];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">Contextual Disambiguation</p>
          <h1 className="font-display text-2xl font-semibold text-slate-900 sm:text-3xl">
            Learn by Context
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Examine how surrounding words, inflections, and domain cues resolve polysemy in{' '}
            {isBn ? 'Bengali' : isMr ? 'Marathi' : isKn ? 'Kannada' : 'Sanskrit'}.
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <button
            type="button"
            onClick={() => onPracticeWordQuiz(activeItem.word_id, activeItem.mcq_id)}
            className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-[#B45309] px-4 py-2 text-xs font-semibold text-white shadow-sm ring-2 ring-[#FDE68A] hover:bg-[#92400E] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            Test in Context Detective Quiz
          </button>
          <button
            type="button"
            onClick={() => onExploreWord(activeItem.word_id)}
            className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Compass className="h-3.5 w-3.5" />
            All Senses of {activeWord?.word}
          </button>
        </div>
      </div>

      {/* Searchable Word Selector Strip */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative w-full sm:w-56 shrink-0">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={wordSearch}
            onChange={(e) => setWordSearch(e.target.value)}
            placeholder={
              isBn
                ? 'Find word (অর্থ, পাত্র...)'
                : isMr
                ? 'Find word (अर्थ, पात्र, काटा...)'
                : isKn
                ? 'Find word (ಅರ್ಥ, ದೊರೆ, ಕಟ್ಟು...)'
                : 'Find word (पत्र, bala...)'
            }
            aria-label="Search words with context examples"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-2 overflow-x-auto pb-1 flex-1">
          {visibleWordChips.map((w) => {
            const isSelected = w.word_id === selectedWordId;
            return (
              <button
                key={w.word_id}
                type="button"
                onClick={() => onSelectWord(w.word_id)}
                className={`min-h-[44px] rounded-lg border px-3.5 py-2 text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isSelected
                    ? 'border-[#1E40AF] bg-[#EEF2FF] text-[#1E3A8A] font-semibold'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span className={scriptFont}>{w.word}</span>{' '}
                <span className="text-xs font-normal text-slate-500">{w.transliteration}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Two-Zone Educational Layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left/Main Sentence Stage (7 cols) */}
        <div className="lg:col-span-7 rounded-lg border border-slate-200 bg-white p-5 sm:p-8 flex flex-col justify-between space-y-6">
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                Context {currentIndex + 1} of {wordExamples.length} ·{' '}
                <span className="font-medium text-slate-700">{activeItem.difficulty}</span>
              </span>
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-mono-tabular">
                  {activeItem.source_name} {activeItem.source_ref}
                </span>
                <button
                  type="button"
                  onClick={() => setCorrectionMcq(activeItem)}
                  className="inline-flex min-h-[34px] sm:min-h-[28px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#1E40AF] whitespace-nowrap cursor-pointer"
                >
                  <Edit3 className="h-3 w-3" />
                  Correct Sentence
                </button>
              </div>
            </div>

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

            <div className="space-y-3 border-y border-slate-200 py-5 sm:py-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-500">
                  Highlighted Target Word:{' '}
                  <span className={`${scriptFont} font-semibold text-[#1E40AF]`}>
                    {activeItem.target_word}
                  </span>{' '}
                  (from <span className={scriptFont}>{activeItem.word}</span>)
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <PronounceButton
                    speechKey={`learn-word-${language}-${activeItem.mcq_id}`}
                    language={language}
                    text={activeItem.target_word || activeItem.word}
                    transliteration={activeWord?.transliteration}
                    label="Listen Word"
                    size="sm"
                    variant="primary"
                  />
                  <PronounceButton
                    speechKey={`learn-sent-${language}-${activeItem.mcq_id}`}
                    language={language}
                    text={activeItem.sentence_sa}
                    label="Listen Sentence"
                    size="sm"
                    variant="subtle"
                  />
                  <VoiceSettingsControl language={language} compact />
                </div>
              </div>
              <p className="text-xl leading-relaxed text-slate-900 sm:text-[26px]">
                <SentenceHighlight
                  sentence={activeItem.sentence_sa}
                  target={activeItem.target_word}
                  language={language}
                />
              </p>
              <p className="text-sm sm:text-base text-slate-600">{activeItem.translation_en}</p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-4 space-y-2">
              <div>
                <p className="text-xs font-medium text-slate-500">Contextual Meaning in This Sentence</p>
                <p className="mt-1 text-base sm:text-lg font-semibold text-slate-900">{correctMeaning}</p>
              </div>
              {(() => {
                const uc = myCorrectionByMcqId.get(activeItem.mcq_id);
                if (!uc) return null;
                return (
                  <p className="text-xs text-slate-600 border-t border-slate-200 pt-2">
                    Your sentence correction:{' '}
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
            </div>
          </div>

          {/* Step Controls */}
          <div className="flex items-center justify-between gap-2 pt-2">
            <button
              type="button"
              disabled={currentIndex === 0}
              onClick={() => setCurrentIndex(Math.max(0, currentIndex - 1))}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 sm:px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="h-4 w-4" />
              Prev
            </button>
            <span className="font-mono-tabular text-xs text-slate-500">
              {activeItem.sentence_id} · {activeItem.mcq_id}
            </span>
            <button
              type="button"
              disabled={currentIndex >= wordExamples.length - 1}
              onClick={() => setCurrentIndex(Math.min(wordExamples.length - 1, currentIndex + 1))}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 sm:px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Right Clue & Reasoning Deck (5 cols) */}
        <div className="lg:col-span-5 rounded-lg border border-slate-200 bg-white p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Contextual Clue Analysis
            </h2>
            <button
              type="button"
              onClick={() => setClueVisible((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1E40AF] hover:underline cursor-pointer"
            >
              {clueVisible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {clueVisible ? 'Hide Clues' : 'Reveal Clues'}
            </button>
          </div>

          {!clueVisible ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-600">
              Clues are hidden so you can deduce the meaning from the{' '}
              {isBn ? 'Bengali' : isMr ? 'Marathi' : isKn ? 'Kannada' : 'Sanskrit'} sentence first.
              Click &ldquo;Reveal Clues&rdquo; to inspect the linguistic reasoning.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-1">
                <p className="text-xs font-medium text-slate-500">Key Collocation Clues</p>
                <p className={`${scriptFont} text-base font-medium text-slate-900`}>
                  {activeItem.explanation.context_clue_sa}
                </p>
                <p className="text-sm text-slate-600">{activeItem.explanation.context_clue_en}</p>
              </div>

              <div className="border-t border-slate-200 pt-3 space-y-1">
                <p className="text-xs font-medium text-slate-500">Grammatical & Morphological Clue</p>
                <p className="text-sm leading-relaxed text-slate-700">
                  {activeItem.explanation.grammatical_clue}
                </p>
              </div>

              <div className="border-t border-slate-200 pt-3 space-y-1">
                <p className="text-xs font-medium text-slate-500">Why This Meaning Fits</p>
                <p className="text-sm leading-relaxed text-slate-700">
                  {activeItem.explanation.why_correct}
                </p>
              </div>

              <div className="border-t border-slate-200 pt-3 space-y-2">
                <p className="text-xs font-medium text-slate-500">
                  Why Competing Senses Are Ruled Out
                </p>
                <ul className="space-y-2 text-xs leading-relaxed text-slate-600">
                  {activeItem.options.map((opt, idx) => {
                    if (idx === activeItem.correct_index) return null;
                    return (
                      <li key={opt} className="rounded bg-slate-50 px-3 py-2">
                        <span className="font-medium text-slate-800">{opt}:</span>{' '}
                        {activeItem.explanation.why_wrong[idx]}
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>

      {correctionMcq && (
        <WordCorrectionModal
          key={`${language}-${correctionMcq.mcq_id}`}
          mcq={correctionMcq}
          language={language}
          initialScope="sentence_mcq"
          onClose={() => setCorrectionMcq(null)}
          onSubmitted={(record) => {
            setMyCorrections((prev) => [record, ...prev]);
            setCorrectionBanner(
              `Sentence correction submitted for ${record.mcq_id} ("${record.word}"). The admin has been notified for review.`
            );
          }}
        />
      )}
    </div>
  );
}
