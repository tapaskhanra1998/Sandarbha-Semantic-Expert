export type VerificationStatus = 'verified' | 'pending' | 'needs_revision';

export type SourceName =
  | 'Amarakosha'
  | 'Sanskrit WordNet'
  | 'Kosha'
  | 'Other'
  | (string & {});

export type DifficultyLevel = 'Foundational' | 'Intermediate' | 'Advanced';

export interface WordRecord {
  word_id: string;
  word: string;
  transliteration: string;
  grammar_note: string;
  summary_en: string;
}

export interface MeaningRecord {
  id: string;
  word_id: string;
  word: string;
  entry_id: string;
  source_name: SourceName;
  source_ref: string;
  headword: string;
  meaning_sa: string;
  meaning_en: string;
  example_sa: string;
  source_url: string;
  verification_status: VerificationStatus;
}

export interface SentenceRecord {
  sentence_id: string;
  word_id: string;
  target_word: string;
  sentence_sa: string;
  translation_en: string;
  meaning_ref: string;
  source_name: SourceName;
  source_ref: string;
  context_clue_sa: string;
  context_clue_en: string;
  grammatical_clue: string;
}

export interface McqRecord {
  mcq_id: string;
  word_id: string;
  sentence_id: string;
  target_word: string;
  sentence_sa: string;
  translation_en: string;
  options: [string, string, string, string];
  correct_index: 0 | 1 | 2 | 3;
  difficulty: DifficultyLevel;
  meaning_ref: string;
  source_name: SourceName;
  source_ref: string;
  verification_status: VerificationStatus;
}

export interface ExplanationRecord {
  explanation_id: string;
  mcq_id: string;
  context_clue_sa: string;
  context_clue_en: string;
  grammatical_clue: string;
  why_correct: string;
  why_wrong: [string, string, string, string];
}

export interface ReviewRecord {
  review_id: string;
  target_type: 'meaning' | 'mcq';
  target_id: string;
  verification_status: VerificationStatus;
  reviewer: string;
  comment: string;
  updated_at: string;
}

export interface HydratedMcq extends McqRecord {
  word: string;
  transliteration: string;
  explanation: ExplanationRecord;
}

export interface EditorialDataset {
  words: WordRecord[];
  meanings: MeaningRecord[];
  sentences: SentenceRecord[];
  mcqs: McqRecord[];
  explanations: ExplanationRecord[];
  reviews: ReviewRecord[];
}

export interface LearnerAttempt {
  attempt_id: string;
  mcq_id: string;
  word_id: string;
  selected_index: number;
  correct_index: number;
  is_correct: boolean;
  timestamp: string;
}

export interface ValidationIssue {
  row: number;
  severity: 'error' | 'warning';
  field: string;
  message: string;
}

export interface ImportValidationResult {
  sheetType: 'word_entries' | 'mcqs' | 'wordnet_linked' | 'kosha_text' | 'unknown';
  totalRows: number;
  validRows: number;
  skippedRows: number;
  duplicateRows?: number;
  issues: ValidationIssue[];
  previewMeanings: MeaningRecord[];
  previewMcqs: HydratedMcq[];
}

export type WordCorrectionStatus = 'pending' | 'accepted' | 'edited_accepted' | 'rejected';
export type CorrectionTargetType = 'meaning' | 'sentence_mcq';
export type CorrectionScope = 'headword' | 'meaning' | 'example_sentence' | 'sentence_mcq';

export interface WordCorrectionRecord {
  correction_id: string;
  targetType?: CorrectionTargetType;
  correctionScope?: CorrectionScope;
  word_id: string;
  meaning_id: string;
  entry_id: string;
  mcq_id?: string;
  sentence_id?: string;
  word: string;
  sourceName: string;
  sourceRef: string;
  originalHeadword: string;
  originalMeaningEn: string;
  originalMeaningSa: string;
  originalExampleSa: string;
  suggestedHeadword: string;
  suggestedMeaningEn: string;
  suggestedMeaningSa: string;
  suggestedExampleSa: string;
  originalTargetWord?: string;
  suggestedTargetWord?: string;
  originalTranslationEn?: string;
  suggestedTranslationEn?: string;
  originalContextClueSa?: string;
  suggestedContextClueSa?: string;
  originalGrammaticalClue?: string;
  suggestedGrammaticalClue?: string;
  originalWhyCorrect?: string;
  suggestedWhyCorrect?: string;
  reason: string;
  submittedByUid: string;
  submittedByName: string;
  submittedByEmail: string;
  status: WordCorrectionStatus;
  adminComment?: string;
  reviewedByUid?: string;
  reviewedByName?: string;
  reviewedByEmail?: string;
  createdAtIso?: string;
  updatedAtIso?: string;
}


