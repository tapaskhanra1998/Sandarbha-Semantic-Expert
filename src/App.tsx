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
import { buildInitialBengaliDataset } from '../shared/data/bengaliDataset.js';
import { buildInitialMarathiDataset } from '../shared/data/marathiDataset.js';
import {
  mergeAmarakoshaBundleIntoDataset,
  type CompactAmarakoshaBundle,
} from '../shared/amarakoshaLoader.js';
import {
  mergeWordNetBundleIntoDataset,
  type CompactWordNetBundle,
} from '../shared/wordnetLoader.js';
import {
  mergeBengaliWordNetBundleIntoDataset,
  type CompactBengaliWordNetBundle,
} from '../shared/bengaliWordnetLoader.js';
import {
  mergeMarathiWordNetBundleIntoDataset,
  type CompactMarathiWordNetBundle,
} from '../shared/marathiWordnetLoader.js';
import { isBengaliText } from '../shared/bengali.js';
import type {
  EditorialDataset,
  HydratedMcq,
  LearnerAttempt,
} from '../shared/types.js';
import type { CorpusLanguage, QuizSessionConfig, ScreenId } from './types/app.js';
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
import { timestampToIso } from './utils/corrections.js';

const GUEST_PROGRESS_KEY = 'sandarbha_guest_progress_v1';

interface FullDatasetResponse extends EditorialDataset {
  hydratedMcqs: HydratedMcq[];
}

function detectLanguageFromLocation(): CorpusLanguage {
  if (typeof window === 'undefined') return 'sa';
  const path = window.location.pathname.toLowerCase();
  const langParam = new URLSearchParams(window.location.search).get('lang');
  if (path.startsWith('/bengali') || langParam === 'bn') {
    return 'bn';
  }
  if (path.startsWith('/marathi') || langParam === 'mr') {
    return 'mr';
  }
  return 'sa';
}

function isBengaliAttempt(attempt: LearnerAttempt): boolean {
  return attempt.mcq_id.startsWith('BQ') || attempt.word_id.startsWith('BW');
}

function isMarathiAttempt(attempt: LearnerAttempt): boolean {
  return attempt.mcq_id.startsWith('MQ') || attempt.word_id.startsWith('MW');
}

function isBengaliOverride(override: EditorialOverrideRecord): boolean {
  if (
    override.targetId.startsWith('BW') ||
    override.targetId.startsWith('BQ') ||
    override.targetId.startsWith('BS') ||
    override.targetId.startsWith('BE')
  ) {
    return true;
  }
  if (override.payloadJson) {
    if (
      override.payloadJson.includes('Bengali WordNet') ||
      override.payloadJson.includes('Curated Bengali') ||
      isBengaliText(override.payloadJson)
    ) {
      return true;
    }
  }
  return false;
}

function isMarathiOverride(override: EditorialOverrideRecord): boolean {
  if (
    override.targetId.startsWith('MW') ||
    override.targetId.startsWith('MQ') ||
    override.targetId.startsWith('MS') ||
    override.targetId.startsWith('ME')
  ) {
    return true;
  }
  if (override.payloadJson) {
    if (
      override.payloadJson.includes('Marathi WordNet') ||
      override.payloadJson.includes('Curated Marathi')
    ) {
      return true;
    }
  }
  return false;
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

  const [language, setLanguage] = useState<CorpusLanguage>(() => detectLanguageFromLocation());
  const [activeScreen, setActiveScreen] = useState<ScreenId>('home');

  const [saDataset, setSaDataset] = useState<FullDatasetResponse>(() => {
    const initial = buildInitialEditorialDataset();
    return {
      ...initial,
      hydratedMcqs: computeHydratedMcqs(initial, false),
    };
  });

  const [bnDataset, setBnDataset] = useState<FullDatasetResponse>(() => {
    const initial = buildInitialBengaliDataset();
    return {
      ...initial,
      hydratedMcqs: computeHydratedMcqs(initial, false),
    };
  });

  const [mrDataset, setMrDataset] = useState<FullDatasetResponse>(() => {
    const initial = buildInitialMarathiDataset();
    return {
      ...initial,
      hydratedMcqs: computeHydratedMcqs(initial, false),
    };
  });

  const [loading, setLoading] = useState(false);

  const [selectedWordId, setSelectedWordId] = useState(() => {
    const initialLang = detectLanguageFromLocation();
    return initialLang === 'bn' ? 'BW001' : initialLang === 'mr' ? 'MW001' : 'W001';
  });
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
  const [adminInitialTab, setAdminInitialTab] = useState<'Corrections' | 'Review'>('Corrections');

  const activeDataset =
    language === 'bn' ? bnDataset : language === 'mr' ? mrDataset : saDataset;

  useEffect(() => {
    initSpeechSupport();
    return () => stopSpeech();
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title =
        language === 'bn'
          ? 'Sandarbha বাংলা — Context-Aware Bengali Learning System'
          : language === 'mr'
          ? 'Sandarbha मराठी — Context-Aware Marathi Learning System'
          : 'Sandarbha — Context-Aware Sanskrit Learning System';
    }
  }, [language]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const nextLang = detectLanguageFromLocation();
      stopSpeech();
      setLanguage(nextLang);
      setSelectedWordId(nextLang === 'bn' ? 'BW001' : nextLang === 'mr' ? 'MW001' : 'W001');
      setExplorerSearch('');
      setQuizSession({ mode: 'demo10' });
      setQuizIndex(0);
      setActiveExplanation(null);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const switchLanguage = (nextLang: CorpusLanguage) => {
    stopSpeech();
    if (typeof window !== 'undefined') {
      const targetPath =
        nextLang === 'bn' ? '/bengali' : nextLang === 'mr' ? '/marathi' : '/';
      if (window.location.pathname !== targetPath || window.location.search) {
        window.history.pushState({}, '', targetPath);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    setLanguage(nextLang);
    setSelectedWordId(nextLang === 'bn' ? 'BW001' : nextLang === 'mr' ? 'MW001' : 'W001');
    setExplorerSearch('');
    setQuizSession({ mode: 'demo10' });
    setQuizIndex(0);
    setActiveExplanation(null);
    if (activeScreen === 'explanation') {
      setActiveScreen('quiz');
    }
  };

  // Real-time admin notification listener for pending user word/sentence corrections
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
        try {
          handleFirestoreError(err, OperationType.LIST, 'word_corrections');
        } catch {
          // Structured error logged by handleFirestoreError; keep UI alive
        }
      }
    );

    return () => unsubscribe();
  }, [authReady, isAdmin, user]);

  // Sync Sanskrit (WordNet + Amarakosha), Bengali WordNet & Marathi WordNet bundles + /api/dataset + Firestore editorial_overrides
  useEffect(() => {
    if (!authReady) return;
    let active = true;

    async function syncDatasets() {
      let saBase: EditorialDataset = buildInitialEditorialDataset();
      let bnBase: EditorialDataset = buildInitialBengaliDataset();
      let mrBase: EditorialDataset = buildInitialMarathiDataset();

      // 1. Fetch static dictionary bundles concurrently
      const [wnResult, akResult, bnResult, mrResult] = await Promise.allSettled([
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
        fetch('/data/bengali-wordnet-polysemous.json').then(async (resp) => {
          const ct = resp.headers.get('content-type') || '';
          if (resp.ok && ct.includes('application/json')) {
            return (await resp.json()) as CompactBengaliWordNetBundle;
          }
          return null;
        }),
        fetch('/data/marathi-wordnet-polysemous.json').then(async (resp) => {
          const ct = resp.headers.get('content-type') || '';
          if (resp.ok && ct.includes('application/json')) {
            return (await resp.json()) as CompactMarathiWordNetBundle;
          }
          return null;
        }),
      ]);

      // Merge WordNet first (W015..W8021), then Amarakosha (enriches + W8022+) for stable IDs
      if (wnResult.status === 'fulfilled' && wnResult.value && Array.isArray(wnResult.value.words)) {
        saBase = mergeWordNetBundleIntoDataset(saBase, wnResult.value);
      }
      if (akResult.status === 'fulfilled' && akResult.value && Array.isArray(akResult.value.words)) {
        saBase = mergeAmarakoshaBundleIntoDataset(saBase, akResult.value);
      }
      if (bnResult.status === 'fulfilled' && bnResult.value && Array.isArray(bnResult.value.words)) {
        bnBase = mergeBengaliWordNetBundleIntoDataset(bnBase, bnResult.value);
      }
      if (mrResult.status === 'fulfilled' && mrResult.value && Array.isArray(mrResult.value.words)) {
        mrBase = mergeMarathiWordNetBundleIntoDataset(mrBase, mrResult.value);
      }

      // 2. Non-destructively merge server dataset overrides/additions for all three corpora
      const [saServerRes, bnServerRes, mrServerRes] = await Promise.allSettled([
        fetch('/api/dataset').then(async (resp) => {
          const ct = resp.headers.get('content-type') || '';
          if (resp.ok && ct.includes('application/json')) {
            return (await resp.json()) as Partial<FullDatasetResponse>;
          }
          return null;
        }),
        fetch('/api/dataset?lang=bn').then(async (resp) => {
          const ct = resp.headers.get('content-type') || '';
          if (resp.ok && ct.includes('application/json')) {
            return (await resp.json()) as Partial<FullDatasetResponse>;
          }
          return null;
        }),
        fetch('/api/dataset?lang=mr').then(async (resp) => {
          const ct = resp.headers.get('content-type') || '';
          if (resp.ok && ct.includes('application/json')) {
            return (await resp.json()) as Partial<FullDatasetResponse>;
          }
          return null;
        }),
      ]);

      if (
        saServerRes.status === 'fulfilled' &&
        saServerRes.value &&
        Array.isArray(saServerRes.value.mcqs) &&
        Array.isArray(saServerRes.value.meanings)
      ) {
        saBase = mergeEditorialDatasets(saBase, saServerRes.value);
      }

      if (
        bnServerRes.status === 'fulfilled' &&
        bnServerRes.value &&
        Array.isArray(bnServerRes.value.mcqs) &&
        Array.isArray(bnServerRes.value.meanings)
      ) {
        bnBase = mergeEditorialDatasets(bnBase, bnServerRes.value);
      }

      if (
        mrServerRes.status === 'fulfilled' &&
        mrServerRes.value &&
        Array.isArray(mrServerRes.value.mcqs) &&
        Array.isArray(mrServerRes.value.meanings)
      ) {
        mrBase = mergeEditorialDatasets(mrBase, mrServerRes.value);
      }

      // 3. Apply persisted Firestore editorial_overrides partitioned by language
      try {
        const overridesRef = collection(db, 'editorial_overrides');
        const q = isAdmin
          ? query(overridesRef, limit(500))
          : query(overridesRef, where('status', '==', 'verified'), limit(500));
        const snap = await getDocs(q);
        const saOverrides: EditorialOverrideRecord[] = [];
        const bnOverrides: EditorialOverrideRecord[] = [];
        const mrOverrides: EditorialOverrideRecord[] = [];

        snap.forEach((docSnap) => {
          const data = docSnap.data();
          if (data && data.targetId && data.status && data.kind) {
            const record: EditorialOverrideRecord = {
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
              updatedAt: timestampToIso(data.updatedAt),
            };
            if (isBengaliOverride(record)) {
              bnOverrides.push(record);
            } else if (isMarathiOverride(record)) {
              mrOverrides.push(record);
            } else {
              saOverrides.push(record);
            }
          }
        });

        saBase = applyEditorialOverrides(saBase, saOverrides);
        bnBase = applyEditorialOverrides(bnBase, bnOverrides);
        mrBase = applyEditorialOverrides(mrBase, mrOverrides);
      } catch {
        // Keep merged datasets if offline or overrides collection not yet populated
      }

      if (active) {
        setSaDataset({
          ...saBase,
          hydratedMcqs: computeHydratedMcqs(saBase, false),
        });
        setBnDataset({
          ...bnBase,
          hydratedMcqs: computeHydratedMcqs(bnBase, false),
        });
        setMrDataset({
          ...mrBase,
          hydratedMcqs: computeHydratedMcqs(mrBase, false),
        });
        setLoading(false);
      }
    }

    void syncDatasets();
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

  // Partition learner attempts cleanly across Sanskrit, Bengali, and Marathi editions
  const languageAttempts = useMemo(
    () =>
      attempts.filter((attempt) =>
        language === 'bn'
          ? isBengaliAttempt(attempt)
          : language === 'mr'
          ? isMarathiAttempt(attempt)
          : !isBengaliAttempt(attempt) && !isMarathiAttempt(attempt)
      ),
    [attempts, language]
  );

  const verifiedMcqs = useMemo(
    () => activeDataset.hydratedMcqs.filter((q) => q.verification_status === 'verified'),
    [activeDataset]
  );

  const activeDeck = useMemo(
    () => buildQuizDeck(verifiedMcqs, quizSession, languageAttempts, language),
    [verifiedMcqs, quizSession, languageAttempts, language]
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
    const matchesLanguageAttempt = (attempt: LearnerAttempt) =>
      language === 'bn'
        ? isBengaliAttempt(attempt)
        : language === 'mr'
        ? isMarathiAttempt(attempt)
        : !isBengaliAttempt(attempt) && !isMarathiAttempt(attempt);
    const keepAttempt = (attempt: LearnerAttempt) => !matchesLanguageAttempt(attempt);

    if (user && user.emailVerified) {
      const path = `users/${user.uid}/attempts`;
      try {
        const q = query(collection(db, path), where('userId', '==', user.uid), limit(200));
        const snap = await getDocs(q);
        const batch = writeBatch(db);
        snap.forEach((docSnap) => {
          const data = docSnap.data();
          const fakeAttempt: LearnerAttempt = {
            attempt_id: String(data.attempt_id ?? docSnap.id),
            mcq_id: String(data.mcq_id ?? ''),
            word_id: String(data.word_id ?? ''),
            selected_index: 0,
            correct_index: 0,
            is_correct: false,
            timestamp: '',
          };
          if (matchesLanguageAttempt(fakeAttempt)) {
            batch.delete(docSnap.ref);
          }
        });
        await batch.commit();
        setAttempts((prev) => prev.filter(keepAttempt));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    } else {
      const remaining = attempts.filter(keepAttempt);
      setAttempts(remaining);
      if (remaining.length > 0) {
        localStorage.setItem(GUEST_PROGRESS_KEY, JSON.stringify(remaining));
      } else {
        localStorage.removeItem(GUEST_PROGRESS_KEY);
      }
    }
  };

  const navigateTo = (screen: ScreenId) => {
    stopSpeech();
    if (screen === 'admin') {
      const pendingDatasetCount =
        activeDataset.mcqs.filter((q) => q.verification_status !== 'verified').length +
        activeDataset.meanings.filter((m) => m.verification_status !== 'verified').length;
      setAdminInitialTab(
        pendingCorrectionsCount > 0 || pendingDatasetCount === 0 ? 'Corrections' : 'Review'
      );
    }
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

  if (loading || !activeDataset) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <p
            className={`${
              language === 'bn' ? 'font-bn' : language === 'mr' ? 'font-mr' : 'font-sa'
            } text-xl text-[#1E40AF]`}
          >
            {language === 'bn' ? 'সন্দর্ভ' : language === 'mr' ? 'संदर्भ' : 'सन्दर्भः'}
          </p>
          <p className="text-sm text-slate-600">
            {language === 'bn'
              ? 'Loading Sandarbha Bengali lexicon and verified MCQs…'
              : language === 'mr'
              ? 'Loading Sandarbha Marathi lexicon and verified MCQs…'
              : 'Loading Sandarbha lexicon and verified MCQs…'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      <Navbar
        activeScreen={activeScreen}
        language={language}
        onNavigate={(screen) => navigateTo(screen)}
        onSwitchLanguage={(lang) => switchLanguage(lang)}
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
            language={language}
            onSwitchLanguage={(lang) => switchLanguage(lang)}
            words={activeDataset.words}
            meanings={activeDataset.meanings}
            verifiedMcqs={verifiedMcqs}
            attempts={languageAttempts}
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
            language={language}
            words={activeDataset.words}
            meanings={activeDataset.meanings}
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
            language={language}
            words={activeDataset.words}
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
            language={language}
            words={activeDataset.words}
            verifiedMcqs={verifiedMcqs}
            attempts={languageAttempts}
            sessionConfig={quizSession}
            currentIndex={quizIndex}
            onChangeSessionConfig={(cfg) => setQuizSession(cfg)}
            onChangeIndex={(idx) => setQuizIndex(idx)}
            onSubmitAttempt={handleRecordAttempt}
          />
        )}

        {activeScreen === 'explanation' && (
          <AnswerExplanationScreen
            language={language}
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
            language={language}
            words={activeDataset.words}
            verifiedMcqs={verifiedMcqs}
            attempts={languageAttempts}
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
              language={language}
              sanskritDataset={saDataset}
              bengaliDataset={bnDataset}
              marathiDataset={mrDataset}
              onRefreshDataset={(lang, next) => {
                if (lang === 'bn') {
                  setBnDataset(next);
                } else if (lang === 'mr') {
                  setMrDataset(next);
                } else {
                  setSaDataset(next);
                }
              }}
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
            {language === 'bn' ? (
              <>
                Sandarbha বাংলা (<span className="font-bn">সন্দর্ভ</span>) — Context-Aware Bengali
                Learning System
              </>
            ) : language === 'mr' ? (
              <>
                Sandarbha मराठी (<span className="font-mr">संदर्भ</span>) — Context-Aware Marathi
                Learning System
              </>
            ) : (
              <>
                Sandarbha (<span className="font-sa">सन्दर्भः</span>) — Context-Aware Sanskrit
                Learning System
              </>
            )}
          </span>
          <span className="font-medium text-slate-700">Developed by Yaska Team</span>
          <div className="flex flex-wrap items-center gap-3">
            <span>
              {language === 'bn'
                ? 'Lexical references: Bengali WordNet (IndoWordNet Linked) & Curated Bengali Lexicon'
                : language === 'mr'
                ? 'Lexical references: Marathi WordNet (IndoWordNet Linked) & Curated Marathi Lexicon'
                : 'Lexical references: Amarakosha & Sanskrit WordNet (CFILT, IIT Bombay)'}
            </span>
            <div className="flex flex-wrap items-center gap-2.5">
              {language !== 'sa' && (
                <a
                  href="/"
                  onClick={(e) => {
                    e.preventDefault();
                    switchLanguage('sa');
                  }}
                  className="font-medium text-[#1E40AF] hover:underline"
                >
                  Sanskrit Edition
                </a>
              )}
              {language !== 'bn' && (
                <a
                  href="/bengali"
                  onClick={(e) => {
                    e.preventDefault();
                    switchLanguage('bn');
                  }}
                  className="font-medium text-[#1E40AF] hover:underline"
                >
                  Bengali (/bengali)
                </a>
              )}
              {language !== 'mr' && (
                <a
                  href="/marathi"
                  onClick={(e) => {
                    e.preventDefault();
                    switchLanguage('mr');
                  }}
                  className="font-medium text-[#1E40AF] hover:underline"
                >
                  Marathi (/marathi)
                </a>
              )}
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default App;
