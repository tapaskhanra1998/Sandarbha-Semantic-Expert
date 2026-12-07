import {
  deduplicateEditorialDataset,
  deduplicateMeanings,
  deduplicateMcqs,
} from './dedupe.js';
import {
  describeAmarakoshaLinga,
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

// Sense tuple: [eid, kvRef, linga, hwInflected, meaningSa, enShort, enGloss, verseIdx, targetTok, kindFlag]
export type CompactAmarakoshaSenseTuple = [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  number,
  string,
  'P' | 'N',
];

// Word tuple: [word_id, word, transliteration, posSummary, senses]
export type CompactAmarakoshaWordTuple = [
  string,
  string,
  string,
  string,
  CompactAmarakoshaSenseTuple[],
];

export interface CompactAmarakoshaBundle {
  version: number;
  sourceName: 'Amarakosha';
  totalWordsWithAmarakosha: number;
  newPolysemousWords: number;
  verses: string[];
  words: CompactAmarakoshaWordTuple[];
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

function extractContextClueTokens(verseSa: string, targetTok: string): string {
  const tokens = verseSa
    .split(/[\s,।॥?!."“”'()\-]+/)
    .map((t) => t.trim())
    .filter((t) => t && t !== targetTok && /[\u0900-\u097F]/.test(t));
  if (tokens.length === 0) return verseSa;
  return tokens.slice(0, 3).join(' … ');
}

function shortEnglishLabel(raw: string): string {
  // Keep crisp option text before long em-dash glosses
  return raw.split('—')[0].trim();
}

function isUsableEnglishMcqLabel(label: string): boolean {
  if (!label || !/[A-Za-z]/.test(label)) return false;
  if (label.startsWith('Synonym of ') || label.startsWith('Classical entry')) return false;
  // Reject mostly Devanagari fallback labels stored in meaning_en
  const asciiLetters = (label.match(/[A-Za-z]/g) || []).length;
  return asciiLetters >= 3;
}

function chooseAmarakoshaDistractors(
  correctLabel: string,
  candidatePool: string[],
  seedOffset: number
): {
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  sameWordDistractors: Set<string>;
} {
  const chosen: string[] = [];
  const sameWordDistractors = new Set<string>();

  for (const rawCand of candidatePool) {
    if (chosen.length >= 3) break;
    const cand = shortEnglishLabel(rawCand);
    if (!isUsableEnglishMcqLabel(cand) || cand === correctLabel) continue;
    if (sharesMeaningToken(cand, correctLabel)) continue;
    if (chosen.some((c) => sharesMeaningToken(c, cand))) continue;
    chosen.push(cand);
    sameWordDistractors.add(cand);
  }

  for (let i = 0; i < GENERAL_DISTRACTOR_POOL.length && chosen.length < 3; i++) {
    const fallback = GENERAL_DISTRACTOR_POOL[(seedOffset + i) % GENERAL_DISTRACTOR_POOL.length];
    if (sharesMeaningToken(fallback, correctLabel)) continue;
    if (chosen.some((c) => sharesMeaningToken(c, fallback))) continue;
    if (candidatePool.some((p) => sharesMeaningToken(shortEnglishLabel(p), fallback))) continue;
    chosen.push(fallback);
  }

  while (chosen.length < 3) {
    chosen.push(`Distinct classical sense ${chosen.length + 1}`);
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
 * Expands the compact Amarakosha polysemous bundle and merges it cleanly onto
 * the dataset (after Core & WordNet), preserving all existing W001–W8021 and Q### IDs
 * while enforcing strict cross-source deduplication so quizzes never repeat identical questions.
 */
export function mergeAmarakoshaBundleIntoDataset(
  base: EditorialDataset,
  bundle: CompactAmarakoshaBundle
): EditorialDataset {
  const existingWordsMap = new Map<string, WordRecord>();
  const mergedWords: WordRecord[] = base.words.map((w) => {
    const copy = { ...w };
    existingWordsMap.set(copy.word_id, copy);
    return copy;
  });

  // Index existing English meanings per word_id for authentic same-word quiz distractors
  const existingSenseLabelsByWord = new Map<string, string[]>();
  for (const m of base.meanings) {
    const lbl = shortEnglishLabel(m.meaning_en);
    if (!isUsableEnglishMcqLabel(lbl)) continue;
    let arr = existingSenseLabelsByWord.get(m.word_id);
    if (!arr) {
      arr = [];
      existingSenseLabelsByWord.set(m.word_id, arr);
    }
    arr.push(lbl);
  }

  const addedMeanings: MeaningRecord[] = [];
  const addedSentences: SentenceRecord[] = [];
  const addedMcqs: McqRecord[] = [];
  const addedExplanations: ExplanationRecord[] = [];
  const addedReviews: ReviewRecord[] = [];

  // Track ALL existing sentences and (word_id, sense) signatures from Core + WordNet
  const seenSentences = new Set<string>(
    base.mcqs.map((q) => `${q.word_id}::${normalizeSentenceSignature(q.sentence_sa)}`)
  );
  const seenWordSenses = new Set<string>(
    base.mcqs.map(
      (q) => `${q.word_id}::${normalizeSenseSignature(q.options[q.correct_index] ?? '')}`
    )
  );

  let maxMcqNum = 102;
  for (const q of base.mcqs) {
    const n = Number.parseInt(q.mcq_id.replace(/\D/g, ''), 10);
    if (!Number.isNaN(n) && n > maxMcqNum) maxMcqNum = n;
  }
  let nextMcqNum = maxMcqNum + 1;
  let nextReviewNum = base.reviews.length + 1;

  for (const [wordId, word, transliteration, posSummary, senses] of bundle.words) {
    const existingWord = existingWordsMap.get(wordId);
    if (!existingWord) {
      const sampleLabels = senses
        .slice(0, 4)
        .map((s) => s[5].toLowerCase())
        .join(', ');
      const newWord: WordRecord = {
        word_id: wordId,
        word,
        transliteration,
        grammar_note: `${posSummary} · Amarakosha`,
        summary_en: `Classical Amarakosha entry (${senses.length} attested senses): ${sampleLabels}${
          senses.length > 4 ? ', …' : '.'
        }`,
      };
      existingWordsMap.set(wordId, newWord);
      mergedWords.push(newWord);
    } else if (existingWord.grammar_note.endsWith('Sanskrit WordNet')) {
      existingWord.grammar_note = `${existingWord.grammar_note.replace(
        'Sanskrit WordNet',
        'Amarakosha & Sanskrit WordNet'
      )}`;
    }

    // Combined distractor pool: all Amarakosha senses for this word + existing WordNet/Core senses
    const wordCandidateLabels = [
      ...senses.map((s) => s[5]).filter(isUsableEnglishMcqLabel),
      ...(existingSenseLabelsByWord.get(wordId) ?? []),
    ];

    for (let sIdx = 0; sIdx < senses.length; sIdx++) {
      const [
        eid,
        kvRef,
        linga,
        hwInflected,
        meaningSa,
        enShort,
        enGloss,
        verseIdx,
        targetTok,
        kindFlag,
      ] = senses[sIdx];

      const verseDeva = bundle.verses[verseIdx] ?? '';
      const meaningId = `${wordId}-AM-${eid || sIdx + 1}`;
      const queryWord = encodeURIComponent(word);
      const sourceUrl = `https://sanskritkosha.com/?search=${queryWord}`;
      const fullMeaningEn =
        enGloss && !enGloss.startsWith(enShort) ? `${enShort} — ${enGloss}` : enShort;

      addedMeanings.push({
        id: meaningId,
        word_id: wordId,
        word,
        entry_id: `AM-${eid || sIdx + 1}`,
        source_name: 'Amarakosha',
        source_ref: kvRef,
        headword: hwInflected || word,
        meaning_sa: meaningSa,
        meaning_en: fullMeaningEn,
        example_sa: verseDeva,
        source_url: sourceUrl,
        verification_status: 'verified',
      });

      // Only build Amarakosha verse MCQs from unambiguous Paryāya synsets with an attested token
      // and verified English option label that does NOT duplicate Core or WordNet MCQs.
      if (kindFlag !== 'P' || !targetTok || !verseDeva || !isUsableEnglishMcqLabel(enShort)) {
        continue;
      }

      const sentKey = `${wordId}::${normalizeSentenceSignature(verseDeva)}`;
      const senseKey = `${wordId}::${normalizeSenseSignature(enShort)}`;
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

      const { options, correctIndex, sameWordDistractors } = chooseAmarakoshaDistractors(
        enShort,
        wordCandidateLabels,
        mcqNum
      );

      const lingaDesc = describeAmarakoshaLinga(linga);
      const clueSa =
        meaningSa && !meaningSa.startsWith('अमरकोशः')
          ? meaningSa
          : extractContextClueTokens(verseDeva, targetTok);
      const difficulty: DifficultyLevel =
        senses.length >= 4 ? 'Advanced' : senses.length >= 2 ? 'Intermediate' : 'Foundational';

      const translationHint = `Amarakosha ${kvRef} (${lingaDesc.label}) — interpret "${targetTok}" from its classical synonym verse.`;
      const whyCorrect = `In Amarakosha (${kvRef}, ${lingaDesc.label}), "${targetTok}" (${hwInflected}) appears alongside the synonym set "${clueSa}" to denote "${enShort}"${
        enGloss && !enGloss.startsWith('Amarakosha') ? ` (${enGloss})` : ''
      }.`;

      const whyWrong: [string, string, string, string] = ['', '', '', ''];
      for (let oIdx = 0; oIdx < 4; oIdx++) {
        const opt = options[oIdx];
        if (oIdx === correctIndex) {
          whyWrong[oIdx] = whyCorrect;
        } else if (sameWordDistractors.has(opt)) {
          whyWrong[oIdx] = `Although "${word}" carries the sense "${opt}" in another context, the accompanying Amarakosha synonyms ("${clueSa}") in ${kvRef} specify "${enShort}".`;
        } else {
          whyWrong[oIdx] = `"${opt}" does not match the synonym group "${clueSa}" cited in Amarakosha ${kvRef}.`;
        }
      }

      addedSentences.push({
        sentence_id: sentenceId,
        word_id: wordId,
        target_word: targetTok,
        sentence_sa: verseDeva,
        translation_en: translationHint,
        meaning_ref: `AM-${eid}`,
        source_name: 'Amarakosha',
        source_ref: kvRef,
        context_clue_sa: clueSa,
        context_clue_en: `Amarakosha ${kvRef} synonym cluster (${lingaDesc.label})`,
        grammatical_clue: `${lingaDesc.label} citation form "${hwInflected}" appearing as "${targetTok}" in Amarakosha ${kvRef}.`,
      });

      addedMcqs.push({
        mcq_id: mcqId,
        word_id: wordId,
        sentence_id: sentenceId,
        target_word: targetTok,
        sentence_sa: verseDeva,
        translation_en: translationHint,
        options,
        correct_index: correctIndex,
        difficulty,
        meaning_ref: `AM-${eid}`,
        source_name: 'Amarakosha',
        source_ref: kvRef,
        verification_status: 'verified',
      });

      addedExplanations.push({
        explanation_id: explanationId,
        mcq_id: mcqId,
        context_clue_sa: clueSa,
        context_clue_en: `Amarakosha ${kvRef} synonym cluster (${lingaDesc.label})`,
        grammatical_clue: `${lingaDesc.label} form "${hwInflected}" (${targetTok}) attested in Amarakosha ${kvRef}.`,
        why_correct: whyCorrect,
        why_wrong: whyWrong,
      });

      addedReviews.push({
        review_id: `R${String(nextReviewNum++).padStart(3, '0')}`,
        target_type: 'mcq',
        target_id: mcqId,
        verification_status: 'verified',
        reviewer: 'Amarakosha (Nāmaliṅgānuśāsanam)',
        comment: `Attested Amarakosha ${kvRef} (entry #${eid}). Deduplicated across corpus.`,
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
