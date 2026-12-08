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
  CheckCircle2,
  Clock,
  Database,
  Download,
  Edit3,
  FileSpreadsheet,
  Save,
  Search,
  Trash2,
  Upload,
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
  MeaningRecord,
  SourceName,
  VerificationStatus,
  WordCorrectionRecord,
  WordCorrectionStatus,
} from '../../shared/types.js';
import { db, handleFirestoreError, OperationType } from '../firebase.js';
import { useAuth } from '../contexts/AuthContext.js';

export type SheetTab =
  | 'Corrections'
  | 'Review'
  | 'MCQs'
  | 'Words'
  | 'Meanings'
  | 'Sentences'
  | 'Explanations';

interface DatasetAdminScreenProps {
  dataset: EditorialDataset & { hydratedMcqs: HydratedMcq[] };
  onRefreshDataset: (next: EditorialDataset & { hydratedMcqs: HydratedMcq[] }) => void;
  initialTab?: SheetTab;
}

const SAMPLE_MCQ_CSV = `mcq_id,word_id,word,transliteration,target_word,sentence_sa,translation_en,option_a,option_b,option_c,option_d,correct_index,difficulty,source_name,source_ref,context_clue_sa,context_clue_en,grammatical_clue,why_correct,verification_status
Q103,W007,शास्त्र,śāstra,शास्त्रम्,सङ्गीतशास्त्रं सप्तस्वराणां नियमं वर्णयति।,Musicology describes the rules of the seven musical notes.,Branch of systematic science/art,Iron sword,Tax,Gambling die,0,Foundational,Sanskrit WordNet,6421,सङ्गीत- … सप्तस्वराणां नियमम्,music + rules of seven notes,Compound सङ्गीतशास्त्रम् denoting a systematic discipline.,Combined with सङ्गीत (music) and rules of the seven notes it denotes the discipline of musicology.,pending`;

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
  adminComment: string;
}

export function DatasetAdminScreen({
  dataset,
  onRefreshDataset,
  initialTab = 'Review',
}: DatasetAdminScreenProps) {
  const { user } = useAuth();
  const [activeSheet, setActiveSheet] = useState<SheetTab>(initialTab);
  const [reviewFilter, setReviewFilter] = useState<'all' | VerificationStatus>('all');
  const [correctionFilter, setCorrectionFilter] = useState<
    'pending' | 'accepted' | 'rejected' | 'all'
  >('pending');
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

  const verifiedMcqCount = dataset.mcqs.filter((q) => q.verification_status === 'verified').length;
  const pendingMcqCount = dataset.mcqs.filter((q) => q.verification_status === 'pending').length;
  const pendingCorrectionsCount = corrections.filter((c) => c.status === 'pending').length;

  const manifest = useMemo(() => buildAdminDatasetManifest(dataset), [dataset]);

  useEffect(() => {
    if (!user?.emailVerified) return;

    const q = query(collection(db, 'word_corrections'), limit(100));
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const loaded: WordCorrectionRecord[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          if (d && d.correction_id) {
            const createdVal =
              d.createdAt && typeof d.createdAt.toDate === 'function'
                ? d.createdAt.toDate().toISOString()
                : undefined;
            loaded.push({
              correction_id: String(d.correction_id),
              word_id: String(d.word_id ?? ''),
              meaning_id: String(d.meaning_id ?? ''),
              entry_id: String(d.entry_id ?? ''),
              word: String(d.word ?? ''),
              sourceName: String(d.sourceName ?? ''),
              sourceRef: String(d.sourceRef ?? ''),
              originalHeadword: String(d.originalHeadword ?? ''),
              originalMeaningEn: String(d.originalMeaningEn ?? ''),
              originalMeaningSa: String(d.originalMeaningSa ?? ''),
              originalExampleSa: String(d.originalExampleSa ?? ''),
              suggestedHeadword: String(d.suggestedHeadword ?? ''),
              suggestedMeaningEn: String(d.suggestedMeaningEn ?? ''),
              suggestedMeaningSa: String(d.suggestedMeaningSa ?? ''),
              suggestedExampleSa: String(d.suggestedExampleSa ?? ''),
              reason: String(d.reason ?? ''),
              submittedByUid: String(d.submittedByUid ?? ''),
              submittedByName: String(d.submittedByName ?? ''),
              submittedByEmail: String(d.submittedByEmail ?? ''),
              status: (d.status as WordCorrectionStatus) ?? 'pending',
              adminComment: typeof d.adminComment === 'string' ? d.adminComment : undefined,
              reviewedByUid: typeof d.reviewedByUid === 'string' ? d.reviewedByUid : undefined,
              reviewedByEmail:
                typeof d.reviewedByEmail === 'string' ? d.reviewedByEmail : undefined,
              createdAtIso: createdVal,
            });
          }
        });

        loaded.sort((a, b) => {
          if (a.status === 'pending' && b.status !== 'pending') return -1;
          if (a.status !== 'pending' && b.status === 'pending') return 1;
          return (b.createdAtIso ?? b.correction_id).localeCompare(
            a.createdAtIso ?? a.correction_id
          );
        });

        setCorrections(loaded);
        setCorrectionDrafts((prev) => {
          const next = { ...prev };
          for (const item of loaded) {
            if (!next[item.correction_id]) {
              next[item.correction_id] = {
                headword: item.suggestedHeadword,
                meaningEn: item.suggestedMeaningEn,
                meaningSa: item.suggestedMeaningSa,
                exampleSa: item.suggestedExampleSa,
                adminComment: item.adminComment ?? '',
              };
            }
          }
          return next;
        });
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'word_corrections');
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
        const resp = await fetch('/api/dataset/export?file=manifest', { headers });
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
  }, [user]);

  const saveProcessedSnapshot = async (targetDataset: EditorialDataset, note: string) => {
    if (!user || !user.email) return;
    setSavingSnapshot(true);
    try {
      const m = buildAdminDatasetManifest(targetDataset);
      const snapshotId = `SNAP_${Date.now()}`;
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
        note: note.slice(0, 300),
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
            note,
          },
          ...prev,
        ]);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `admin_snapshots/${snapshotId}`);
      }

      try {
        const headers = await getAuthHeaders();
        const resp = await fetch('/api/dataset/snapshot', { method: 'POST', headers });
        if (resp.ok) {
          const data = (await resp.json()) as { savedToDisk?: boolean };
          setServerArchiveSaved(Boolean(data.savedToDisk));
        }
      } catch {
        // Optional on read-only serverless hosting
      }

      setStatusMessage(
        `Saved processed dataset snapshot (${m.wordsCount.toLocaleString()} words, ${m.meaningsCount.toLocaleString()} meanings, ${m.mcqsCount.toLocaleString()} MCQs) for admin access.`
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
        body: JSON.stringify({ csvText, sheetUrl }),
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
    if (!validation || !user) return;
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
            payloadJson,
            updatedBy: user.uid,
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
            payloadJson,
            updatedBy: user.uid,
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
      onRefreshDataset({
        ...merged,
        hydratedMcqs: computeHydratedMcqs(merged, false),
      });
      await saveProcessedSnapshot(
        merged,
        `Auto-saved after publishing ${validation.validRows} imported entries.`
      );
      setStatusMessage(
        `Published ${validation.validRows} entries and updated saved admin dataset archives.`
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
    if (!user) return;
    setErrorMessage(null);
    const overrideId = sanitizeOverrideDocId(`${targetType}__${targetId}`);
    const path = `editorial_overrides/${overrideId}`;
    try {
      try {
        await setDoc(doc(db, 'editorial_overrides', overrideId), {
          override_id: overrideId,
          kind: 'review_status',
          targetType,
          targetId,
          status,
          comment: `Status updated to ${status}.`,
          updatedBy: user.uid,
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
          body: JSON.stringify({ targetType, targetId, status }),
        });
      } catch {
        // Optional server mirror
      }

      const updated = applyVerificationStatusUpdate(dataset, targetType, targetId, status);
      onRefreshDataset({
        ...updated,
        hydratedMcqs: computeHydratedMcqs(updated, false),
      });
      setStatusMessage(`Updated ${targetId} status to "${status}".`);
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
          adminComment: '',
        }),
        [field]: value,
      },
    }));
  };

  const handleAcceptCorrection = async (c: WordCorrectionRecord) => {
    if (!user || !user.email) return;
    const draft = correctionDrafts[c.correction_id] ?? {
      headword: c.suggestedHeadword,
      meaningEn: c.suggestedMeaningEn,
      meaningSa: c.suggestedMeaningSa,
      exampleSa: c.suggestedExampleSa,
      adminComment: c.adminComment ?? '',
    };

    const finalHeadword = draft.headword.trim().slice(0, 120);
    const finalMeaningEn = draft.meaningEn.trim().slice(0, 500);
    const finalMeaningSa = draft.meaningSa.trim().slice(0, 500);
    const finalExampleSa = draft.exampleSa.trim().slice(0, 600);
    const adminComment = draft.adminComment.trim().slice(0, 500);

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

    try {
      const overrideId = sanitizeOverrideDocId(`meaning_entry__${updatedMeaning.id}`);
      const batch = writeBatch(db);
      batch.update(doc(db, 'word_corrections', c.correction_id), {
        suggestedHeadword: finalHeadword,
        suggestedMeaningEn: finalMeaningEn,
        suggestedMeaningSa: finalMeaningSa,
        suggestedExampleSa: finalExampleSa,
        status: nextStatus,
        adminComment,
        reviewedByUid: user.uid,
        reviewedByEmail: user.email,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'editorial_overrides', overrideId), {
        override_id: overrideId,
        kind: 'meaning_entry',
        targetType: 'meaning',
        targetId: updatedMeaning.id.slice(0, 128),
        status: 'verified',
        payloadJson,
        updatedBy: user.uid,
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
          body: JSON.stringify({ meanings: [updatedMeaning], mcqs: [] }),
        });
      } catch {
        // Optional Express archive mirror
      }

      const merged = mergeImportedEntries(dataset, { meanings: [updatedMeaning], mcqs: [] });
      onRefreshDataset({
        ...merged,
        hydratedMcqs: computeHydratedMcqs(merged, false),
      });

      setStatusMessage(
        `${edited ? 'Edited & accepted' : 'Accepted'} correction for "${finalHeadword}" (${c.entry_id}) and updated the live dictionary.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to apply correction.');
    } finally {
      setCorrectionBusyId(null);
    }
  };

  const handleRejectCorrection = async (c: WordCorrectionRecord) => {
    if (!user || !user.email) return;
    const draft = correctionDrafts[c.correction_id];
    const adminComment = (draft?.adminComment ?? c.adminComment ?? '').trim().slice(0, 500);

    setCorrectionBusyId(c.correction_id);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await updateDoc(doc(db, 'word_corrections', c.correction_id), {
        status: 'rejected',
        adminComment,
        reviewedByUid: user.uid,
        reviewedByEmail: user.email,
        updatedAt: serverTimestamp(),
      });
      setStatusMessage(`Rejected correction for "${c.word}" (${c.entry_id}).`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `word_corrections/${c.correction_id}`);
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
      handleFirestoreError(err, OperationType.DELETE, `word_corrections/${c.correction_id}`);
    } finally {
      setCorrectionBusyId(null);
    }
  };

  const handleDownloadArchive = (key: ExportArchiveKey) => {
    const file = generateExportFile(dataset, key);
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

  const filteredCorrections = useMemo(() => {
    return corrections.filter((c) => {
      if (correctionFilter === 'pending' && c.status !== 'pending') return false;
      if (
        correctionFilter === 'accepted' &&
        c.status !== 'accepted' &&
        c.status !== 'edited_accepted'
      ) {
        return false;
      }
      if (correctionFilter === 'rejected' && c.status !== 'rejected') return false;
      if (!searchLower) return true;
      return (
        c.word.includes(searchLower) ||
        c.entry_id.toLowerCase().includes(searchLower) ||
        c.submittedByEmail.toLowerCase().includes(searchLower) ||
        c.suggestedMeaningEn.toLowerCase().includes(searchLower) ||
        c.reason.toLowerCase().includes(searchLower)
      );
    });
  }, [corrections, correctionFilter, searchLower]);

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

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">
            6-Sheet Editorial Architecture · Only Verified MCQs Shown to Learners
          </p>
          <h1 className="font-display text-2xl font-semibold text-slate-900 sm:text-3xl">
            Dataset Management (Admin)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Import and validate Google Sheets / CSV data, inspect all 6 relational sheets, and
            approve entries for Context Detective.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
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
          <p className="text-xs text-slate-500">Words Sheet</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-slate-900">
            {dataset.words.length.toLocaleString()}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Meanings Sheet</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-slate-900">
            {dataset.meanings.length.toLocaleString()}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Verified Quiz MCQs</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-emerald-700">
            {verifiedMcqCount.toLocaleString()}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Pending Review</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-amber-700">
            {pendingMcqCount.toLocaleString()}
          </p>
        </div>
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
                    Server archive synced in server/runtime-data/admin-archives/.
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
                desc: 'All unique canonical Sanskrit stems, IAST, and grammar notes.',
                csvKey: 'words_csv' as ExportArchiveKey,
                jsonKey: 'words_json' as ExportArchiveKey,
              },
              {
                title: 'Meanings / Senses Lexicon',
                count: `${manifest.meaningsCount.toLocaleString()} senses`,
                desc: 'Every source-cited meaning across Amarakosha, WordNet, and imports.',
                csvKey: 'meanings_csv' as ExportArchiveKey,
                jsonKey: 'meanings_json' as ExportArchiveKey,
              },
              {
                title: 'Contextual Sentences',
                count: `${manifest.sentencesCount.toLocaleString()} sentences`,
                desc: 'Sanskrit context sentences with English translations and clue notes.',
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
                title: 'Amarakosha Processed Corpus',
                count: `${manifest.amarakoshaMeaningsCount.toLocaleString()} senses · ${manifest.amarakoshaMcqsCount.toLocaleString()} MCQs`,
                desc: 'Devanagari-converted Amarakosha entries with Kanda.Varga.Verse citations.',
                csvKey: 'amarakosha_csv' as ExportArchiveKey,
                jsonKey: 'amarakosha_json' as ExportArchiveKey,
              },
              {
                title: 'Sanskrit WordNet Processed Corpus',
                count: `${manifest.wordnetMeaningsCount.toLocaleString()} senses · ${manifest.wordnetMcqsCount.toLocaleString()} MCQs`,
                desc: 'Deduplicated Sanskrit WordNet polysemous senses and synset MCQs.',
                csvKey: 'wordnet_csv' as ExportArchiveKey,
                jsonKey: 'wordnet_json' as ExportArchiveKey,
              },
              {
                title: 'Custom / Imported Koshas',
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
              Import & Validate Google Sheets / CSV
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setCsvText(SAMPLE_MCQ_CSV);
              setStatusMessage('Loaded sample MCQ CSV template. Click "Validate Import" to test.');
              setErrorMessage(null);
            }}
            className="text-xs font-medium text-[#1E40AF] hover:underline cursor-pointer"
          >
            Load Sample MCQ Template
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
                      <th className="px-3 py-2">Sanskrit Sentence</th>
                      <th className="px-3 py-2">Correct Meaning</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {validation.previewMcqs.map((q) => (
                      <tr key={q.mcq_id}>
                        <td className="px-3 py-2 font-mono-tabular">{q.mcq_id}</td>
                        <td className="px-3 py-2 font-sa">{q.word}</td>
                        <td className="px-3 py-2 font-sa">{q.sentence_sa}</td>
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
                        <td className="px-3 py-2 font-sa">{m.headword}</td>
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

      {/* 6-Sheet Relational Inspector + User Word Corrections */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                'Corrections',
                'Review',
                'MCQs',
                'Words',
                'Meanings',
                'Sentences',
                'Explanations',
              ] as SheetTab[]
            ).map((tab) => (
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
                <span>{tab === 'Corrections' ? 'Word Corrections' : tab}</span>
                {tab === 'Corrections' && pendingCorrectionsCount > 0 && (
                  <span className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-amber-900">
                    {pendingCorrectionsCount}
                  </span>
                )}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-52">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={sheetSearch}
                onChange={(e) => {
                  setSheetSearch(e.target.value);
                  setRowLimit(40);
                }}
                placeholder="Filter rows…"
                aria-label="Filter sheet rows"
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus:outline-none"
              />
            </div>

            {activeSheet === 'Corrections' && (
              <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {(['pending', 'accepted', 'rejected', 'all'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setCorrectionFilter(st)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      correctionFilter === st
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st === 'all' ? 'All' : st.charAt(0).toUpperCase() + st.slice(1)}
                  </button>
                ))}
              </div>
            )}

            {(activeSheet === 'Review' || activeSheet === 'MCQs') && (
              <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {(['all', 'pending', 'verified', 'needs_revision'] as const).map((st) => (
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

        {activeSheet === 'Corrections' && (
          <div className="space-y-4">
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

            {filteredCorrections.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                No {correctionFilter === 'all' ? '' : `${correctionFilter} `}user word corrections
                match your filter.
              </div>
            ) : (
              <div className="space-y-4">
                {filteredCorrections.slice(0, rowLimit).map((c) => {
                  const draft = correctionDrafts[c.correction_id] ?? {
                    headword: c.suggestedHeadword,
                    meaningEn: c.suggestedMeaningEn,
                    meaningSa: c.suggestedMeaningSa,
                    exampleSa: c.suggestedExampleSa,
                    adminComment: c.adminComment ?? '',
                  };
                  const isBusy = correctionBusyId === c.correction_id;
                  const isEdited =
                    draft.headword.trim() !== c.suggestedHeadword ||
                    draft.meaningEn.trim() !== c.suggestedMeaningEn ||
                    draft.meaningSa.trim() !== c.suggestedMeaningSa ||
                    draft.exampleSa.trim() !== c.suggestedExampleSa;

                  return (
                    <article
                      key={c.correction_id}
                      className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-sa text-lg font-semibold text-slate-900">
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
                          <p className="text-xs text-slate-600">
                            Submitted by{' '}
                            <span className="font-medium text-slate-800">{c.submittedByName}</span>{' '}
                            ({c.submittedByEmail})
                          </p>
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
                              {c.status === 'edited_accepted' ? 'Edited & Accepted' : 'Accepted'}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-slate-700">
                        <span className="font-semibold text-slate-900">Contributor Reason: </span>
                        {c.reason}
                      </div>

                      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                        {/* Original Entry */}
                        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                            Original Entry
                          </p>
                          <div className="space-y-1.5 text-xs">
                            <div>
                              <span className="text-slate-500">Headword: </span>
                              <span className="font-sa font-medium text-slate-900">
                                {c.originalHeadword}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500">English Meaning: </span>
                              <span className="text-slate-900">{c.originalMeaningEn}</span>
                            </div>
                            <div>
                              <span className="text-slate-500">Sanskrit Gloss: </span>
                              <span className="font-sa text-slate-800">
                                {c.originalMeaningSa || '—'}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500">Example: </span>
                              <span className="font-sa text-slate-800">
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
                                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-sa text-xs text-slate-900 focus:border-[#1E40AF] focus:outline-none"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="block text-[11px] font-medium text-slate-700">
                                Sanskrit Gloss
                              </label>
                              <input
                                type="text"
                                value={draft.meaningSa}
                                onChange={(e) =>
                                  updateDraftField(c.correction_id, 'meaningSa', e.target.value)
                                }
                                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-sa text-xs text-slate-900 focus:border-[#1E40AF] focus:outline-none"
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
                              Example Sanskrit Sentence
                            </label>
                            <input
                              type="text"
                              value={draft.exampleSa}
                              onChange={(e) =>
                                updateDraftField(c.correction_id, 'exampleSa', e.target.value)
                              }
                              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-sa text-xs text-slate-900 focus:border-[#1E40AF] focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col gap-3 border-t border-slate-100 pt-3 sm:flex-row sm:items-end sm:justify-between">
                        <div className="flex-1 space-y-1">
                          <label className="block text-[11px] font-medium text-slate-700">
                            Admin Decision Note (optional, shown to contributor)
                          </label>
                          <input
                            type="text"
                            value={draft.adminComment}
                            onChange={(e) =>
                              updateDraftField(c.correction_id, 'adminComment', e.target.value)
                            }
                            placeholder="Optional note explaining acceptance, edits, or rejection…"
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
                            {isEdited ? 'Save Edits & Accept' : 'Accept Correction'}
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

        {/* Sheet Tables */}
        {activeSheet !== 'Corrections' && (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          {(activeSheet === 'Review' || activeSheet === 'MCQs') && (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3">MCQ ID</th>
                  <th className="px-4 py-3">Word</th>
                  <th className="px-4 py-3">Sentence & Correct Sense</th>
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
                    <td className="px-4 py-3 font-sa text-sm font-semibold text-slate-900">
                      {q.word}
                    </td>
                    <td className="px-4 py-3 max-w-md space-y-1">
                      <p className="font-sa text-sm text-slate-900">{q.sentence_sa}</p>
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
                            onClick={() => handleUpdateReview('mcq', q.mcq_id, 'verified')}
                            className="rounded bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer"
                          >
                            Approve
                          </button>
                        )}
                        {q.verification_status !== 'pending' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateReview('mcq', q.mcq_id, 'pending')}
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
                    <td className="px-4 py-3 font-sa text-base font-semibold">{w.word}</td>
                    <td className="px-4 py-3">{w.transliteration}</td>
                    <td className="px-4 py-3 font-sa">{w.grammar_note}</td>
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
                  <th className="px-4 py-3">Source & Ref</th>
                  <th className="px-4 py-3">Headword</th>
                  <th className="px-4 py-3">English Meaning</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMeanings.slice(0, rowLimit).map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-3 font-mono-tabular">
                      {m.word_id} · {m.entry_id}
                    </td>
                    <td className="px-4 py-3">
                      {m.source_name} ({m.source_ref})
                    </td>
                    <td className="px-4 py-3 font-sa text-sm font-medium">{m.headword}</td>
                    <td className="px-4 py-3 text-slate-700">{m.meaning_en}</td>
                    <td className="px-4 py-3">{m.verification_status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeSheet === 'Sentences' && (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3">Sentence ID</th>
                  <th className="px-4 py-3">Word ID</th>
                  <th className="px-4 py-3">Sanskrit Sentence</th>
                  <th className="px-4 py-3">English Translation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSentences.slice(0, rowLimit).map((s) => (
                  <tr key={s.sentence_id}>
                    <td className="px-4 py-3 font-mono-tabular">{s.sentence_id}</td>
                    <td className="px-4 py-3 font-mono-tabular">{s.word_id}</td>
                    <td className="px-4 py-3 font-sa text-sm">{s.sentence_sa}</td>
                    <td className="px-4 py-3 text-slate-600">{s.translation_en}</td>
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
                    <td className="px-4 py-3 font-sa">{e.context_clue_sa}</td>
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
          : activeSheet === 'Review' || activeSheet === 'MCQs'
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
    </div>
  );
}
