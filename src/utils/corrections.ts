import type {
  CorrectionScope,
  CorrectionTargetType,
  WordCorrectionRecord,
  WordCorrectionStatus,
} from '../../shared/types.js';

export function timestampToIso(value: unknown): string | undefined {
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return typeof value === 'string' ? value : undefined;
}

export function parseWordCorrectionDoc(d: Record<string, unknown>): WordCorrectionRecord | null {
  if (!d || !d.correction_id) return null;

  const targetType: CorrectionTargetType =
    d.targetType === 'sentence_mcq' ? 'sentence_mcq' : 'meaning';

  const rawScope = d.correctionScope;
  const correctionScope: CorrectionScope | undefined =
    rawScope === 'headword' ||
    rawScope === 'meaning' ||
    rawScope === 'example_sentence' ||
    rawScope === 'sentence_mcq'
      ? rawScope
      : undefined;

  return {
    correction_id: String(d.correction_id),
    targetType,
    correctionScope,
    word_id: String(d.word_id ?? ''),
    meaning_id: String(d.meaning_id ?? ''),
    entry_id: String(d.entry_id ?? ''),
    mcq_id: typeof d.mcq_id === 'string' ? d.mcq_id : undefined,
    sentence_id: typeof d.sentence_id === 'string' ? d.sentence_id : undefined,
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
    originalTargetWord:
      typeof d.originalTargetWord === 'string' ? d.originalTargetWord : undefined,
    suggestedTargetWord:
      typeof d.suggestedTargetWord === 'string' ? d.suggestedTargetWord : undefined,
    originalTranslationEn:
      typeof d.originalTranslationEn === 'string' ? d.originalTranslationEn : undefined,
    suggestedTranslationEn:
      typeof d.suggestedTranslationEn === 'string' ? d.suggestedTranslationEn : undefined,
    originalContextClueSa:
      typeof d.originalContextClueSa === 'string' ? d.originalContextClueSa : undefined,
    suggestedContextClueSa:
      typeof d.suggestedContextClueSa === 'string' ? d.suggestedContextClueSa : undefined,
    originalGrammaticalClue:
      typeof d.originalGrammaticalClue === 'string' ? d.originalGrammaticalClue : undefined,
    suggestedGrammaticalClue:
      typeof d.suggestedGrammaticalClue === 'string' ? d.suggestedGrammaticalClue : undefined,
    originalWhyCorrect:
      typeof d.originalWhyCorrect === 'string' ? d.originalWhyCorrect : undefined,
    suggestedWhyCorrect:
      typeof d.suggestedWhyCorrect === 'string' ? d.suggestedWhyCorrect : undefined,
    reason: String(d.reason ?? ''),
    submittedByUid: String(d.submittedByUid ?? ''),
    submittedByName: String(d.submittedByName ?? ''),
    submittedByEmail: String(d.submittedByEmail ?? ''),
    status: (d.status as WordCorrectionStatus) ?? 'pending',
    adminComment: typeof d.adminComment === 'string' ? d.adminComment : undefined,
    reviewedByUid: typeof d.reviewedByUid === 'string' ? d.reviewedByUid : undefined,
    reviewedByName: typeof d.reviewedByName === 'string' ? d.reviewedByName : undefined,
    reviewedByEmail: typeof d.reviewedByEmail === 'string' ? d.reviewedByEmail : undefined,
    createdAtIso: timestampToIso(d.createdAt),
    updatedAtIso: timestampToIso(d.updatedAt),
  };
}

export function formatShortDateTime(iso?: string): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
