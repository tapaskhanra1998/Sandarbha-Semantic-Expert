import fs from 'node:fs';
import path from 'node:path';
import type {
  EditorialDataset,
  ExplanationRecord,
  HydratedMcq,
  LearnerAttempt,
  MeaningRecord,
  McqRecord,
  ReviewRecord,
  SentenceRecord,
  VerificationStatus,
  WordRecord,
} from '../../shared/types.js';
import { hydrateMcq, RAW_MCQS_BATCH_1 } from './mcqsBatch1.js';
import { RAW_MCQS_BATCH_2 } from './mcqsBatch2.js';
import { CORE_WORDS, loadInitialMeaningsFromCsv } from './wordsAndMeanings.js';

const DATA_DIR = path.resolve(process.cwd(), 'server/runtime-data');
const EDITORIAL_FILE = path.join(DATA_DIR, 'editorial-dataset.json');
const PROGRESS_FILE = path.join(DATA_DIR, 'learner-attempts.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function buildInitialEditorialDataset(): EditorialDataset {
  const words: WordRecord[] = [...CORE_WORDS];
  const meanings: MeaningRecord[] = loadInitialMeaningsFromCsv();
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

  const mcqs: McqRecord[] = hydratedAll.map(({ explanation: _e, word: _w, transliteration: _t, ...rest }) => rest);

  const explanations: ExplanationRecord[] = hydratedAll.map((m) => m.explanation);

  const reviews: ReviewRecord[] = hydratedAll.map((m, idx) => ({
    review_id: `R${String(idx + 1).padStart(3, '0')}`,
    target_type: 'mcq',
    target_id: m.mcq_id,
    verification_status: m.verification_status,
    reviewer: m.verification_status === 'verified' ? 'Editorial Board (Yask / Sandarbha)' : 'Pending Reviewer',
    comment:
      m.verification_status === 'verified'
        ? `Verified against ${m.source_name} (${m.source_ref}).`
        : 'Awaiting contextual review before publishing to learner quiz bank.',
    updated_at: '2026-12-01T10:00:00Z',
  }));

  return { words, meanings, sentences, mcqs, explanations, reviews };
}

let cachedDataset: EditorialDataset | null = null;
let cachedAttempts: LearnerAttempt[] | null = null;

export function getEditorialDataset(): EditorialDataset {
  if (cachedDataset) return cachedDataset;

  ensureDataDir();
  if (fs.existsSync(EDITORIAL_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(EDITORIAL_FILE, 'utf-8')) as EditorialDataset;
      if (parsed && Array.isArray(parsed.mcqs) && parsed.mcqs.length > 0) {
        cachedDataset = parsed;
        return cachedDataset;
      }
    } catch {
      // Rebuild cleanly if corrupted
    }
  }

  cachedDataset = buildInitialEditorialDataset();
  fs.writeFileSync(EDITORIAL_FILE, JSON.stringify(cachedDataset, null, 2), 'utf-8');
  return cachedDataset;
}

export function saveEditorialDataset(next: EditorialDataset): EditorialDataset {
  ensureDataDir();
  cachedDataset = next;
  fs.writeFileSync(EDITORIAL_FILE, JSON.stringify(next, null, 2), 'utf-8');
  return cachedDataset;
}

export function getHydratedMcqs(onlyVerified = false): HydratedMcq[] {
  const ds = getEditorialDataset();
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

export function updateVerificationStatus(
  targetType: 'meaning' | 'mcq',
  targetId: string,
  status: VerificationStatus,
  comment?: string
): EditorialDataset {
  const ds = getEditorialDataset();
  if (targetType === 'mcq') {
    ds.mcqs = ds.mcqs.map((m) =>
      m.mcq_id === targetId ? { ...m, verification_status: status } : m
    );
  } else {
    ds.meanings = ds.meanings.map((m) =>
      m.id === targetId ? { ...m, verification_status: status } : m
    );
  }

  const existingReview = ds.reviews.find(
    (r) => r.target_type === targetType && r.target_id === targetId
  );
  if (existingReview) {
    existingReview.verification_status = status;
    if (comment !== undefined) existingReview.comment = comment;
    existingReview.updated_at = new Date().toISOString();
  } else {
    ds.reviews.unshift({
      review_id: `R${String(ds.reviews.length + 1).padStart(3, '0')}`,
      target_type: targetType,
      target_id: targetId,
      verification_status: status,
      reviewer: 'Admin Reviewer',
      comment: comment ?? `Status updated to ${status}.`,
      updated_at: new Date().toISOString(),
    });
  }

  return saveEditorialDataset(ds);
}

export function publishImportedEntries(payload: {
  meanings?: MeaningRecord[];
  mcqs?: HydratedMcq[];
}): EditorialDataset {
  const ds = getEditorialDataset();

  if (payload.meanings && payload.meanings.length > 0) {
    const existingIds = new Set(ds.meanings.map((m) => m.id));
    const existingWordIds = new Set(ds.words.map((w) => w.word_id));

    for (const m of payload.meanings) {
      if (!existingWordIds.has(m.word_id)) {
        ds.words.push({
          word_id: m.word_id,
          word: m.word,
          transliteration: m.word_id,
          grammar_note: m.headword,
          summary_en: `Imported lexical entry for ${m.word}.`,
        });
        existingWordIds.add(m.word_id);
      }
      if (existingIds.has(m.id)) {
        ds.meanings = ds.meanings.map((item) => (item.id === m.id ? m : item));
      } else {
        ds.meanings.push(m);
        existingIds.add(m.id);
      }
    }
  }

  if (payload.mcqs && payload.mcqs.length > 0) {
    const existingMcqIds = new Set(ds.mcqs.map((q) => q.mcq_id));
    const existingWordIds = new Set(ds.words.map((w) => w.word_id));

    for (const h of payload.mcqs) {
      if (!existingWordIds.has(h.word_id)) {
        ds.words.push({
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
        ds.mcqs = ds.mcqs.map((q) => (q.mcq_id === h.mcq_id ? mcqOnly : q));
        ds.explanations = ds.explanations.map((e) =>
          e.mcq_id === h.mcq_id ? explanation : e
        );
      } else {
        ds.mcqs.push(mcqOnly);
        ds.explanations.push(explanation);
        ds.sentences.push({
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
        ds.reviews.push({
          review_id: `R${String(ds.reviews.length + 1).padStart(3, '0')}`,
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

  return saveEditorialDataset(ds);
}

// ==================== Separate Learner Progress Store ====================
export function getLearnerAttempts(): LearnerAttempt[] {
  if (cachedAttempts) return cachedAttempts;
  ensureDataDir();
  if (fs.existsSync(PROGRESS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(PROGRESS_FILE, 'utf-8'));
      if (Array.isArray(parsed)) {
        cachedAttempts = parsed;
        return cachedAttempts;
      }
    } catch {
      // ignore
    }
  }
  cachedAttempts = [];
  return cachedAttempts;
}

export function recordLearnerAttempt(attempt: LearnerAttempt): LearnerAttempt[] {
  ensureDataDir();
  const attempts = getLearnerAttempts();
  const next = [attempt, ...attempts].slice(0, 1000);
  cachedAttempts = next;
  fs.writeFileSync(PROGRESS_FILE, JSON.stringify(next, null, 2), 'utf-8');
  return next;
}

export function clearLearnerAttempts(): LearnerAttempt[] {
  ensureDataDir();
  cachedAttempts = [];
  fs.writeFileSync(PROGRESS_FILE, JSON.stringify([], null, 2), 'utf-8');
  return cachedAttempts;
}
