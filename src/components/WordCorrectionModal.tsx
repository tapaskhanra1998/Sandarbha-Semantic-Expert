import { useState, type FormEvent } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { CheckCircle2, Edit3, LogIn, X } from 'lucide-react';
import type { MeaningRecord, WordCorrectionRecord } from '../../shared/types.js';
import { useAuth } from '../contexts/AuthContext.js';
import { db, handleFirestoreError, OperationType } from '../firebase.js';

interface WordCorrectionModalProps {
  entry: MeaningRecord | null;
  onClose: () => void;
  onSubmitted: (record: WordCorrectionRecord) => void;
}

export function WordCorrectionModal({
  entry,
  onClose,
  onSubmitted,
}: WordCorrectionModalProps) {
  const { user, signingIn, signInWithGoogle } = useAuth();

  const [suggestedHeadword, setSuggestedHeadword] = useState(entry?.headword ?? '');
  const [suggestedMeaningEn, setSuggestedMeaningEn] = useState(entry?.meaning_en ?? '');
  const [suggestedMeaningSa, setSuggestedMeaningSa] = useState(entry?.meaning_sa ?? '');
  const [suggestedExampleSa, setSuggestedExampleSa] = useState(entry?.example_sa ?? '');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!entry) return null;

  const isVerifiedAccount = Boolean(user && user.emailVerified && user.email);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !user.emailVerified || !user.email) return;

    const cleanHeadword = suggestedHeadword.trim().slice(0, 120);
    const cleanMeaningEn = suggestedMeaningEn.trim().slice(0, 500);
    const cleanMeaningSa = suggestedMeaningSa.trim().slice(0, 500);
    const cleanExampleSa = suggestedExampleSa.trim().slice(0, 600);
    const cleanReason = reason.trim().slice(0, 500);

    if (!cleanHeadword || !cleanMeaningEn) {
      setError('Headword and English meaning cannot be empty.');
      return;
    }
    if (!cleanReason) {
      setError('Please describe the correction or reference source.');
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

    const correctionId = `CORR_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const submittedByName = (
      user.displayName ||
      user.email.split('@')[0] ||
      'Contributor'
    ).slice(0, 120);

    const payload = {
      correction_id: correctionId,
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

      onSubmitted({
        ...payload,
        createdAtIso: new Date().toISOString(),
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not submit correction. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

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
                Suggest Entry Correction
              </h2>
            </div>
            <p className="text-xs text-slate-500">
              <span className="font-sa font-semibold text-slate-700">{entry.headword}</span> ·{' '}
              {entry.entry_id} · {entry.source_name} ({entry.source_ref})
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
              Please sign in with a verified Google account to suggest corrections to Sanskrit word
              entries. All submitted corrections are sent to the Sandarbha admin team for review.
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
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="corr-headword"
                  className="block text-xs font-medium text-slate-700"
                >
                  Headword (Devanagari)
                </label>
                <input
                  id="corr-headword"
                  type="text"
                  required
                  maxLength={120}
                  value={suggestedHeadword}
                  onChange={(e) => setSuggestedHeadword(e.target.value)}
                  className="font-sa min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E40AF] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="corr-meaning-sa"
                  className="block text-xs font-medium text-slate-700"
                >
                  Sanskrit Gloss / Context (Optional)
                </label>
                <input
                  id="corr-meaning-sa"
                  type="text"
                  maxLength={500}
                  value={suggestedMeaningSa}
                  onChange={(e) => setSuggestedMeaningSa(e.target.value)}
                  className="font-sa min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E40AF] focus:outline-none"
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

            <div className="space-y-1.5">
              <label
                htmlFor="corr-example-sa"
                className="block text-xs font-medium text-slate-700"
              >
                Example Sanskrit Sentence / Verse (Optional)
              </label>
              <textarea
                id="corr-example-sa"
                rows={2}
                maxLength={600}
                value={suggestedExampleSa}
                onChange={(e) => setSuggestedExampleSa(e.target.value)}
                className="font-sa w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E40AF] focus:outline-none"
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
