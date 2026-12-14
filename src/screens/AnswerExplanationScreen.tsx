import { useEffect, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import {
  ArrowRight,
  CheckCircle2,
  Compass,
  Edit3,
  LineChart,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import type { HydratedMcq, WordCorrectionRecord } from '../../shared/types.js';
import type { CorpusLanguage } from '../types/app.js';
import { useAuth } from '../contexts/AuthContext.js';
import { db } from '../firebase.js';
import { SentenceHighlight } from '../components/SentenceHighlight.js';
import { PronounceButton } from '../components/PronounceButton.js';
import { WordCorrectionModal } from '../components/WordCorrectionModal.js';
import { parseWordCorrectionDoc } from '../utils/corrections.js';

interface AnswerExplanationScreenProps {
  language?: CorpusLanguage;
  mcq: HydratedMcq | null;
  selectedIndex: number | null;
  hasNextQuestion: boolean;
  onNextQuestion: () => void;
  onBackToQuiz: () => void;
  onExploreWord: (wordId: string) => void;
  onViewProgress: () => void;
}

export function AnswerExplanationScreen({
  language = 'sa',
  mcq,
  selectedIndex,
  hasNextQuestion,
  onNextQuestion,
  onBackToQuiz,
  onExploreWord,
  onViewProgress,
}: AnswerExplanationScreenProps) {
  const isBn = language === 'bn';
  const isMr = language === 'mr';
  const isKn = language === 'kn';
  const scriptFont = isBn ? 'font-bn' : isMr ? 'font-mr' : isKn ? 'font-kn' : 'font-sa';
  const { user } = useAuth();
  const [correctionOpen, setCorrectionOpen] = useState(false);
  const [correctionBanner, setCorrectionBanner] = useState<string | null>(null);
  const [myCorrection, setMyCorrection] = useState<WordCorrectionRecord | null>(null);

  const mcqId = mcq?.mcq_id;
  useEffect(() => {
    setCorrectionBanner(null);
    if (!user?.emailVerified || !mcqId) {
      setMyCorrection(null);
      return;
    }
    const uid = user.uid;
    let active = true;
    async function loadExisting() {
      try {
        const q = query(
          collection(db, 'word_corrections'),
          where('submittedByUid', '==', uid),
          limit(50)
        );
        const snap = await getDocs(q);
        if (!active) return;
        const matched: WordCorrectionRecord[] = [];
        snap.forEach((docSnap) => {
          const parsed = parseWordCorrectionDoc(docSnap.data() as Record<string, unknown>);
          if (parsed && (parsed.mcq_id === mcqId || parsed.meaning_id === mcqId)) {
            matched.push(parsed);
          }
        });
        matched.sort((a, b) =>
          (b.createdAtIso ?? b.correction_id).localeCompare(a.createdAtIso ?? a.correction_id)
        );
        setMyCorrection(matched[0] ?? null);
      } catch {
        // Ignore if none found
      }
    }
    void loadExisting();
    return () => {
      active = false;
    };
  }, [user, mcqId]);

  if (!mcq) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-8 text-center space-y-4">
        <p className="text-sm text-slate-600">
          Select and check an answer in Context Detective or click &ldquo;View Explanation&rdquo; from
          your progress history to inspect linguistic reasoning.
        </p>
        <button
          type="button"
          onClick={onBackToQuiz}
          className="rounded-lg bg-[#1E40AF] px-4 py-2 text-sm font-medium text-white hover:bg-[#1D4ED8] cursor-pointer"
        >
          Go to Context Detective
        </button>
      </div>
    );
  }

  const isCorrect = selectedIndex === mcq.correct_index;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Answer Explanation · {mcq.mcq_id} · {mcq.source_name} {mcq.source_ref}
          </p>
          <h1 className="font-display text-2xl font-semibold text-slate-900">
            Why This Meaning Fits the Context
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCorrectionOpen(true)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#1E40AF] cursor-pointer"
          >
            <Edit3 className="h-3.5 w-3.5" />
            Suggest Sentence Correction
          </button>
          <button
            type="button"
            onClick={() => onExploreWord(mcq.word_id)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            <Compass className="h-3.5 w-3.5" />
            Explore {mcq.word} ({mcq.transliteration})
          </button>
        </div>
      </div>

      {correctionBanner && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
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

      {myCorrection && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
          Your correction for {mcq.mcq_id}:{' '}
          <span
            className={`font-semibold ${
              myCorrection.status === 'pending'
                ? 'text-amber-700'
                : myCorrection.status === 'rejected'
                ? 'text-red-700'
                : 'text-emerald-700'
            }`}
          >
            {myCorrection.status === 'pending'
              ? 'Pending admin review'
              : myCorrection.status === 'rejected'
              ? 'Rejected by admin'
              : myCorrection.status === 'edited_accepted'
              ? 'Edited & accepted by admin'
              : 'Accepted by admin'}
          </span>
          {(myCorrection.reviewedByName || myCorrection.reviewedByEmail) &&
            ` (${
              myCorrection.reviewedByName && myCorrection.reviewedByEmail
                ? `${myCorrection.reviewedByName} · ${myCorrection.reviewedByEmail}`
                : myCorrection.reviewedByName || myCorrection.reviewedByEmail
            })`}
          {myCorrection.adminComment && ` — ${myCorrection.adminComment}`}
        </div>
      )}

      {/* Result Banner (icon + explicit text, never color alone) */}
      <div
        className={`flex items-start gap-3 rounded-lg border p-4 ${
          isCorrect
            ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
            : 'border-red-200 bg-red-50/70 text-red-900'
        }`}
      >
        {isCorrect ? (
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
        ) : (
          <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
        )}
        <div className="space-y-1 text-sm">
          <p className="font-semibold">
            {isCorrect
              ? 'Correct — Your contextual interpretation matches the sentence.'
              : 'Incorrect — Review the contextual and grammatical clues below.'}
          </p>
          <p className="text-xs opacity-90">
            Target meaning: <span className="font-semibold">{mcq.options[mcq.correct_index]}</span>
            {selectedIndex !== null && !isCorrect && (
              <>
                {' '}
                · Your selection: <span className="font-medium">{mcq.options[selectedIndex]}</span>
              </>
            )}
          </p>
        </div>
      </div>

      {/* Sentence & Linguistic Reasoning */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
        <div className="space-y-3 border-b border-slate-200 pb-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <p className="text-xl leading-relaxed text-slate-900 sm:text-2xl flex-1">
              <SentenceHighlight
                sentence={mcq.sentence_sa}
                target={mcq.target_word}
                language={language}
              />
            </p>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <PronounceButton
                speechKey={`exp-word-${language}-${mcq.mcq_id}`}
                language={language}
                text={mcq.target_word || mcq.word}
                transliteration={mcq.transliteration}
                label="Pronounce Word"
                size="sm"
                variant="primary"
              />
              <PronounceButton
                speechKey={`exp-sent-${language}-${mcq.mcq_id}`}
                language={language}
                text={mcq.sentence_sa}
                label="Listen Sentence"
                size="sm"
                variant="subtle"
              />
            </div>
          </div>
          <p className="text-sm text-slate-600">{mcq.translation_en}</p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-4 space-y-1">
            <p className="text-xs font-medium text-slate-500">Contextual Clues</p>
            <p className={`${scriptFont} text-base font-medium text-slate-900`}>
              {mcq.explanation.context_clue_sa}
            </p>
            <p className="text-xs leading-relaxed text-slate-600">
              {mcq.explanation.context_clue_en}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-4 space-y-1">
            <p className="text-xs font-medium text-slate-500">Grammatical Clue</p>
            <p className="text-xs leading-relaxed text-slate-700">
              {mcq.explanation.grammatical_clue}
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Why &ldquo;{mcq.options[mcq.correct_index]}&rdquo; is Correct
          </h2>
          <p className="text-sm leading-relaxed text-slate-700">{mcq.explanation.why_correct}</p>
        </div>

        {/* Option-by-option Analysis */}
        <div className="space-y-3 border-t border-slate-200 pt-5">
          <h3 className="text-sm font-semibold text-slate-900">
            Option-by-Option Contextual Breakdown
          </h3>
          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
            {mcq.options.map((opt, idx) => {
              const optionIsCorrect = idx === mcq.correct_index;
              const userPicked = idx === selectedIndex;
              const letter = ['A', 'B', 'C', 'D'][idx];
              return (
                <div
                  key={`${mcq.mcq_id}-exp-${idx}`}
                  className={`p-4 space-y-1 ${
                    optionIsCorrect ? 'bg-emerald-50/40' : userPicked ? 'bg-red-50/40' : 'bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900">
                      <span className="font-mono-tabular text-xs text-slate-500 mr-2">{letter}.</span>
                      {opt}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-medium ${
                        optionIsCorrect
                          ? 'text-emerald-700'
                          : userPicked
                          ? 'text-red-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {optionIsCorrect ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Correct Meaning
                        </>
                      ) : userPicked ? (
                        <>
                          <XCircle className="h-3.5 w-3.5" />
                          Your Choice (Unsuitable)
                        </>
                      ) : (
                        'Unsuitable in Context'
                      )}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-600">
                    {mcq.explanation.why_wrong[idx]}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Navigation Actions */}
        <div className="flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            {hasNextQuestion && (
              <button
                type="button"
                onClick={onNextQuestion}
                className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-[#B45309] px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#92400E] cursor-pointer"
              >
                Next Question
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onBackToQuiz}
              className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              Back to Quiz
            </button>
          </div>
          <button
            type="button"
            onClick={onViewProgress}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 text-xs font-medium text-[#1E40AF] hover:underline cursor-pointer"
          >
            <LineChart className="h-3.5 w-3.5" />
            View Progress Dashboard
          </button>
        </div>
      </div>

      {correctionOpen && (
        <WordCorrectionModal
          key={`${language}-${mcq.mcq_id}`}
          mcq={mcq}
          language={language}
          initialScope="sentence_mcq"
          onClose={() => setCorrectionOpen(false)}
          onSubmitted={(record) => {
            setMyCorrection(record);
            setCorrectionBanner(
              `Sentence correction submitted for ${record.mcq_id} ("${record.word}"). The admin has been notified for review.`
            );
          }}
        />
      )}
    </div>
  );
}
