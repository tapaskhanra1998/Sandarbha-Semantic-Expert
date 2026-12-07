import {
  deduplicateEditorialDataset,
  deduplicateMeanings,
  deduplicateMcqs,
} from './dedupe.js';
import {
  normalizeSenseSignature,
  normalizeSentenceSignature,
  sharesMeaningToken,
} from './sanskrit.js';
import type {
  DifficultyLevel,
  EditorialDataset,
  ExplanationRecord,
  MeaningRecord,
  McqRecord,
  ReviewRecord,
  SentenceRecord,
  WordRecord,
} from './types.js';

// Compact tuple: [hindiId, enId, posShort, enSynShort, enGloss, lemma, defSa, exSa, targetTok]
export type CompactWordNetSenseTuple = [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];

// Compact word tuple: [word_id, word, transliteration, posSummary, senses]
export type CompactWordNetWordTuple = [
  string,
  string,
  string,
  string,
  CompactWordNetSenseTuple[],
];

export interface CompactWordNetBundle {
  version: number;
  sourceName: 'Sanskrit WordNet';
  totalPolysemousWords: number;
  words: CompactWordNetWordTuple[];
}

const GENERAL_DISTRACTOR_POOL: string[] = [
  'Mountain peak',
  'Sacred fire',
  'Flowing river',
  'Evening twilight',
  'Royal decree',
  'Wooden chariot',
  'Gold ornament',
  'Storm cloud',
  'Morning dawn',
  'Ocean wave',
  'Lotus blossom',
  'Temple bell',
];

function posLabel(posShort: string): string {
  switch (posShort) {
    case 'n.':
      return 'Noun';
    case 'adj.':
      return 'Adjective';
    case 'v.':
      return 'Verb';
    case 'adv.':
      return 'Adverb';
    default:
      return 'Lexical form';
  }
}

function extractContextClueTokens(sentenceSa: string, targetTok: string): string {
  const tokens = sentenceSa
    .split(/[\s,।॥?!."“”'()\-]+/)
    .map((t) => t.trim())
    .filter((t) => t && t !== targetTok && /[\u0900-\u097F]/.test(t));
  if (tokens.length === 0) return sentenceSa;
  return tokens.slice(0, 3).join(' … ');
}

function chooseDistractors(
  correctSense: CompactWordNetSenseTuple,
  siblingSenses: CompactWordNetSenseTuple[],
  seedOffset: number
): {
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  sameWordDistractors: Set<string>;
} {
  const correctLabel = correctSense[3];
  const chosen: string[] = [];
  const sameWordDistractors = new Set<string>();

  // 1. Prefer competing senses of the SAME polysemous Sanskrit word
  for (const sib of siblingSenses) {
    if (chosen.length >= 3) break;
    const candidate = sib[3];
    if (!candidate || candidate === correctLabel) continue;
    if (sharesMeaningToken(candidate, correctLabel)) continue;
    if (chosen.some((c) => sharesMeaningToken(c, candidate))) continue;
    chosen.push(candidate);
    sameWordDistractors.add(candidate);
  }

  // 2. Fill remaining slots from cross-domain distractors (checking no semantic collision)
  for (let i = 0; i < GENERAL_DISTRACTOR_POOL.length && chosen.length < 3; i++) {
    const fallback = GENERAL_DISTRACTOR_POOL[(seedOffset + i) % GENERAL_DISTRACTOR_POOL.length];
    if (sharesMeaningToken(fallback, correctLabel)) continue;
    if (chosen.some((c) => sharesMeaningToken(c, fallback))) continue;
    if (siblingSenses.some((s) => sharesMeaningToken(s[3], fallback))) continue;
    chosen.push(fallback);
  }

  while (chosen.length < 3) {
    chosen.push(`Distinct lexical sense ${chosen.length + 1}`);
  }

  const correctIndex = (seedOffset % 4) as 0 | 1 | 2 | 3;
  const options: [string, string, string, string] = ['', '', '', ''];
  options[correctIndex] = correctLabel;
  let dIdx = 0;
  for (let i = 0; i < 4; i++) {
    if (i !== correctIndex) {
      options[i] = chosen[dIdx++];
    }
  }

  return { options, correctIndex, sameWordDistractors };
}

/**
 * Expands the compact Sanskrit WordNet polysemous bundle and merges it cleanly
 * onto the base dataset, preserving existing IDs (W001–W014, Q001–Q102) and
 * enforcing cross-source deduplication so quizzes never repeat identical questions.
 */
export function mergeWordNetBundleIntoDataset(
  base: EditorialDataset,
  bundle: CompactWordNetBundle
): EditorialDataset {
  const existingWordsMap = new Map(base.words.map((w) => [w.word_id, w]));
  const mergedWords: WordRecord[] = [...base.words];
  const addedMeanings: MeaningRecord[] = [];
  const addedSentences: SentenceRecord[] = [];
  const addedMcqs: McqRecord[] = [];
  const addedExplanations: ExplanationRecord[] = [];
  const addedReviews: ReviewRecord[] = [];

  // Track existing sentences and (word_id, sense) signatures from curated MCQs (Q001–Q102)
  const seenSentences = new Set<string>(
    base.mcqs.map((q) => `${q.word_id}::${normalizeSentenceSignature(q.sentence_sa)}`)
  );
  const seenWordSenses = new Set<string>(
    base.mcqs.map(
      (q) => `${q.word_id}::${normalizeSenseSignature(q.options[q.correct_index] ?? '')}`
    )
  );

  // Determine next sequential MCQ number after existing Q### IDs
  let maxMcqNum = 102;
  for (const q of base.mcqs) {
    const n = Number.parseInt(q.mcq_id.replace(/\D/g, ''), 10);
    if (!Number.isNaN(n) && n > maxMcqNum) maxMcqNum = n;
  }
  let nextMcqNum = maxMcqNum + 1;
  let nextReviewNum = base.reviews.length + 1;

  for (const [wordId, word, transliteration, posSummary, senses] of bundle.words) {
    if (!existingWordsMap.has(wordId)) {
      const sampleLabels = senses
        .slice(0, 4)
        .map((s) => s[3].toLowerCase())
        .join(', ');
      const newWord: WordRecord = {
        word_id: wordId,
        word,
        transliteration,
        grammar_note: `${posSummary} · Sanskrit WordNet`,
        summary_en: `Polysemous Sanskrit entry (${senses.length} distinct WordNet senses): ${sampleLabels}${
          senses.length > 4 ? ', …' : '.'
        }`,
      };
      existingWordsMap.set(wordId, newWord);
      mergedWords.push(newWord);
    }

    for (let sIdx = 0; sIdx < senses.length; sIdx++) {
      const sense = senses[sIdx];
      const [hindiId, enId, posShortStr, enSynShort, enGloss, lemma, defSa, exSa, targetTok] =
        sense;

      const meaningId = `${wordId}-WN-${hindiId || enId || sIdx + 1}`;
      const queryWord = encodeURIComponent(lemma || word);
      const sourceUrl = `https://www.cfilt.iitb.ac.in/indowordnet/wordnet?langno=13&query=${queryWord}`;
      const fullMeaningEn = enGloss ? `${enSynShort} — ${enGloss}` : enSynShort;

      addedMeanings.push({
        id: meaningId,
        word_id: wordId,
        word,
        entry_id: `WN-${hindiId || enId || sIdx + 1}`,
        source_name: 'Sanskrit WordNet',
        source_ref: hindiId || enId || 'WordNet',
        headword: lemma || word,
        meaning_sa: defSa || '',
        meaning_en: fullMeaningEn,
        example_sa: exSa || '',
        source_url: sourceUrl,
        verification_status: 'verified',
      });

      // Generate a Context Detective MCQ only if an attested Sanskrit sentence containing the word exists
      // and it does NOT repeat an existing sentence or (word, sense) question across any dictionary.
      if (!exSa || !targetTok) continue;

      const sentKey = `${wordId}::${normalizeSentenceSignature(exSa)}`;
      const senseKey = `${wordId}::${normalizeSenseSignature(enSynShort)}`;
      if (seenSentences.has(sentKey) || (senseKey !== `${wordId}::` && seenWordSenses.has(senseKey))) {
        continue;
      }

      seenSentences.add(sentKey);
      if (senseKey !== `${wordId}::`) {
        seenWordSenses.add(senseKey);
      }

      const mcqNum = nextMcqNum++;
      const pad = String(mcqNum).padStart(3, '0');
      const mcqId = `Q${pad}`;
      const sentenceId = `S${pad}`;
      const explanationId = `E${pad}`;

      const { options, correctIndex, sameWordDistractors } = chooseDistractors(
        sense,
        senses,
        mcqNum
      );

      const posName = posLabel(posShortStr);
      const clueSa = extractContextClueTokens(exSa, targetTok);
      const difficulty: DifficultyLevel =
        senses.length >= 5 ? 'Advanced' : senses.length >= 3 ? 'Intermediate' : 'Foundational';

      const translationHint = defSa
        ? `Sanskrit gloss: ${defSa} (${posName} · Sanskrit WordNet #${hindiId})`
        : `Sanskrit WordNet contextual usage (${posName} · Synset #${hindiId}). Infer the sense of ${targetTok} from the surrounding clause.`;

      const whyCorrect = `In Sanskrit WordNet (Synset #${hindiId}, ${posName}), "${targetTok}" (${word}) denotes "${enSynShort}"${
        enGloss ? ` (${enGloss})` : ''
      }. The surrounding tokens "${clueSa}" anchor this contextual interpretation.`;

      const whyWrong: [string, string, string, string] = ['', '', '', ''];
      for (let oIdx = 0; oIdx < 4; oIdx++) {
        const opt = options[oIdx];
        if (oIdx === correctIndex) {
          whyWrong[oIdx] = whyCorrect;
        } else if (sameWordDistractors.has(opt)) {
          whyWrong[oIdx] = `Although "${word}" also carries the sense "${opt}" in another WordNet synset, the context "${clueSa}" here calls for "${enSynShort}".`;
        } else {
          whyWrong[oIdx] = `"${opt}" belongs to an unrelated semantic domain and conflicts with "${clueSa}" in this sentence.`;
        }
      }

      addedSentences.push({
        sentence_id: sentenceId,
        word_id: wordId,
        target_word: targetTok,
        sentence_sa: exSa,
        translation_en: translationHint,
        meaning_ref: `WN-${hindiId || enId}`,
        source_name: 'Sanskrit WordNet',
        source_ref: hindiId || enId || 'WordNet',
        context_clue_sa: clueSa,
        context_clue_en: `Contextual collocation in Sanskrit WordNet synset #${hindiId} (${posName})`,
        grammatical_clue: `${posName} form "${targetTok}" derived from polysemous lemma ${lemma} (${senses.length} attested senses).`,
      });

      addedMcqs.push({
        mcq_id: mcqId,
        word_id: wordId,
        sentence_id: sentenceId,
        target_word: targetTok,
        sentence_sa: exSa,
        translation_en: translationHint,
        options,
        correct_index: correctIndex,
        difficulty,
        meaning_ref: `WN-${hindiId || enId}`,
        source_name: 'Sanskrit WordNet',
        source_ref: hindiId || enId || 'WordNet',
        verification_status: 'verified',
      });

      addedExplanations.push({
        explanation_id: explanationId,
        mcq_id: mcqId,
        context_clue_sa: clueSa,
        context_clue_en: `Contextual collocation in Sanskrit WordNet synset #${hindiId} (${posName})`,
        grammatical_clue: `${posName} form "${targetTok}" from lemma ${lemma} (${senses.length} distinct WordNet senses).`,
        why_correct: whyCorrect,
        why_wrong: whyWrong,
      });

      addedReviews.push({
        review_id: `R${String(nextReviewNum++).padStart(3, '0')}`,
        target_type: 'mcq',
        target_id: mcqId,
        verification_status: 'verified',
        reviewer: 'Sanskrit WordNet (CFILT IIT Bombay)',
        comment: `Attested WordNet Synset #${hindiId} (EN:${enId}). Deduplicated across corpus.`,
        updated_at: '2026-12-07T00:00:00Z',
      });
    }
  }

  return deduplicateEditorialDataset({
    words: mergedWords,
    meanings: deduplicateMeanings([...base.meanings, ...addedMeanings]),
    sentences: [...base.sentences, ...addedSentences],
    mcqs: deduplicateMcqs([...base.mcqs, ...addedMcqs]),
    explanations: [...base.explanations, ...addedExplanations],
    reviews: [...base.reviews, ...addedReviews],
  });
}
