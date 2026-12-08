import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Compass,
  HelpCircle,
  LineChart,
  LogIn,
  Search,
} from 'lucide-react';
import type { HydratedMcq, LearnerAttempt, MeaningRecord, WordRecord } from '../../shared/types.js';
import type { QuizSessionConfig, ScreenId } from '../types/app.js';
import { useAuth } from '../contexts/AuthContext.js';
import { PronounceButton } from '../components/PronounceButton.js';

interface HomeScreenProps {
  words: WordRecord[];
  meanings: MeaningRecord[];
  verifiedMcqs: HydratedMcq[];
  attempts: LearnerAttempt[];
  onNavigate: (screen: ScreenId) => void;
  onSearchWord: (query: string) => void;
  onSelectWordForExplorer: (wordId: string) => void;
  onStartQuiz: (config?: QuizSessionConfig) => void;
}

export function HomeScreen({
  words,
  meanings,
  verifiedMcqs,
  attempts,
  onNavigate,
  onSearchWord,
  onSelectWordForExplorer,
  onStartQuiz,
}: HomeScreenProps) {
  const [searchInput, setSearchInput] = useState('');
  const [guideOpen, setGuideOpen] = useState(true);
  const { user, isAdmin, signingIn, signInWithGoogle } = useAuth();

  const uniqueCompletedIds = new Set(attempts.map((a) => a.mcq_id));
  const totalAttempts = attempts.length;
  const correctAttempts = attempts.filter((a) => a.is_correct).length;
  const accuracy = totalAttempts > 0 ? Math.round((correctAttempts / totalAttempts) * 100) : 0;

  // Count difficult words (<70% accuracy across attempts)
  const wordStats = new Map<string, { total: number; correct: number }>();
  for (const a of attempts) {
    const cur = wordStats.get(a.word_id) ?? { total: 0, correct: 0 };
    cur.total += 1;
    if (a.is_correct) cur.correct += 1;
    wordStats.set(a.word_id, cur);
  }
  const difficultWordCount = Array.from(wordStats.values()).filter(
    (s) => s.total > 0 && s.correct / s.total < 0.7
  ).length;

  const mcqCountByWord = useMemo(() => {
    const map = new Map<string, number>();
    for (const q of verifiedMcqs) {
      map.set(q.word_id, (map.get(q.word_id) ?? 0) + 1);
    }
    return map;
  }, [verifiedMcqs]);

  const meaningCountByWord = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of meanings) {
      map.set(m.word_id, (map.get(m.word_id) ?? 0) + 1);
    }
    return map;
  }, [meanings]);

  const featuredWords = useMemo(() => words.slice(0, 21), [words]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSearchWord(searchInput.trim());
  };

  return (
    <div className="space-y-8 sm:space-y-12">
      {/* Account Sync Strip */}
      {!user ? (
        <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <p className="text-xs leading-relaxed text-slate-600">
            Sign in with your Google account to save your Context Detective accuracy and progress
            across sessions.
          </p>
          <button
            type="button"
            disabled={signingIn}
            onClick={() => void signInWithGoogle()}
            className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogIn className="h-3.5 w-3.5 text-[#1E40AF]" />
            {signingIn ? 'Signing in…' : 'Sign in with Google'}
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 sm:px-5">
          <span>
            Signed in as <strong className="text-slate-900">{user.displayName || user.email}</strong>{' '}
            ({user.email}) · Progress synced to your account
          </span>
          {isAdmin && (
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="min-h-[36px] font-medium text-[#1E40AF] hover:underline cursor-pointer"
            >
              Open Dataset Admin →
            </button>
          )}
        </div>
      )}

      {/* Hero Section */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-10">
        <div className="grid grid-cols-1 items-stretch gap-6 sm:gap-8 lg:grid-cols-12">
          <div className="lg:col-span-7 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-medium tracking-wide text-slate-500">
                Welcome to Sandarbha · Context-Aware Sanskrit Learning System
              </p>
              <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 sm:text-4xl">
                <span className="font-sa block text-[#1E40AF] mb-2">अर्थः सन्दर्भे प्रकाशते।</span>
                Discover meaning through context.
              </h1>
              <p className="max-w-xl text-sm sm:text-base leading-relaxed text-slate-600">
                Meaning becomes clear through context. Explore polysemous Sanskrit words across
                Amarakosha and Sanskrit WordNet, study grammatical clues in real sentences, and
                practice with {verifiedMcqs.length} verified contextual MCQs.
              </p>
            </div>

            {/* Search + Action Bar */}
            <div className="space-y-4">
              <form onSubmit={handleSearchSubmit} className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search Sanskrit word, transliteration, or meaning (e.g., बल, guru, रस)..."
                    aria-label="Search Sanskrit words"
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-slate-50/70 py-2.5 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus:bg-white focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Search Lexicon
                </button>
              </form>

              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                <button
                  type="button"
                  onClick={() => onStartQuiz({ mode: 'demo10' })}
                  className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-[#B45309] px-5 py-3 text-sm font-semibold text-white shadow-sm ring-2 ring-[#FDE68A] hover:bg-[#92400E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <HelpCircle className="h-4 w-4" />
                  Context Detective Quiz
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('learn')}
                  className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-[#1E40AF] px-5 py-3 text-sm font-medium text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Start Learning
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Right Column: Interactive Preview Sample Card */}
          <div className="lg:col-span-5 flex flex-col justify-between rounded-lg border border-slate-200 bg-[#F8FAFC] p-4 sm:p-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Featured Context Clue</span>
                <span className="font-mono-tabular">Amarakosha 2.8.17</span>
              </div>
              <div className="space-y-2 border-y border-slate-200 py-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-sa text-lg sm:text-xl font-medium text-slate-900">
                    सैनिकानां{' '}
                    <span className="rounded bg-[#E0E7FF] px-1.5 py-0.5 font-semibold text-[#1E3A8A]">
                      बलं
                    </span>{' '}
                    विशालम् अस्ति।
                  </p>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <PronounceButton
                      speechKey="home-featured-word"
                      text="बलम्"
                      transliteration="balam"
                      label="Listen बलम्"
                      size="sm"
                      variant="primary"
                    />
                    <PronounceButton
                      speechKey="home-featured-sent"
                      text="सैनिकानां बलं विशालम् अस्ति।"
                      size="sm"
                      variant="subtle"
                    />
                  </div>
                </div>
                <p className="text-sm text-slate-600">The soldiers&apos; army is large.</p>
              </div>
              <div className="space-y-1.5 text-sm text-slate-700">
                <p className="font-medium text-slate-900">Why &ldquo;Army / military force&rdquo;?</p>
                <p className="text-slate-600 leading-relaxed">
                  The genitive plural <span className="font-sa font-medium">सैनिकानां</span> (of the
                  soldiers) and scale adjective <span className="font-sa font-medium">विशालम्</span>{' '}
                  (vast) narrow <span className="font-sa font-medium">बलम्</span> from physical
                  strength or crow to a military force.
                </p>
              </div>
            </div>
            <div className="mt-5 flex items-center justify-between pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => onStartQuiz({ mode: 'demo10', startMcqId: 'Q001' })}
                className="inline-flex min-h-[40px] items-center text-sm font-semibold text-[#B45309] hover:underline cursor-pointer"
              >
                Try Demo Question →
              </button>
              <span className="text-xs text-slate-500 font-mono-tabular">Q001 / {verifiedMcqs.length}</span>
            </div>
          </div>
        </div>
      </section>

      {/* Progress Summary Strip */}
      <section aria-label="Learning summary" className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Verified MCQs</p>
          <p className="mt-1.5 font-mono-tabular text-xl sm:text-2xl font-semibold text-slate-900">
            {verifiedMcqs.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">{words.length} polysemous words</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Completed Questions</p>
          <p className="mt-1.5 font-mono-tabular text-xl sm:text-2xl font-semibold text-slate-900">
            {uniqueCompletedIds.size} / {verifiedMcqs.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">{totalAttempts} total attempts</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Current Accuracy</p>
          <p className="mt-1.5 font-mono-tabular text-xl sm:text-2xl font-semibold text-slate-900">
            {totalAttempts > 0 ? `${accuracy}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {totalAttempts > 0 ? `${correctAttempts} correct answers` : 'Start a quiz to track'}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Difficult Words</p>
          <p className="mt-1.5 font-mono-tabular text-xl sm:text-2xl font-semibold text-slate-900">
            {difficultWordCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">{meanings.length} lexicon senses</p>
        </div>
      </section>

      {/* Short How-to-Use Guideline */}
      <section
        aria-label="How to use Sandarbha"
        className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6"
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              How to Use Sandarbha
            </h2>
            <p className="text-xs text-slate-500">
              Quick 4-step guide to learning Sanskrit words through sentence context
            </p>
          </div>
          <button
            type="button"
            onClick={() => setGuideOpen((prev) => !prev)}
            aria-expanded={guideOpen}
            className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {guideOpen ? (
              <>
                Hide Guide
                <ChevronUp className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                Show Guide
                <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </div>

        {guideOpen && (
          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-[#1E40AF]">01. Explore &amp; Listen</p>
              <p className="text-xs leading-relaxed text-slate-600">
                Search any Devanagari or IAST headword, listen in Indic accent, and compare
                Amarakosha and Sanskrit WordNet senses.
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold text-[#1E40AF]">02. Read Context Clues</p>
              <p className="text-xs leading-relaxed text-slate-600">
                Open <strong>Learn by Context</strong> to see how surrounding words and grammar
                narrow down the meaning.
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold text-[#B45309]">03. Take the Quiz</p>
              <p className="text-xs leading-relaxed text-slate-600">
                Tap the highlighted <strong>Quiz</strong> button, pick the best sense, and use{' '}
                <em>Hide Translation</em> to test yourself.
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold text-[#1E40AF]">04. Check Why &amp; Sync</p>
              <p className="text-xs leading-relaxed text-slate-600">
                Read why each option fits or fails, and sign in with Google to save accuracy and
                review difficult words.
              </p>
            </div>
          </div>
        )}
      </section>

      {/* 4 Core Learning Pillars (from proposed app design) */}
      <section className="space-y-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Structured Context-First Workflow
          </h2>
          <span className="text-xs text-slate-500">Sentence → Context → Meaning → Reason → Practice</span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => onNavigate('explorer')}
            className="group flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5 text-left hover:border-[#1E40AF]/50 transition-colors cursor-pointer"
          >
            <div className="space-y-2.5">
              <Compass className="h-5 w-5 text-[#1E40AF]" />
              <h3 className="text-base font-semibold text-slate-900 group-hover:text-[#1E40AF]">
                Explore Words
              </h3>
              <p className="text-sm leading-relaxed text-slate-600">
                Discover multiple meanings and verified citations from Amarakosha and Sanskrit WordNet.
              </p>
            </div>
            <span className="mt-4 text-xs font-medium text-[#1E40AF]">Open Word Explorer →</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('learn')}
            className="group flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5 text-left hover:border-[#1E40AF]/50 transition-colors cursor-pointer"
          >
            <div className="space-y-2.5">
              <BookOpen className="h-5 w-5 text-[#1E40AF]" />
              <h3 className="text-base font-semibold text-slate-900 group-hover:text-[#1E40AF]">
                Learn by Context
              </h3>
              <p className="text-sm leading-relaxed text-slate-600">
                Examine highlighted target words, translations, and grammatical clues before testing.
              </p>
            </div>
            <span className="mt-4 text-xs font-medium text-[#1E40AF]">Study Context Clues →</span>
          </button>

          <button
            type="button"
            onClick={() => onStartQuiz({ mode: 'demo10' })}
            className="group flex flex-col justify-between rounded-lg border border-[#F59E0B] bg-[#FFFBEB]/60 p-5 text-left hover:bg-[#FEF3C7]/60 transition-colors cursor-pointer"
          >
            <div className="space-y-2.5">
              <HelpCircle className="h-5 w-5 text-[#B45309]" />
              <h3 className="text-base font-semibold text-slate-900 group-hover:text-[#92400E]">
                Context Detective
              </h3>
              <p className="text-sm leading-relaxed text-slate-600">
                Choose the right meaning using contextual clues, then inspect why each option fits or fails.
              </p>
            </div>
            <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[#B45309]">
              Launch 10-Item Quiz →
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('progress')}
            className="group flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5 text-left hover:border-[#1E40AF]/50 transition-colors cursor-pointer"
          >
            <div className="space-y-2.5">
              <LineChart className="h-5 w-5 text-[#1E40AF]" />
              <h3 className="text-base font-semibold text-slate-900 group-hover:text-[#1E40AF]">
                My Progress
              </h3>
              <p className="text-sm leading-relaxed text-slate-600">
                Track accuracy per word, review difficult headwords, and revisit past explanations.
              </p>
            </div>
            <span className="mt-4 text-xs font-medium text-[#1E40AF]">View Progress →</span>
          </button>
        </div>
      </section>

      {/* Polysemous Words Quick Directory */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Polysemous Lexicon Index
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('explorer')}
            className="text-sm font-medium text-[#1E40AF] hover:underline cursor-pointer"
          >
            View all {words.length} headwords →
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7">
          {featuredWords.map((w) => {
            const qCount = mcqCountByWord.get(w.word_id) ?? 0;
            const mCount = meaningCountByWord.get(w.word_id) ?? 0;
            return (
              <button
                key={w.word_id}
                type="button"
                onClick={() => onSelectWordForExplorer(w.word_id)}
                className="rounded-lg border border-slate-200 bg-white p-3.5 text-left hover:border-[#1E40AF] transition-colors cursor-pointer"
              >
                <div className="flex items-baseline justify-between">
                  <span className="font-sa text-lg font-semibold text-slate-900">{w.word}</span>
                  <span className="font-mono-tabular text-[11px] text-slate-400">{w.word_id}</span>
                </div>
                <p className="text-xs text-slate-500 truncate">{w.transliteration}</p>
                <p className="mt-2 font-mono-tabular text-[11px] text-slate-600">
                  {mCount} senses · {qCount} MCQs
                </p>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
