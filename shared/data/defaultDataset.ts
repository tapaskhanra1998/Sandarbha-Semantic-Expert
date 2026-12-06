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

  return ds.mcqs
    .filter((m) => (onlyVerified ? m.verification_status === 'verified' : true))
    .map((m) => {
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
  comment?: string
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

  const existingIdx = next.reviews.findIndex(
    (r) => r.target_type === targetType && r.target_id === targetId
  );
  if (existingIdx !== -1) {
    const existing = next.reviews[existingIdx];
    next.reviews[existingIdx] = {
      ...existing,
      verification_status: status,
      comment: comment !== undefined ? comment : existing.comment,
      updated_at: new Date().toISOString(),
    };
  } else {
    next.reviews.unshift({
      review_id: `R${String(next.reviews.length + 1).padStart(3, '0')}`,
      target_type: targetType,
      target_id: targetId,
      verification_status: status,
      reviewer: 'Admin Reviewer',
      comment: comment ?? `Status updated to ${status}.`,
      updated_at: new Date().toISOString(),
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

  if (payload.meanings && payload.meanings.length > 0) {
    const existingIds = new Set(next.meanings.map((m) => m.id));
    const existingWordIds = new Set(next.words.map((w) => w.word_id));

    for (const m of payload.meanings) {
      if (!existingWordIds.has(m.word_id)) {
        next.words.push({
          word_id: m.word_id,
          word: m.word,
          transliteration: m.word_id,
          grammar_note: m.headword,
          summary_en: `Imported lexical entry for ${m.word}.`,
        });
        existingWordIds.add(m.word_id);
      }
      if (existingIds.has(m.id)) {
        next.meanings = next.meanings.map((item) => (item.id === m.id ? m : item));
      } else {
        next.meanings.push(m);
        existingIds.add(m.id);
      }
    }
  }

  if (payload.mcqs && payload.mcqs.length > 0) {
    const existingMcqIds = new Set(next.mcqs.map((q) => q.mcq_id));
    const existingWordIds = new Set(next.words.map((w) => w.word_id));

    for (const h of payload.mcqs) {
      if (!existingWordIds.has(h.word_id)) {
        next.words.push({
          word_id: h.word_id,
          word: h.word,
          transliteration: h.transliteration || h.word_id,
          grammar_note: h.target_word,
          summary_en: `Imported word entry for ${h.word}.`,
        });
        existingWordIds.add(h.word_id);
      }

      const { explanation, word: _w, transliteration: _t, ...mcqOnly } = h;

      if (existingMcqIds.has(h.mcq_id)) {
        next.mcqs = next.mcqs.map((q) => (q.mcq_id === h.mcq_id ? mcqOnly : q));
        next.explanations = next.explanations.map((e) =>
          e.mcq_id === h.mcq_id ? explanation : e
        );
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

  return next;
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

  for (const ov of overrides) {
    if (ov.kind === 'meaning_entry' && ov.payloadJson) {
      try {
        const parsed = JSON.parse(ov.payloadJson) as MeaningRecord;
        if (parsed && parsed.id && parsed.word_id) {
          meanings.push({ ...parsed, verification_status: ov.status });
        }
      } catch {
        // Ignore malformed payload
      }
    } else if (ov.kind === 'mcq_entry' && ov.payloadJson) {
      try {
        const parsed = JSON.parse(ov.payloadJson) as HydratedMcq;
        if (parsed && parsed.mcq_id && parsed.sentence_sa) {
          mcqs.push({ ...parsed, verification_status: ov.status });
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

  for (const upd of statusUpdates) {
    current = applyVerificationStatusUpdate(
      current,
      upd.targetType,
      upd.targetId,
      upd.status,
      upd.comment
    );
  }

  return current;
}
