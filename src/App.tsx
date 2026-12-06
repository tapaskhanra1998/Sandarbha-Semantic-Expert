import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { Lock, LogIn } from 'lucide-react';
import type {
  EditorialDataset,
  HydratedMcq,
  LearnerAttempt,
} from '../shared/types.js';
import type { QuizSessionConfig, ScreenId } from './types/app.js';
import { db, handleFirestoreError, OperationType } from './firebase.js';
import { useAuth } from './contexts/AuthContext.js';
import { Navbar } from './components/Navbar.js';
import { HomeScreen } from './screens/HomeScreen.js';
import { WordExplorerScreen } from './screens/WordExplorerScreen.js';
import { LearnByContextScreen } from './screens/LearnByContextScreen.js';
import { ContextDetectiveScreen } from './screens/ContextDetectiveScreen.js';
import { AnswerExplanationScreen } from './screens/AnswerExplanationScreen.js';
import { LearningProgressScreen } from './screens/LearningProgressScreen.js';
import { DatasetAdminScreen } from './screens/DatasetAdminScreen.js';
import { buildQuizDeck } from './utils/quizDeck.js';

const GUEST_PROGRESS_KEY = 'sandarbha_guest_progress_v1';

interface FullDatasetResponse extends EditorialDataset {
  hydratedMcqs: HydratedMcq[];
}

function readGuestAttempts(): LearnerAttempt[] {
  try {
    const saved = localStorage.getItem(GUEST_PROGRESS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

export function App() {
  const { user, authReady, isAdmin, authError, clearAuthError, signInWithGoogle, signingIn } =
    useAuth();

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

  const [attempts, setAttempts] = useState<LearnerAttempt[]>(() => readGuestAttempts());

  // Load shared editorial dataset
  useEffect(() => {
    let active = true;
    async function loadDataset() {
      try {
        const dsResp = await fetch('/api/dataset');
        if (!dsResp.ok) throw new Error('Failed to load Sanskrit editorial dataset.');
        const dsData = (await dsResp.json()) as FullDatasetResponse;
        if (active) setDataset(dsData);
      } catch (err) {
        if (active) {
          setLoadError(err instanceof Error ? err.message : 'Unable to initialize application.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadDataset();
    return () => {
      active = false;
    };
  }, []);

  // Load authenticated user's progress from Firestore (/users/{uid}/attempts)
  useEffect(() => {
    if (!authReady) return;

    if (!user || !user.emailVerified) {
      setAttempts(readGuestAttempts());
      return;
    }

    const uid = user.uid;
    let active = true;

    async function loadUserAttempts() {
      const path = `users/${uid}/attempts`;
      try {
        const q = query(collection(db, path), where('userId', '==', uid), limit(200));
        const snap = await getDocs(q);
        if (!active) return;

        const loaded: LearnerAttempt[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data();
          loaded.push({
            attempt_id: String(data.attempt_id ?? docSnap.id),
            mcq_id: String(data.mcq_id ?? ''),
            word_id: String(data.word_id ?? ''),
            selected_index: Number(data.selected_index ?? 0),
            correct_index: Number(data.correct_index ?? 0),
            is_correct: Boolean(data.is_correct),
            timestamp: String(data.timestamp ?? ''),
          });
        });

        loaded.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
        setAttempts(loaded);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    }

    void loadUserAttempts();
    return () => {
      active = false;
    };
  }, [authReady, user]);

  // Redirect away from admin screen if user signs out or is not admin
  useEffect(() => {
    if (authReady && activeScreen === 'admin' && !isAdmin) {
      // Keep on admin view showing restricted message if navigated explicitly, or redirect if signed out
    }
  }, [authReady, activeScreen, isAdmin]);

  const verifiedMcqs = useMemo(() => {
    if (!dataset) return [];
    return dataset.hydratedMcqs.filter((q) => q.verification_status === 'verified');
  }, [dataset]);

  const activeDeck = useMemo(
    () => buildQuizDeck(verifiedMcqs, quizSession, attempts),
    [verifiedMcqs, quizSession, attempts]
  );

  const handleRecordAttempt = async (mcq: HydratedMcq, selectedIndex: number) => {
    const attemptId = `ATT-${Date.now()}`;
    const newAttempt: LearnerAttempt = {
      attempt_id: attemptId,
      mcq_id: mcq.mcq_id,
      word_id: mcq.word_id,
      selected_index: selectedIndex,
      correct_index: mcq.correct_index,
      is_correct: selectedIndex === mcq.correct_index,
      timestamp: new Date().toISOString(),
    };

    const nextAttempts = [newAttempt, ...attempts];
    setAttempts(nextAttempts);
    setActiveExplanation({ mcq, selectedIndex });
    setActiveScreen('explanation');

    if (user && user.emailVerified) {
      const attemptPath = `users/${user.uid}/attempts/${attemptId}`;
      try {
        await setDoc(doc(db, 'users', user.uid, 'attempts', attemptId), {
          attempt_id: attemptId,
          userId: user.uid,
          mcq_id: mcq.mcq_id,
          word_id: mcq.word_id,
          selected_index: selectedIndex,
          correct_index: mcq.correct_index,
          is_correct: newAttempt.is_correct,
          timestamp: newAttempt.timestamp,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, attemptPath);
      }
    } else {
      localStorage.setItem(GUEST_PROGRESS_KEY, JSON.stringify(nextAttempts));
    }
  };

  const handleResetProgress = async () => {
    if (user && user.emailVerified) {
      const path = `users/${user.uid}/attempts`;
      try {
        const q = query(collection(db, path), where('userId', '==', user.uid), limit(200));
        const snap = await getDocs(q);
        const batch = writeBatch(db);
        snap.forEach((docSnap) => {
          batch.delete(docSnap.ref);
        });
        await batch.commit();
        setAttempts([]);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    } else {
      setAttempts([]);
      localStorage.removeItem(GUEST_PROGRESS_KEY);
    }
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
      <Navbar activeScreen={activeScreen} onNavigate={(screen) => setActiveScreen(screen)} />

      {authError && (
        <div className="mx-auto mt-4 w-full max-w-[1200px] px-4 sm:px-6">
          <div className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-900">
            <span>{authError}</span>
            <button
              type="button"
              onClick={clearAuthError}
              className="font-medium underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-8 sm:px-6">
        {activeScreen === 'home' && (
          <HomeScreen
            words={dataset.words}
            meanings={dataset.meanings}
            verifiedMcqs={verifiedMcqs}
            attempts={attempts}
            onNavigate={(screen) => setActiveScreen(screen)}
            onSearchWord={(queryStr) => {
              setExplorerSearch(queryStr);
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
            onResetProgress={() => void handleResetProgress()}
          />
        )}

        {activeScreen === 'admin' &&
          (isAdmin ? (
            <DatasetAdminScreen
              dataset={dataset}
              onRefreshDataset={(next) => setDataset(next)}
            />
          ) : (
            <div className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center space-y-4">
              <Lock className="mx-auto h-7 w-7 text-slate-400" />
              <div className="space-y-1">
                <h1 className="font-display text-xl font-semibold text-slate-900">
                  Admin Access Restricted
                </h1>
                <p className="text-sm text-slate-600">
                  Dataset Management is visible and accessible only to authorized administrator
                  accounts.
                </p>
              </div>
              {!user && (
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => void signInWithGoogle()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1E40AF] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8] cursor-pointer"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  {signingIn ? 'Signing in…' : 'Sign in with Google'}
                </button>
              )}
            </div>
          ))}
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
