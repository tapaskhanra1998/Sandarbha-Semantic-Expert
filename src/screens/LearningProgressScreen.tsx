import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, HelpCircle, LogIn, Trash2, XCircle } from 'lucide-react';
import type { HydratedMcq, LearnerAttempt, WordRecord } from '../../shared/types.js';
import { useAuth } from '../contexts/AuthContext.js';

interface LearningProgressScreenProps {
  words: WordRecord[];
  verifiedMcqs: HydratedMcq[];
  attempts: LearnerAttempt[];
  onPracticeWord: (wordId: string) => void;
  onPracticeDifficult: () => void;
  onInspectExplanation: (mcq: HydratedMcq, selectedIndex: number) => void;
  onResetProgress: () => void;
}

export function LearningProgressScreen({
  words,
  verifiedMcqs,
  attempts,
  onPracticeWord,
  onPracticeDifficult,
  onInspectExplanation,
  onResetProgress,
}: LearningProgressScreenProps) {
  const [confirmReset, setConfirmReset] = useState(false);
  const { user, signingIn, signInWithGoogle } = useAuth();

  const mcqMap = useMemo(
    () => new Map(verifiedMcqs.map((q) => [q.mcq_id, q])),
    [verifiedMcqs]
  );

  const uniqueCompleted = new Set(attempts.map((a) => a.mcq_id)).size;
  const totalAttempts = attempts.length;
  const correctCount = attempts.filter((a) => a.is_correct).length;
  const accuracy = totalAttempts > 0 ? Math.round((correctCount / totalAttempts) * 100) : 0;

  const perWordStats = useMemo(() => {
    return words.map((w) => {
      const wordAttempts = attempts.filter((a) => a.word_id === w.word_id);
      const total = wordAttempts.length;
      const correct = wordAttempts.filter((a) => a.is_correct).length;
      const pct = total > 0 ? Math.round((correct / total) * 100) : null;
      const availableMcqs = verifiedMcqs.filter((q) => q.word_id === w.word_id).length;
      return {
        word: w,
        total,
        correct,
        pct,
        availableMcqs,
      };
    });
  }, [words, attempts, verifiedMcqs]);

  const difficultWords = perWordStats.filter((s) => s.pct !== null && s.pct < 70);

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {user
              ? `Synced to Google Account (${user.email})`
              : 'Guest Session — Sign in with Google to persist progress'}
          </p>
          <h1 className="font-display text-2xl font-semibold text-slate-900 sm:text-3xl">
            My Learning Progress
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Track completed questions, contextual accuracy by Sanskrit headword, and revisit past explanations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!user && (
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void signInWithGoogle()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E40AF] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8] cursor-pointer"
            >
              <LogIn className="h-3.5 w-3.5" />
              {signingIn ? 'Signing in…' : 'Sign in with Google'}
            </button>
          )}
          {!confirmReset ? (
            <button
              type="button"
              disabled={attempts.length === 0}
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Reset Progress
            </button>
          ) : (
            <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs">
              <span className="font-medium text-red-900">Clear all attempts?</span>
              <button
                type="button"
                onClick={() => {
                  onResetProgress();
                  setConfirmReset(false);
                }}
                className="rounded bg-red-700 px-2.5 py-1 font-medium text-white hover:bg-red-800 cursor-pointer"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Summary KPIs */}
      <section className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Completed Questions</p>
          <p className="mt-1 font-mono-tabular text-2xl font-semibold text-slate-900">
            {uniqueCompleted} / {verifiedMcqs.length}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Accuracy</p>
          <p className="mt-1 font-mono-tabular text-2xl font-semibold text-slate-900">
            {totalAttempts > 0 ? `${accuracy}%` : '—'}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Total Attempts</p>
          <p className="mt-1 font-mono-tabular text-2xl font-semibold text-slate-900">
            {totalAttempts}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Difficult Words</p>
          <p className="mt-1 font-mono-tabular text-2xl font-semibold text-slate-900">
            {difficultWords.length}
          </p>
        </div>
      </section>

      {/* Difficult Words Callout */}
      {difficultWords.length > 0 && (
        <section className="rounded-lg border border-amber-200 bg-amber-50/70 p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
              <AlertTriangle className="h-4 w-4 text-amber-700" />
              Difficult Words Needing Review ({difficultWords.length})
            </div>
            <p className="text-xs text-amber-900/80">
              Words below 70% accuracy:{' '}
              {difficultWords.map((d) => `${d.word.word} (${d.pct}%)`).join(' · ')}
            </p>
          </div>
          <button
            type="button"
            onClick={onPracticeDifficult}
            className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-[#B45309] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#92400E] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            Practice Difficult Words
          </button>
        </section>
      )}

      {/* Per-Word Breakdown */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-semibold text-slate-900">
          Accuracy by Sanskrit Word
        </h2>

        {/* Mobile Stacked Word Cards */}
        <div className="sm:hidden divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {perWordStats.map((row) => (
            <div
              key={`mob-stat-${row.word.word_id}`}
              className="flex items-center justify-between gap-3 p-4"
            >
              <div className="space-y-1">
                <div className="flex items-baseline gap-2">
                  <span className="font-sa text-base font-semibold text-slate-900">
                    {row.word.word}
                  </span>
                  <span className="text-xs text-slate-500">{row.word.transliteration}</span>
                </div>
                <p className="font-mono-tabular text-xs text-slate-600">
                  {row.correct}/{row.total} attempts ·{' '}
                  {row.pct !== null ? `${row.pct}% accuracy` : `${row.availableMcqs} MCQs`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onPracticeWord(row.word.word_id)}
                className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#1E40AF] hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Practice →
              </button>
            </div>
          ))}
        </div>

        {/* Desktop Table */}
        <div className="hidden sm:block overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-4 py-3">Word</th>
                <th className="px-4 py-3">Available MCQs</th>
                <th className="px-4 py-3">Attempts</th>
                <th className="px-4 py-3">Accuracy</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {perWordStats.map((row) => (
                <tr key={row.word.word_id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <span className="font-sa font-semibold text-slate-900 mr-2">
                      {row.word.word}
                    </span>
                    <span className="text-xs text-slate-500">{row.word.transliteration}</span>
                  </td>
                  <td className="px-4 py-3 font-mono-tabular text-xs text-slate-600">
                    {row.availableMcqs}
                  </td>
                  <td className="px-4 py-3 font-mono-tabular text-xs text-slate-700">
                    {row.correct} / {row.total}
                  </td>
                  <td className="px-4 py-3 font-mono-tabular text-xs font-medium text-slate-900">
                    {row.pct !== null ? `${row.pct}%` : '—'}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {row.pct === null ? (
                      <span className="text-slate-400">Not started</span>
                    ) : row.pct >= 70 ? (
                      <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        On Track
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Needs Review
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => onPracticeWord(row.word.word_id)}
                      className="text-xs font-medium text-[#1E40AF] hover:underline cursor-pointer"
                    >
                      Practice →
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Previous Attempts Log */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-semibold text-slate-900">
          Previous Attempts ({attempts.length})
        </h2>
        {attempts.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            No quiz attempts recorded yet. Answer a question in Context Detective to begin tracking
            your learning history.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {attempts.map((att) => {
              const mcq = mcqMap.get(att.mcq_id);
              return (
                <div
                  key={att.attempt_id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          att.is_correct ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {att.is_correct ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" />
                        )}
                        {att.is_correct ? 'Correct' : 'Incorrect'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{att.mcq_id}</span>
                      <span aria-hidden="true">·</span>
                      <span>{new Date(att.timestamp).toLocaleString()}</span>
                    </div>
                    {mcq ? (
                      <>
                        <p className="font-sa text-base text-slate-900">{mcq.sentence_sa}</p>
                        <p className="text-xs text-slate-600">
                          Selected: <span className="font-medium">{mcq.options[att.selected_index]}</span>
                          {!att.is_correct && (
                            <>
                              {' '}
                              · Correct:{' '}
                              <span className="font-medium text-emerald-700">
                                {mcq.options[att.correct_index]}
                              </span>
                            </>
                          )}
                        </p>
                      </>
                    ) : (
                      <p className="text-xs text-slate-600">Question {att.mcq_id}</p>
                    )}
                  </div>

                  {mcq && (
                    <button
                      type="button"
                      onClick={() => onInspectExplanation(mcq, att.selected_index)}
                      className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      View Explanation
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
