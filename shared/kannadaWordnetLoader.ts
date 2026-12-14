import {
  deduplicateEditorialDataset,
  deduplicateMeanings,
  deduplicateMcqs,
} from './dedupe.js';
import { isKannadaText, normalizeKannadaSentenceSignature } from './kannada.js';
import { normalizeSenseSignature, sharesMeaningToken } from './sanskrit.js';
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

// Compact tuple: [iwnId, enId, posShort, enSynShort, enGloss, lemma, defKn, exKn, targetTok]
export type CompactKannadaWordNetSenseTuple = [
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
export type CompactKannadaWordNetWordTuple = [
  string,
  string,
  string,
  string,
  CompactKannadaWordNetSenseTuple[],
];

export interface CompactKannadaWordNetBundle {
  version: number;
  sourceName: 'Kannada WordNet';
  totalPolysemousWords: number;
  words: CompactKannadaWordNetWordTuple[];
}

const GENERAL_KANNADA_DISTRACTOR_POOL: string[] = [
  'Mountain summit',
  'Flowing river',
  'Morning sunlight',
  'Evening twilight',
  'Clay lamp',
  'Monsoon cloud',
  'Temple courtyard',
  'Wooden boat',
  'Harvest grain',
  'Lotus flower',
  'Brass bell',
  'Garden path',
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

function extractKannadaContextClueTokens(sentenceKn: string, targetTok: string): string {
  const tokens = sentenceKn
    .split(/[\s,।॥?!."“”'()\-/]+/)
    .map((t) => t.trim())
    .filter((t) => t && t !== targetTok && isKannadaText(t));
  if (tokens.length === 0) return sentenceKn;
  return tokens.slice(0, 4).join(' … ');
}

function chooseKannadaDistractors(
  correctSense: CompactKannadaWordNetSenseTuple,
  siblingSenses: CompactKannadaWordNetSenseTuple[],
  seedOffset: number
): {
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  sameWordDistractors: Set<string>;
} {
  const correctLabel = correctSense[3];
  const chosen: string[] = [];
  const sameWordDistractors = new Set<string>();

  for (const sib of siblingSenses) {
    if (chosen.length >= 3) break;
    const candidate = sib[3];
    if (!candidate || candidate === correctLabel) continue;
    if (sharesMeaningToken(candidate, correctLabel)) continue;
    if (chosen.some((c) => sharesMeaningToken(c, candidate))) continue;
    chosen.push(candidate);
    sameWordDistractors.add(candidate);
  }

  for (let i = 0; i < GENERAL_KANNADA_DISTRACTOR_POOL.length && chosen.length < 3; i++) {
    const fallback =
      GENERAL_KANNADA_DISTRACTOR_POOL[(seedOffset + i) % GENERAL_KANNADA_DISTRACTOR_POOL.length];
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
 * Expands the compact Kannada WordNet polysemous bundle and merges it cleanly
 * onto the curated Kannada base dataset, preserving KW001–KW010 and KQ001–KQ010
 * while enforcing cross-source deduplication.
 */
export function mergeKannadaWordNetBundleIntoDataset(
  base: EditorialDataset,
  bundle: CompactKannadaWordNetBundle
): EditorialDataset {
  const existingWordsMap = new Map(base.words.map((w) => [w.word_id, w]));
  const mergedWords: WordRecord[] = [...base.words];
  const addedMeanings: MeaningRecord[] = [];
  const addedSentences: SentenceRecord[] = [];
  const addedMcqs: McqRecord[] = [];
  const addedExplanations: ExplanationRecord[] = [];
  const addedReviews: ReviewRecord[] = [];

  const seenSentences = new Set<string>(
    base.mcqs.map((q) => `${q.word_id}::${normalizeKannadaSentenceSignature(q.sentence_sa)}`)
  );
  const seenWordSenses = new Set<string>(
    base.mcqs.map(
      (q) => `${q.word_id}::${normalizeSenseSignature(q.options[q.correct_index] ?? '')}`
    )
  );

  let maxMcqNum = 10;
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
        grammar_note: `${posSummary} · Kannada WordNet`,
        summary_en: `Polysemous Kannada entry (${senses.length} distinct WordNet senses): ${sampleLabels}${
          senses.length > 4 ? ', …' : '.'
        }`,
      };
      existingWordsMap.set(wordId, newWord);
      mergedWords.push(newWord);
    }

    for (let sIdx = 0; sIdx < senses.length; sIdx++) {
      const sense = senses[sIdx];
      const [iwnId, enId, posShortStr, enSynShort, enGloss, lemma, defKn, exKn, targetTok] =
        sense;

      const meaningId = `${wordId}-KWN-${iwnId || enId || sIdx + 1}`;
      const queryWord = encodeURIComponent(lemma || word);
      const sourceUrl = `https://www.cfilt.iitb.ac.in/indowordnet/wordnet?langno=8&query=${queryWord}`;
      const fullMeaningEn = enGloss ? `${enSynShort} — ${enGloss}` : enSynShort;

      addedMeanings.push({
        id: meaningId,
        word_id: wordId,
        word,
        entry_id: `KWN-${iwnId || enId || sIdx + 1}`,
        source_name: 'Kannada WordNet',
        source_ref: iwnId || enId || 'WordNet',
        headword: lemma || word,
        meaning_sa: defKn || '',
        meaning_en: fullMeaningEn,
        example_sa: exKn || '',
        source_url: sourceUrl,
        verification_status: 'verified',
      });

      if (!exKn || !targetTok) continue;

      const sentKey = `${wordId}::${normalizeKannadaSentenceSignature(exKn)}`;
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
      const mcqId = `KQ${pad}`;
      const sentenceId = `KS${pad}`;
      const explanationId = `KE${pad}`;

      const { options, correctIndex, sameWordDistractors } = chooseKannadaDistractors(
        sense,
        senses,
        mcqNum
      );

      const posName = posLabel(posShortStr);
      const clueKn = extractKannadaContextClueTokens(exKn, targetTok);
      const difficulty: DifficultyLevel =
        senses.length >= 5 ? 'Advanced' : senses.length >= 3 ? 'Intermediate' : 'Foundational';

      const translationHint = defKn
        ? `Kannada gloss: ${defKn} (${posName} · Kannada WordNet #${iwnId})`
        : `Kannada WordNet contextual usage (${posName} · Synset #${iwnId}). Infer the sense of ${targetTok} from the sentence.`;

      const whyCorrect = `In Kannada WordNet (Synset #${iwnId}, ${posName}), "${targetTok}" (${word}) denotes "${enSynShort}"${
        enGloss ? ` (${enGloss})` : ''
      }. The surrounding words "${clueKn}" establish this contextual sense.`;

      const whyWrong: [string, string, string, string] = ['', '', '', ''];
      for (let oIdx = 0; oIdx < 4; oIdx++) {
        const opt = options[oIdx];
        if (oIdx === correctIndex) {
          whyWrong[oIdx] = whyCorrect;
        } else if (sameWordDistractors.has(opt)) {
          whyWrong[oIdx] = `Although "${word}" also carries the sense "${opt}" in another Kannada WordNet synset, "${clueKn}" here points to "${enSynShort}".`;
        } else {
          whyWrong[oIdx] = `"${opt}" belongs to an unrelated semantic domain and conflicts with "${clueKn}" in this sentence.`;
        }
      }

      addedSentences.push({
        sentence_id: sentenceId,
        word_id: wordId,
        target_word: targetTok,
        sentence_sa: exKn,
        translation_en: translationHint,
        meaning_ref: `KWN-${iwnId || enId}`,
        source_name: 'Kannada WordNet',
        source_ref: iwnId || enId || 'WordNet',
        context_clue_sa: clueKn,
        context_clue_en: `Contextual collocation in Kannada WordNet synset #${iwnId} (${posName})`,
        grammatical_clue: `${posName} form "${targetTok}" linked to polysemous Kannada headword ${lemma} (${senses.length} attested senses).`,
      });

      addedMcqs.push({
        mcq_id: mcqId,
        word_id: wordId,
        sentence_id: sentenceId,
        target_word: targetTok,
        sentence_sa: exKn,
        translation_en: translationHint,
        options,
        correct_index: correctIndex,
        difficulty,
        meaning_ref: `KWN-${iwnId || enId}`,
        source_name: 'Kannada WordNet',
        source_ref: iwnId || enId || 'WordNet',
        verification_status: 'verified',
      });

      addedExplanations.push({
        explanation_id: explanationId,
        mcq_id: mcqId,
        context_clue_sa: clueKn,
        context_clue_en: `Contextual collocation in Kannada WordNet synset #${iwnId} (${posName})`,
        grammatical_clue: `${posName} form "${targetTok}" from lemma ${lemma} (${senses.length} distinct WordNet senses).`,
        why_correct: whyCorrect,
        why_wrong: whyWrong,
      });

      addedReviews.push({
        review_id: `KR${String(nextReviewNum++).padStart(3, '0')}`,
        target_type: 'mcq',
        target_id: mcqId,
        verification_status: 'verified',
        reviewer: 'Kannada WordNet (IndoWordNet Linked)',
        comment: `Attested Kannada WordNet Synset #${iwnId} (EN:${enId}). Deduplicated across corpus.`,
        updated_at: '2026-12-14T00:00:00Z',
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
