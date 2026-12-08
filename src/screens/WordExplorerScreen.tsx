import { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { BookOpen, CheckCircle2, Clock, Edit3, ExternalLink, HelpCircle, Search } from 'lucide-react';
import type {
  HydratedMcq,
  MeaningRecord,
  SourceName,
  WordCorrectionRecord,
  WordRecord,
} from '../../shared/types.js';
import { useAuth } from '../contexts/AuthContext.js';
import { db } from '../firebase.js';
import { PronounceButton, VoiceSettingsControl } from '../components/PronounceButton.js';
import { WordCorrectionModal } from '../components/WordCorrectionModal.js';

interface WordExplorerScreenProps {
  words: WordRecord[];
  meanings: MeaningRecord[];
  verifiedMcqs: HydratedMcq[];
  selectedWordId: string;
  initialSearch: string;
  onSelectWord: (wordId: string) => void;
  onLearnWord: (wordId: string) => void;
  onQuizWord: (wordId: string) => void;
}

const PAGE_SIZE = 40;

export function WordExplorerScreen({
  words,
  meanings,
  verifiedMcqs,
  selectedWordId,
  initialSearch,
  onSelectWord,
  onLearnWord,
  onQuizWord,
}: WordExplorerScreenProps) {
  const { user } = useAuth();
  const [search, setSearch] = useState(initialSearch);
  const [sourceFilter, setSourceFilter] = useState<'All' | SourceName>('All');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [correctionEntry, setCorrectionEntry] = useState<MeaningRecord | null>(null);
  const [correctionBanner, setCorrectionBanner] = useState<string | null>(null);
  const [myCorrections, setMyCorrections] = useState<WordCorrectionRecord[]>([]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [search]);

  useEffect(() => {
    if (!user?.emailVerified) {
      setMyCorrections([]);
      return;
    }
    const uid = user.uid;
    let active = true;
    async function loadMyCorrections() {
      try {
        const q = query(
          collection(db, 'word_corrections'),
          where('submittedByUid', '==', uid),
          limit(50)
        );
        const snap = await getDocs(q);
        if (!active) return;
        const rows: WordCorrectionRecord[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          if (d && d.correction_id) {
            rows.push({
              correction_id: String(d.correction_id),
              word_id: String(d.word_id ?? ''),
              meaning_id: String(d.meaning_id ?? ''),
              entry_id: String(d.entry_id ?? ''),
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
              reason: String(d.reason ?? ''),
              submittedByUid: String(d.submittedByUid ?? ''),
              submittedByName: String(d.submittedByName ?? ''),
              submittedByEmail: String(d.submittedByEmail ?? ''),
              status: (d.status as WordCorrectionRecord['status']) ?? 'pending',
              adminComment: typeof d.adminComment === 'string' ? d.adminComment : undefined,
            });
          }
        });
        setMyCorrections(rows);
      } catch {
        // Ignore if user has no submitted corrections yet
      }
    }
    void loadMyCorrections();
    return () => {
      active = false;
    };
  }, [user]);

  const myCorrectionByMeaningId = useMemo(() => {
    const map = new Map<string, WordCorrectionRecord>();
    for (const c of myCorrections) {
      if (!map.has(c.meaning_id)) {
        map.set(c.meaning_id, c);
      }
    }
    return map;
  }, [myCorrections]);

  // Pre-index meanings & MCQs by word_id in O(M) so rendering never runs nested .filter()
  const { meaningsByWord, wordCountsBySource, availableSources, mcqCountByWord } = useMemo(() => {
    const mMap = new Map<string, MeaningRecord[]>();
    const countsMap = new Map<string, { am: number; wn: number; other: number }>();
    const sourcesSet = new Set<string>(['Amarakosha', 'Sanskrit WordNet']);

    for (const m of meanings) {
      let arr = mMap.get(m.word_id);
      if (!arr) {
        arr = [];
        mMap.set(m.word_id, arr);
      }
      arr.push(m);

      let c = countsMap.get(m.word_id);
      if (!c) {
        c = { am: 0, wn: 0, other: 0 };
        countsMap.set(m.word_id, c);
      }
      if (m.source_name === 'Amarakosha') c.am += 1;
      else if (m.source_name === 'Sanskrit WordNet') c.wn += 1;
      else c.other += 1;

      if (m.source_name) sourcesSet.add(String(m.source_name));
    }

    const qCountMap = new Map<string, number>();
    for (const q of verifiedMcqs) {
      qCountMap.set(q.word_id, (qCountMap.get(q.word_id) ?? 0) + 1);
    }

    return {
      meaningsByWord: mMap,
      wordCountsBySource: countsMap,
      availableSources: Array.from(sourcesSet),
      mcqCountByWord: qCountMap,
    };
  }, [meanings, verifiedMcqs]);

  const filteredWords = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return words;
    return words.filter((w) => {
      if (
        w.word.includes(q) ||
        w.transliteration.toLowerCase().includes(q) ||
        w.summary_en.toLowerCase().includes(q) ||
        w.word_id.toLowerCase().includes(q)
      ) {
        return true;
      }
      const list = meaningsByWord.get(w.word_id) ?? [];
      return list.some(
        (m) =>
          m.meaning_en.toLowerCase().includes(q) ||
          m.meaning_sa.includes(q) ||
          m.headword.includes(q) ||
          m.source_ref.toLowerCase().includes(q)
      );
    });
  }, [words, meaningsByWord, search]);

  const visibleWords = useMemo(
    () => filteredWords.slice(0, visibleLimit),
    [filteredWords, visibleLimit]
  );

  const activeWord =
    filteredWords.find((w) => w.word_id === selectedWordId) ??
    filteredWords[0] ??
    words[0];

  const activeMeanings = useMemo(() => {
    if (!activeWord) return [];
    const list = meaningsByWord.get(activeWord.word_id) ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((m) => {
      if (sourceFilter !== 'All' && m.source_name !== sourceFilter) return false;
      if (!q) return true;
      if (
        activeWord.word.includes(q) ||
        activeWord.transliteration.toLowerCase().includes(q) ||
        activeWord.word_id.toLowerCase().includes(q)
      ) {
        return true;
      }
      return (
        m.meaning_en.toLowerCase().includes(q) ||
        m.meaning_sa.includes(q) ||
        m.headword.includes(q) ||
        m.source_ref.toLowerCase().includes(q)
      );
    });
  }, [activeWord, meaningsByWord, sourceFilter, search]);

  const activeMcqCount = activeWord ? mcqCountByWord.get(activeWord.word_id) ?? 0 : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Lexical Reference · {words.length.toLocaleString()} Polysemous Headwords
          </p>
          <h1 className="font-display text-2xl font-semibold text-slate-900 sm:text-3xl">
            Sanskrit Word Explorer
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Inspect verified polysemous senses from Amarakosha, Sanskrit WordNet, and imported koshas.
          </p>
        </div>

        {/* Search Input */}
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by Devanagari, IAST, gloss, or synset..."
            aria-label="Filter Sanskrit words"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus:outline-none"
          />
        </div>
      </div>

      {/* Mobile Horizontal Word Strip */}
      <div className="flex lg:hidden items-center gap-2 overflow-x-auto pb-1">
        {visibleWords.length === 0 ? (
          <p className="text-xs text-slate-500">No matching Sanskrit words found.</p>
        ) : (
          <>
            {visibleWords.map((w) => {
              const isSelected = activeWord?.word_id === w.word_id;
              return (
                <button
                  key={`mob-${w.word_id}`}
                  type="button"
                  onClick={() => onSelectWord(w.word_id)}
                  className={`min-h-[44px] rounded-lg border px-3.5 py-2 text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isSelected
                      ? 'border-[#1E40AF] bg-[#EEF2FF] text-[#1E3A8A] font-semibold'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="font-sa">{w.word}</span>{' '}
                  <span className="text-xs font-normal text-slate-500">{w.transliteration}</span>
                </button>
              );
            })}
            {filteredWords.length > visibleLimit && (
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-medium text-[#1E40AF] whitespace-nowrap shrink-0 cursor-pointer"
              >
                +{Math.min(PAGE_SIZE, filteredWords.length - visibleLimit)} more
              </button>
            )}
          </>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Word Directory (Desktop) */}
        <aside className="hidden lg:block lg:col-span-4 space-y-2">
          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-medium text-slate-600 flex items-center justify-between">
              <span>Headwords ({filteredWords.length.toLocaleString()})</span>
              <span>Amarakosha · WordNet</span>
            </div>
            {visibleWords.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No matching Sanskrit words found for &ldquo;{search}&rdquo;.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[560px] overflow-y-auto">
                {visibleWords.map((w) => {
                  const isSelected = activeWord?.word_id === w.word_id;
                  const c = wordCountsBySource.get(w.word_id) ?? { am: 0, wn: 0, other: 0 };
                  return (
                    <button
                      key={w.word_id}
                      type="button"
                      onClick={() => onSelectWord(w.word_id)}
                      className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#EEF2FF] text-[#1E3A8A]'
                          : 'bg-white text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-baseline justify-between">
                        <div className="flex items-baseline gap-2">
                          <span className="font-sa text-lg font-semibold">{w.word}</span>
                          <span className="text-xs text-slate-500">{w.transliteration}</span>
                        </div>
                        <span className="font-mono-tabular text-xs text-slate-400">{w.word_id}</span>
                      </div>
                      <p className="mt-1 font-mono-tabular text-xs text-slate-500">
                        Amarakosha: {c.am} · WordNet: {c.wn}
                        {c.other > 0 ? ` · Kosha: ${c.other}` : ''}
                      </p>
                    </button>
                  );
                })}
                {filteredWords.length > visibleLimit && (
                  <div className="p-3 text-center bg-slate-50">
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                      className="text-xs font-medium text-[#1E40AF] hover:underline cursor-pointer"
                    >
                      Load next {Math.min(PAGE_SIZE, filteredWords.length - visibleLimit)} of{' '}
                      {(filteredWords.length - visibleLimit).toLocaleString()} remaining headwords →
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>

        {/* Right Lexical Detail Panel */}
        <section className="lg:col-span-8 space-y-5">
          {activeWord && (
            <>
              <div className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-3">
                      <h2 className="font-sa text-3xl font-semibold text-slate-900">
                        {activeWord.word}
                      </h2>
                      <span className="text-sm font-medium text-slate-500">
                        {activeWord.transliteration}
                      </span>
                      <span className="font-mono-tabular text-xs text-slate-400">
                        {activeWord.word_id}
                      </span>
                      <PronounceButton
                        speechKey={`explorer-word-${activeWord.word_id}`}
                        text={activeWord.word}
                        transliteration={activeWord.transliteration}
                        label="Listen (Indic)"
                        size="md"
                        variant="primary"
                      />
                    </div>
                    <p className="text-xs font-medium text-slate-500">{activeWord.grammar_note}</p>
                    <p className="pt-1 text-sm leading-relaxed text-slate-700">
                      {activeWord.summary_en}
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 shrink-0">
                    {activeMcqCount > 0 && (
                      <button
                        type="button"
                        onClick={() => onQuizWord(activeWord.word_id)}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#B45309] px-4 py-2 text-xs font-semibold text-white shadow-sm ring-2 ring-[#FDE68A] hover:bg-[#92400E] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <HelpCircle className="h-3.5 w-3.5" />
                        Quiz ({activeMcqCount})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onLearnWord(activeWord.word_id)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      Learn in Context
                    </button>
                  </div>
                </div>

                {/* Source Filter Bar */}
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                  <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
                    {(['All', ...availableSources] as const).map((src) => (
                      <button
                        key={src}
                        type="button"
                        onClick={() => setSourceFilter(src)}
                        className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          sourceFilter === src
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {src === 'All' ? 'All Sources' : src}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <VoiceSettingsControl />
                    <span className="font-mono-tabular text-xs text-slate-500">
                      Showing {activeMeanings.length} entries
                    </span>
                  </div>
                </div>
              </div>

              {correctionBanner && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
                  <span>{correctionBanner}</span>
                  <button
                    type="button"
                    onClick={() => setCorrectionBanner(null)}
                    className="underline cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {/* Entries List */}
              <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-200">
                {activeMeanings.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No entries match the current source filter or search term.
                  </div>
                ) : (
                  activeMeanings.map((entry) => {
                    const userCorrection = myCorrectionByMeaningId.get(entry.id);
                    return (
                      <article key={entry.id} className="p-5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono-tabular font-medium text-slate-700">
                              {entry.entry_id}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-slate-700">{entry.source_name}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">
                              {entry.source_name === 'Amarakosha'
                                ? 'Verse'
                                : entry.source_name === 'Sanskrit WordNet'
                                ? 'Synset'
                                : 'Ref'}{' '}
                              {entry.source_ref}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-3">
                            <span
                              className={`inline-flex items-center gap-1 font-medium ${
                                entry.verification_status === 'verified'
                                  ? 'text-emerald-700'
                                  : 'text-amber-700'
                              }`}
                            >
                              {entry.verification_status === 'verified' ? (
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              ) : (
                                <Clock className="h-3.5 w-3.5" />
                              )}
                              {entry.verification_status === 'verified' ? 'Verified' : 'Pending'}
                            </span>
                            {entry.source_url && (
                              <a
                                href={entry.source_url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[#1E40AF] hover:underline whitespace-nowrap"
                              >
                                Source
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => setCorrectionEntry(entry)}
                              className="inline-flex min-h-[36px] sm:min-h-[30px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#1E40AF] whitespace-nowrap cursor-pointer"
                            >
                              <Edit3 className="h-3 w-3" />
                              Correction
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-baseline">
                          <div className="sm:col-span-3 flex items-center gap-2">
                            <span className="font-sa text-lg font-semibold text-slate-900">
                              {entry.headword}
                            </span>
                            <PronounceButton
                              speechKey={`explorer-head-${entry.entry_id}`}
                              text={entry.headword}
                              size="sm"
                              variant="subtle"
                            />
                          </div>
                          <div className="sm:col-span-9 space-y-1">
                            <p className="text-sm font-medium text-slate-900">{entry.meaning_en}</p>
                            {entry.meaning_sa && (
                              <p className="font-sa text-sm text-slate-600">{entry.meaning_sa}</p>
                            )}
                            {entry.example_sa && (
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <p className="font-sa text-sm text-slate-700">
                                  <span className="font-sans text-xs font-medium text-slate-500 mr-2">
                                    Example:
                                  </span>
                                  {entry.example_sa}
                                </p>
                                <PronounceButton
                                  speechKey={`explorer-ex-${entry.entry_id}`}
                                  text={entry.example_sa}
                                  size="sm"
                                  variant="subtle"
                                />
                              </div>
                            )}
                            {userCorrection && (
                              <p className="pt-1 text-xs text-slate-600">
                                Your correction:{' '}
                                <span
                                  className={`font-semibold ${
                                    userCorrection.status === 'pending'
                                      ? 'text-amber-700'
                                      : userCorrection.status === 'rejected'
                                      ? 'text-red-700'
                                      : 'text-emerald-700'
                                  }`}
                                >
                                  {userCorrection.status === 'pending'
                                    ? 'Pending admin review'
                                    : userCorrection.status === 'rejected'
                                    ? 'Rejected by admin'
                                    : userCorrection.status === 'edited_accepted'
                                    ? 'Edited & accepted by admin'
                                    : 'Accepted by admin'}
                                </span>
                                {userCorrection.adminComment && ` — ${userCorrection.adminComment}`}
                              </p>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {correctionEntry && (
        <WordCorrectionModal
          key={correctionEntry.id}
          entry={correctionEntry}
          onClose={() => setCorrectionEntry(null)}
          onSubmitted={(record) => {
            setMyCorrections((prev) => [record, ...prev]);
            setCorrectionBanner(
              `Correction submitted for "${record.originalHeadword}". The admin has been notified for review.`
            );
          }}
        />
      )}
    </div>
  );
}
