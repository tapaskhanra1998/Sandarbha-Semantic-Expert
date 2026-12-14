import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  ClipboardList,
  Clock,
  Database,
  Download,
  Edit3,
  FileSpreadsheet,
  Save,
  Search,
  Trash2,
  Upload,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { validateAndParseCsvImport } from '../../shared/csvParser.js';
import {
  applyVerificationStatusUpdate,
  computeHydratedMcqs,
  mergeImportedEntries,
  sanitizeOverrideDocId,
} from '../../shared/data/defaultDataset.js';
import {
  buildAdminDatasetManifest,
  generateExportFile,
  type ExportArchiveKey,
} from '../../shared/datasetExporter.js';
import type {
  EditorialDataset,
  HydratedMcq,
  ImportValidationResult,
  LearnerAttempt,
  MeaningRecord,
  ReviewRecord,
  SourceName,
  VerificationStatus,
  WordCorrectionRecord,
  WordCorrectionStatus,
} from '../../shared/types.js';
import { isBengaliText } from '../../shared/bengali.js';
import { isKannadaText } from '../../shared/kannada.js';
import type { CorpusLanguage } from '../types/app.js';
import {
  db,
  handleFirestoreError,
  isAuthorizedAdminEmail,
  OperationType,
} from '../firebase.js';
import { useAuth } from '../contexts/AuthContext.js';
import {
  formatShortDateTime,
  parseWordCorrectionDoc,
  timestampToIso,
} from '../utils/corrections.js';

export type SheetTab =
  | 'Corrections'
  | 'Review'
  | 'ReviewsLog'
  | 'Users'
  | 'MCQs'
  | 'Words'
  | 'Meanings'
  | 'Sentences'
  | 'Explanations';

interface DatasetAdminScreenProps {
  language?: CorpusLanguage;
  sanskritDataset: EditorialDataset & { hydratedMcqs: HydratedMcq[] };
  bengaliDataset: EditorialDataset & { hydratedMcqs: HydratedMcq[] };
  marathiDataset: EditorialDataset & { hydratedMcqs: HydratedMcq[] };
  kannadaDataset: EditorialDataset & { hydratedMcqs: HydratedMcq[] };
  onRefreshDataset: (
    lang: CorpusLanguage,
    next: EditorialDataset & { hydratedMcqs: HydratedMcq[] }
  ) => void;
  initialTab?: SheetTab;
}

const SAMPLE_MCQ_CSV = `mcq_id,word_id,word,transliteration,target_word,sentence_sa,translation_en,option_a,option_b,option_c,option_d,correct_index,difficulty,source_name,source_ref,context_clue_sa,context_clue_en,grammatical_clue,why_correct,verification_status
Q103,W007,शास्त्र,śāstra,शास्त्रम्,सङ्गीतशास्त्रं सप्तस्वराणां नियमं वर्णयति।,Musicology describes the rules of the seven musical notes.,Branch of systematic science/art,Iron sword,Tax,Gambling die,0,Foundational,Sanskrit WordNet,6421,सङ्गीत- … सप्तस्वराणां नियमम्,music + rules of seven notes,Compound सङ्गीतशास्त्रम् denoting a systematic discipline.,Combined with सङ्गीत (music) and rules of the seven notes it denotes the discipline of musicology.,pending`;

const SAMPLE_BENGALI_MCQ_CSV = `mcq_id,word_id,word,transliteration,target_word,sentence_sa,translation_en,option_a,option_b,option_c,option_d,correct_index,difficulty,source_name,source_ref,context_clue_sa,context_clue_en,grammatical_clue,why_correct,verification_status
BQ011,BW001,অর্থ,artha,অর্থ,শব্দটির সঠিক অর্থ অভিধান দেখে বুঝে নাও।,Look up the dictionary to understand the exact meaning of the word.,Lexical meaning / sense,Money / wealth,Purpose / aim,Half part,0,Foundational,Curated Bengali,Core-Lexicon-11,শব্দটির সঠিক … অভিধান দেখে,exact ... look up dictionary,Phrase "শব্দটির ... অর্থ অভিধান দেখে" refers to lexical sense.,Combined with শব্দটির (of the word) and অভিধান (dictionary) it denotes lexical meaning.,pending`;

const SAMPLE_MARATHI_MCQ_CSV = `mcq_id,word_id,word,transliteration,target_word,sentence_sa,translation_en,option_a,option_b,option_c,option_d,correct_index,difficulty,source_name,source_ref,context_clue_sa,context_clue_en,grammatical_clue,why_correct,verification_status
MQ011,MW001,अर्थ,artha,अर्थ,शब्दकोशात या कठीण शब्दाचा नेमका अर्थ दिला आहे.,The exact meaning of this difficult word is given in the dictionary.,Lexical meaning / sense,Money / wealth,Purpose / aim,Half portion,0,Foundational,Curated Marathi,Core-Lexicon-11,शब्दकोशात … शब्दाचा … अर्थ,in the dictionary ... word's meaning,Genitive शब्दाचा (of the word) + locative शब्दकोशात (in dictionary) specify lexical sense.,Combined with शब्दकोशात (in the dictionary) and शब्दाचा (of the word) it denotes lexical meaning.,pending`;

const SAMPLE_KANNADA_MCQ_CSV = `mcq_id,word_id,word,transliteration,target_word,sentence_sa,translation_en,option_a,option_b,option_c,option_d,correct_index,difficulty,source_name,source_ref,context_clue_sa,context_clue_en,grammatical_clue,why_correct,verification_status
KQ011,KW001,ಅರ್ಥ,artha,ಅರ್ಥವನ್ನು,ನಿಘಂಟಿನಲ್ಲಿ ಈ ಕಠಿಣ ಪದದ ನಿಖರವಾದ ಅರ್ಥವನ್ನು ನೀಡಲಾಗಿದೆ.,The exact meaning of this difficult word is given in the dictionary.,Lexical meaning / sense,Money / wealth,Purpose / aim,Half portion,0,Foundational,Curated Kannada,Core-Lexicon-11,ನಿಘಂಟಿನಲ್ಲಿ … ಪದದ … ಅರ್ಥವನ್ನು,in dictionary ... of the word ... meaning,Genitive ಪದದ (of the word) + locative ನಿಘಂಟಿನಲ್ಲಿ (in dictionary) specify lexical sense.,Combined with ನಿಘಂಟಿನಲ್ಲಿ (in the dictionary) and ಪದದ (of the word) it denotes lexical meaning.,pending`;

interface RegisteredUserRecord {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  createdAtIso?: string;
  updatedAtIso?: string;
  isAdmin: boolean;
}

interface SavedSnapshotMeta {
  snapshot_id: string;
  wordsCount: number;
  meaningsCount: number;
  mcqsCount: number;
  verifiedMcqsCount: number;
  amarakoshaMeaningsCount: number;
  wordnetMeaningsCount: number;
  customMeaningsCount: number;
  savedByEmail: string;
  note?: string;
}

interface CorrectionDraft {
  headword: string;
  meaningEn: string;
  meaningSa: string;
  exampleSa: string;
  targetWord: string;
  translationEn: string;
  contextClueSa: string;
  grammaticalClue: string;
  whyCorrect: string;
  adminComment: string;
}

interface UnifiedReviewItem {
  targetType: 'mcq' | 'meaning';
  targetId: string;
  word: string;
  primaryText: string;
  secondaryText: string;
  sourceLabel: string;
  status: VerificationStatus;
  review?: ReviewRecord;
}

function buildDraftFromCorrection(c: WordCorrectionRecord): CorrectionDraft {
  return {
    headword: c.suggestedHeadword,
    meaningEn: c.suggestedMeaningEn,
    meaningSa: c.suggestedMeaningSa,
    exampleSa: c.suggestedExampleSa,
    targetWord: c.suggestedTargetWord ?? c.suggestedHeadword,
    translationEn: c.suggestedTranslationEn ?? c.originalTranslationEn ?? '',
    contextClueSa: c.suggestedContextClueSa ?? c.suggestedMeaningSa,
    grammaticalClue: c.suggestedGrammaticalClue ?? c.originalGrammaticalClue ?? '',
    whyCorrect: c.suggestedWhyCorrect ?? c.originalWhyCorrect ?? '',
    adminComment: c.adminComment ?? '',
  };
}

function captureFirestoreError(
  err: unknown,
  op: OperationType,
  path: string
): string {
  try {
    handleFirestoreError(err, op, path);
  } catch (structuredErr) {
    if (structuredErr instanceof Error) {
      try {
        const parsed = JSON.parse(structuredErr.message) as { error?: string };
        if (parsed?.error) return parsed.error;
      } catch {
        // Not JSON
      }
      return structuredErr.message;
    }
  }
  return err instanceof Error ? err.message : 'Firestore operation failed.';
}

function isSentenceCorrection(c: WordCorrectionRecord): boolean {
  if (c.targetType === 'sentence_mcq') return true;
  if (c.correctionScope === 'example_sentence' || c.correctionScope === 'sentence_mcq') {
    return true;
  }
  return (
    c.suggestedExampleSa.trim() !== c.originalExampleSa.trim() &&
    c.suggestedHeadword.trim() === c.originalHeadword.trim() &&
    c.suggestedMeaningEn.trim() === c.originalMeaningEn.trim()
  );
}

function getCorrectionScopeBadge(c: WordCorrectionRecord): {
  label: string;
  className: string;
} {
  if (c.targetType === 'sentence_mcq') {
    return { label: 'Example Sentence / MCQ', className: 'bg-indigo-100 text-indigo-900' };
  }
  if (
    c.correctionScope === 'example_sentence' ||
    (c.suggestedExampleSa.trim() !== c.originalExampleSa.trim() &&
      c.suggestedHeadword.trim() === c.originalHeadword.trim() &&
      c.suggestedMeaningEn.trim() === c.originalMeaningEn.trim())
  ) {
    return { label: 'Example Sentence', className: 'bg-indigo-100 text-indigo-900' };
  }
  if (c.correctionScope === 'headword') {
    return { label: 'Headword', className: 'bg-blue-100 text-[#1E40AF]' };
  }
  return { label: 'Word / Meaning Entry', className: 'bg-slate-100 text-slate-700' };
}

function isBengaliCorrection(c: WordCorrectionRecord): boolean {
  if (c.word_id.startsWith('BW') || (c.mcq_id ?? '').startsWith('BQ')) return true;
  if (c.sourceName === 'Curated Bengali' || c.sourceName === 'Bengali WordNet') return true;
  return (
    isBengaliText(c.word) ||
    isBengaliText(c.originalHeadword) ||
    isBengaliText(c.suggestedExampleSa) ||
    isBengaliText(c.originalExampleSa)
  );
}

function isMarathiCorrection(c: WordCorrectionRecord): boolean {
  if (
    c.word_id.startsWith('MW') ||
    (c.mcq_id ?? '').startsWith('MQ') ||
    c.entry_id.startsWith('CM') ||
    c.entry_id.startsWith('MWN')
  ) {
    return true;
  }
  if (c.sourceName === 'Curated Marathi' || c.sourceName === 'Marathi WordNet') return true;
  return false;
}

function isKannadaCorrection(c: WordCorrectionRecord): boolean {
  if (
    c.word_id.startsWith('KW') ||
    (c.mcq_id ?? '').startsWith('KQ') ||
    c.entry_id.startsWith('CK') ||
    c.entry_id.startsWith('KWN')
  ) {
    return true;
  }
  if (c.sourceName === 'Curated Kannada' || c.sourceName === 'Kannada WordNet') return true;
  return (
    isKannadaText(c.word) ||
    isKannadaText(c.originalHeadword) ||
    isKannadaText(c.suggestedExampleSa) ||
    isKannadaText(c.originalExampleSa)
  );
}

interface CorrectionDiffField {
  label: string;
  before: string;
  after: string;
  isScript?: boolean;
}

function getCorrectionDiffs(c: WordCorrectionRecord): CorrectionDiffField[] {
  const isBn = isBengaliCorrection(c);
  const isMr = isMarathiCorrection(c);
  const isKn = isKannadaCorrection(c);
  const langLabel = isBn ? 'Bengali' : isMr ? 'Marathi' : isKn ? 'Kannada' : 'Sanskrit';
  const diffs: CorrectionDiffField[] = [];
  if (c.targetType === 'sentence_mcq') {
    const origTarget = c.originalTargetWord || c.originalHeadword;
    const nextTarget = c.suggestedTargetWord || c.suggestedHeadword;
    if (origTarget !== nextTarget) {
      diffs.push({ label: 'Target Word', before: origTarget, after: nextTarget, isScript: true });
    }
    if (c.originalExampleSa !== c.suggestedExampleSa) {
      diffs.push({
        label: `${langLabel} Example Sentence`,
        before: c.originalExampleSa || '—',
        after: c.suggestedExampleSa || '—',
        isScript: true,
      });
    }
    if ((c.originalTranslationEn ?? '') !== (c.suggestedTranslationEn ?? '')) {
      diffs.push({
        label: 'English Translation',
        before: c.originalTranslationEn || '—',
        after: c.suggestedTranslationEn || '—',
      });
    }
    if (c.originalMeaningEn !== c.suggestedMeaningEn) {
      diffs.push({
        label: 'Contextual Meaning',
        before: c.originalMeaningEn || '—',
        after: c.suggestedMeaningEn || '—',
      });
    }
    const origClue = c.originalContextClueSa ?? c.originalMeaningSa;
    const nextClue = c.suggestedContextClueSa ?? c.suggestedMeaningSa;
    if (origClue !== nextClue) {
      diffs.push({
        label: `Context Clue (${langLabel})`,
        before: origClue || '—',
        after: nextClue || '—',
        isScript: true,
      });
    }
    if ((c.originalGrammaticalClue ?? '') !== (c.suggestedGrammaticalClue ?? '')) {
      diffs.push({
        label: 'Grammatical Clue',
        before: c.originalGrammaticalClue || '—',
        after: c.suggestedGrammaticalClue || '—',
      });
    }
    if ((c.originalWhyCorrect ?? '') !== (c.suggestedWhyCorrect ?? '')) {
      diffs.push({
        label: 'Why Correct Explanation',
        before: c.originalWhyCorrect || '—',
        after: c.suggestedWhyCorrect || '—',
      });
    }
    return diffs;
  }

  if (c.originalHeadword !== c.suggestedHeadword) {
    diffs.push({
      label: 'Headword',
      before: c.originalHeadword || '—',
      after: c.suggestedHeadword || '—',
      isScript: true,
    });
  }
  if (c.originalMeaningEn !== c.suggestedMeaningEn) {
    diffs.push({
      label: 'English Meaning',
      before: c.originalMeaningEn || '—',
      after: c.suggestedMeaningEn || '—',
    });
  }
  if (c.originalMeaningSa !== c.suggestedMeaningSa) {
    diffs.push({
      label: `${langLabel} Gloss`,
      before: c.originalMeaningSa || '—',
      after: c.suggestedMeaningSa || '—',
      isScript: true,
    });
  }
  if (c.originalExampleSa !== c.suggestedExampleSa) {
    diffs.push({
      label: `Example ${langLabel} Sentence`,
      before: c.originalExampleSa || '—',
      after: c.suggestedExampleSa || '—',
      isScript: true,
    });
  }
  return diffs;
}

export function DatasetAdminScreen({
  language = 'sa',
  sanskritDataset,
  bengaliDataset,
  marathiDataset,
  kannadaDataset,
  onRefreshDataset,
  initialTab = 'Corrections',
}: DatasetAdminScreenProps) {
  const { user } = useAuth();
  const [adminLanguage, setAdminLanguage] = useState<CorpusLanguage>(language);
  const dataset =
    adminLanguage === 'bn'
      ? bengaliDataset
      : adminLanguage === 'mr'
      ? marathiDataset
      : adminLanguage === 'kn'
      ? kannadaDataset
      : sanskritDataset;
  const isBnCorpus = adminLanguage === 'bn';
  const isMrCorpus = adminLanguage === 'mr';
  const isKnCorpus = adminLanguage === 'kn';
  const scriptFont = isBnCorpus
    ? 'font-bn'
    : isMrCorpus
    ? 'font-mr'
    : isKnCorpus
    ? 'font-kn'
    : 'font-sa';
  const langLabel = isBnCorpus
    ? 'Bengali'
    : isMrCorpus
    ? 'Marathi'
    : isKnCorpus
    ? 'Kannada'
    : 'Sanskrit';

  const [activeSheet, setActiveSheet] = useState<SheetTab>(initialTab);
  const [reviewFilter, setReviewFilter] = useState<'all' | VerificationStatus>('pending');
  const [correctionFilter, setCorrectionFilter] = useState<
    'pending' | 'accepted' | 'rejected' | 'all'
  >('pending');
  const [correctionTargetFilter, setCorrectionTargetFilter] = useState<
    'all' | 'word_meaning' | 'sentence'
  >('all');
  const [auditFilter, setAuditFilter] = useState<'all' | 'corrections' | 'editorial'>('all');
  const [sheetSearch, setSheetSearch] = useState('');
  const [rowLimit, setRowLimit] = useState(40);
  const [sheetUrl, setSheetUrl] = useState('');
  const [csvText, setCsvText] = useState('');
  const [validation, setValidation] = useState<ImportValidationResult | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [savingSnapshot, setSavingSnapshot] = useState(false);
  const [snapshots, setSnapshots] = useState<SavedSnapshotMeta[]>([]);
  const [serverArchiveSaved, setServerArchiveSaved] = useState<boolean | null>(null);
  const [corrections, setCorrections] = useState<WordCorrectionRecord[]>([]);
  const [correctionDrafts, setCorrectionDrafts] = useState<Record<string, CorrectionDraft>>({});
  const [correctionBusyId, setCorrectionBusyId] = useState<string | null>(null);

  const [registeredUsers, setRegisteredUsers] = useState<RegisteredUserRecord[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [selectedUser, setSelectedUser] = useState<RegisteredUserRecord | null>(null);
  const [selectedUserAttempts, setSelectedUserAttempts] = useState<LearnerAttempt[]>([]);
  const [attemptsLoading, setAttemptsLoading] = useState(false);
  const [attemptsError, setAttemptsError] = useState<string | null>(null);

  useEffect(() => {
    setAdminLanguage(language);
  }, [language]);

  useEffect(() => {
    if (initialTab) {
      setActiveSheet(initialTab);
    }
  }, [initialTab]);

  const getAuthHeaders = async (): Promise<Record<string, string>> => {
    const token = user ? await user.getIdToken() : '';
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  };

  const pendingSaCorrections = useMemo(
    () =>
      corrections.filter(
        (c) =>
          !isBengaliCorrection(c) &&
          !isMarathiCorrection(c) &&
          !isKannadaCorrection(c) &&
          c.status === 'pending'
      ).length,
    [corrections]
  );
  const pendingBnCorrections = useMemo(
    () => corrections.filter((c) => isBengaliCorrection(c) && c.status === 'pending').length,
    [corrections]
  );
  const pendingMrCorrections = useMemo(
    () => corrections.filter((c) => isMarathiCorrection(c) && c.status === 'pending').length,
    [corrections]
  );
  const pendingKnCorrections = useMemo(
    () => corrections.filter((c) => isKannadaCorrection(c) && c.status === 'pending').length,
    [corrections]
  );
  const corpusCorrections = useMemo(
    () =>
      corrections.filter((c) =>
        isBnCorpus
          ? isBengaliCorrection(c)
          : isMrCorpus
          ? isMarathiCorrection(c)
          : isKnCorpus
          ? isKannadaCorrection(c)
          : !isBengaliCorrection(c) && !isMarathiCorrection(c) && !isKannadaCorrection(c)
      ),
    [corrections, isBnCorpus, isMrCorpus, isKnCorpus]
  );

  const verifiedMcqCount = dataset.mcqs.filter((q) => q.verification_status === 'verified').length;
  const pendingMcqCount = dataset.mcqs.filter((q) => q.verification_status !== 'verified').length;
  const pendingMeaningCount = dataset.meanings.filter(
    (m) => m.verification_status !== 'verified'
  ).length;
  const pendingReviewCount = pendingMcqCount + pendingMeaningCount;
  const pendingCorrectionsCount = corpusCorrections.filter((c) => c.status === 'pending').length;

  const manifest = useMemo(
    () => buildAdminDatasetManifest(dataset, adminLanguage),
    [dataset, adminLanguage]
  );

  useEffect(() => {
    if (!user?.emailVerified) return;

    const q = query(collection(db, 'word_corrections'), limit(150));
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const loaded: WordCorrectionRecord[] = [];
        snap.forEach((docSnap) => {
          const parsed = parseWordCorrectionDoc(docSnap.data() as Record<string, unknown>);
          if (parsed) {
            loaded.push(parsed);
          }
        });

        loaded.sort((a, b) => {
          if (a.status === 'pending' && b.status !== 'pending') return -1;
          if (a.status !== 'pending' && b.status === 'pending') return 1;
          return (b.updatedAtIso ?? b.createdAtIso ?? b.correction_id).localeCompare(
            a.updatedAtIso ?? a.createdAtIso ?? a.correction_id
          );
        });

        setCorrections(loaded);
        setCorrectionDrafts((prev) => {
          const next = { ...prev };
          for (const item of loaded) {
            if (!next[item.correction_id]) {
              next[item.correction_id] = buildDraftFromCorrection(item);
            }
          }
          return next;
        });
      },
      (err) => {
        const msg = captureFirestoreError(err, OperationType.LIST, 'word_corrections');
        setErrorMessage(`Could not load user corrections from Firestore: ${msg}`);
      }
    );

    return () => unsubscribe();
  }, [user]);

  useEffect(() => {
    if (!user?.emailVerified) return;
    let active = true;

    async function loadAdminSnapshots() {
      try {
        const snap = await getDocs(query(collection(db, 'admin_snapshots'), limit(15)));
        if (!active) return;
        const rows: SavedSnapshotMeta[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          if (d && d.snapshot_id) {
            rows.push({
              snapshot_id: String(d.snapshot_id),
              wordsCount: Number(d.wordsCount ?? 0),
              meaningsCount: Number(d.meaningsCount ?? 0),
              mcqsCount: Number(d.mcqsCount ?? 0),
              verifiedMcqsCount: Number(d.verifiedMcqsCount ?? 0),
              amarakoshaMeaningsCount: Number(d.amarakoshaMeaningsCount ?? 0),
              wordnetMeaningsCount: Number(d.wordnetMeaningsCount ?? 0),
              customMeaningsCount: Number(d.customMeaningsCount ?? 0),
              savedByEmail: String(d.savedByEmail ?? ''),
              note: typeof d.note === 'string' ? d.note : undefined,
            });
          }
        });
        rows.sort((a, b) => b.snapshot_id.localeCompare(a.snapshot_id));
        setSnapshots(rows);
      } catch {
        // Ignore if rules/collection not yet populated
      }

      try {
        const headers = await getAuthHeaders();
        const resp = await fetch(`/api/dataset/export?lang=${adminLanguage}&file=manifest`, {
          headers,
        });
        if (resp.ok && active) {
          const data = (await resp.json()) as { savedToDisk?: boolean };
          if (typeof data.savedToDisk === 'boolean') {
            setServerArchiveSaved(data.savedToDisk);
          }
        }
      } catch {
        // Serverless / offline mode
      }
    }

    void loadAdminSnapshots();
    return () => {
      active = false;
    };
  }, [user, adminLanguage]);

  const loadRegisteredUsers = async () => {
    if (!user?.emailVerified) return;
    setUsersLoading(true);
    setUsersError(null);
    try {
      const snap = await getDocs(query(collection(db, 'users'), limit(200)));
      const loaded: RegisteredUserRecord[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const email = String(d.email ?? '');
        loaded.push({
          uid: String(d.uid ?? docSnap.id),
          email,
          displayName: String(d.displayName ?? (email.split('@')[0] || 'Learner')),
          photoURL: typeof d.photoURL === 'string' ? d.photoURL : undefined,
          createdAtIso: timestampToIso(d.createdAt),
          updatedAtIso: timestampToIso(d.updatedAt),
          isAdmin: isAuthorizedAdminEmail(email),
        });
      });
      loaded.sort((a, b) => {
        if (a.isAdmin !== b.isAdmin) return a.isAdmin ? -1 : 1;
        return (b.updatedAtIso ?? b.createdAtIso ?? '').localeCompare(
          a.updatedAtIso ?? a.createdAtIso ?? ''
        );
      });
      setRegisteredUsers(loaded);
    } catch (err) {
      setUsersError(captureFirestoreError(err, OperationType.LIST, 'users'));
    } finally {
      setUsersLoading(false);
    }
  };

  useEffect(() => {
    if (!user?.emailVerified) return;
    void loadRegisteredUsers();
  }, [user]);

  const handleInspectUser = async (target: RegisteredUserRecord) => {
    setSelectedUser(target);
    setSelectedUserAttempts([]);
    setAttemptsError(null);
    setAttemptsLoading(true);
    const path = `users/${target.uid}/attempts`;
    try {
      const snap = await getDocs(query(collection(db, path), limit(100)));
      const loaded: LearnerAttempt[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        loaded.push({
          attempt_id: String(d.attempt_id ?? docSnap.id),
          mcq_id: String(d.mcq_id ?? ''),
          word_id: String(d.word_id ?? ''),
          selected_index: Number(d.selected_index ?? 0),
          correct_index: Number(d.correct_index ?? 0),
          is_correct: Boolean(d.is_correct),
          timestamp: String(d.timestamp ?? ''),
        });
      });
      loaded.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
      setSelectedUserAttempts(loaded);
    } catch (err) {
      setAttemptsError(captureFirestoreError(err, OperationType.LIST, path));
    } finally {
      setAttemptsLoading(false);
    }
  };

  const saveProcessedSnapshot = async (targetDataset: EditorialDataset, note: string) => {
    if (!user || !user.email) return;
    setSavingSnapshot(true);
    try {
      const m = buildAdminDatasetManifest(targetDataset, adminLanguage);
      const snapshotPrefix = isBnCorpus
        ? 'SNAP_BN_'
        : isMrCorpus
        ? 'SNAP_MR_'
        : isKnCorpus
        ? 'SNAP_KN_'
        : 'SNAP_';
      const snapshotId = `${snapshotPrefix}${Date.now()}`;
      const record = {
        snapshot_id: snapshotId,
        wordsCount: m.wordsCount,
        meaningsCount: m.meaningsCount,
        sentencesCount: m.sentencesCount,
        mcqsCount: m.mcqsCount,
        verifiedMcqsCount: m.verifiedMcqsCount,
        amarakoshaMeaningsCount: m.amarakoshaMeaningsCount,
        wordnetMeaningsCount: m.wordnetMeaningsCount,
        customMeaningsCount: m.customMeaningsCount,
        savedByUid: user.uid,
        savedByEmail: user.email,
        note: `[${langLabel}] ${note}`.slice(0, 300),
        createdAt: serverTimestamp(),
      };

      try {
        await setDoc(doc(db, 'admin_snapshots', snapshotId), record);
        setSnapshots((prev) => [
          {
            snapshot_id: snapshotId,
            wordsCount: m.wordsCount,
            meaningsCount: m.meaningsCount,
            mcqsCount: m.mcqsCount,
            verifiedMcqsCount: m.verifiedMcqsCount,
            amarakoshaMeaningsCount: m.amarakoshaMeaningsCount,
            wordnetMeaningsCount: m.wordnetMeaningsCount,
            customMeaningsCount: m.customMeaningsCount,
            savedByEmail: user.email ?? '',
            note: record.note,
          },
          ...prev,
        ]);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `admin_snapshots/${snapshotId}`);
      }

      try {
        const headers = await getAuthHeaders();
        const resp = await fetch(`/api/dataset/snapshot?lang=${adminLanguage}`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ lang: adminLanguage }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as { savedToDisk?: boolean };
          setServerArchiveSaved(Boolean(data.savedToDisk));
        }
      } catch {
        // Optional on read-only serverless hosting
      }

      setStatusMessage(
        `Saved processed ${langLabel} dataset snapshot (${m.wordsCount.toLocaleString()} words, ${m.meaningsCount.toLocaleString()} meanings, ${m.mcqsCount.toLocaleString()} MCQs) for admin access.`
      );
      setErrorMessage(null);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save processed snapshot.');
    } finally {
      setSavingSnapshot(false);
    }
  };

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
        setStatusMessage(`Loaded file "${file.name}". Click "Validate Import" to inspect rows.`);
        setErrorMessage(null);
      }
    };
    reader.readAsText(file);
  };

  const handleValidate = async () => {
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (csvText.trim() && !sheetUrl.trim()) {
        const localValidation = validateAndParseCsvImport(csvText, dataset);
        setValidation(localValidation);
        const dupInfo = localValidation.duplicateRows
          ? `, ${localValidation.duplicateRows} duplicates skipped`
          : '';
        setStatusMessage(
          `Validated ${localValidation.validRows} unique new entries (${localValidation.skippedRows} skipped${dupInfo}, ${localValidation.issues.length} notices).`
        );
        return;
      }

      const headers = await getAuthHeaders();
      const resp = await fetch('/api/dataset/import', {
        method: 'POST',
        headers,
        body: JSON.stringify({ csvText, sheetUrl, lang: adminLanguage }),
      });
      const contentType = resp.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await resp.json();
        if (!resp.ok) {
          setErrorMessage(data.error || 'Failed to validate CSV/Google Sheet.');
          setValidation(null);
        } else {
          setValidation(data);
          setStatusMessage(
            `Validated ${data.validRows} valid rows (${data.skippedRows} skipped, ${data.issues.length} notices).`
          );
        }
      } else if (csvText.trim()) {
        const localValidation = validateAndParseCsvImport(csvText, dataset);
        setValidation(localValidation);
        setStatusMessage(
          `Validated ${localValidation.validRows} valid rows (${localValidation.skippedRows} skipped, ${localValidation.issues.length} notices).`
        );
      } else {
        setErrorMessage(
          'Could not reach the Google Sheets import endpoint. Export the sheet as CSV and upload or paste it below.'
        );
      }
    } catch (err) {
      if (csvText.trim()) {
        const localValidation = validateAndParseCsvImport(csvText, dataset);
        setValidation(localValidation);
        setStatusMessage(
          `Validated ${localValidation.validRows} valid rows (${localValidation.skippedRows} skipped, ${localValidation.issues.length} notices).`
        );
      } else {
        setErrorMessage(err instanceof Error ? err.message : 'Validation request failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePublishImport = async () => {
    if (!validation || !user || !user.email) return;
    setBusy(true);
    setErrorMessage(null);
    try {
      const pendingWrites: Array<{
        overrideId: string;
        data: Record<string, unknown>;
      }> = [];

      for (const m of validation.previewMeanings) {
        const payloadJson = JSON.stringify(m);
        if (payloadJson.length > 8000) {
          throw new Error(`Meaning entry "${m.id}" exceeds the 8,000-character limit.`);
        }
        const overrideId = sanitizeOverrideDocId(`meaning_entry__${m.id}`);
        pendingWrites.push({
          overrideId,
          data: {
            override_id: overrideId,
            kind: 'meaning_entry',
            targetType: 'meaning',
            targetId: m.id.slice(0, 128),
            status: m.verification_status,
            comment: 'Published via Admin CSV/Sheet import.',
            payloadJson,
            updatedBy: user.uid,
            reviewerEmail: user.email.slice(0, 254),
            updatedAt: serverTimestamp(),
          },
        });
      }

      for (const q of validation.previewMcqs) {
        const payloadJson = JSON.stringify(q);
        if (payloadJson.length > 8000) {
          throw new Error(`MCQ entry "${q.mcq_id}" exceeds the 8,000-character limit.`);
        }
        const overrideId = sanitizeOverrideDocId(`mcq_entry__${q.mcq_id}`);
        pendingWrites.push({
          overrideId,
          data: {
            override_id: overrideId,
            kind: 'mcq_entry',
            targetType: 'mcq',
            targetId: q.mcq_id.slice(0, 128),
            status: q.verification_status,
            comment: 'Published via Admin CSV/Sheet import.',
            payloadJson,
            updatedBy: user.uid,
            reviewerEmail: user.email.slice(0, 254),
            updatedAt: serverTimestamp(),
          },
        });
      }

      try {
        for (let i = 0; i < pendingWrites.length; i += 400) {
          const chunk = pendingWrites.slice(i, i + 400);
          const batch = writeBatch(db);
          for (const item of chunk) {
            batch.set(doc(db, 'editorial_overrides', item.overrideId), item.data);
          }
          await batch.commit();
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'editorial_overrides');
      }

      try {
        const headers = await getAuthHeaders();
        await fetch('/api/dataset/publish', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            lang: adminLanguage,
            meanings: validation.previewMeanings,
            mcqs: validation.previewMcqs,
          }),
        });
      } catch {
        // Local/dev API mirror optional when Firestore override succeeds
      }

      const merged = mergeImportedEntries(dataset, {
        meanings: validation.previewMeanings,
        mcqs: validation.previewMcqs,
      });
      onRefreshDataset(adminLanguage, {
        ...merged,
        hydratedMcqs: computeHydratedMcqs(merged, false),
      });
      await saveProcessedSnapshot(
        merged,
        `Auto-saved after publishing ${validation.validRows} imported entries.`
      );
      setStatusMessage(
        `Published ${validation.validRows} entries as ${user.email} and updated saved admin dataset archives.`
      );
      setValidation(null);
      setCsvText('');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Publish request failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateReview = async (
    targetType: 'meaning' | 'mcq',
    targetId: string,
    status: VerificationStatus
  ) => {
    if (!user || !user.email) return;
    setErrorMessage(null);
    const overrideId = sanitizeOverrideDocId(`${targetType}__${targetId}`);
    const path = `editorial_overrides/${overrideId}`;
    const comment = `Permitted / updated to "${status}" by ${user.email}.`;

    try {
      try {
        await setDoc(doc(db, 'editorial_overrides', overrideId), {
          override_id: overrideId,
          kind: 'review_status',
          targetType,
          targetId,
          status,
          comment,
          updatedBy: user.uid,
          reviewerEmail: user.email.slice(0, 254),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }

      try {
        const headers = await getAuthHeaders();
        await fetch('/api/dataset/review', {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ lang: adminLanguage, targetType, targetId, status }),
        });
      } catch {
        // Optional server mirror
      }

      const updated = applyVerificationStatusUpdate(
        dataset,
        targetType,
        targetId,
        status,
        comment,
        user.email
      );
      onRefreshDataset(adminLanguage, {
        ...updated,
        hydratedMcqs: computeHydratedMcqs(updated, false),
      });
      setStatusMessage(`Updated ${targetType.toUpperCase()} ${targetId} to "${status}" (reviewed by ${user.email}).`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not update verification status.');
    }
  };

  const updateDraftField = (
    correctionId: string,
    field: keyof CorrectionDraft,
    value: string
  ) => {
    setCorrectionDrafts((prev) => ({
      ...prev,
      [correctionId]: {
        ...(prev[correctionId] ?? {
          headword: '',
          meaningEn: '',
          meaningSa: '',
          exampleSa: '',
          targetWord: '',
          translationEn: '',
          contextClueSa: '',
          grammaticalClue: '',
          whyCorrect: '',
          adminComment: '',
        }),
        [field]: value,
      },
    }));
  };

  const handleAcceptCorrection = async (c: WordCorrectionRecord) => {
    if (!user || !user.email) return;
    const draft = correctionDrafts[c.correction_id] ?? buildDraftFromCorrection(c);
    const adminComment = draft.adminComment.trim().slice(0, 500);
    const reviewerEmail = user.email.slice(0, 254);

    if (c.targetType === 'sentence_mcq') {
      const targetMcqId = c.mcq_id || c.meaning_id;
      const existingMcq = dataset.hydratedMcqs.find((q) => q.mcq_id === targetMcqId);

      const finalTargetWord = draft.targetWord.trim().slice(0, 120);
      const finalSentenceSa = draft.exampleSa.trim().slice(0, 600);
      const finalTranslationEn = draft.translationEn.trim().slice(0, 500);
      const finalMeaningEn = draft.meaningEn.trim().slice(0, 500);
      const finalContextClueSa = draft.contextClueSa.trim().slice(0, 500);
      const finalGrammaticalClue = draft.grammaticalClue.trim().slice(0, 500);
      const finalWhyCorrect = draft.whyCorrect.trim().slice(0, 600);

      if (!finalTargetWord || !finalSentenceSa || !finalTranslationEn || !finalMeaningEn) {
        setErrorMessage(
          `Target word, ${langLabel} sentence, English translation, and contextual meaning cannot be empty.`
        );
        return;
      }

      if (!existingMcq) {
        setErrorMessage(`Could not locate MCQ record "${targetMcqId}" in the current dataset.`);
        return;
      }

      const edited =
        finalTargetWord !== (c.suggestedTargetWord ?? c.suggestedHeadword) ||
        finalSentenceSa !== c.suggestedExampleSa ||
        finalTranslationEn !== (c.suggestedTranslationEn ?? '') ||
        finalMeaningEn !== c.suggestedMeaningEn ||
        finalContextClueSa !== (c.suggestedContextClueSa ?? c.suggestedMeaningSa) ||
        finalGrammaticalClue !== (c.suggestedGrammaticalClue ?? '') ||
        finalWhyCorrect !== (c.suggestedWhyCorrect ?? '');

      const nextStatus: WordCorrectionStatus = edited ? 'edited_accepted' : 'accepted';

      const nextOptions = [...existingMcq.options] as [string, string, string, string];
      nextOptions[existingMcq.correct_index] = finalMeaningEn;

      const updatedMcq: HydratedMcq = {
        ...existingMcq,
        target_word: finalTargetWord,
        sentence_sa: finalSentenceSa,
        translation_en: finalTranslationEn,
        options: nextOptions,
        verification_status: 'verified',
        explanation: {
          ...existingMcq.explanation,
          context_clue_sa: finalContextClueSa,
          grammatical_clue: finalGrammaticalClue,
          why_correct: finalWhyCorrect,
        },
      };

      const payloadJson = JSON.stringify(updatedMcq);
      if (payloadJson.length > 8000) {
        setErrorMessage('Updated sentence/MCQ entry exceeds the 8,000-character storage limit.');
        return;
      }

      setCorrectionBusyId(c.correction_id);
      setErrorMessage(null);
      setStatusMessage(null);
      const reviewerName = (user.displayName || reviewerEmail.split('@')[0] || 'Admin').slice(0, 120);

      try {
        const overrideId = sanitizeOverrideDocId(`mcq_entry__${updatedMcq.mcq_id}`);
        const reviewNote =
          adminComment ||
          `${edited ? 'Edited & accepted' : 'Accepted'} sentence correction from ${c.submittedByName} (${c.submittedByEmail}).`;
        const batch = writeBatch(db);
        batch.update(doc(db, 'word_corrections', c.correction_id), {
          suggestedHeadword: finalTargetWord,
          suggestedMeaningEn: finalMeaningEn,
          suggestedMeaningSa: finalContextClueSa,
          suggestedExampleSa: finalSentenceSa,
          suggestedTargetWord: finalTargetWord,
          suggestedTranslationEn: finalTranslationEn,
          suggestedContextClueSa: finalContextClueSa,
          suggestedGrammaticalClue: finalGrammaticalClue,
          suggestedWhyCorrect: finalWhyCorrect,
          status: nextStatus,
          adminComment,
          reviewedByUid: user.uid,
          reviewedByName: reviewerName,
          reviewedByEmail: reviewerEmail,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'editorial_overrides', overrideId), {
          override_id: overrideId,
          kind: 'mcq_entry',
          targetType: 'mcq',
          targetId: updatedMcq.mcq_id.slice(0, 128),
          status: 'verified',
          comment: reviewNote.slice(0, 500),
          payloadJson,
          updatedBy: user.uid,
          reviewerEmail,
          updatedAt: serverTimestamp(),
        });

        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `word_corrections/${c.correction_id}`);
        }

        try {
          const headers = await getAuthHeaders();
          await fetch('/api/dataset/publish', {
            method: 'POST',
            headers,
            body: JSON.stringify({ lang: adminLanguage, meanings: [], mcqs: [updatedMcq] }),
          });
        } catch {
          // Optional Express archive mirror
        }

        const merged = mergeImportedEntries(dataset, { meanings: [], mcqs: [updatedMcq] });
        const withReview = applyVerificationStatusUpdate(
          merged,
          'mcq',
          updatedMcq.mcq_id,
          'verified',
          reviewNote,
          reviewerEmail
        );
        onRefreshDataset(adminLanguage, {
          ...withReview,
          hydratedMcqs: computeHydratedMcqs(withReview, false),
        });

        setStatusMessage(
          `${edited ? 'Edited & accepted' : 'Accepted'} sentence correction for ${updatedMcq.mcq_id} ("${finalTargetWord}") as ${reviewerName} (${reviewerEmail}).`
        );
      } catch (err) {
        setErrorMessage(captureFirestoreError(err, OperationType.WRITE, `word_corrections/${c.correction_id}`));
      } finally {
        setCorrectionBusyId(null);
      }
      return;
    }

    // Meaning / headword correction
    const finalHeadword = draft.headword.trim().slice(0, 120);
    const finalMeaningEn = draft.meaningEn.trim().slice(0, 500);
    const finalMeaningSa = draft.meaningSa.trim().slice(0, 500);
    const finalExampleSa = draft.exampleSa.trim().slice(0, 600);

    if (!finalHeadword || !finalMeaningEn) {
      setErrorMessage('Headword and English meaning cannot be empty when accepting a correction.');
      return;
    }

    const edited =
      finalHeadword !== c.suggestedHeadword ||
      finalMeaningEn !== c.suggestedMeaningEn ||
      finalMeaningSa !== c.suggestedMeaningSa ||
      finalExampleSa !== c.suggestedExampleSa;
    const nextStatus: WordCorrectionStatus = edited ? 'edited_accepted' : 'accepted';

    const existingMeaning = dataset.meanings.find((m) => m.id === c.meaning_id);
    const updatedMeaning: MeaningRecord = existingMeaning
      ? {
          ...existingMeaning,
          headword: finalHeadword,
          meaning_en: finalMeaningEn,
          meaning_sa: finalMeaningSa,
          example_sa: finalExampleSa,
          verification_status: 'verified',
        }
      : {
          id: c.meaning_id,
          word_id: c.word_id,
          entry_id: c.entry_id,
          word: c.word,
          headword: finalHeadword,
          source_name: (c.sourceName || 'Editorial Sheet') as SourceName,
          source_ref: c.sourceRef,
          source_url: '',
          meaning_en: finalMeaningEn,
          meaning_sa: finalMeaningSa,
          example_sa: finalExampleSa,
          verification_status: 'verified',
        };

    const payloadJson = JSON.stringify(updatedMeaning);
    if (payloadJson.length > 8000) {
      setErrorMessage('Updated meaning entry exceeds the 8,000-character storage limit.');
      return;
    }

    setCorrectionBusyId(c.correction_id);
    setErrorMessage(null);
    setStatusMessage(null);
    const reviewerName = (user.displayName || reviewerEmail.split('@')[0] || 'Admin').slice(0, 120);

    try {
      const overrideId = sanitizeOverrideDocId(`meaning_entry__${updatedMeaning.id}`);
      const reviewNote =
        adminComment ||
        `${edited ? 'Edited & accepted' : 'Accepted'} word correction from ${c.submittedByName} (${c.submittedByEmail}).`;
      const batch = writeBatch(db);
      batch.update(doc(db, 'word_corrections', c.correction_id), {
        suggestedHeadword: finalHeadword,
        suggestedMeaningEn: finalMeaningEn,
        suggestedMeaningSa: finalMeaningSa,
        suggestedExampleSa: finalExampleSa,
        status: nextStatus,
        adminComment,
        reviewedByUid: user.uid,
        reviewedByName: reviewerName,
        reviewedByEmail: reviewerEmail,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'editorial_overrides', overrideId), {
        override_id: overrideId,
        kind: 'meaning_entry',
        targetType: 'meaning',
        targetId: updatedMeaning.id.slice(0, 128),
        status: 'verified',
        comment: reviewNote.slice(0, 500),
        payloadJson,
        updatedBy: user.uid,
        reviewerEmail,
        updatedAt: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `word_corrections/${c.correction_id}`);
      }

      try {
        const headers = await getAuthHeaders();
        await fetch('/api/dataset/publish', {
          method: 'POST',
          headers,
          body: JSON.stringify({ lang: adminLanguage, meanings: [updatedMeaning], mcqs: [] }),
        });
      } catch {
        // Optional Express archive mirror
      }

      const merged = mergeImportedEntries(dataset, { meanings: [updatedMeaning], mcqs: [] });
      const withReview = applyVerificationStatusUpdate(
        merged,
        'meaning',
        updatedMeaning.id,
        'verified',
        reviewNote,
        reviewerEmail
      );
      onRefreshDataset(adminLanguage, {
        ...withReview,
        hydratedMcqs: computeHydratedMcqs(withReview, false),
      });

      setStatusMessage(
        `${edited ? 'Edited & accepted' : 'Accepted'} correction for "${finalHeadword}" (${c.entry_id}) as ${reviewerName} (${reviewerEmail}) and updated the live dictionary.`
      );
    } catch (err) {
      setErrorMessage(captureFirestoreError(err, OperationType.WRITE, `word_corrections/${c.correction_id}`));
    } finally {
      setCorrectionBusyId(null);
    }
  };

  const handleRejectCorrection = async (c: WordCorrectionRecord) => {
    if (!user || !user.email) return;
    const draft = correctionDrafts[c.correction_id];
    const adminComment = (draft?.adminComment ?? c.adminComment ?? '').trim().slice(0, 500);
    const reviewerEmail = user.email.slice(0, 254);
    const reviewerName = (user.displayName || reviewerEmail.split('@')[0] || 'Admin').slice(0, 120);

    setCorrectionBusyId(c.correction_id);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await updateDoc(doc(db, 'word_corrections', c.correction_id), {
        status: 'rejected',
        adminComment,
        reviewedByUid: user.uid,
        reviewedByName: reviewerName,
        reviewedByEmail: reviewerEmail,
        updatedAt: serverTimestamp(),
      });
      setStatusMessage(`Rejected correction for "${c.word}" (${c.entry_id}) as ${reviewerName} (${reviewerEmail}).`);
    } catch (err) {
      setErrorMessage(
        captureFirestoreError(err, OperationType.UPDATE, `word_corrections/${c.correction_id}`)
      );
    } finally {
      setCorrectionBusyId(null);
    }
  };

  const handleDeleteCorrection = async (c: WordCorrectionRecord) => {
    if (!user) return;
    setCorrectionBusyId(c.correction_id);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await deleteDoc(doc(db, 'word_corrections', c.correction_id));
      setStatusMessage(`Deleted correction record ${c.correction_id}.`);
    } catch (err) {
      setErrorMessage(
        captureFirestoreError(err, OperationType.DELETE, `word_corrections/${c.correction_id}`)
      );
    } finally {
      setCorrectionBusyId(null);
    }
  };

  const handleDownloadArchive = (key: ExportArchiveKey) => {
    const file = generateExportFile(dataset, key, adminLanguage);
    const blob = new Blob([file.content], { type: file.mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.filename;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage(`Downloaded "${file.filename}" (${file.rowCount.toLocaleString()} records).`);
  };

  const searchLower = sheetSearch.trim().toLowerCase();

  const reviewByTargetKey = useMemo(() => {
    const map = new Map<string, ReviewRecord>();
    for (const r of dataset.reviews) {
      map.set(`${r.target_type}:${r.target_id}`, r);
    }
    return map;
  }, [dataset.reviews]);

  const correctionCounts = useMemo(() => {
    let pending = 0;
    let accepted = 0;
    let rejected = 0;
    let pendingSentence = 0;
    let pendingWord = 0;
    for (const c of corpusCorrections) {
      const sentenceLike = isSentenceCorrection(c);
      if (c.status === 'pending') {
        pending += 1;
        if (sentenceLike) pendingSentence += 1;
        else pendingWord += 1;
      } else if (c.status === 'rejected') {
        rejected += 1;
      } else {
        accepted += 1;
      }
    }
    return {
      pending,
      accepted,
      rejected,
      all: corpusCorrections.length,
      pendingSentence,
      pendingWord,
    };
  }, [corpusCorrections]);

  const filteredCorrections = useMemo(() => {
    return corpusCorrections.filter((c) => {
      if (correctionFilter === 'pending' && c.status !== 'pending') return false;
      if (
        correctionFilter === 'accepted' &&
        c.status !== 'accepted' &&
        c.status !== 'edited_accepted'
      ) {
        return false;
      }
      if (correctionFilter === 'rejected' && c.status !== 'rejected') return false;

      const sentenceLike = isSentenceCorrection(c);
      if (correctionTargetFilter === 'sentence' && !sentenceLike) return false;
      if (correctionTargetFilter === 'word_meaning' && sentenceLike) return false;

      if (!searchLower) return true;
      return (
        c.word.includes(searchLower) ||
        c.suggestedHeadword.includes(searchLower) ||
        (c.suggestedTargetWord ?? '').includes(searchLower) ||
        c.entry_id.toLowerCase().includes(searchLower) ||
        c.submittedByEmail.toLowerCase().includes(searchLower) ||
        c.submittedByName.toLowerCase().includes(searchLower) ||
        (c.reviewedByName ?? '').toLowerCase().includes(searchLower) ||
        (c.reviewedByEmail ?? '').toLowerCase().includes(searchLower) ||
        c.suggestedMeaningEn.toLowerCase().includes(searchLower) ||
        c.suggestedExampleSa.includes(searchLower) ||
        c.reason.toLowerCase().includes(searchLower)
      );
    });
  }, [corpusCorrections, correctionFilter, correctionTargetFilter, searchLower]);

  const unifiedReviewItems = useMemo(() => {
    const statusWeight = (st: VerificationStatus) =>
      st === 'pending' ? 0 : st === 'needs_revision' ? 1 : 2;

    const items: UnifiedReviewItem[] = [];

    for (const q of dataset.hydratedMcqs) {
      if (reviewFilter !== 'all' && q.verification_status !== reviewFilter) continue;
      const rev = reviewByTargetKey.get(`mcq:${q.mcq_id}`);
      if (searchLower) {
        const matched =
          q.mcq_id.toLowerCase().includes(searchLower) ||
          q.word.includes(searchLower) ||
          q.sentence_sa.includes(searchLower) ||
          q.translation_en.toLowerCase().includes(searchLower) ||
          (rev?.reviewer ?? '').toLowerCase().includes(searchLower) ||
          String(q.source_name).toLowerCase().includes(searchLower);
        if (!matched) continue;
      }
      items.push({
        targetType: 'mcq',
        targetId: q.mcq_id,
        word: q.word,
        primaryText: q.sentence_sa,
        secondaryText: `Answer: ${q.options[q.correct_index]}`,
        sourceLabel: `${q.source_name} ${q.source_ref}`.trim(),
        status: q.verification_status,
        review: rev,
      });
    }

    for (const m of dataset.meanings) {
      if (reviewFilter !== 'all' && m.verification_status !== reviewFilter) continue;
      const rev = reviewByTargetKey.get(`meaning:${m.id}`);
      if (searchLower) {
        const matched =
          m.id.toLowerCase().includes(searchLower) ||
          m.entry_id.toLowerCase().includes(searchLower) ||
          m.word.includes(searchLower) ||
          m.headword.includes(searchLower) ||
          m.meaning_en.toLowerCase().includes(searchLower) ||
          (rev?.reviewer ?? '').toLowerCase().includes(searchLower) ||
          String(m.source_name).toLowerCase().includes(searchLower);
        if (!matched) continue;
      }
      items.push({
        targetType: 'meaning',
        targetId: m.id,
        word: m.headword || m.word,
        primaryText: m.meaning_en,
        secondaryText: m.example_sa ? `Example: ${m.example_sa}` : m.meaning_sa || m.entry_id,
        sourceLabel: `${m.source_name} ${m.source_ref}`.trim(),
        status: m.verification_status,
        review: rev,
      });
    }

    items.sort((a, b) => statusWeight(a.status) - statusWeight(b.status));
    return items;
  }, [dataset.hydratedMcqs, dataset.meanings, reviewByTargetKey, reviewFilter, searchLower]);

  const auditLogRows = useMemo(() => {
    type AuditRow = {
      key: string;
      kind: 'correction' | 'editorial';
      typeLabel: string;
      typeBadgeClass: string;
      targetId: string;
      word: string;
      summary: string;
      raisedByName: string;
      raisedByDetail: string;
      raisedAt?: string;
      reviewedByName: string;
      reviewedByDetail?: string;
      reviewedAt?: string;
      isPending: boolean;
      statusLabel: string;
      statusTone: 'pending' | 'accepted' | 'rejected';
      note: string;
      correctionRecord?: WordCorrectionRecord;
    };

    const rows: AuditRow[] = [];

    if (auditFilter === 'all' || auditFilter === 'corrections') {
      for (const c of corpusCorrections) {
        const badge = getCorrectionScopeBadge(c);
        const diffs = getCorrectionDiffs(c);
        const diffFieldsSummary =
          diffs.length > 0
            ? diffs.map((d) => `${d.label}: "${d.before}" -> "${d.after}"`).join(' | ')
            : c.suggestedExampleSa || c.suggestedMeaningEn;
        rows.push({
          key: `corr-${c.correction_id}`,
          kind: 'correction',
          typeLabel: badge.label,
          typeBadgeClass: badge.className,
          targetId: c.entry_id,
          word: c.word,
          summary: diffFieldsSummary,
          raisedByName: c.submittedByName || c.submittedByEmail,
          raisedByDetail: c.submittedByEmail,
          raisedAt: c.createdAtIso,
          reviewedByName:
            c.status === 'pending'
              ? 'Awaiting Admin'
              : c.reviewedByName || c.reviewedByEmail || 'Admin',
          reviewedByDetail: c.status === 'pending' ? undefined : c.reviewedByEmail,
          reviewedAt: c.status === 'pending' ? undefined : c.updatedAtIso,
          isPending: c.status === 'pending',
          statusLabel:
            c.status === 'pending'
              ? 'Pending Review'
              : c.status === 'rejected'
              ? 'Rejected'
              : c.status === 'edited_accepted'
              ? 'Edited & Permitted'
              : 'Permitted & Published',
          statusTone:
            c.status === 'pending'
              ? 'pending'
              : c.status === 'rejected'
              ? 'rejected'
              : 'accepted',
          note: c.adminComment ? `Reason: ${c.reason} · Admin: ${c.adminComment}` : c.reason,
          correctionRecord: c,
        });
      }
    }

    if (auditFilter === 'all' || auditFilter === 'editorial') {
      const mcqWordMap = new Map(dataset.hydratedMcqs.map((q) => [q.mcq_id, q.word]));
      const meaningWordMap = new Map(dataset.meanings.map((m) => [m.id, m.headword || m.word]));
      for (const r of dataset.reviews) {
        const w =
          r.target_type === 'mcq'
            ? mcqWordMap.get(r.target_id) ?? ''
            : meaningWordMap.get(r.target_id) ?? '';
        rows.push({
          key: `rev-${r.review_id}-${r.target_id}`,
          kind: 'editorial',
          typeLabel: r.target_type === 'mcq' ? 'Dataset MCQ' : 'Dataset Meaning',
          typeBadgeClass:
            r.target_type === 'mcq' ? 'bg-slate-100 text-slate-700' : 'bg-slate-100 text-slate-700',
          targetId: r.target_id,
          word: w,
          summary: r.comment,
          raisedByName: 'Editorial / Curated Corpus',
          raisedByDetail: r.review_id,
          raisedAt: undefined,
          reviewedByName: r.reviewer,
          reviewedByDetail: undefined,
          reviewedAt: r.updated_at,
          isPending: r.verification_status !== 'verified',
          statusLabel:
            r.verification_status === 'verified'
              ? 'Verified'
              : r.verification_status === 'pending'
              ? 'Pending'
              : 'Needs Revision',
          statusTone:
            r.verification_status === 'verified'
              ? 'accepted'
              : r.verification_status === 'pending'
              ? 'pending'
              : 'rejected',
          note: r.comment,
        });
      }
    }

    const filtered = rows.filter((row) => {
      if (!searchLower) return true;
      return (
        row.targetId.toLowerCase().includes(searchLower) ||
        row.word.includes(searchLower) ||
        row.summary.toLowerCase().includes(searchLower) ||
        row.raisedByName.toLowerCase().includes(searchLower) ||
        row.raisedByDetail.toLowerCase().includes(searchLower) ||
        row.reviewedByName.toLowerCase().includes(searchLower) ||
        (row.reviewedByDetail ?? '').toLowerCase().includes(searchLower) ||
        row.note.toLowerCase().includes(searchLower) ||
        row.statusLabel.toLowerCase().includes(searchLower)
      );
    });

    return filtered.sort((a, b) => {
      if (a.isPending !== b.isPending) return a.isPending ? -1 : 1;
      if (a.kind !== b.kind) return a.kind === 'correction' ? -1 : 1;
      const aTime = a.reviewedAt || a.raisedAt || '';
      const bTime = b.reviewedAt || b.raisedAt || '';
      return bTime.localeCompare(aTime);
    });
  }, [
    auditFilter,
    corpusCorrections,
    dataset.hydratedMcqs,
    dataset.meanings,
    dataset.reviews,
    searchLower,
  ]);

  const filteredMcqs = useMemo(() => {
    return dataset.hydratedMcqs.filter((q) => {
      if (reviewFilter !== 'all' && q.verification_status !== reviewFilter) return false;
      if (!searchLower) return true;
      return (
        q.mcq_id.toLowerCase().includes(searchLower) ||
        q.word.includes(searchLower) ||
        q.sentence_sa.includes(searchLower) ||
        String(q.source_name).toLowerCase().includes(searchLower)
      );
    });
  }, [dataset.hydratedMcqs, reviewFilter, searchLower]);

  const filteredWords = useMemo(() => {
    if (!searchLower) return dataset.words;
    return dataset.words.filter(
      (w) =>
        w.word.includes(searchLower) ||
        w.transliteration.toLowerCase().includes(searchLower) ||
        w.word_id.toLowerCase().includes(searchLower)
    );
  }, [dataset.words, searchLower]);

  const filteredMeanings = useMemo(() => {
    if (!searchLower) return dataset.meanings;
    return dataset.meanings.filter(
      (m) =>
        m.word.includes(searchLower) ||
        m.headword.includes(searchLower) ||
        m.meaning_en.toLowerCase().includes(searchLower) ||
        String(m.source_name).toLowerCase().includes(searchLower)
    );
  }, [dataset.meanings, searchLower]);

  const filteredSentences = useMemo(() => {
    if (!searchLower) return dataset.sentences;
    return dataset.sentences.filter(
      (s) =>
        s.sentence_sa.includes(searchLower) ||
        s.target_word.includes(searchLower) ||
        s.word_id.toLowerCase().includes(searchLower)
    );
  }, [dataset.sentences, searchLower]);

  const filteredExplanations = useMemo(() => {
    if (!searchLower) return dataset.explanations;
    return dataset.explanations.filter(
      (e) =>
        e.mcq_id.toLowerCase().includes(searchLower) ||
        e.context_clue_sa.includes(searchLower) ||
        e.why_correct.toLowerCase().includes(searchLower)
    );
  }, [dataset.explanations, searchLower]);

  const filteredUsers = useMemo(() => {
    if (!searchLower) return registeredUsers;
    return registeredUsers.filter(
      (u) =>
        u.displayName.toLowerCase().includes(searchLower) ||
        u.email.toLowerCase().includes(searchLower) ||
        u.uid.toLowerCase().includes(searchLower) ||
        (u.isAdmin ? 'admin' : 'learner').includes(searchLower)
    );
  }, [registeredUsers, searchLower]);

  const correctionsCountByUid = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of corrections) {
      if (c.submittedByUid) {
        map.set(c.submittedByUid, (map.get(c.submittedByUid) ?? 0) + 1);
      }
    }
    return map;
  }, [corrections]);

  const selectedUserCorrections = useMemo(() => {
    if (!selectedUser) return [];
    return corrections.filter(
      (c) =>
        c.submittedByUid === selectedUser.uid ||
        c.submittedByEmail.toLowerCase() === selectedUser.email.toLowerCase()
    );
  }, [corrections, selectedUser]);

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">
            6-Sheet Editorial Architecture · Signed in as {user?.email}
          </p>
          <h1 className="font-display text-2xl font-semibold text-slate-900 sm:text-3xl">
            Dataset Management &amp; Editorial Review (Admin)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Review &amp; permit pending word/sentence corrections, inspect registered users &amp; activity, and manage all 6 relational sheets.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setAdminLanguage('sa');
                setValidation(null);
                setRowLimit(40);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                adminLanguage === 'sa'
                  ? 'bg-white text-[#1E40AF] shadow-sm font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sanskrit Corpus
              {pendingSaCorrections > 0 && (
                <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-amber-900">
                  {pendingSaCorrections}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setAdminLanguage('bn');
                setValidation(null);
                setRowLimit(40);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                adminLanguage === 'bn'
                  ? 'bg-white text-[#1E40AF] shadow-sm font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Bengali Corpus
              {pendingBnCorrections > 0 && (
                <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-amber-900">
                  {pendingBnCorrections}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setAdminLanguage('mr');
                setValidation(null);
                setRowLimit(40);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                adminLanguage === 'mr'
                  ? 'bg-white text-[#1E40AF] shadow-sm font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Marathi Corpus
              {pendingMrCorrections > 0 && (
                <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-amber-900">
                  {pendingMrCorrections}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setAdminLanguage('kn');
                setValidation(null);
                setRowLimit(40);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                adminLanguage === 'kn'
                  ? 'bg-white text-[#1E40AF] shadow-sm font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Kannada Corpus
              {pendingKnCorrections > 0 && (
                <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-amber-900">
                  {pendingKnCorrections}
                </span>
              )}
            </button>
          </div>
          <button
            type="button"
            disabled={savingSnapshot}
            onClick={() =>
              void saveProcessedSnapshot(dataset, 'Manual admin processed archive snapshot.')
            }
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1E40AF] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            {savingSnapshot ? 'Saving Snapshot…' : 'Save Processed Snapshot'}
          </button>
          <button
            type="button"
            onClick={() => handleDownloadArchive('full_json')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Download Full JSON
          </button>
        </div>
      </div>

      {/* Editorial Status Summary */}
      <section className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Words &amp; Meanings</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-slate-900">
            {dataset.words.length.toLocaleString()} / {dataset.meanings.length.toLocaleString()}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Verified Quiz MCQs</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-emerald-700">
            {verifiedMcqCount.toLocaleString()}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setActiveSheet('Corrections');
            setCorrectionFilter('pending');
            setCorrectionTargetFilter('all');
          }}
          className="rounded-lg border border-amber-200 bg-amber-50/50 p-4 text-left hover:border-amber-400 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-amber-900">Pending User Corrections</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-amber-800">
            {pendingCorrectionsCount.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-amber-800/80">
            {correctionCounts.pendingWord} word/meaning · {correctionCounts.pendingSentence}{' '}
            sentence →
          </p>
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveSheet('ReviewsLog');
            setAuditFilter('all');
          }}
          className="rounded-lg border border-blue-200 bg-blue-50/40 p-4 text-left hover:border-blue-400 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-slate-700">Raised &amp; Reviewed Audit Log</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-[#1E40AF]">
            {(corpusCorrections.length + dataset.reviews.length).toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-600">
            {corpusCorrections.length} corrections · {pendingReviewCount} unverified entries →
          </p>
        </button>
      </section>

      {/* Immediate Action Required Bar */}
      {(pendingCorrectionsCount > 0 || pendingReviewCount > 0) && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          <div className="flex items-center gap-2 font-medium">
            <Bell className="h-4 w-4 text-amber-700 shrink-0" />
            <span>
              Action Required:{' '}
              <strong className="font-mono-tabular">{pendingCorrectionsCount}</strong> user
              correction{pendingCorrectionsCount === 1 ? '' : 's'} ({correctionCounts.pendingWord}{' '}
              word/headword, {correctionCounts.pendingSentence} example sentence) and{' '}
              <strong className="font-mono-tabular">{pendingReviewCount}</strong> unverified
              dataset {pendingReviewCount === 1 ? 'entry' : 'entries'} awaiting permission.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveSheet('Corrections');
                setCorrectionFilter('pending');
                setCorrectionTargetFilter('all');
              }}
              className="rounded-md bg-amber-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-900 cursor-pointer"
            >
              Review &amp; Permit Corrections ({pendingCorrectionsCount})
            </button>
            {pendingReviewCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setActiveSheet('Review');
                  setReviewFilter('pending');
                }}
                className="rounded-md border border-amber-400 bg-white px-3 py-1.5 text-xs font-medium text-amber-950 hover:bg-amber-100 cursor-pointer"
              >
                Approve Pending Entries ({pendingReviewCount})
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveSheet('ReviewsLog')}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Who Raised &amp; Reviewed
            </button>
          </div>
        </section>
      )}

      {statusMessage && (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
          {statusMessage}
        </p>
      )}
      {errorMessage && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-900">
          {errorMessage}
        </p>
      )}

      {/* Primary Editorial Review Queue + Audit Log + 6-Sheet Inspector */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                'Corrections',
                'Review',
                'ReviewsLog',
                'Users',
                'MCQs',
                'Words',
                'Meanings',
                'Sentences',
                'Explanations',
              ] as SheetTab[]
            ).map((tab) => {
              const label =
                tab === 'Corrections'
                  ? 'Word & Sentence Corrections'
                  : tab === 'Review'
                  ? 'Pending & Review Queue'
                  : tab === 'ReviewsLog'
                  ? 'Audit / Reviews Log'
                  : tab === 'Users'
                  ? 'Users & Activity'
                  : tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setActiveSheet(tab);
                    setRowLimit(40);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeSheet === tab
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab === 'Users' && <Users className="h-3.5 w-3.5 text-[#1E40AF]" />}
                  <span>{label}</span>
                  {tab === 'Corrections' && pendingCorrectionsCount > 0 && (
                    <span className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-amber-900">
                      {pendingCorrectionsCount}
                    </span>
                  )}
                  {tab === 'Review' && pendingReviewCount > 0 && (
                    <span className="inline-flex items-center rounded bg-blue-100 px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-[#1E40AF]">
                      {pendingReviewCount}
                    </span>
                  )}
                  {tab === 'Users' && registeredUsers.length > 0 && (
                    <span className="inline-flex items-center rounded bg-slate-200 px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-slate-800">
                      {registeredUsers.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56 sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={sheetSearch}
                onChange={(e) => {
                  setSheetSearch(e.target.value);
                  setRowLimit(40);
                }}
                placeholder={
                  activeSheet === 'Users'
                    ? 'Search user name, email, role, or UID…'
                    : 'Filter by word, ID, raiser, or reviewer…'
                }
                aria-label="Filter editorial rows"
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus:outline-none"
              />
            </div>

            {activeSheet === 'Corrections' && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                  {(
                    [
                      { id: 'pending', label: `Pending (${correctionCounts.pending})` },
                      { id: 'accepted', label: `Permitted (${correctionCounts.accepted})` },
                      { id: 'rejected', label: `Rejected (${correctionCounts.rejected})` },
                      { id: 'all', label: `All (${correctionCounts.all})` },
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setCorrectionFilter(st.id)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                        correctionFilter === st.id
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>

                <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                  {(
                    [
                      { id: 'all', label: 'All Types' },
                      { id: 'word_meaning', label: 'Words & Meanings' },
                      { id: 'sentence', label: 'Example Sentences' },
                    ] as const
                  ).map((tf) => (
                    <button
                      key={tf.id}
                      type="button"
                      onClick={() => setCorrectionTargetFilter(tf.id)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                        correctionTargetFilter === tf.id
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tf.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeSheet === 'ReviewsLog' && (
              <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {(
                  [
                    { id: 'all', label: 'All Activity' },
                    { id: 'corrections', label: `User Corrections (${corpusCorrections.length})` },
                    { id: 'editorial', label: `Dataset Reviews (${dataset.reviews.length})` },
                  ] as const
                ).map((af) => (
                  <button
                    key={af.id}
                    type="button"
                    onClick={() => setAuditFilter(af.id)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      auditFilter === af.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {af.label}
                  </button>
                ))}
              </div>
            )}

            {(activeSheet === 'Review' || activeSheet === 'MCQs') && (
              <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {(['pending', 'needs_revision', 'verified', 'all'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setReviewFilter(st)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      reviewFilter === st
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st === 'all'
                      ? 'All'
                      : st === 'needs_revision'
                      ? 'Needs Revision'
                      : st.charAt(0).toUpperCase() + st.slice(1)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* User Word & Sentence Corrections Queue */}
        {activeSheet === 'Corrections' && (
          <div className="space-y-4">
            {filteredCorrections.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-white p-8 text-center space-y-3">
                <p className="text-sm text-slate-600">
                  No {correctionFilter === 'all' ? '' : `${correctionFilter} `}
                  {correctionTargetFilter === 'sentence'
                    ? 'example sentence '
                    : correctionTargetFilter === 'word_meaning'
                    ? 'word / meaning '
                    : 'user '}
                  corrections match your current filter.
                </p>
                {corpusCorrections.length > 0 && correctionFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => {
                      setCorrectionFilter('all');
                      setCorrectionTargetFilter('all');
                    }}
                    className="rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-[#1E40AF] hover:bg-slate-50 cursor-pointer"
                  >
                    Show All {corpusCorrections.length} Raised Corrections
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {filteredCorrections.slice(0, rowLimit).map((c) => {
                  const isSentenceMcq = c.targetType === 'sentence_mcq';
                  const scopeBadge = getCorrectionScopeBadge(c);
                  const diffs = getCorrectionDiffs(c);
                  const draft = correctionDrafts[c.correction_id] ?? buildDraftFromCorrection(c);
                  const isBusy = correctionBusyId === c.correction_id;
                  const isEdited = isSentenceMcq
                    ? draft.targetWord.trim() !== (c.suggestedTargetWord ?? c.suggestedHeadword) ||
                      draft.exampleSa.trim() !== c.suggestedExampleSa ||
                      draft.translationEn.trim() !== (c.suggestedTranslationEn ?? '') ||
                      draft.meaningEn.trim() !== c.suggestedMeaningEn ||
                      draft.contextClueSa.trim() !==
                        (c.suggestedContextClueSa ?? c.suggestedMeaningSa) ||
                      draft.grammaticalClue.trim() !== (c.suggestedGrammaticalClue ?? '') ||
                      draft.whyCorrect.trim() !== (c.suggestedWhyCorrect ?? '')
                    : draft.headword.trim() !== c.suggestedHeadword ||
                      draft.meaningEn.trim() !== c.suggestedMeaningEn ||
                      draft.meaningSa.trim() !== c.suggestedMeaningSa ||
                      draft.exampleSa.trim() !== c.suggestedExampleSa;

                  return (
                    <article
                      key={c.correction_id}
                      className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded px-2 py-0.5 text-[11px] font-semibold ${scopeBadge.className}`}
                            >
                              {scopeBadge.label}
                            </span>
                            <span className={`${scriptFont} text-lg font-semibold text-slate-900`}>
                              {c.word}
                            </span>
                            <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono-tabular text-[11px] text-slate-600">
                              {c.entry_id}
                            </span>
                            <span className="text-xs text-slate-500">
                              {c.sourceName}
                              {c.sourceRef ? ` (${c.sourceRef})` : ''}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-slate-700">
                              <strong className="text-slate-900">Raised by:</strong>{' '}
                              <span className="font-medium text-slate-900">{c.submittedByName}</span>{' '}
                              <span className="text-slate-500">({c.submittedByEmail})</span>
                              {c.createdAtIso && (
                                <span className="block text-[11px] text-slate-500">
                                  Submitted {formatShortDateTime(c.createdAtIso)}
                                </span>
                              )}
                            </div>

                            <div
                              className={`rounded-md border px-3 py-1.5 ${
                                c.status === 'pending'
                                  ? 'border-amber-200 bg-amber-50/70 text-amber-900'
                                  : 'border-slate-200 bg-slate-50 text-slate-700'
                              }`}
                            >
                              <span className="inline-flex items-center gap-1">
                                <UserCheck className="h-3.5 w-3.5 text-[#1E40AF] shrink-0" />
                                <strong className="text-slate-900">Reviewed by:</strong>{' '}
                                {c.reviewedByName || c.reviewedByEmail ? (
                                  <span className="font-medium text-slate-900">
                                    {c.reviewedByName && c.reviewedByEmail
                                      ? `${c.reviewedByName} (${c.reviewedByEmail})`
                                      : c.reviewedByName || c.reviewedByEmail}
                                  </span>
                                ) : (
                                  <span className="font-medium text-amber-800">
                                    Awaiting Admin Review
                                  </span>
                                )}
                              </span>
                              {c.updatedAtIso && c.status !== 'pending' && (
                                <span className="block text-[11px] text-slate-500">
                                  Reviewed {formatShortDateTime(c.updatedAtIso)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {c.status === 'pending' ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-900">
                              <Clock className="h-3.5 w-3.5" />
                              Pending Review
                            </span>
                          ) : c.status === 'rejected' ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-red-100 px-2.5 py-1 text-xs font-medium text-red-900">
                              <XCircle className="h-3.5 w-3.5" />
                              Rejected
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-900">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {c.status === 'edited_accepted' ? 'Edited & Permitted' : 'Permitted'}
                            </span>
                          )}
                        </div>
                      </div>

                      {diffs.length > 0 && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3.5 space-y-2">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-900">
                            Requested Changes to Review &amp; Permit ({diffs.length})
                          </p>
                          <div className="space-y-1.5 text-xs">
                            {diffs.map((d) => (
                              <div
                                key={d.label}
                                className="grid grid-cols-1 gap-1.5 rounded border border-amber-100 bg-white px-3 py-2 sm:grid-cols-12 sm:items-baseline"
                              >
                                <span className="sm:col-span-3 font-medium text-slate-700">
                                  {d.label}
                                </span>
                                <span
                                  className={`sm:col-span-4 text-red-700 line-through decoration-red-400/70 ${
                                    d.isScript ? `${scriptFont} text-sm` : ''
                                  }`}
                                >
                                  {d.before}
                                </span>
                                <span
                                  className={`sm:col-span-5 font-medium text-emerald-800 ${
                                    d.isScript ? `${scriptFont} text-sm` : ''
                                  }`}
                                >
                                  → {d.after}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-slate-700">
                        <span className="font-semibold text-slate-900">Contributor Reason: </span>
                        {c.reason}
                      </div>

                      {isSentenceMcq ? (
                        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                          {/* Original Sentence / MCQ */}
                          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-2 text-xs">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                              Original Sentence &amp; Explanation ({c.mcq_id} · {c.sentence_id})
                            </p>
                            <div>
                              <span className="text-slate-500">Target Word: </span>
                              <span className={`${scriptFont} font-medium text-slate-900`}>
                                {c.originalTargetWord || c.originalHeadword}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500">{langLabel} Sentence: </span>
                              <span className={`${scriptFont} text-slate-900`}>
                                {c.originalExampleSa}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500">Translation: </span>
                              <span className="text-slate-800">{c.originalTranslationEn || '—'}</span>
                            </div>
                            <div>
                              <span className="text-slate-500">Correct Sense: </span>
                              <span className="font-medium text-slate-900">{c.originalMeaningEn}</span>
                            </div>
                            <div>
                              <span className="text-slate-500">Context Clue: </span>
                              <span className={`${scriptFont} text-slate-800`}>
                                {c.originalContextClueSa || c.originalMeaningSa || '—'}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500">Grammatical Clue: </span>
                              <span className="text-slate-800">
                                {c.originalGrammaticalClue || '—'}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500">Why Correct: </span>
                              <span className="text-slate-800">{c.originalWhyCorrect || '—'}</span>
                            </div>
                          </div>

                          {/* Admin-Editable Suggested Sentence / MCQ */}
                          <div className="rounded-lg border border-blue-200 bg-blue-50/30 p-4 space-y-2.5">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#1E40AF] inline-flex items-center gap-1">
                              <Edit3 className="h-3 w-3" />
                              Suggested Sentence Correction (Editable Before Permitting)
                            </p>

                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <div className="space-y-1">
                                <label className="block text-[11px] font-medium text-slate-700">
                                  Target Word
                                </label>
                                <input
                                  type="text"
                                  value={draft.targetWord}
                                  onChange={(e) =>
                                    updateDraftField(c.correction_id, 'targetWord', e.target.value)
                                  }
                                  className={`w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 ${scriptFont} text-xs text-slate-900 focus:border-[#1E40AF] focus:outline-none`}
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="block text-[11px] font-medium text-slate-700">
                                  Correct Contextual Meaning
                                </label>
                                <input
                                  type="text"
                                  value={draft.meaningEn}
                                  onChange={(e) =>
                                    updateDraftField(c.correction_id, 'meaningEn', e.target.value)
                                  }
                                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#1E40AF] focus:outline-none"
                                />
                              </div>
                            </div>

                            <div className="space-y-1">
                              <label className="block text-[11px] font-medium text-slate-700">
                                {langLabel} Example Sentence
                              </label>
                              <textarea
                                rows={2}
                                value={draft.exampleSa}
                                onChange={(e) =>
                                  updateDraftField(c.correction_id, 'exampleSa', e.target.value)
                                }
                                className={`w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 ${scriptFont} text-xs text-slate-900 focus:border-[#1E40AF] focus:outline-none`}
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="block text-[11px] font-medium text-slate-700">
                                English Translation
                              </label>
                              <input
                                type="text"
                                value={draft.translationEn}
                                onChange={(e) =>
                                  updateDraftField(c.correction_id, 'translationEn', e.target.value)
                                }
                                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#1E40AF] focus:outline-none"
                              />
                            </div>

                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <div className="space-y-1">
                                <label className="block text-[11px] font-medium text-slate-700">
                                  Context Clue ({langLabel})
                                </label>
                                <input
                                  type="text"
                                  value={draft.contextClueSa}
                                  onChange={(e) =>
                                    updateDraftField(
                                      c.correction_id,
                                      'contextClueSa',
                                      e.target.value
                                    )
                                  }
                                  className={`w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 ${scriptFont} text-xs text-slate-900 focus:border-[#1E40AF] focus:outline-none`}
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="block text-[11px] font-medium text-slate-700">
                                  Grammatical Clue
                                </label>
                                <input
                                  type="text"
                                  value={draft.grammaticalClue}
                                  onChange={(e) =>
                                    updateDraftField(
                                      c.correction_id,
                                      'grammaticalClue',
                                      e.target.value
                                    )
                                  }
                                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#1E40AF] focus:outline-none"
                                />
                              </div>
                            </div>

                            <div className="space-y-1">
                              <label className="block text-[11px] font-medium text-slate-700">
                                Why Correct Explanation
                              </label>
                              <textarea
                                rows={2}
                                value={draft.whyCorrect}
                                onChange={(e) =>
                                  updateDraftField(c.correction_id, 'whyCorrect', e.target.value)
                                }
                                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#1E40AF] focus:outline-none"
                              />
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                          {/* Original Word/Meaning Entry */}
                          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                              Original Entry
                            </p>
                            <div className="space-y-1.5 text-xs">
                              <div>
                                <span className="text-slate-500">Headword: </span>
                                <span className={`${scriptFont} font-medium text-slate-900`}>
                                  {c.originalHeadword}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-500">English Meaning: </span>
                                <span className="text-slate-900">{c.originalMeaningEn}</span>
                              </div>
                              <div>
                                <span className="text-slate-500">{langLabel} Gloss: </span>
                                <span className={`${scriptFont} text-slate-800`}>
                                  {c.originalMeaningSa || '—'}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-500">Example: </span>
                                <span className={`${scriptFont} text-slate-800`}>
                                  {c.originalExampleSa || '—'}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Admin-Editable Suggested Correction */}
                          <div className="rounded-lg border border-blue-200 bg-blue-50/30 p-4 space-y-3">
                            <div className="flex items-center justify-between">
                              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#1E40AF] inline-flex items-center gap-1">
                                <Edit3 className="h-3 w-3" />
                                Suggested Correction (Editable Before Accepting)
                              </p>
                            </div>

                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <div className="space-y-1">
                                <label className="block text-[11px] font-medium text-slate-700">
                                  Headword
                                </label>
                                <input
                                  type="text"
                                  value={draft.headword}
                                  onChange={(e) =>
                                    updateDraftField(c.correction_id, 'headword', e.target.value)
                                  }
                                  className={`w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 ${scriptFont} text-xs text-slate-900 focus:border-[#1E40AF] focus:outline-none`}
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="block text-[11px] font-medium text-slate-700">
                                  {langLabel} Gloss
                                </label>
                                <input
                                  type="text"
                                  value={draft.meaningSa}
                                  onChange={(e) =>
                                    updateDraftField(c.correction_id, 'meaningSa', e.target.value)
                                  }
                                  className={`w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 ${scriptFont} text-xs text-slate-900 focus:border-[#1E40AF] focus:outline-none`}
                                />
                              </div>
                            </div>

                            <div className="space-y-1">
                              <label className="block text-[11px] font-medium text-slate-700">
                                English Meaning
                              </label>
                              <textarea
                                rows={2}
                                value={draft.meaningEn}
                                onChange={(e) =>
                                  updateDraftField(c.correction_id, 'meaningEn', e.target.value)
                                }
                                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#1E40AF] focus:outline-none"
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="block text-[11px] font-medium text-slate-700">
                                Example {langLabel} Sentence
                              </label>
                              <input
                                type="text"
                                value={draft.exampleSa}
                                onChange={(e) =>
                                  updateDraftField(c.correction_id, 'exampleSa', e.target.value)
                                }
                                className={`w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 ${scriptFont} text-xs text-slate-900 focus:border-[#1E40AF] focus:outline-none`}
                              />
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-col gap-3 border-t border-slate-100 pt-3 sm:flex-row sm:items-end sm:justify-between">
                        <div className="flex-1 space-y-1">
                          <label className="block text-[11px] font-medium text-slate-700">
                            Admin Decision Note (optional, visible to contributor)
                          </label>
                          <input
                            type="text"
                            value={draft.adminComment}
                            onChange={(e) =>
                              updateDraftField(c.correction_id, 'adminComment', e.target.value)
                            }
                            placeholder="Optional note explaining permission, edits, or rejection…"
                            className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus:outline-none"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleAcceptCorrection(c)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {isEdited ? 'Save Edits & Permit' : 'Permit & Publish'}
                          </button>

                          {c.status !== 'rejected' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRejectCorrection(c)}
                              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Reject
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDeleteCorrection(c)}
                            title="Delete correction record"
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Unified Editorial Review Queue (Pending MCQs + Pending Meanings + Audit Columns) */}
        {activeSheet === 'Review' && (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            {unifiedReviewItems.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm text-slate-600">
                  {reviewFilter === 'pending'
                    ? 'All seeded MCQs and lexicon meanings are already verified.'
                    : `No ${reviewFilter === 'all' ? '' : `${reviewFilter} `}MCQs or lexicon meanings match your filter.`}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {correctionCounts.pending > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSheet('Corrections');
                        setCorrectionFilter('pending');
                      }}
                      className="rounded-md bg-amber-800 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-amber-900 cursor-pointer"
                    >
                      Review Pending User Corrections ({correctionCounts.pending})
                    </button>
                  )}
                  {reviewFilter !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setReviewFilter('all')}
                      className="rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-[#1E40AF] hover:bg-slate-50 cursor-pointer"
                    >
                      Show All Entries (MCQs &amp; Meanings)
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Type / ID</th>
                    <th className="px-4 py-3">Word</th>
                    <th className="px-4 py-3">Sentence or Meaning</th>
                    <th className="px-4 py-3">Source</th>
                    <th className="px-4 py-3">Reviewer &amp; Note</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Permit / Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {unifiedReviewItems.slice(0, rowLimit).map((item) => (
                    <tr key={`${item.targetType}-${item.targetId}`} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 whitespace-nowrap space-y-1">
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                            item.targetType === 'mcq'
                              ? 'bg-indigo-100 text-indigo-900'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {item.targetType}
                        </span>
                        <p className="font-mono-tabular font-medium text-slate-700">
                          {item.targetId}
                        </p>
                      </td>
                      <td className={`px-4 py-3 ${scriptFont} text-sm font-semibold text-slate-900`}>
                        {item.word}
                      </td>
                      <td className="px-4 py-3 max-w-md space-y-1">
                        <p className={`${scriptFont} text-sm text-slate-900`}>{item.primaryText}</p>
                        <p className="text-slate-600">{item.secondaryText}</p>
                      </td>
                      <td className="px-4 py-3 font-mono-tabular text-slate-600">
                        {item.sourceLabel}
                      </td>
                      <td className="px-4 py-3 max-w-xs space-y-0.5 text-slate-600">
                        <p className="font-medium text-slate-800">
                          {item.review?.reviewer ||
                            (item.status === 'verified'
                              ? 'Verified Baseline Corpus'
                              : 'Awaiting Reviewer')}
                        </p>
                        {item.review?.comment && (
                          <p className="text-[11px] text-slate-500">{item.review.comment}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {item.status === 'verified' ? (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Verified
                          </span>
                        ) : item.status === 'pending' ? (
                          <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                            <Clock className="h-3.5 w-3.5" />
                            Pending
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-medium text-red-700">
                            <AlertCircle className="h-3.5 w-3.5" />
                            Needs Revision
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {item.status !== 'verified' && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleUpdateReview(item.targetType, item.targetId, 'verified')
                              }
                              className="rounded bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer"
                            >
                              Permit / Approve
                            </button>
                          )}
                          {item.status !== 'needs_revision' && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleUpdateReview(
                                  item.targetType,
                                  item.targetId,
                                  'needs_revision'
                                )
                              }
                              className="rounded border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                            >
                              Needs Revision
                            </button>
                          )}
                          {item.status !== 'pending' && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleUpdateReview(item.targetType, item.targetId, 'pending')
                              }
                              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              Set Pending
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Unified Audit / Reviews Log Tab */}
        {activeSheet === 'ReviewsLog' && (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                <ClipboardList className="h-3.5 w-3.5 text-[#1E40AF]" />
                Corrections &amp; Editorial Audit Trail ({auditLogRows.length.toLocaleString()}{' '}
                records)
              </span>
              <span>Shows who raised each correction, who reviewed/permitted it, and status</span>
            </div>
            {auditLogRows.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No audit or correction records match your filter.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Type / ID</th>
                    <th className="px-4 py-3">Word &amp; Change</th>
                    <th className="px-4 py-3">Raised By</th>
                    <th className="px-4 py-3">Reviewed / Permitted By</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Reason / Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogRows.slice(0, rowLimit).map((row) => (
                    <tr key={row.key} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 whitespace-nowrap space-y-1">
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${row.typeBadgeClass}`}
                        >
                          {row.typeLabel}
                        </span>
                        <p className="font-mono-tabular font-medium text-slate-700">
                          {row.targetId}
                        </p>
                      </td>
                      <td className="px-4 py-3 max-w-xs space-y-0.5">
                        {row.word && (
                          <p className={`${scriptFont} text-sm font-semibold text-slate-900`}>
                            {row.word}
                          </p>
                        )}
                        <p className="text-slate-600 line-clamp-2">{row.summary}</p>
                        {row.correctionRecord && (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveSheet('Corrections');
                              setCorrectionFilter('all');
                              setCorrectionTargetFilter('all');
                              setSheetSearch(row.correctionRecord?.entry_id || '');
                            }}
                            className="text-[11px] font-medium text-[#1E40AF] hover:underline cursor-pointer"
                          >
                            Inspect in Corrections →
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3 space-y-0.5">
                        <p className="font-medium text-slate-900">{row.raisedByName}</p>
                        <p className="text-[11px] text-slate-500">{row.raisedByDetail}</p>
                        {row.raisedAt && (
                          <p className="font-mono-tabular text-[11px] text-slate-400">
                            {formatShortDateTime(row.raisedAt)}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 space-y-0.5">
                        <p
                          className={`font-medium ${
                            row.isPending ? 'text-amber-800' : 'text-slate-900'
                          }`}
                        >
                          {row.reviewedByName}
                        </p>
                        {row.reviewedByDetail && (
                          <p className="text-[11px] text-slate-500">{row.reviewedByDetail}</p>
                        )}
                        {row.reviewedAt && (
                          <p className="font-mono-tabular text-[11px] text-slate-400">
                            {formatShortDateTime(row.reviewedAt)}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {row.statusTone === 'accepted' ? (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {row.statusLabel}
                          </span>
                        ) : row.statusTone === 'pending' ? (
                          <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                            <Clock className="h-3.5 w-3.5" />
                            {row.statusLabel}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-medium text-red-700">
                            <XCircle className="h-3.5 w-3.5" />
                            {row.statusLabel}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 max-w-xs text-slate-600">{row.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Registered Users & Learner Activity Directory (Admin Only) */}
        {activeSheet === 'Users' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Registered Users</p>
                <p className="mt-1 font-mono-tabular text-xl font-semibold text-slate-900">
                  {registeredUsers.length.toLocaleString()}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Administrators</p>
                <p className="mt-1 font-mono-tabular text-xl font-semibold text-[#1E40AF]">
                  {registeredUsers.filter((u) => u.isAdmin).length.toLocaleString()}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Learners</p>
                <p className="mt-1 font-mono-tabular text-xl font-semibold text-emerald-700">
                  {registeredUsers.filter((u) => !u.isAdmin).length.toLocaleString()}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4 flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs text-slate-500">Total Corrections</p>
                  <p className="mt-1 font-mono-tabular text-xl font-semibold text-slate-900">
                    {corrections.length.toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={usersLoading}
                  onClick={() => void loadRegisteredUsers()}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {usersLoading ? 'Loading…' : 'Refresh'}
                </button>
              </div>
            </div>

            {usersError && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-900">
                Could not load registered users: {usersError}
              </p>
            )}

            {/* Selected User Activity Inspector */}
            {selectedUser && (
              <div className="rounded-xl border border-[#93C5FD] bg-white p-5 space-y-4 shadow-2xs">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                  <div className="flex items-center gap-3">
                    {selectedUser.photoURL ? (
                      <img
                        src={selectedUser.photoURL}
                        alt={selectedUser.displayName}
                        className="h-10 w-10 rounded-full object-cover border border-slate-200"
                      />
                    ) : (
                      <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#0F1E4A] text-sm font-semibold text-white">
                        {(selectedUser.displayName || selectedUser.email || 'U')
                          .charAt(0)
                          .toUpperCase()}
                      </span>
                    )}
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-slate-900">
                          {selectedUser.displayName}
                        </h3>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            selectedUser.isAdmin
                              ? 'bg-[#EEF2FF] text-[#1E40AF]'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {selectedUser.isAdmin ? 'Admin' : 'Learner'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">{selectedUser.email}</p>
                      <p className="font-mono-tabular text-[11px] text-slate-400">
                        UID: {selectedUser.uid}
                        {selectedUser.createdAtIso
                          ? ` · Joined ${formatShortDateTime(selectedUser.createdAtIso)}`
                          : ''}
                        {selectedUser.updatedAtIso
                          ? ` · Last Active ${formatShortDateTime(selectedUser.updatedAtIso)}`
                          : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedUser(null);
                      setSelectedUserAttempts([]);
                      setAttemptsError(null);
                    }}
                    className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Close Inspector
                  </button>
                </div>

                {attemptsError && (
                  <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
                    Could not load attempts: {attemptsError}
                  </p>
                )}

                {attemptsLoading ? (
                  <p className="text-xs text-slate-500">Loading quiz activity for {selectedUser.email}…</p>
                ) : (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                          Quiz Attempts ({selectedUserAttempts.length})
                        </h4>
                        {selectedUserAttempts.length > 0 && (
                          <span className="font-mono-tabular text-xs font-semibold text-emerald-700">
                            {Math.round(
                              (selectedUserAttempts.filter((a) => a.is_correct).length /
                                selectedUserAttempts.length) *
                                100
                            )}
                            % Accuracy (
                            {selectedUserAttempts.filter((a) => a.is_correct).length}/
                            {selectedUserAttempts.length})
                          </span>
                        )}
                      </div>
                      {selectedUserAttempts.length === 0 ? (
                        <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
                          No quiz attempts recorded yet for this account.
                        </p>
                      ) : (
                        <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200">
                          {selectedUserAttempts.slice(0, 30).map((att) => {
                            const edLabel = att.mcq_id.startsWith('BQ')
                              ? 'Bengali'
                              : att.mcq_id.startsWith('MQ')
                              ? 'Marathi'
                              : att.mcq_id.startsWith('KQ')
                              ? 'Kannada'
                              : 'Sanskrit';
                            return (
                              <div
                                key={att.attempt_id}
                                className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {att.is_correct ? (
                                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                                  ) : (
                                    <XCircle className="h-3.5 w-3.5 text-red-600 shrink-0" />
                                  )}
                                  <span className="font-mono-tabular font-medium text-slate-800">
                                    {att.mcq_id}
                                  </span>
                                  <span className="text-slate-500">
                                    {att.word_id} · {edLabel}
                                  </span>
                                </div>
                                <span className="font-mono-tabular text-[11px] text-slate-400 shrink-0">
                                  {formatShortDateTime(att.timestamp) || att.timestamp}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2.5">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                        Submitted Corrections ({selectedUserCorrections.length})
                      </h4>
                      {selectedUserCorrections.length === 0 ? (
                        <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
                          No lexicon or sentence corrections submitted by this user.
                        </p>
                      ) : (
                        <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200">
                          {selectedUserCorrections.map((c) => (
                            <div
                              key={c.correction_id}
                              className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="font-medium text-slate-800 truncate">
                                  {c.word} ({c.entry_id}) —{' '}
                                  <span className="text-slate-500">{c.status}</span>
                                </p>
                                <p className="text-[11px] text-slate-500 truncate">{c.reason}</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveSheet('Corrections');
                                  setCorrectionFilter('all');
                                  setCorrectionTargetFilter('all');
                                  setSheetSearch(c.entry_id);
                                }}
                                className="text-[11px] font-medium text-[#1E40AF] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                Inspect →
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                  <Users className="h-3.5 w-3.5 text-[#1E40AF]" />
                  Registered Member Directory ({filteredUsers.length.toLocaleString()})
                </span>
                <span>Click &ldquo;Inspect Activity&rdquo; to view quiz attempts and corrections</span>
              </div>

              {usersLoading && registeredUsers.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  Loading registered users…
                </div>
              ) : filteredUsers.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No registered users match your search filter.
                </div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-3">User</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">UID</th>
                      <th className="px-4 py-3">Joined</th>
                      <th className="px-4 py-3">Last Active</th>
                      <th className="px-4 py-3">Corrections</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredUsers.slice(0, rowLimit).map((u) => {
                      const corrCount = correctionsCountByUid.get(u.uid) ?? 0;
                      const isInspecting = selectedUser?.uid === u.uid;
                      return (
                        <tr
                          key={u.uid}
                          className={
                            isInspecting ? 'bg-[#EFF6FF]/60' : 'hover:bg-slate-50/70'
                          }
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              {u.photoURL ? (
                                <img
                                  src={u.photoURL}
                                  alt={u.displayName}
                                  className="h-7 w-7 rounded-full object-cover border border-slate-200 shrink-0"
                                />
                              ) : (
                                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-slate-200 text-[11px] font-semibold text-slate-700 shrink-0">
                                  {(u.displayName || u.email || 'U').charAt(0).toUpperCase()}
                                </span>
                              )}
                              <div className="min-w-0">
                                <p className="font-medium text-slate-900 truncate">
                                  {u.displayName}
                                </p>
                                <p className="text-[11px] text-slate-500 truncate">{u.email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold ${
                                u.isAdmin
                                  ? 'bg-[#EEF2FF] text-[#1E40AF]'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {u.isAdmin ? 'Admin' : 'Learner'}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono-tabular text-[11px] text-slate-500 max-w-[140px] truncate">
                            {u.uid}
                          </td>
                          <td className="px-4 py-3 font-mono-tabular text-slate-600 whitespace-nowrap">
                            {u.createdAtIso ? formatShortDateTime(u.createdAtIso) : '—'}
                          </td>
                          <td className="px-4 py-3 font-mono-tabular text-slate-600 whitespace-nowrap">
                            {u.updatedAtIso ? formatShortDateTime(u.updatedAtIso) : '—'}
                          </td>
                          <td className="px-4 py-3 font-mono-tabular text-slate-700">
                            {corrCount}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => void handleInspectUser(u)}
                              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-[#1E40AF] hover:bg-slate-50 cursor-pointer"
                            >
                              {isInspecting ? 'Reload Activity' : 'Inspect Activity'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* Remaining Sheet Tables */}
        {activeSheet !== 'Corrections' &&
          activeSheet !== 'Review' &&
          activeSheet !== 'ReviewsLog' &&
          activeSheet !== 'Users' && (
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              {activeSheet === 'MCQs' && (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-3">MCQ ID</th>
                      <th className="px-4 py-3">Word</th>
                      <th className="px-4 py-3">Sentence &amp; Correct Sense</th>
                      <th className="px-4 py-3">Source</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Editorial Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredMcqs.slice(0, rowLimit).map((q) => (
                      <tr key={q.mcq_id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono-tabular font-medium text-slate-700">
                          {q.mcq_id}
                        </td>
                        <td className={`px-4 py-3 ${scriptFont} text-sm font-semibold text-slate-900`}>
                          {q.word}
                        </td>
                        <td className="px-4 py-3 max-w-md space-y-1">
                          <p className={`${scriptFont} text-sm text-slate-900`}>{q.sentence_sa}</p>
                          <p className="text-slate-600">
                            Answer: <span className="font-medium">{q.options[q.correct_index]}</span>
                          </p>
                        </td>
                        <td className="px-4 py-3 font-mono-tabular text-slate-600">
                          {q.source_name} {q.source_ref}
                        </td>
                        <td className="px-4 py-3">
                          {q.verification_status === 'verified' ? (
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Verified
                            </span>
                          ) : q.verification_status === 'pending' ? (
                            <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                              <Clock className="h-3.5 w-3.5" />
                              Pending
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-medium text-red-700">
                              <AlertCircle className="h-3.5 w-3.5" />
                              Needs Revision
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {q.verification_status !== 'verified' && (
                              <button
                                type="button"
                                onClick={() => void handleUpdateReview('mcq', q.mcq_id, 'verified')}
                                className="rounded bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer"
                              >
                                Permit / Approve
                              </button>
                            )}
                            {q.verification_status !== 'pending' && (
                              <button
                                type="button"
                                onClick={() => void handleUpdateReview('mcq', q.mcq_id, 'pending')}
                                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                Set Pending
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {activeSheet === 'Words' && (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Word ID</th>
                      <th className="px-4 py-3">Headword</th>
                      <th className="px-4 py-3">Transliteration</th>
                      <th className="px-4 py-3">Grammar</th>
                      <th className="px-4 py-3">Summary</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredWords.slice(0, rowLimit).map((w) => (
                      <tr key={w.word_id}>
                        <td className="px-4 py-3 font-mono-tabular">{w.word_id}</td>
                        <td className={`px-4 py-3 ${scriptFont} text-base font-semibold`}>
                          {w.word}
                        </td>
                        <td className="px-4 py-3">{w.transliteration}</td>
                        <td className={`px-4 py-3 ${scriptFont}`}>{w.grammar_note}</td>
                        <td className="px-4 py-3 text-slate-600">{w.summary_en}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {activeSheet === 'Meanings' && (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Word / Entry ID</th>
                      <th className="px-4 py-3">Source &amp; Ref</th>
                      <th className="px-4 py-3">Headword</th>
                      <th className="px-4 py-3">English Meaning</th>
                      <th className="px-4 py-3">Reviewer</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Permit / Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredMeanings.slice(0, rowLimit).map((m) => {
                      const rev = reviewByTargetKey.get(`meaning:${m.id}`);
                      return (
                        <tr key={m.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 font-mono-tabular">
                            {m.word_id} · {m.entry_id}
                          </td>
                          <td className="px-4 py-3">
                            {m.source_name} ({m.source_ref})
                          </td>
                          <td className={`px-4 py-3 ${scriptFont} text-sm font-medium`}>
                            {m.headword}
                          </td>
                          <td className="px-4 py-3 text-slate-700">{m.meaning_en}</td>
                          <td className="px-4 py-3 text-slate-600">
                            {rev?.reviewer ||
                              (m.verification_status === 'verified'
                                ? 'Verified Baseline Corpus'
                                : 'Awaiting Reviewer')}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">{m.verification_status}</td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {m.verification_status !== 'verified' && (
                                <button
                                  type="button"
                                  onClick={() => void handleUpdateReview('meaning', m.id, 'verified')}
                                  className="rounded bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer"
                                >
                                  Permit / Approve
                                </button>
                              )}
                              {m.verification_status !== 'pending' && (
                                <button
                                  type="button"
                                  onClick={() => void handleUpdateReview('meaning', m.id, 'pending')}
                                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                                >
                                  Set Pending
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}

              {activeSheet === 'Sentences' && (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Sentence ID</th>
                      <th className="px-4 py-3">Target Word</th>
                      <th className="px-4 py-3">{langLabel} Sentence</th>
                      <th className="px-4 py-3">English Translation</th>
                      <th className="px-4 py-3">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredSentences.slice(0, rowLimit).map((s) => (
                      <tr key={s.sentence_id}>
                        <td className="px-4 py-3 font-mono-tabular whitespace-nowrap">
                          {s.sentence_id} ({s.word_id})
                        </td>
                        <td className={`px-4 py-3 ${scriptFont} font-medium text-slate-900`}>
                          {s.target_word}
                        </td>
                        <td className={`px-4 py-3 ${scriptFont} text-sm`}>{s.sentence_sa}</td>
                        <td className="px-4 py-3 text-slate-600">{s.translation_en}</td>
                        <td className="px-4 py-3 font-mono-tabular text-slate-600 whitespace-nowrap">
                          {s.source_name} {s.source_ref}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {activeSheet === 'Explanations' && (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Exp ID / MCQ</th>
                      <th className="px-4 py-3">Context Clue</th>
                      <th className="px-4 py-3">Grammatical Clue</th>
                      <th className="px-4 py-3">Why Correct</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredExplanations.slice(0, rowLimit).map((e) => (
                      <tr key={e.explanation_id}>
                        <td className="px-4 py-3 font-mono-tabular whitespace-nowrap">
                          {e.explanation_id} · {e.mcq_id}
                        </td>
                        <td className={`px-4 py-3 ${scriptFont}`}>{e.context_clue_sa}</td>
                        <td className="px-4 py-3 text-slate-600">{e.grammatical_clue}</td>
                        <td className="px-4 py-3 text-slate-700">{e.why_correct}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

        {(activeSheet === 'Corrections'
          ? filteredCorrections.length > rowLimit
          : activeSheet === 'Review'
          ? unifiedReviewItems.length > rowLimit
          : activeSheet === 'ReviewsLog'
          ? auditLogRows.length > rowLimit
          : activeSheet === 'Users'
          ? filteredUsers.length > rowLimit
          : activeSheet === 'MCQs'
          ? filteredMcqs.length > rowLimit
          : activeSheet === 'Words'
          ? filteredWords.length > rowLimit
          : activeSheet === 'Meanings'
          ? filteredMeanings.length > rowLimit
          : activeSheet === 'Sentences'
          ? filteredSentences.length > rowLimit
          : filteredExplanations.length > rowLimit) && (
          <div className="text-center">
            <button
              type="button"
              onClick={() => setRowLimit((prev) => prev + 40)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-[#1E40AF] hover:bg-slate-50 cursor-pointer"
            >
              Load next 40 rows
            </button>
          </div>
        )}
      </section>

      {/* Admin-Only Saved Processed Dataset & 1-Click Whole-File Downloads */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <Database className="mt-0.5 h-5 w-5 text-[#1E40AF] shrink-0" />
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Processed Datasets &amp; One-Click Whole-File Downloads (Admin Only)
              </h2>
              <p className="text-xs text-slate-600">
                Download the complete processed CSV (Excel-ready UTF-8) or JSON file for each
                dictionary source and relational sheet in one click.
                {serverArchiveSaved === true && (
                  <span className="ml-1 font-medium text-emerald-700">
                Server archive synced in{' '}
                {isBnCorpus
                  ? 'server/runtime-data/admin-archives/bengali/'
                  : isMrCorpus
                  ? 'server/runtime-data/admin-archives/marathi/'
                  : isKnCorpus
                  ? 'server/runtime-data/admin-archives/kannada/'
                  : 'server/runtime-data/admin-archives/'}
                .
              </span>
                )}
              </p>
            </div>
          </div>
          {snapshots.length > 0 && (
            <span className="font-mono-tabular text-[11px] text-slate-500 shrink-0">
              Latest snapshot: {snapshots[0].snapshot_id} ({snapshots[0].savedByEmail})
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(
            [
              {
                title: 'Words Headword Index',
                count: `${manifest.wordsCount.toLocaleString()} words`,
                desc: `All unique canonical ${langLabel} stems, transliteration, and grammar notes.`,
                csvKey: 'words_csv' as ExportArchiveKey,
                jsonKey: 'words_json' as ExportArchiveKey,
              },
              {
                title: 'Meanings / Senses Lexicon',
                count: `${manifest.meaningsCount.toLocaleString()} senses`,
                desc: isBnCorpus
                  ? 'Every source-cited meaning across Curated Bengali, Bengali WordNet, and imports.'
                  : isMrCorpus
                  ? 'Every source-cited meaning across Curated Marathi, Marathi WordNet, and imports.'
                  : isKnCorpus
                  ? 'Every source-cited meaning across Curated Kannada, Kannada WordNet, and imports.'
                  : 'Every source-cited meaning across Amarakosha, WordNet, and imports.',
                csvKey: 'meanings_csv' as ExportArchiveKey,
                jsonKey: 'meanings_json' as ExportArchiveKey,
              },
              {
                title: 'Contextual Sentences',
                count: `${manifest.sentencesCount.toLocaleString()} sentences`,
                desc: `${langLabel} context sentences with English translations and clue notes.`,
                csvKey: 'sentences_csv' as ExportArchiveKey,
                jsonKey: 'sentences_json' as ExportArchiveKey,
              },
              {
                title: 'Context Detective MCQs',
                count: `${manifest.mcqsCount.toLocaleString()} MCQs (${manifest.verifiedMcqsCount.toLocaleString()} verified)`,
                desc: 'Full question bank with 4 options, difficulty, and verification flags.',
                csvKey: 'mcqs_csv' as ExportArchiveKey,
                jsonKey: 'mcqs_json' as ExportArchiveKey,
              },
              {
                title: 'Linguistic Explanations',
                count: `${manifest.explanationsCount.toLocaleString()} analyses`,
                desc: 'Collocation clues, grammar rules, and option-by-option rationales.',
                csvKey: 'explanations_csv' as ExportArchiveKey,
                jsonKey: 'explanations_json' as ExportArchiveKey,
              },
              {
                title: 'Editorial Review Log',
                count: `${manifest.reviewsCount.toLocaleString()} reviews`,
                desc: 'Reviewer verification audit trail and editorial notes.',
                csvKey: 'reviews_csv' as ExportArchiveKey,
                jsonKey: 'reviews_json' as ExportArchiveKey,
              },
              {
                title: isBnCorpus
                  ? 'Curated Bengali Corpus'
                  : isMrCorpus
                  ? 'Curated Marathi Corpus'
                  : isKnCorpus
                  ? 'Curated Kannada Corpus'
                  : 'Amarakosha Processed Corpus',
                count: `${manifest.amarakoshaMeaningsCount.toLocaleString()} senses · ${manifest.amarakoshaMcqsCount.toLocaleString()} MCQs`,
                desc: isBnCorpus
                  ? 'Core curated polysemous Bengali headwords and demo context items.'
                  : isMrCorpus
                  ? 'Core curated polysemous Marathi headwords and demo context items.'
                  : isKnCorpus
                  ? 'Core curated polysemous Kannada headwords and demo context items.'
                  : 'Devanagari-converted Amarakosha entries with Kanda.Varga.Verse citations.',
                csvKey: 'amarakosha_csv' as ExportArchiveKey,
                jsonKey: 'amarakosha_json' as ExportArchiveKey,
              },
              {
                title: `${langLabel} WordNet Processed Corpus`,
                count: `${manifest.wordnetMeaningsCount.toLocaleString()} senses · ${manifest.wordnetMcqsCount.toLocaleString()} MCQs`,
                desc: `Deduplicated ${langLabel} WordNet polysemous senses and synset MCQs.`,
                csvKey: 'wordnet_csv' as ExportArchiveKey,
                jsonKey: 'wordnet_json' as ExportArchiveKey,
              },
              {
                title:
                  isBnCorpus || isMrCorpus || isKnCorpus
                    ? 'Custom / Imported Glossaries'
                    : 'Custom / Imported Koshas',
                count: `${manifest.customMeaningsCount.toLocaleString()} senses · ${manifest.customMcqsCount.toLocaleString()} MCQs`,
                desc: 'Additional dictionaries and editorial sheets imported by admins.',
                csvKey: 'custom_csv' as ExportArchiveKey,
                jsonKey: 'custom_json' as ExportArchiveKey,
              },
            ] as const
          ).map((card) => (
            <div
              key={card.title}
              className="flex flex-col justify-between rounded-lg border border-slate-200 bg-[#F8FAFC] p-4 space-y-3"
            >
              <div className="space-y-1">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">{card.title}</h3>
                </div>
                <p className="font-mono-tabular text-xs font-medium text-[#1E40AF]">
                  {card.count}
                </p>
                <p className="text-xs leading-relaxed text-slate-600">{card.desc}</p>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleDownloadArchive(card.csvKey)}
                  className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 text-[#1E40AF]" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadArchive(card.jsonKey)}
                  className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 text-slate-600" />
                  JSON
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Import & Validate Panel */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-[#1E40AF]" />
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Import &amp; Validate Google Sheets / CSV
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setCsvText(
                isBnCorpus
                  ? SAMPLE_BENGALI_MCQ_CSV
                  : isMrCorpus
                  ? SAMPLE_MARATHI_MCQ_CSV
                  : isKnCorpus
                  ? SAMPLE_KANNADA_MCQ_CSV
                  : SAMPLE_MCQ_CSV
              );
              setStatusMessage(
                `Loaded sample ${langLabel} MCQ CSV template. Click "Validate Import" to test.`
              );
              setErrorMessage(null);
            }}
            className="text-xs font-medium text-[#1E40AF] hover:underline cursor-pointer"
          >
            Load Sample {langLabel} MCQ Template
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-2">
            <label htmlFor="gsheet-url" className="block text-xs font-medium text-slate-700">
              Google Sheets Link (Optional — public view link)
            </label>
            <input
              id="gsheet-url"
              type="url"
              value={sheetUrl}
              onChange={(e) => setSheetUrl(e.target.value)}
              placeholder="https://docs.google.com/spreadsheets/d/..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus:outline-none"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="csv-file" className="block text-xs font-medium text-slate-700">
              Or Upload Exported .CSV / .TSV / Kosha .TXT File
            </label>
            <label
              htmlFor="csv-file"
              className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              <Upload className="h-4 w-4" />
              Choose CSV / TSV / Kosha File
              <input
                id="csv-file"
                type="file"
                accept=".csv,.tsv,.txt,text/csv,text/plain"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
          </div>
        </div>

        <div className="space-y-2">
          <label htmlFor="csv-paste" className="block text-xs font-medium text-slate-700">
            Paste CSV or Google Sheets Tab-Separated Data
          </label>
          <textarea
            id="csv-paste"
            rows={4}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="Paste Word_Entries CSV rows or MCQ sheet rows here..."
            className="w-full rounded-lg border border-slate-300 p-3 font-mono-tabular text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#1E40AF] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={busy || (!csvText.trim() && !sheetUrl.trim())}
            onClick={handleValidate}
            className="rounded-lg bg-[#1E40AF] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            {busy ? 'Validating…' : 'Validate Import'}
          </button>

          {validation && validation.validRows > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={handlePublishImport}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Publish {validation.validRows} Validated Entries
            </button>
          )}
        </div>

        {/* Validation Preview */}
        {validation && (
          <div className="space-y-3 border-t border-slate-200 pt-4">
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
              <span>
                Detected Schema: <strong className="text-slate-900">{validation.sheetType}</strong>
              </span>
              <span className="font-mono-tabular">Valid: {validation.validRows}</span>
              <span className="font-mono-tabular">Skipped: {validation.skippedRows}</span>
              {typeof validation.duplicateRows === 'number' && validation.duplicateRows > 0 && (
                <span className="font-mono-tabular text-amber-700">
                  Duplicates Blocked: {validation.duplicateRows}
                </span>
              )}
              <span className="font-mono-tabular">Notices: {validation.issues.length}</span>
            </div>

            {validation.issues.length > 0 && (
              <ul className="max-h-32 overflow-y-auto space-y-1 rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                {validation.issues.map((iss, i) => (
                  <li key={`${iss.row}-${i}`}>
                    Row {iss.row} ({iss.field}): {iss.message}
                  </li>
                ))}
              </ul>
            )}

            {validation.previewMcqs.length > 0 && (
              <div className="overflow-x-auto rounded border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">MCQ ID</th>
                      <th className="px-3 py-2">Word</th>
                      <th className="px-3 py-2">{langLabel} Sentence</th>
                      <th className="px-3 py-2">Correct Meaning</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {validation.previewMcqs.map((q) => (
                      <tr key={q.mcq_id}>
                        <td className="px-3 py-2 font-mono-tabular">{q.mcq_id}</td>
                        <td className={`px-3 py-2 ${scriptFont}`}>{q.word}</td>
                        <td className={`px-3 py-2 ${scriptFont}`}>{q.sentence_sa}</td>
                        <td className="px-3 py-2">{q.options[q.correct_index]}</td>
                        <td className="px-3 py-2">{q.verification_status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {validation.previewMeanings.length > 0 && (
              <div className="overflow-x-auto rounded border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">ID</th>
                      <th className="px-3 py-2">Word</th>
                      <th className="px-3 py-2">Source</th>
                      <th className="px-3 py-2">English Gloss</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {validation.previewMeanings.slice(0, 12).map((m) => (
                      <tr key={m.id}>
                        <td className="px-3 py-2 font-mono-tabular">{m.entry_id}</td>
                        <td className={`px-3 py-2 ${scriptFont}`}>{m.headword}</td>
                        <td className="px-3 py-2">{m.source_name}</td>
                        <td className="px-3 py-2">{m.meaning_en}</td>
                        <td className="px-3 py-2">{m.verification_status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
