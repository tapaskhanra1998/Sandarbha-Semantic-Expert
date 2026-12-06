import { useEffect, useMemo, useState } from 'react';
import type {
  EditorialDataset,
  HydratedMcq,
  LearnerAttempt,
} from '../shared/types.js';
import type { QuizSessionConfig, ScreenId } from './types/app.js';
import { Navbar } from './components/Navbar.js';
import { HomeScreen } from './screens/HomeScreen.js';
import { WordExplorerScreen } from './screens/WordExplorerScreen.js';
import { LearnByContextScreen } from './screens/LearnByContextScreen.js';
import { ContextDetectiveScreen } from './screens/ContextDetectiveScreen.js';
import { AnswerExplanationScreen } from './screens/AnswerExplanationScreen.js';
import { LearningProgressScreen } from './screens/LearningProgressScreen.js';
import { DatasetAdminScreen } from './screens/DatasetAdminScreen.js';
import { buildQuizDeck } from './utils/quizDeck.js';

const PROGRESS_STORAGE_KEY = 'sandarbha_learner_progress_v1';

interface FullDatasetResponse extends EditorialDataset {
  hydratedMcqs: HydratedMcq[];
}

export function App() {
  const [activeScreen, setActiveScreen] = useState<ScreenId>('home');
  const [dataset, setDataset] = useState<FullDatasetResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedWordId, setSelectedWordId] = useState('W001');
  const [explorerSearch, setExplorerSearch] = useState('');

  const [quizSession, setQuizSession] = useState<QuizSessionConfig>({ mode: 'demo10' });
  const [quizIndex, setQuizIndex] = useState(0);

  const [activeExplanation, setActiveExplanation] = useState<{
    mcq: HydratedMcq;
    selectedIndex: number;
  } | null>(null);

  const [attempts, setAttempts] = useState<LearnerAttempt[]>(() => {
    try {
      const saved = localStorage.getItem(PROGRESS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [dsResp, progResp] = await Promise.all([
          fetch('/api/dataset'),
          fetch('/api/progress'),
        ]);
        if (!dsResp.ok) throw new Error('Failed to load Sanskrit editorial dataset.');
        const dsData = (await dsResp.json()) as FullDatasetResponse;
        if (!active) return;
        setDataset(dsData);

        if (progResp.ok) {
          const progData = await progResp.json();
          if (Array.isArray(progData.attempts) && progData.attempts.length > 0 && attempts.length === 0) {
            setAttempts(progData.attempts);
            localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(progData.attempts));
          }
        }
      } catch (err) {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to initialize application.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const verifiedMcqs = useMemo(() => {
    if (!dataset) return [];
    return dataset.hydratedMcqs.filter((q) => q.verification_status === 'verified');
  }, [dataset]);

  const activeDeck = useMemo(
    () => buildQuizDeck(verifiedMcqs, quizSession, attempts),
    [verifiedMcqs, quizSession, attempts]
  );

  const handleRecordAttempt = async (mcq: HydratedMcq, selectedIndex: number) => {
    const newAttempt: LearnerAttempt = {
      attempt_id: `ATT-${Date.now()}`,
      mcq_id: mcq.mcq_id,
      word_id: mcq.word_id,
      selected_index: selectedIndex,
      correct_index: mcq.correct_index,
      is_correct: selectedIndex === mcq.correct_index,
      timestamp: new Date().toISOString(),
    };

    const nextAttempts = [newAttempt, ...attempts];
    setAttempts(nextAttempts);
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(nextAttempts));

    setActiveExplanation({ mcq, selectedIndex });
    setActiveScreen('explanation');

    // Sync to separate server-side learner store (non-blocking)
    fetch('/api/progress/attempt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newAttempt),
    }).catch(() => {});
  };

  const handleResetProgress = () => {
    setAttempts([]);
    localStorage.removeItem(PROGRESS_STORAGE_KEY);
    fetch('/api/progress', { method: 'DELETE' }).catch(() => {});
  };

  const handleStartQuiz = (config: QuizSessionConfig = { mode: 'demo10' }) => {
    setQuizSession(config);
    setQuizIndex(0);
    setActiveScreen('quiz');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <p className="font-sa text-xl text-[#1E40AF]">सन्दर्भः</p>
          <p className="text-sm text-slate-600">Loading Sandarbha lexicon and verified MCQs…</p>
        </div>
      </div>
    );
  }

  if (loadError || !dataset) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="max-w-md rounded-lg border border-red-200 bg-white p-6 text-center space-y-3">
          <p className="text-sm font-semibold text-red-800">Could not load application data</p>
          <p className="text-xs text-slate-600">{loadError}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      <Navbar
        activeScreen={activeScreen}
        onNavigate={(screen) => setActiveScreen(screen)}
        onStartQuiz={() => handleStartQuiz({ mode: 'demo10' })}
      />

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-8 sm:px-6">
        {activeScreen === 'home' && (
          <HomeScreen
            words={dataset.words}
            meanings={dataset.meanings}
            verifiedMcqs={verifiedMcqs}
            attempts={attempts}
            onNavigate={(screen) => setActiveScreen(screen)}
            onSearchWord={(query) => {
              setExplorerSearch(query);
              setActiveScreen('explorer');
            }}
            onSelectWordForExplorer={(wordId) => {
              setSelectedWordId(wordId);
              setExplorerSearch('');
              setActiveScreen('explorer');
            }}
            onStartQuiz={(cfg) => handleStartQuiz(cfg)}
          />
        )}

        {activeScreen === 'explorer' && (
          <WordExplorerScreen
            words={dataset.words}
            meanings={dataset.meanings}
            verifiedMcqs={verifiedMcqs}
            selectedWordId={selectedWordId}
            initialSearch={explorerSearch}
            onSelectWord={(wordId) => setSelectedWordId(wordId)}
            onLearnWord={(wordId) => {
              setSelectedWordId(wordId);
              setActiveScreen('learn');
            }}
            onQuizWord={(wordId) => handleStartQuiz({ mode: 'word', wordId })}
          />
        )}

        {activeScreen === 'learn' && (
          <LearnByContextScreen
            words={dataset.words}
            verifiedMcqs={verifiedMcqs}
            selectedWordId={selectedWordId}
            onSelectWord={(wordId) => setSelectedWordId(wordId)}
            onExploreWord={(wordId) => {
              setSelectedWordId(wordId);
              setActiveScreen('explorer');
            }}
            onPracticeWordQuiz={(wordId, startMcqId) =>
              handleStartQuiz({ mode: 'word', wordId, startMcqId })
            }
          />
        )}

        {activeScreen === 'quiz' && (
          <ContextDetectiveScreen
            words={dataset.words}
            verifiedMcqs={verifiedMcqs}
            attempts={attempts}
            sessionConfig={quizSession}
            currentIndex={quizIndex}
            onChangeSessionConfig={(cfg) => setQuizSession(cfg)}
            onChangeIndex={(idx) => setQuizIndex(idx)}
            onSubmitAttempt={handleRecordAttempt}
          />
        )}

        {activeScreen === 'explanation' && (
          <AnswerExplanationScreen
            mcq={activeExplanation?.mcq ?? null}
            selectedIndex={activeExplanation?.selectedIndex ?? null}
            hasNextQuestion={quizIndex < activeDeck.length - 1}
            onNextQuestion={() => {
              setQuizIndex((prev) => Math.min(activeDeck.length - 1, prev + 1));
              setActiveScreen('quiz');
            }}
            onBackToQuiz={() => setActiveScreen('quiz')}
            onExploreWord={(wordId) => {
              setSelectedWordId(wordId);
              setActiveScreen('explorer');
            }}
            onViewProgress={() => setActiveScreen('progress')}
          />
        )}

        {activeScreen === 'progress' && (
          <LearningProgressScreen
            words={dataset.words}
            verifiedMcqs={verifiedMcqs}
            attempts={attempts}
            onPracticeWord={(wordId) => handleStartQuiz({ mode: 'word', wordId })}
            onPracticeDifficult={() => handleStartQuiz({ mode: 'difficult' })}
            onInspectExplanation={(mcq, selectedIdx) => {
              setActiveExplanation({ mcq, selectedIndex: selectedIdx });
              setActiveScreen('explanation');
            }}
            onResetProgress={handleResetProgress}
          />
        )}

        {activeScreen === 'admin' && (
          <DatasetAdminScreen
            dataset={dataset}
            onRefreshDataset={(next) => setDataset(next)}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white py-5 text-xs text-slate-500">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-2 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>
            Sandarbha (<span className="font-sa">सन्दर्भः</span>) — Context-Aware Sanskrit Learning System
          </span>
          <span>
            Lexical references: Amarakosha &amp; Sanskrit WordNet (CFILT, IIT Bombay)
          </span>
        </div>
      </footer>
    </div>
  );
}

export default App;
