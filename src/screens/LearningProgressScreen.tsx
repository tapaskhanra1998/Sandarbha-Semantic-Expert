import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  LogIn,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { HydratedMcq, LearnerAttempt, WordRecord } from '../../shared/types.js';
import type { CorpusLanguage } from '../types/app.js';
import { useAuth } from '../contexts/AuthContext.js';

interface LearningProgressScreenProps {
  language?: CorpusLanguage;
  words: WordRecord[];
  verifiedMcqs: HydratedMcq[];
  attempts: LearnerAttempt[];
  onPracticeWord: (wordId: string) => void;
  onPracticeDifficult: () => void;
  onInspectExplanation: (mcq: HydratedMcq, selectedIndex: number) => void;
  onResetProgress: () => void;
}

export function LearningProgressScreen({
  language = 'sa',
  words,
  verifiedMcqs,
  attempts,
  onPracticeWord,
  onPracticeDifficult,
  onInspectExplanation,
  onResetProgress,
}: LearningProgressScreenProps) {
  const isBn = language === 'bn';
  const isMr = language === 'mr';
  const isKn = language === 'kn';
  const scriptFont = isBn ? 'font-bn' : isMr ? 'font-mr' : isKn ? 'font-kn' : 'font-sa';
  const [confirmReset, setConfirmReset] = useState(false);
  const [wordSearch, setWordSearch] = useState('');
  const [wordLimit, setWordLimit] = useState(30);
  const [attemptLimit, setAttemptLimit] = useState(25);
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
    const attemptStats = new Map<string, { total: number; correct: number }>();
    for (const a of attempts) {
      const cur = attemptStats.get(a.word_id) ?? { total: 0, correct: 0 };
      cur.total += 1;
      if (a.is_correct) cur.correct += 1;
      attemptStats.set(a.word_id, cur);
    }

    const mcqCounts = new Map<string, number>();
    for (const q of verifiedMcqs) {
      mcqCounts.set(q.word_id, (mcqCounts.get(q.word_id) ?? 0) + 1);
    }

    const rows = words
      .map((w) => {
        const s = attemptStats.get(w.word_id) ?? { total: 0, correct: 0 };
        const pct = s.total > 0 ? Math.round((s.correct / s.total) * 100) : null;
        const availableMcqs = mcqCounts.get(w.word_id) ?? 0;
        return {
          word: w,
          total: s.total,
          correct: s.correct,
          pct,
          availableMcqs,
        };
      })
      .filter((r) => r.total > 0 || r.availableMcqs > 0);

    // Show words with learner attempts first
    rows.sort((a, b) => b.total - a.total);
    return rows;
  }, [words, attempts, verifiedMcqs]);

  const difficultWords = useMemo(
    () => perWordStats.filter((s) => s.pct !== null && s.pct < 70),
    [perWordStats]
  );

  const filteredWordStats = useMemo(() => {
    const q = wordSearch.trim().toLowerCase();
    if (!q) return perWordStats;
    return perWordStats.filter(
      (r) =>
        r.word.word.includes(q) ||
        r.word.transliteration.toLowerCase().includes(q) ||
        r.word.word_id.toLowerCase().includes(q)
    );
  }, [perWordStats, wordSearch]);

  const visibleWordStats = useMemo(
    () => filteredWordStats.slice(0, wordLimit),
    [filteredWordStats, wordLimit]
  );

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
            Track completed questions, contextual accuracy by{' '}
            {isBn ? 'Bengali' : isMr ? 'Marathi' : isKn ? 'Kannada' : 'Sanskrit'} headword, and
            revisit past explanations.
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
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Accuracy by {isBn ? 'Bengali' : isMr ? 'Marathi' : isKn ? 'Kannada' : 'Sanskrit'} Word (
            {filteredWordStats.length.toLocaleString()})
          </h2>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={wordSearch}
              onChange={(e) => {
                setWordSearch(e.target.value);
                setWordLimit(30);
              }}
              placeholder="Filter headword…"
              aria-label="Filter word accuracy list"
              className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus:outline-none"
            />
          </div>
        </div>

        {/* Mobile Stacked Word Cards */}
        <div className="sm:hidden divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {visibleWordStats.map((row) => (
            <div
              key={`mob-stat-${row.word.word_id}`}
              className="flex items-center justify-between gap-3 p-4"
            >
              <div className="space-y-1">
                <div className="flex items-baseline gap-2">
                  <span className={`${scriptFont} text-base font-semibold text-slate-900`}>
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
              {visibleWordStats.map((row) => (
                <tr key={row.word.word_id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <span className={`${scriptFont} font-semibold text-slate-900 mr-2`}>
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

        {filteredWordStats.length > wordLimit && (
          <div className="text-center">
            <button
              type="button"
              onClick={() => setWordLimit((prev) => prev + 30)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-[#1E40AF] hover:bg-slate-50 cursor-pointer"
            >
              Show 30 more words ({(filteredWordStats.length - wordLimit).toLocaleString()} remaining)
            </button>
          </div>
        )}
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
          <>
            <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
              {attempts.slice(0, attemptLimit).map((att) => {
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
                          <p className={`${scriptFont} text-base text-slate-900`}>
                            {mcq.sentence_sa}
                          </p>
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
            {attempts.length > attemptLimit && (
              <div className="text-center">
                <button
                  type="button"
                  onClick={() => setAttemptLimit((prev) => prev + 25)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-[#1E40AF] hover:bg-slate-50 cursor-pointer"
                >
                  Show 25 older attempts
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
