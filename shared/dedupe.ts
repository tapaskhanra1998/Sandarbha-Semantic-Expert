import {
  bengaliToLatin,
  canonicalizeBengaliHeadword,
  isBengaliText,
} from './bengali.js';
import { canonicalizeKannadaHeadword, isKannadaText, kannadaToLatin } from './kannada.js';
import { canonicalizeMarathiHeadword, marathiToLatin } from './marathi.js';
import {
  canonicalizeHeadword,
  devanagariToIast,
  normalizeSenseSignature,
  normalizeSentenceSignature,
} from './sanskrit.js';
import type {
  EditorialDataset,
  HydratedMcq,
  MeaningRecord,
  McqRecord,
  WordRecord,
} from './types.js';

function canonicalizeAnyHeadword(raw: string, isMarathi = false): string {
  if (isBengaliText(raw)) return canonicalizeBengaliHeadword(raw);
  if (isKannadaText(raw)) return canonicalizeKannadaHeadword(raw);
  if (isMarathi) return canonicalizeMarathiHeadword(raw);
  return canonicalizeHeadword(raw);
}

export function buildWordCanonicalLookup(words: WordRecord[]): {
  byWordId: Map<string, WordRecord>;
  byCanonicalWord: Map<string, WordRecord>;
} {
  const byWordId = new Map<string, WordRecord>();
  const byCanonicalWord = new Map<string, WordRecord>();
  for (const w of words) {
    const isMr = w.word_id.startsWith('MW');
    byWordId.set(w.word_id, w);
    const canon = canonicalizeAnyHeadword(w.word, isMr);
    if (canon && !byCanonicalWord.has(canon)) {
      byCanonicalWord.set(canon, w);
    }
    if (w.word && !byCanonicalWord.has(w.word)) {
      byCanonicalWord.set(w.word, w);
    }
  }
  return { byWordId, byCanonicalWord };
}

export function resolveCanonicalWordId(
  rawWordId: string,
  rawWord: string,
  existingWords: WordRecord[],
  extraAllocated: Map<string, WordRecord>
): { wordId: string; word: string; created?: WordRecord } {
  const isBn =
    isBengaliText(rawWord) ||
    rawWordId.startsWith('BW') ||
    existingWords.some((w) => w.word_id.startsWith('BW'));
  const isKn =
    !isBn &&
    (isKannadaText(rawWord) ||
      rawWordId.startsWith('KW') ||
      existingWords.some((w) => w.word_id.startsWith('KW')));
  const isMr =
    !isBn &&
    !isKn &&
    (rawWordId.startsWith('MW') || existingWords.some((w) => w.word_id.startsWith('MW')));
  const canon = canonicalizeAnyHeadword(rawWord, isMr) || rawWord.trim();
  const { byWordId, byCanonicalWord } = buildWordCanonicalLookup(existingWords);

  if (canon && byCanonicalWord.has(canon)) {
    const matched = byCanonicalWord.get(canon)!;
    return { wordId: matched.word_id, word: matched.word };
  }
  if (canon && extraAllocated.has(canon)) {
    const matched = extraAllocated.get(canon)!;
    return { wordId: matched.word_id, word: matched.word };
  }
  if (rawWordId && byWordId.has(rawWordId)) {
    const matched = byWordId.get(rawWordId)!;
    return { wordId: matched.word_id, word: matched.word };
  }

  let nextNum = existingWords.length + extraAllocated.size + 1;
  for (const w of existingWords) {
    const num = Number.parseInt(w.word_id.replace(/\D/g, ''), 10);
    if (!Number.isNaN(num) && num >= nextNum) nextNum = num + 1;
  }
  for (const w of extraAllocated.values()) {
    const num = Number.parseInt(w.word_id.replace(/\D/g, ''), 10);
    if (!Number.isNaN(num) && num >= nextNum) nextNum = num + 1;
  }

  const prefix = isBn ? 'BW' : isKn ? 'KW' : isMr ? 'MW' : 'W';
  const assignedId =
    rawWordId &&
    rawWordId !== 'W000' &&
    rawWordId !== 'BW000' &&
    rawWordId !== 'MW000' &&
    rawWordId !== 'KW000' &&
    !byWordId.has(rawWordId)
      ? rawWordId
      : `${prefix}${String(nextNum).padStart(3, '0')}`;

  const created: WordRecord = {
    word_id: assignedId,
    word: canon || rawWord,
    transliteration: isBn
      ? bengaliToLatin(canon || rawWord)
      : isKn
      ? kannadaToLatin(canon || rawWord)
      : isMr
      ? marathiToLatin(canon || rawWord)
      : devanagariToIast(canon || rawWord),
    grammar_note: rawWord || canon,
    summary_en: isBn
      ? `Polysemous Bengali entry for ${canon || rawWord}.`
      : isKn
      ? `Polysemous Kannada entry for ${canon || rawWord}.`
      : isMr
      ? `Polysemous Marathi entry for ${canon || rawWord}.`
      : `Polysemous Sanskrit entry for ${canon || rawWord}.`,
  };
  if (canon) extraAllocated.set(canon, created);
  return { wordId: created.word_id, word: created.word, created };
}

/**
 * Deduplicates meanings within each lexical source while preserving citations
 * across distinct dictionaries (e.g., Amarakosha vs Sanskrit WordNet vs other Koshas).
 */
export function deduplicateMeanings(meanings: MeaningRecord[]): MeaningRecord[] {
  const byKey = new Map<string, MeaningRecord>();

  for (const m of meanings) {
    const src = String(m.source_name || 'Other').trim().toLowerCase();
    const senseSig = normalizeSenseSignature(m.meaning_en) || m.meaning_sa.trim();
    const key = `${m.word_id}::${src}::${senseSig}`;

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, m);
    } else {
      // Keep the richer / verified entry
      const existingScore =
        (existing.verification_status === 'verified' ? 4 : 0) +
        (existing.example_sa ? 2 : 0) +
        (existing.meaning_sa ? 1 : 0);
      const nextScore =
        (m.verification_status === 'verified' ? 4 : 0) +
        (m.example_sa ? 2 : 0) +
        (m.meaning_sa ? 1 : 0);
      if (nextScore > existingScore) {
        byKey.set(key, m);
      }
    }
  }

  return Array.from(byKey.values());
}

/**
 * Cross-source MCQ deduplication:
 * Prevents repeating the same Sanskrit sentence OR the same (word + meaning sense)
 * in quizzes and context study across Amarakosha, Sanskrit WordNet, and imported Koshas.
 * Curated and verified questions retain priority over later imports.
 */
export function deduplicateMcqs<T extends McqRecord>(items: T[]): T[] {
  const seenIds = new Set<string>();
  const seenWordSentence = new Set<string>();
  const seenWordSense = new Set<string>();
  const result: T[] = [];

  for (const item of items) {
    if (seenIds.has(item.mcq_id)) continue;

    const sentSig = `${item.word_id}::${normalizeSentenceSignature(item.sentence_sa)}`;
    const correctOption = item.options[item.correct_index] ?? '';
    const senseSig = `${item.word_id}::${normalizeSenseSignature(correctOption)}`;

    if (seenWordSentence.has(sentSig)) continue;
    if (senseSig !== `${item.word_id}::` && seenWordSense.has(senseSig)) continue;

    seenIds.add(item.mcq_id);
    seenWordSentence.add(sentSig);
    if (senseSig !== `${item.word_id}::`) {
      seenWordSense.add(senseSig);
    }
    result.push(item);
  }

  return result;
}

export function isDuplicateMeaningCandidate(
  candidate: MeaningRecord,
  existing: MeaningRecord[]
): boolean {
  const candSrc = String(candidate.source_name || '').trim().toLowerCase();
  const candSense = normalizeSenseSignature(candidate.meaning_en) || candidate.meaning_sa.trim();
  const candRef = candidate.source_ref.trim().toLowerCase();

  return existing.some((e) => {
    if (e.word_id !== candidate.word_id) return false;
    const eSrc = String(e.source_name || '').trim().toLowerCase();
    if (eSrc !== candSrc) return false;
    if (candRef && candRef !== '—' && e.source_ref.trim().toLowerCase() === candRef) {
      return normalizeSenseSignature(e.meaning_en) === candSense;
    }
    return (normalizeSenseSignature(e.meaning_en) || e.meaning_sa.trim()) === candSense;
  });
}

export function isDuplicateMcqCandidate(
  candidate: McqRecord,
  existing: McqRecord[]
): boolean {
  const candSent = `${candidate.word_id}::${normalizeSentenceSignature(candidate.sentence_sa)}`;
  const candSense = `${candidate.word_id}::${normalizeSenseSignature(
    candidate.options[candidate.correct_index] ?? ''
  )}`;

  return existing.some((e) => {
    if (e.mcq_id === candidate.mcq_id) return true;
    if (e.word_id !== candidate.word_id) return false;
    if (`${e.word_id}::${normalizeSentenceSignature(e.sentence_sa)}` === candSent) return true;
    const eSense = `${e.word_id}::${normalizeSenseSignature(e.options[e.correct_index] ?? '')}`;
    return candSense !== `${candidate.word_id}::` && eSense === candSense;
  });
}

export function deduplicateEditorialDataset(ds: EditorialDataset): EditorialDataset {
  const dedupedMeanings = deduplicateMeanings(ds.meanings);
  const dedupedMcqs = deduplicateMcqs(ds.mcqs);
  const keptMcqIds = new Set(dedupedMcqs.map((q) => q.mcq_id));
  const keptSentenceIds = new Set(dedupedMcqs.map((q) => q.sentence_id));

  return {
    words: ds.words,
    meanings: dedupedMeanings,
    sentences: ds.sentences.filter((s) => keptSentenceIds.has(s.sentence_id)),
    mcqs: dedupedMcqs,
    explanations: ds.explanations.filter((e) => keptMcqIds.has(e.mcq_id)),
    reviews: ds.reviews,
  };
}

export function filterUniqueQuizMcqs(mcqs: HydratedMcq[]): HydratedMcq[] {
  return deduplicateMcqs(mcqs);
}
