import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { Bell, Lock, LogIn, X } from 'lucide-react';
import {
  applyEditorialOverrides,
  buildInitialEditorialDataset,
  computeHydratedMcqs,
  mergeEditorialDatasets,
  type EditorialOverrideRecord,
} from '../shared/data/defaultDataset.js';
import {
  mergeAmarakoshaBundleIntoDataset,
  type CompactAmarakoshaBundle,
} from '../shared/amarakoshaLoader.js';
import {
  mergeWordNetBundleIntoDataset,
  type CompactWordNetBundle,
} from '../shared/wordnetLoader.js';
import type {
  EditorialDataset,
  HydratedMcq,
  LearnerAttempt,
} from '../shared/types.js';
import type { QuizSessionConfig, ScreenId } from './types/app.js';
import { db, handleFirestoreError, OperationType } from './firebase.js';
import { useAuth } from './contexts/AuthContext.js';
import { Navbar } from './components/Navbar.js';
import { SpeechErrorBanner } from './components/PronounceButton.js';
import { HomeScreen } from './screens/HomeScreen.js';
import { WordExplorerScreen } from './screens/WordExplorerScreen.js';
import { LearnByContextScreen } from './screens/LearnByContextScreen.js';
import { ContextDetectiveScreen } from './screens/ContextDetectiveScreen.js';
import { AnswerExplanationScreen } from './screens/AnswerExplanationScreen.js';
import { LearningProgressScreen } from './screens/LearningProgressScreen.js';
import { DatasetAdminScreen } from './screens/DatasetAdminScreen.js';
import { buildQuizDeck } from './utils/quizDeck.js';
import { initSpeechSupport, stopSpeech } from './utils/sanskritSpeech.js';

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
  const [dataset, setDataset] = useState<FullDatasetResponse | null>(() => {
    const initial = buildInitialEditorialDataset();
    return {
      ...initial,
      hydratedMcqs: computeHydratedMcqs(initial, false),
    };
  });
  const [loading, setLoading] = useState(false);

  const [selectedWordId, setSelectedWordId] = useState('W001');
  const [explorerSearch, setExplorerSearch] = useState('');

  const [quizSession, setQuizSession] = useState<QuizSessionConfig>({ mode: 'demo10' });
  const [quizIndex, setQuizIndex] = useState(0);

  const [activeExplanation, setActiveExplanation] = useState<{
    mcq: HydratedMcq;
    selectedIndex: number;
  } | null>(null);

  const [attempts, setAttempts] = useState<LearnerAttempt[]>(() => readGuestAttempts());
  const [pendingCorrectionsCount, setPendingCorrectionsCount] = useState(0);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [adminInitialTab, setAdminInitialTab] = useState<'Corrections' | 'Review'>('Review');

  useEffect(() => {
    initSpeechSupport();
    return () => stopSpeech();
  }, []);

  // Real-time admin notification listener for pending user word corrections
  useEffect(() => {
    if (!authReady || !isAdmin || !user?.emailVerified) {
      setPendingCorrectionsCount(0);
      return;
    }

    const q = query(
      collection(db, 'word_corrections'),
      where('status', '==', 'pending'),
      limit(100)
    );

    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        setPendingCorrectionsCount(snap.size);
        if (snap.size > 0) {
          setBannerDismissed(false);
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'word_corrections');
      }
    );

    return () => unsubscribe();
  }, [authReady, isAdmin, user]);

  // Sync WordNet + Amarakosha polysemous bundles + /api/dataset + Firestore editorial_overrides
  useEffect(() => {
    if (!authReady) return;
    let active = true;

    async function syncDataset() {
      let base: EditorialDataset = buildInitialEditorialDataset();

      // 1. Fetch static dictionary bundles concurrently
      const [wnResult, akResult] = await Promise.allSettled([
        fetch('/data/wordnet-polysemous.json').then(async (resp) => {
          const ct = resp.headers.get('content-type') || '';
          if (resp.ok && ct.includes('application/json')) {
            return (await resp.json()) as CompactWordNetBundle;
          }
          return null;
        }),
        fetch('/data/amarakosha-polysemous.json').then(async (resp) => {
          const ct = resp.headers.get('content-type') || '';
          if (resp.ok && ct.includes('application/json')) {
            return (await resp.json()) as CompactAmarakoshaBundle;
          }
          return null;
        }),
      ]);

      // Merge WordNet first (W015..W8021), then Amarakosha (enriches + W8022+) for stable IDs
      if (wnResult.status === 'fulfilled' && wnResult.value && Array.isArray(wnResult.value.words)) {
        base = mergeWordNetBundleIntoDataset(base, wnResult.value);
      }
      if (akResult.status === 'fulfilled' && akResult.value && Array.isArray(akResult.value.words)) {
        base = mergeAmarakoshaBundleIntoDataset(base, akResult.value);
      }

      // 2. Non-destructively merge server dataset overrides/additions
      try {
        const dsResp = await fetch('/api/dataset');
        const contentType = dsResp.headers.get('content-type') || '';
        if (dsResp.ok && contentType.includes('application/json')) {
          const dsData = (await dsResp.json()) as Partial<FullDatasetResponse>;
          if (dsData && Array.isArray(dsData.mcqs) && Array.isArray(dsData.meanings)) {
            base = mergeEditorialDatasets(base, dsData);
          }
        }
      } catch {
        // Static / serverless fallback works cleanly
      }

      // 3. Apply persisted Firestore editorial_overrides (imported Koshas & review status updates)
      try {
        const overridesRef = collection(db, 'editorial_overrides');
        const q = isAdmin
          ? query(overridesRef, limit(500))
          : query(overridesRef, where('status', '==', 'verified'), limit(500));
        const snap = await getDocs(q);
        const overrides: EditorialOverrideRecord[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data();
          if (data && data.targetId && data.status && data.kind) {
            overrides.push({
              override_id: String(data.override_id ?? docSnap.id),
              kind: data.kind as EditorialOverrideRecord['kind'],
              targetType: data.targetType === 'meaning' ? 'meaning' : 'mcq',
              targetId: String(data.targetId),
              status: data.status as EditorialOverrideRecord['status'],
              comment: typeof data.comment === 'string' ? data.comment : undefined,
              payloadJson: typeof data.payloadJson === 'string' ? data.payloadJson : undefined,
              updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
              reviewerEmail:
                typeof data.reviewerEmail === 'string' ? data.reviewerEmail : undefined,
            });
          }
        });
        base = applyEditorialOverrides(base, overrides);
      } catch {
        // Keep merged dataset if offline or overrides collection not yet populated
      }

      if (active) {
        setDataset({
          ...base,
          hydratedMcqs: computeHydratedMcqs(base, false),
        });
        setLoading(false);
      }
    }

    void syncDataset();
    return () => {
      active = false;
    };
  }, [authReady, isAdmin]);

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

  const navigateTo = (screen: ScreenId) => {
    stopSpeech();
    setActiveScreen(screen);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleStartQuiz = (config: QuizSessionConfig = { mode: 'demo10' }) => {
    setQuizSession(config);
    setQuizIndex(0);
    navigateTo('quiz');
  };

  if (loading || !dataset) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <p className="font-sa text-xl text-[#1E40AF]">सन्दर्भः</p>
          <p className="text-sm text-slate-600">Loading Sandarbha lexicon and verified MCQs…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      <Navbar
        activeScreen={activeScreen}
        onNavigate={(screen) => {
          if (screen === 'admin') {
            setAdminInitialTab(pendingCorrectionsCount > 0 ? 'Corrections' : 'Review');
          }
          navigateTo(screen);
        }}
        pendingCorrectionsCount={isAdmin ? pendingCorrectionsCount : 0}
      />
      <SpeechErrorBanner />

      {isAdmin && pendingCorrectionsCount > 0 && activeScreen !== 'admin' && !bannerDismissed && (
        <div className="mx-auto mt-4 w-full max-w-[1200px] px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
            <div className="flex items-center gap-2 font-medium">
              <Bell className="h-4 w-4 text-amber-700 shrink-0" />
              <span>
                <span className="font-mono-tabular font-semibold">{pendingCorrectionsCount}</span>{' '}
                {pendingCorrectionsCount === 1
                  ? 'user correction (word or sentence) is'
                  : 'user corrections (words & sentences) are'}{' '}
                awaiting admin review.
              </span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setAdminInitialTab('Corrections');
                  navigateTo('admin');
                }}
                className="rounded-md bg-amber-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-900 cursor-pointer"
              >
                Review Corrections →
              </button>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setBannerDismissed(true)}
                className="rounded p-1 text-amber-800 hover:bg-amber-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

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

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-5 sm:px-6 sm:py-8">
        {activeScreen === 'home' && (
          <HomeScreen
            words={dataset.words}
            meanings={dataset.meanings}
            verifiedMcqs={verifiedMcqs}
            attempts={attempts}
            onNavigate={(screen) => navigateTo(screen)}
            onSearchWord={(queryStr) => {
              setExplorerSearch(queryStr);
              navigateTo('explorer');
            }}
            onSelectWordForExplorer={(wordId) => {
              setSelectedWordId(wordId);
              setExplorerSearch('');
              navigateTo('explorer');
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
              navigateTo('learn');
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
              navigateTo('explorer');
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
              navigateTo('quiz');
            }}
            onBackToQuiz={() => navigateTo('quiz')}
            onExploreWord={(wordId) => {
              setSelectedWordId(wordId);
              navigateTo('explorer');
            }}
            onViewProgress={() => navigateTo('progress')}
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
              navigateTo('explanation');
            }}
            onResetProgress={() => void handleResetProgress()}
          />
        )}

        {activeScreen === 'admin' &&
          (isAdmin ? (
            <DatasetAdminScreen
              dataset={dataset}
              onRefreshDataset={(next) => setDataset(next)}
              initialTab={adminInitialTab}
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

      <footer className="border-t border-slate-200 bg-white pt-5 pb-20 lg:py-5 text-xs text-slate-500">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-2 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>
            Sandarbha (<span className="font-sa">सन्दर्भः</span>) — Context-Aware Sanskrit Learning System
          </span>
          <span className="font-medium text-slate-700">
            Developed by Yaska Team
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
