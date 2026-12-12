import {
  deduplicateEditorialDataset,
  deduplicateMeanings,
  deduplicateMcqs,
  resolveCanonicalWordId,
} from '../dedupe.js';
import type {
  EditorialDataset,
  ExplanationRecord,
  HydratedMcq,
  MeaningRecord,
  McqRecord,
  ReviewRecord,
  SentenceRecord,
  VerificationStatus,
  WordRecord,
} from '../types.js';
import { hydrateMcq, RAW_MCQS_BATCH_1 } from './mcqsBatch1.js';
import { RAW_MCQS_BATCH_2 } from './mcqsBatch2.js';
import { CORE_WORDS, loadInitialMeaningsFromBundle } from './wordsAndMeanings.js';

export interface FullEditorialDataset extends EditorialDataset {
  hydratedMcqs: HydratedMcq[];
}

export function buildInitialEditorialDataset(): EditorialDataset {
  const words: WordRecord[] = [...CORE_WORDS];
  const meanings: MeaningRecord[] = loadInitialMeaningsFromBundle();
  const hydratedAll: HydratedMcq[] = [
    ...RAW_MCQS_BATCH_1.map(hydrateMcq),
    ...RAW_MCQS_BATCH_2.map(hydrateMcq),
  ];

  const sentences: SentenceRecord[] = hydratedAll.map((m) => ({
    sentence_id: m.sentence_id,
    word_id: m.word_id,
    target_word: m.target_word,
    sentence_sa: m.sentence_sa,
    translation_en: m.translation_en,
    meaning_ref: m.meaning_ref,
    source_name: m.source_name === 'Other' ? 'Amarakosha' : m.source_name,
    source_ref: m.source_ref,
    context_clue_sa: m.explanation.context_clue_sa,
    context_clue_en: m.explanation.context_clue_en,
    grammatical_clue: m.explanation.grammatical_clue,
  }));

  const mcqs: McqRecord[] = hydratedAll.map(
    ({ explanation: _e, word: _w, transliteration: _t, ...rest }) => rest
  );

  const explanations: ExplanationRecord[] = hydratedAll.map((m) => m.explanation);

  const reviews: ReviewRecord[] = hydratedAll.map((m, idx) => ({
    review_id: `R${String(idx + 1).padStart(3, '0')}`,
    target_type: 'mcq',
    target_id: m.mcq_id,
    verification_status: m.verification_status,
    reviewer:
      m.verification_status === 'verified'
        ? 'Editorial Board (Yask / Sandarbha)'
        : 'Pending Reviewer',
    comment:
      m.verification_status === 'verified'
        ? `Verified against ${m.source_name} (${m.source_ref}).`
        : 'Awaiting contextual review before publishing to learner quiz bank.',
    updated_at: '2026-12-01T10:00:00Z',
  }));

  return { words, meanings, sentences, mcqs, explanations, reviews };
}

export function computeHydratedMcqs(
  ds: EditorialDataset,
  onlyVerified = false
): HydratedMcq[] {
  const wordMap = new Map(ds.words.map((w) => [w.word_id, w]));
  const expMap = new Map(ds.explanations.map((e) => [e.mcq_id, e]));

  const filtered = onlyVerified
    ? ds.mcqs.filter((m) => m.verification_status === 'verified')
    : ds.mcqs;

  const unique = deduplicateMcqs(filtered);

  return unique.map((m) => {
    const w = wordMap.get(m.word_id);
    const exp = expMap.get(m.mcq_id) ?? {
      explanation_id: `E-${m.mcq_id}`,
      mcq_id: m.mcq_id,
      context_clue_sa: m.sentence_sa,
      context_clue_en: 'Contextual clues in the sentence.',
      grammatical_clue: 'Grammatical agreement in context.',
      why_correct: `Selected sense matches ${m.source_name} (${m.source_ref}).`,
      why_wrong: [
        'Option A evaluation.',
        'Option B evaluation.',
        'Option C evaluation.',
        'Option D evaluation.',
      ] as [string, string, string, string],
    };
    return {
      ...m,
      word: w?.word ?? m.target_word,
      transliteration: w?.transliteration ?? '',
      explanation: exp,
    };
  });
}

export function buildFullEditorialDataset(): FullEditorialDataset {
  const ds = buildInitialEditorialDataset();
  return {
    ...ds,
    hydratedMcqs: computeHydratedMcqs(ds, false),
  };
}

export function applyVerificationStatusUpdate(
  ds: EditorialDataset,
  targetType: 'meaning' | 'mcq',
  targetId: string,
  status: VerificationStatus,
  comment?: string,
  reviewerName?: string,
  updatedAt?: string
): EditorialDataset {
  const next: EditorialDataset = {
    ...ds,
    mcqs: [...ds.mcqs],
    meanings: [...ds.meanings],
    reviews: [...ds.reviews],
  };

  if (targetType === 'mcq') {
    next.mcqs = next.mcqs.map((m) =>
      m.mcq_id === targetId ? { ...m, verification_status: status } : m
    );
  } else {
    next.meanings = next.meanings.map((m) =>
      m.id === targetId ? { ...m, verification_status: status } : m
    );
  }

  const effectiveTimestamp = updatedAt || new Date().toISOString();
  const existingIdx = next.reviews.findIndex(
    (r) => r.target_type === targetType && r.target_id === targetId
  );
  if (existingIdx !== -1) {
    const existing = next.reviews[existingIdx];
    next.reviews[existingIdx] = {
      ...existing,
      verification_status: status,
      reviewer: reviewerName || existing.reviewer || 'Admin Reviewer',
      comment: comment !== undefined ? comment : existing.comment,
      updated_at: effectiveTimestamp,
    };
  } else {
    next.reviews.unshift({
      review_id: `R${String(next.reviews.length + 1).padStart(3, '0')}`,
      target_type: targetType,
      target_id: targetId,
      verification_status: status,
      reviewer: reviewerName || 'Admin Reviewer',
      comment: comment ?? `Status updated to ${status}.`,
      updated_at: effectiveTimestamp,
    });
  }

  return next;
}

export function mergeImportedEntries(
  ds: EditorialDataset,
  payload: { meanings?: MeaningRecord[]; mcqs?: HydratedMcq[] }
): EditorialDataset {
  const next: EditorialDataset = {
    words: [...ds.words],
    meanings: [...ds.meanings],
    sentences: [...ds.sentences],
    mcqs: [...ds.mcqs],
    explanations: [...ds.explanations],
    reviews: [...ds.reviews],
  };

  const extraAllocated = new Map<string, WordRecord>();

  if (payload.meanings && payload.meanings.length > 0) {
    const existingIds = new Set(next.meanings.map((m) => m.id));

    for (const rawMeaning of payload.meanings) {
      const resolved = resolveCanonicalWordId(
        rawMeaning.word_id,
        rawMeaning.word || rawMeaning.headword,
        next.words,
        extraAllocated
      );
      if (resolved.created) {
        next.words.push(resolved.created);
      }

      const m: MeaningRecord = {
        ...rawMeaning,
        word_id: resolved.wordId,
        word: resolved.word,
      };

      if (existingIds.has(m.id)) {
        next.meanings = next.meanings.map((item) => (item.id === m.id ? m : item));
      } else {
        next.meanings.push(m);
        existingIds.add(m.id);
      }
    }
    next.meanings = deduplicateMeanings(next.meanings);
  }

  if (payload.mcqs && payload.mcqs.length > 0) {
    const existingMcqIds = new Set(next.mcqs.map((q) => q.mcq_id));

    for (const rawHydrated of payload.mcqs) {
      const resolved = resolveCanonicalWordId(
        rawHydrated.word_id,
        rawHydrated.word || rawHydrated.target_word,
        next.words,
        extraAllocated
      );
      if (resolved.created) {
        next.words.push(resolved.created);
      }

      const h: HydratedMcq = {
        ...rawHydrated,
        word_id: resolved.wordId,
        word: resolved.word,
      };

      const { explanation, word: _w, transliteration: _t, ...mcqOnly } = h;

      if (existingMcqIds.has(h.mcq_id)) {
        next.mcqs = next.mcqs.map((q) => (q.mcq_id === h.mcq_id ? mcqOnly : q));
        next.explanations = next.explanations.map((e) =>
          e.mcq_id === h.mcq_id ? explanation : e
        );
        const updatedSentence: SentenceRecord = {
          sentence_id: h.sentence_id,
          word_id: h.word_id,
          target_word: h.target_word,
          sentence_sa: h.sentence_sa,
          translation_en: h.translation_en,
          meaning_ref: h.meaning_ref,
          source_name: h.source_name,
          source_ref: h.source_ref,
          context_clue_sa: explanation.context_clue_sa,
          context_clue_en: explanation.context_clue_en,
          grammatical_clue: explanation.grammatical_clue,
        };
        const hasSentence = next.sentences.some((s) => s.sentence_id === h.sentence_id);
        next.sentences = hasSentence
          ? next.sentences.map((s) => (s.sentence_id === h.sentence_id ? updatedSentence : s))
          : [...next.sentences, updatedSentence];
      } else {
        next.mcqs.push(mcqOnly);
        next.explanations.push(explanation);
        next.sentences.push({
          sentence_id: h.sentence_id,
          word_id: h.word_id,
          target_word: h.target_word,
          sentence_sa: h.sentence_sa,
          translation_en: h.translation_en,
          meaning_ref: h.meaning_ref,
          source_name: h.source_name,
          source_ref: h.source_ref,
          context_clue_sa: explanation.context_clue_sa,
          context_clue_en: explanation.context_clue_en,
          grammatical_clue: explanation.grammatical_clue,
        });
        next.reviews.push({
          review_id: `R${String(next.reviews.length + 1).padStart(3, '0')}`,
          target_type: 'mcq',
          target_id: h.mcq_id,
          verification_status: h.verification_status,
          reviewer: 'Imported Sheet',
          comment: 'Imported via Dataset Management.',
          updated_at: new Date().toISOString(),
        });
        existingMcqIds.add(h.mcq_id);
      }
    }
  }

  return deduplicateEditorialDataset(next);
}

export function mergeEditorialDatasets(
  base: EditorialDataset,
  incoming: Partial<EditorialDataset>
): EditorialDataset {
  const existingWordIds = new Set(base.words.map((w) => w.word_id));
  const mergedWords = [...base.words];
  for (const w of incoming.words ?? []) {
    if (!existingWordIds.has(w.word_id)) {
      existingWordIds.add(w.word_id);
      mergedWords.push(w);
    }
  }

  const existingMeaningById = new Map(base.meanings.map((m) => [m.id, m]));
  for (const m of incoming.meanings ?? []) {
    existingMeaningById.set(m.id, m);
  }

  const existingMcqById = new Map(base.mcqs.map((q) => [q.mcq_id, q]));
  for (const q of incoming.mcqs ?? []) {
    existingMcqById.set(q.mcq_id, q);
  }

  const existingSentenceById = new Map(base.sentences.map((s) => [s.sentence_id, s]));
  for (const s of incoming.sentences ?? []) {
    existingSentenceById.set(s.sentence_id, s);
  }

  const existingExpById = new Map(base.explanations.map((e) => [e.mcq_id, e]));
  for (const e of incoming.explanations ?? []) {
    existingExpById.set(e.mcq_id, e);
  }

  const existingRevById = new Map(base.reviews.map((r) => [`${r.target_type}:${r.target_id}`, r]));
  for (const r of incoming.reviews ?? []) {
    existingRevById.set(`${r.target_type}:${r.target_id}`, r);
  }

  return deduplicateEditorialDataset({
    words: mergedWords,
    meanings: Array.from(existingMeaningById.values()),
    sentences: Array.from(existingSentenceById.values()),
    mcqs: Array.from(existingMcqById.values()),
    explanations: Array.from(existingExpById.values()),
    reviews: Array.from(existingRevById.values()),
  });
}

export interface EditorialOverrideRecord {
  override_id: string;
  kind: 'review_status' | 'mcq_entry' | 'meaning_entry';
  targetType: 'mcq' | 'meaning';
  targetId: string;
  status: VerificationStatus;
  comment?: string;
  payloadJson?: string;
  updatedBy?: string;
  reviewerEmail?: string;
  updatedAt?: string;
}

export function sanitizeOverrideDocId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) || 'override_entry';
}

export function applyEditorialOverrides(
  base: EditorialDataset,
  overrides: EditorialOverrideRecord[]
): EditorialDataset {
  if (!overrides || overrides.length === 0) return base;

  const meanings: MeaningRecord[] = [];
  const mcqs: HydratedMcq[] = [];
  const statusUpdates: EditorialOverrideRecord[] = [];
  const entryReviewRecords: EditorialOverrideRecord[] = [];

  for (const ov of overrides) {
    if (ov.kind === 'meaning_entry' && ov.payloadJson) {
      try {
        const parsed = JSON.parse(ov.payloadJson) as MeaningRecord;
        if (parsed && parsed.id && parsed.word_id) {
          meanings.push({ ...parsed, verification_status: ov.status });
          if (ov.reviewerEmail || ov.comment) {
            entryReviewRecords.push(ov);
          }
        }
      } catch {
        // Ignore malformed payload
      }
    } else if (ov.kind === 'mcq_entry' && ov.payloadJson) {
      try {
        const parsed = JSON.parse(ov.payloadJson) as HydratedMcq;
        if (parsed && parsed.mcq_id && parsed.sentence_sa) {
          mcqs.push({ ...parsed, verification_status: ov.status });
          if (ov.reviewerEmail || ov.comment) {
            entryReviewRecords.push(ov);
          }
        }
      } catch {
        // Ignore malformed payload
      }
    } else if (ov.kind === 'review_status') {
      statusUpdates.push(ov);
    }
  }

  let current = base;
  if (meanings.length > 0 || mcqs.length > 0) {
    current = mergeImportedEntries(current, { meanings, mcqs });
  }

  for (const ov of [...entryReviewRecords, ...statusUpdates]) {
    current = applyVerificationStatusUpdate(
      current,
      ov.targetType,
      ov.targetId,
      ov.status,
      ov.comment,
      ov.reviewerEmail || ov.updatedBy,
      ov.updatedAt
    );
  }

  return current;
}
