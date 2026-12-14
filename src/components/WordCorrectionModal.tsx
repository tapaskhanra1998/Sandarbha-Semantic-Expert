import { useState, type FormEvent } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { CheckCircle2, Edit3, LogIn, X } from 'lucide-react';
import type {
  CorrectionScope,
  HydratedMcq,
  MeaningRecord,
  WordCorrectionRecord,
} from '../../shared/types.js';
import { useAuth } from '../contexts/AuthContext.js';
import { db, handleFirestoreError, OperationType } from '../firebase.js';
import type { CorpusLanguage } from '../types/app.js';

interface WordCorrectionModalProps {
  entry?: MeaningRecord | null;
  mcq?: HydratedMcq | null;
  language?: CorpusLanguage;
  initialScope?: CorrectionScope;
  hideAnswerSpoilers?: boolean;
  onClose: () => void;
  onSubmitted: (record: WordCorrectionRecord) => void;
}

function formatReadableError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  try {
    const parsed = JSON.parse(err.message) as { error?: string };
    if (parsed && typeof parsed.error === 'string' && parsed.error) {
      return parsed.error;
    }
  } catch {
    // Plain error message
  }
  return err.message || fallback;
}

export function WordCorrectionModal({
  entry = null,
  mcq = null,
  language = 'sa',
  initialScope,
  hideAnswerSpoilers = false,
  onClose,
  onSubmitted,
}: WordCorrectionModalProps) {
  const { user, signingIn, signInWithGoogle } = useAuth();
  const isBn = language === 'bn';
  const isMr = language === 'mr';
  const isKn = language === 'kn';
  const langLabel = isBn ? 'Bengali' : isMr ? 'Marathi' : isKn ? 'Kannada' : 'Sanskrit';
  const scriptName = isBn ? 'Bengali Script' : isKn ? 'Kannada Script' : 'Devanagari';
  const scriptFont = isBn ? 'font-bn' : isMr ? 'font-mr' : isKn ? 'font-kn' : 'font-sa';
  const isSentenceMcq = Boolean(mcq);
  const effectiveScope: CorrectionScope = mcq ? 'sentence_mcq' : initialScope ?? 'meaning';

  // Meaning entry fields
  const [suggestedHeadword, setSuggestedHeadword] = useState(
    mcq ? mcq.target_word || mcq.word : entry?.headword ?? ''
  );
  const [suggestedMeaningEn, setSuggestedMeaningEn] = useState(
    mcq ? mcq.options[mcq.correct_index] ?? '' : entry?.meaning_en ?? ''
  );
  const [suggestedMeaningSa, setSuggestedMeaningSa] = useState(
    mcq ? mcq.explanation.context_clue_sa ?? '' : entry?.meaning_sa ?? ''
  );
  const [suggestedExampleSa, setSuggestedExampleSa] = useState(
    mcq ? mcq.sentence_sa ?? '' : entry?.example_sa ?? ''
  );

  // Sentence/MCQ-specific fields
  const [suggestedTargetWord, setSuggestedTargetWord] = useState(mcq?.target_word ?? '');
  const [suggestedTranslationEn, setSuggestedTranslationEn] = useState(mcq?.translation_en ?? '');
  const [suggestedContextClueSa, setSuggestedContextClueSa] = useState(
    mcq?.explanation.context_clue_sa ?? ''
  );
  const [suggestedGrammaticalClue, setSuggestedGrammaticalClue] = useState(
    mcq?.explanation.grammatical_clue ?? ''
  );
  const [suggestedWhyCorrect, setSuggestedWhyCorrect] = useState(
    mcq?.explanation.why_correct ?? ''
  );

  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!entry && !mcq) return null;

  const isVerifiedAccount = Boolean(user && user.emailVerified && user.email);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !user.emailVerified || !user.email) return;

    const cleanReason = reason.trim().slice(0, 500);
    if (!cleanReason) {
      setError('Please describe the correction or cite your reference.');
      return;
    }

    const submittedByName = (
      user.displayName ||
      user.email.split('@')[0] ||
      'Contributor'
    ).slice(0, 120);
    const correctionId = `CORR_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    if (mcq) {
      const origTargetWord = (mcq.target_word || mcq.word).trim().slice(0, 120);
      const origSentenceSa = mcq.sentence_sa.trim().slice(0, 600);
      const origTranslationEn = mcq.translation_en.trim().slice(0, 500);
      const origCorrectMeaning = (mcq.options[mcq.correct_index] || '').trim().slice(0, 500);
      const origContextClueSa = (mcq.explanation.context_clue_sa ?? '').trim().slice(0, 500);
      const origGrammaticalClue = (mcq.explanation.grammatical_clue ?? '').trim().slice(0, 500);
      const origWhyCorrect = (mcq.explanation.why_correct ?? '').trim().slice(0, 600);

      const cleanTargetWord = suggestedTargetWord.trim().slice(0, 120);
      const cleanSentenceSa = suggestedExampleSa.trim().slice(0, 600);
      const cleanTranslationEn = suggestedTranslationEn.trim().slice(0, 500);
      const cleanCorrectMeaning = hideAnswerSpoilers
        ? origCorrectMeaning
        : suggestedMeaningEn.trim().slice(0, 500);
      const cleanContextClueSa = hideAnswerSpoilers
        ? origContextClueSa
        : suggestedContextClueSa.trim().slice(0, 500);
      const cleanGrammaticalClue = hideAnswerSpoilers
        ? origGrammaticalClue
        : suggestedGrammaticalClue.trim().slice(0, 500);
      const cleanWhyCorrect = hideAnswerSpoilers
        ? origWhyCorrect
        : suggestedWhyCorrect.trim().slice(0, 600);

      if (!cleanTargetWord || !cleanSentenceSa || !cleanTranslationEn || !cleanCorrectMeaning) {
        setError(`Target word, ${langLabel} sentence, and English translation cannot be empty.`);
        return;
      }

      const noChanges =
        cleanTargetWord === origTargetWord &&
        cleanSentenceSa === origSentenceSa &&
        cleanTranslationEn === origTranslationEn &&
        cleanCorrectMeaning === origCorrectMeaning &&
        cleanContextClueSa === origContextClueSa &&
        cleanGrammaticalClue === origGrammaticalClue &&
        cleanWhyCorrect === origWhyCorrect;

      if (noChanges) {
        setError('Please modify at least one field before submitting a correction.');
        return;
      }

      setSubmitting(true);
      setError(null);

      const payload = {
        correction_id: correctionId,
        targetType: 'sentence_mcq' as const,
        correctionScope: 'sentence_mcq' as const,
        word_id: mcq.word_id.slice(0, 32),
        meaning_id: mcq.mcq_id.slice(0, 128),
        entry_id: `${mcq.mcq_id}/${mcq.sentence_id}`.slice(0, 128),
        mcq_id: mcq.mcq_id.slice(0, 32),
        sentence_id: mcq.sentence_id.slice(0, 32),
        word: (mcq.word || mcq.target_word).slice(0, 120),
        sourceName: String(mcq.source_name || 'Other').slice(0, 80),
        sourceRef: String(mcq.source_ref || '').slice(0, 120),
        originalHeadword: origTargetWord,
        originalMeaningEn: origCorrectMeaning,
        originalMeaningSa: origContextClueSa,
        originalExampleSa: origSentenceSa,
        suggestedHeadword: cleanTargetWord,
        suggestedMeaningEn: cleanCorrectMeaning,
        suggestedMeaningSa: cleanContextClueSa,
        suggestedExampleSa: cleanSentenceSa,
        originalTargetWord: origTargetWord,
        suggestedTargetWord: cleanTargetWord,
        originalTranslationEn: origTranslationEn,
        suggestedTranslationEn: cleanTranslationEn,
        originalContextClueSa: origContextClueSa,
        suggestedContextClueSa: cleanContextClueSa,
        originalGrammaticalClue: origGrammaticalClue,
        suggestedGrammaticalClue: cleanGrammaticalClue,
        originalWhyCorrect: origWhyCorrect,
        suggestedWhyCorrect: cleanWhyCorrect,
        reason: cleanReason,
        submittedByUid: user.uid,
        submittedByName,
        submittedByEmail: user.email.slice(0, 254),
        status: 'pending' as const,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        try {
          await setDoc(doc(db, 'word_corrections', correctionId), payload);
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `word_corrections/${correctionId}`);
        }

        const nowIso = new Date().toISOString();
        onSubmitted({
          ...payload,
          createdAtIso: nowIso,
          updatedAtIso: nowIso,
        });
        onClose();
      } catch (err) {
        setError(
          formatReadableError(err, 'Could not submit sentence correction. Please try again.')
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!entry) return;

    const cleanHeadword = suggestedHeadword.trim().slice(0, 120);
    const cleanMeaningEn = suggestedMeaningEn.trim().slice(0, 500);
    const cleanMeaningSa = suggestedMeaningSa.trim().slice(0, 500);
    const cleanExampleSa = suggestedExampleSa.trim().slice(0, 600);

    if (!cleanHeadword || !cleanMeaningEn) {
      setError('Headword and English meaning cannot be empty.');
      return;
    }

    const noChanges =
      cleanHeadword === entry.headword.trim() &&
      cleanMeaningEn === entry.meaning_en.trim() &&
      cleanMeaningSa === (entry.meaning_sa ?? '').trim() &&
      cleanExampleSa === (entry.example_sa ?? '').trim();

    if (noChanges) {
      setError('Please modify at least one field before submitting a correction.');
      return;
    }

    setSubmitting(true);
    setError(null);

    const payload = {
      correction_id: correctionId,
      targetType: 'meaning' as const,
      correctionScope: effectiveScope,
      word_id: entry.word_id.slice(0, 32),
      meaning_id: entry.id.slice(0, 128),
      entry_id: entry.entry_id.slice(0, 128),
      word: (entry.word || entry.headword).slice(0, 120),
      sourceName: String(entry.source_name || 'Other').slice(0, 80),
      sourceRef: String(entry.source_ref || '').slice(0, 120),
      originalHeadword: entry.headword.slice(0, 120),
      originalMeaningEn: entry.meaning_en.slice(0, 500),
      originalMeaningSa: (entry.meaning_sa ?? '').slice(0, 500),
      originalExampleSa: (entry.example_sa ?? '').slice(0, 600),
      suggestedHeadword: cleanHeadword,
      suggestedMeaningEn: cleanMeaningEn,
      suggestedMeaningSa: cleanMeaningSa,
      suggestedExampleSa: cleanExampleSa,
      reason: cleanReason,
      submittedByUid: user.uid,
      submittedByName,
      submittedByEmail: user.email.slice(0, 254),
      status: 'pending' as const,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      try {
        await setDoc(doc(db, 'word_corrections', correctionId), payload);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `word_corrections/${correctionId}`);
      }

      const nowIso = new Date().toISOString();
      onSubmitted({
        ...payload,
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
      });
      onClose();
    } catch (err) {
      setError(formatReadableError(err, 'Could not submit correction. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  const modalTitle =
    isSentenceMcq || effectiveScope === 'example_sentence'
      ? 'Suggest Example Sentence Correction'
      : effectiveScope === 'headword'
      ? 'Suggest Headword / Entry Correction'
      : 'Suggest Word Entry Correction';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="correction-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
    >
      <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xl space-y-5 my-auto">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Edit3 className="h-4 w-4 text-[#1E40AF]" />
              <h2
                id="correction-modal-title"
                className="font-display text-lg font-semibold text-slate-900"
              >
                {modalTitle}
              </h2>
            </div>
            <p className="text-xs text-slate-500">
              {mcq ? (
                <>
                  <span className={`${scriptFont} font-semibold text-slate-700`}>
                    {mcq.target_word}
                  </span>{' '}
                  ({mcq.word}) · {mcq.mcq_id} / {mcq.sentence_id} · {mcq.source_name} ({mcq.source_ref})
                </>
              ) : (
                <>
                  <span className={`${scriptFont} font-semibold text-slate-700`}>
                    {entry?.headword}
                  </span>{' '}
                  · {entry?.entry_id} · {entry?.source_name} ({entry?.source_ref})
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close correction dialog"
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!isVerifiedAccount ? (
          <div className="space-y-4 py-2">
            <p className="text-sm leading-relaxed text-slate-600">
              Please sign in with a verified Google account to suggest corrections to {langLabel}{' '}
              {isSentenceMcq ? 'example sentences and clues' : 'word entries'}. All submitted
              corrections are logged with your reviewer identity and sent to the Sandarbha admin team
              for approval.
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void signInWithGoogle()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#1E40AF] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
              >
                <LogIn className="h-3.5 w-3.5" />
                {signingIn ? 'Signing in…' : 'Sign in with Google'}
              </button>
            </div>
          </div>
        ) : mcq ? (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="corr-target-word"
                  className="block text-xs font-medium text-slate-700"
                >
                  Target Word in Sentence ({scriptName})
                </label>
                <input
                  id="corr-target-word"
                  type="text"
                  required
                  maxLength={120}
                  value={suggestedTargetWord}
                  onChange={(e) => setSuggestedTargetWord(e.target.value)}
                  className={`${scriptFont} min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E40AF] focus:outline-none`}
                />
              </div>

              {!hideAnswerSpoilers && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="corr-sense-en"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Contextual Meaning (Correct Sense)
                  </label>
                  <input
                    id="corr-sense-en"
                    type="text"
                    required
                    maxLength={500}
                    value={suggestedMeaningEn}
                    onChange={(e) => setSuggestedMeaningEn(e.target.value)}
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E40AF] focus:outline-none"
                  />
                </div>
              )}
            </div>

            <div className="space-y-1.5 rounded-lg border border-blue-200 bg-blue-50/30 p-3">
              <label
                htmlFor="corr-sentence-sa"
                className="flex items-center justify-between text-xs font-medium text-[#1E40AF]"
              >
                <span>
                  {langLabel} Example Sentence ({scriptName})
                </span>
                <span className="text-[11px] font-semibold">Primary Sentence Field</span>
              </label>
              <textarea
                id="corr-sentence-sa"
                required
                autoFocus
                rows={2}
                maxLength={600}
                value={suggestedExampleSa}
                onChange={(e) => setSuggestedExampleSa(e.target.value)}
                className={`${scriptFont} w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1E40AF] focus:outline-none`}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="corr-translation-en"
                className="block text-xs font-medium text-slate-700"
              >
                English Translation
              </label>
              <textarea
                id="corr-translation-en"
                required
                rows={2}
                maxLength={500}
                value={suggestedTranslationEn}
                onChange={(e) => setSuggestedTranslationEn(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E40AF] focus:outline-none"
              />
            </div>

            {!hideAnswerSpoilers && (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="corr-context-clue"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Context Clue Words ({langLabel})
                    </label>
                    <input
                      id="corr-context-clue"
                      type="text"
                      maxLength={500}
                      value={suggestedContextClueSa}
                      onChange={(e) => setSuggestedContextClueSa(e.target.value)}
                      className={`${scriptFont} min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E40AF] focus:outline-none`}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="corr-grammar-clue"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Grammatical Clue
                    </label>
                    <input
                      id="corr-grammar-clue"
                      type="text"
                      maxLength={500}
                      value={suggestedGrammaticalClue}
                      onChange={(e) => setSuggestedGrammaticalClue(e.target.value)}
                      className="min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E40AF] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="corr-why-correct"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Why This Meaning Fits (Explanation)
                  </label>
                  <textarea
                    id="corr-why-correct"
                    rows={2}
                    maxLength={600}
                    value={suggestedWhyCorrect}
                    onChange={(e) => setSuggestedWhyCorrect(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E40AF] focus:outline-none"
                  />
                </div>
              </>
            )}

            <div className="space-y-1.5">
              <label htmlFor="corr-reason" className="block text-xs font-medium text-slate-700">
                Reason / Reference for Admin Review <span className="text-red-600">*</span>
              </label>
              <textarea
                id="corr-reason"
                required
                rows={2}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={
                  isBn
                    ? 'Explain the spelling, translation, Bengali gloss, or contextual clue correction...'
                    : isMr
                    ? 'Explain the spelling, translation, Marathi gloss, or contextual clue correction...'
                    : isKn
                    ? 'Explain the spelling, translation, Kannada gloss, or contextual clue correction...'
                    : 'Explain the sandhi, spelling, translation, or contextual clue correction...'
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus:outline-none"
              />
            </div>

            {error && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-900">
                {error}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
              <span className="text-[11px] text-slate-500">
                Submitting as {user?.email}. Admin approval required before publishing.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#1E40AF] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {submitting ? 'Submitting…' : 'Send to Admin'}
                </button>
              </div>
            </div>
          </form>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div
                className={`space-y-1.5 ${
                  effectiveScope === 'headword'
                    ? 'rounded-lg border border-blue-200 bg-blue-50/30 p-2.5'
                    : ''
                }`}
              >
                <label
                  htmlFor="corr-headword"
                  className="flex items-center justify-between text-xs font-medium text-slate-700"
                >
                  <span>Headword ({scriptName})</span>
                  {effectiveScope === 'headword' && (
                    <span className="text-[11px] font-semibold text-[#1E40AF]">Target</span>
                  )}
                </label>
                <input
                  id="corr-headword"
                  type="text"
                  required
                  autoFocus={effectiveScope === 'headword'}
                  maxLength={120}
                  value={suggestedHeadword}
                  onChange={(e) => setSuggestedHeadword(e.target.value)}
                  className={`${scriptFont} min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1E40AF] focus:outline-none`}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="corr-meaning-sa"
                  className="block text-xs font-medium text-slate-700"
                >
                  {langLabel} Gloss / Context (Optional)
                </label>
                <input
                  id="corr-meaning-sa"
                  type="text"
                  maxLength={500}
                  value={suggestedMeaningSa}
                  onChange={(e) => setSuggestedMeaningSa(e.target.value)}
                  className={`${scriptFont} min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E40AF] focus:outline-none`}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="corr-meaning-en"
                className="block text-xs font-medium text-slate-700"
              >
                English Meaning
              </label>
              <textarea
                id="corr-meaning-en"
                required
                rows={2}
                maxLength={500}
                value={suggestedMeaningEn}
                onChange={(e) => setSuggestedMeaningEn(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E40AF] focus:outline-none"
              />
            </div>

            <div
              className={`space-y-1.5 ${
                effectiveScope === 'example_sentence'
                  ? 'rounded-lg border border-blue-200 bg-blue-50/30 p-3'
                  : ''
              }`}
            >
              <label
                htmlFor="corr-example-sa"
                className="flex items-center justify-between text-xs font-medium text-slate-700"
              >
                <span>
                  Example {langLabel} Sentence{isBn || isMr || isKn ? '' : ' / Verse'}
                </span>
                {effectiveScope === 'example_sentence' && (
                  <span className="text-[11px] font-semibold text-[#1E40AF]">
                    Primary Sentence Field
                  </span>
                )}
              </label>
              <textarea
                id="corr-example-sa"
                rows={2}
                autoFocus={effectiveScope === 'example_sentence'}
                maxLength={600}
                value={suggestedExampleSa}
                onChange={(e) => setSuggestedExampleSa(e.target.value)}
                placeholder={`Enter corrected or missing ${langLabel} example sentence...`}
                className={`${scriptFont} w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus:outline-none`}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="corr-reason" className="block text-xs font-medium text-slate-700">
                Reason / Reference for Admin Review <span className="text-red-600">*</span>
              </label>
              <textarea
                id="corr-reason"
                required
                rows={2}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Explain the typo, gloss improvement, or citation check..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus:outline-none"
              />
            </div>

            {error && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-900">
                {error}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
              <span className="text-[11px] text-slate-500">
                Submitting as {user?.email}. Admin approval required before publishing.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#1E40AF] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {submitting ? 'Submitting…' : 'Send to Admin'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
