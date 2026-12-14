import { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { BookOpen, CheckCircle2, Clock, Edit3, ExternalLink, HelpCircle, Search } from 'lucide-react';
import type {
  CorrectionScope,
  HydratedMcq,
  MeaningRecord,
  SourceName,
  WordCorrectionRecord,
  WordRecord,
} from '../../shared/types.js';
import type { CorpusLanguage } from '../types/app.js';
import { useAuth } from '../contexts/AuthContext.js';
import { db } from '../firebase.js';
import { PronounceButton, VoiceSettingsControl } from '../components/PronounceButton.js';
import { WordCorrectionModal } from '../components/WordCorrectionModal.js';
import { parseWordCorrectionDoc } from '../utils/corrections.js';

interface WordExplorerScreenProps {
  language?: CorpusLanguage;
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
  language = 'sa',
  words,
  meanings,
  verifiedMcqs,
  selectedWordId,
  initialSearch,
  onSelectWord,
  onLearnWord,
  onQuizWord,
}: WordExplorerScreenProps) {
  const isBn = language === 'bn';
  const isMr = language === 'mr';
  const isKn = language === 'kn';
  const scriptFont = isBn ? 'font-bn' : isMr ? 'font-mr' : isKn ? 'font-kn' : 'font-sa';
  const { user } = useAuth();
  const [search, setSearch] = useState(initialSearch);
  const [sourceFilter, setSourceFilter] = useState<'All' | SourceName>('All');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [correctionModal, setCorrectionModal] = useState<{
    entry?: MeaningRecord;
    mcq?: HydratedMcq;
    scope: CorrectionScope;
  } | null>(null);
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
          const parsed = parseWordCorrectionDoc(docSnap.data() as Record<string, unknown>);
          if (parsed) {
            rows.push(parsed);
          }
        });
        rows.sort((a, b) =>
          (b.createdAtIso ?? b.correction_id).localeCompare(a.createdAtIso ?? a.correction_id)
        );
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
  const { meaningsByWord, wordCountsBySource, availableSources, mcqCountByWord, mcqsByWord } =
    useMemo(() => {
      const mMap = new Map<string, MeaningRecord[]>();
      const countsMap = new Map<string, { primary: number; wn: number; other: number }>();
      const defaultSources = isBn
        ? ['Curated Bengali', 'Bengali WordNet']
        : isMr
        ? ['Curated Marathi', 'Marathi WordNet']
        : isKn
        ? ['Curated Kannada', 'Kannada WordNet']
        : ['Amarakosha', 'Sanskrit WordNet'];
      const sourcesSet = new Set<string>(defaultSources);

      for (const m of meanings) {
        let arr = mMap.get(m.word_id);
        if (!arr) {
          arr = [];
          mMap.set(m.word_id, arr);
        }
        arr.push(m);

        let c = countsMap.get(m.word_id);
        if (!c) {
          c = { primary: 0, wn: 0, other: 0 };
          countsMap.set(m.word_id, c);
        }
        if (
          m.source_name ===
          (isBn
            ? 'Curated Bengali'
            : isMr
            ? 'Curated Marathi'
            : isKn
            ? 'Curated Kannada'
            : 'Amarakosha')
        ) {
          c.primary += 1;
        } else if (
          m.source_name ===
          (isBn
            ? 'Bengali WordNet'
            : isMr
            ? 'Marathi WordNet'
            : isKn
            ? 'Kannada WordNet'
            : 'Sanskrit WordNet')
        ) {
          c.wn += 1;
        } else {
          c.other += 1;
        }

        if (m.source_name) sourcesSet.add(String(m.source_name));
      }

      const qCountMap = new Map<string, number>();
      const qListMap = new Map<string, HydratedMcq[]>();
      for (const q of verifiedMcqs) {
        qCountMap.set(q.word_id, (qCountMap.get(q.word_id) ?? 0) + 1);
        const list = qListMap.get(q.word_id);
        if (list) list.push(q);
        else qListMap.set(q.word_id, [q]);
      }

      return {
        meaningsByWord: mMap,
        wordCountsBySource: countsMap,
        availableSources: Array.from(sourcesSet),
        mcqCountByWord: qCountMap,
        mcqsByWord: qListMap,
      };
    }, [meanings, verifiedMcqs, isBn, isMr, isKn]);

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
  const activeWordMcqs = useMemo(
    () => (activeWord ? mcqsByWord.get(activeWord.word_id) ?? [] : []),
    [activeWord, mcqsByWord]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Lexical Reference · {words.length.toLocaleString()} Polysemous Headwords
          </p>
          <h1 className="font-display text-2xl font-semibold text-slate-900 sm:text-3xl">
            {isBn
              ? 'Bengali Word Explorer'
              : isMr
              ? 'Marathi Word Explorer'
              : isKn
              ? 'Kannada Word Explorer'
              : 'Sanskrit Word Explorer'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {isBn
              ? 'Inspect verified polysemous senses from Bengali WordNet, Curated Bengali lexicon, and imported glossaries.'
              : isMr
              ? 'Inspect verified polysemous senses from Marathi WordNet, Curated Marathi lexicon, and imported glossaries.'
              : isKn
              ? 'Inspect verified polysemous senses from Kannada WordNet, Curated Kannada lexicon, and imported glossaries.'
              : 'Inspect verified polysemous senses from Amarakosha, Sanskrit WordNet, and imported koshas.'}
          </p>
        </div>

        {/* Search Input */}
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              isBn
                ? 'Filter by Bengali script, transliteration, gloss, or synset...'
                : isMr
                ? 'Filter by Marathi Devanagari, transliteration, gloss, or synset...'
                : isKn
                ? 'Filter by Kannada script, transliteration, gloss, or synset...'
                : 'Filter by Devanagari, IAST, gloss, or synset...'
            }
            aria-label={
              isBn
                ? 'Filter Bengali words'
                : isMr
                ? 'Filter Marathi words'
                : isKn
                ? 'Filter Kannada words'
                : 'Filter Sanskrit words'
            }
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus:outline-none"
          />
        </div>
      </div>

      {/* Mobile Horizontal Word Strip */}
      <div className="flex lg:hidden items-center gap-2 overflow-x-auto pb-1">
        {visibleWords.length === 0 ? (
          <p className="text-xs text-slate-500">
            No matching {isBn ? 'Bengali' : isMr ? 'Marathi' : isKn ? 'Kannada' : 'Sanskrit'} words found.
          </p>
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
                  <span className={scriptFont}>{w.word}</span>{' '}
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
              <span>{isBn || isMr || isKn ? 'Curated · WordNet' : 'Amarakosha · WordNet'}</span>
            </div>
            {visibleWords.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No matching {isBn ? 'Bengali' : isMr ? 'Marathi' : isKn ? 'Kannada' : 'Sanskrit'}{' '}
                words found for &ldquo;{search}&rdquo;.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[560px] overflow-y-auto">
                {visibleWords.map((w) => {
                  const isSelected = activeWord?.word_id === w.word_id;
                  const c = wordCountsBySource.get(w.word_id) ?? { primary: 0, wn: 0, other: 0 };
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
                          <span className={`${scriptFont} text-lg font-semibold`}>{w.word}</span>
                          <span className="text-xs text-slate-500">{w.transliteration}</span>
                        </div>
                        <span className="font-mono-tabular text-xs text-slate-400">{w.word_id}</span>
                      </div>
                      <p className="mt-1 font-mono-tabular text-xs text-slate-500">
                        {isBn || isMr || isKn ? 'Curated' : 'Amarakosha'}: {c.primary} · WordNet:{' '}
                        {c.wn}
                        {c.other > 0 ? ` · Custom: ${c.other}` : ''}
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
                      <h2 className={`${scriptFont} text-3xl font-semibold text-slate-900`}>
                        {activeWord.word}
                      </h2>
                      <span className="text-sm font-medium text-slate-500">
                        {activeWord.transliteration}
                      </span>
                      <span className="font-mono-tabular text-xs text-slate-400">
                        {activeWord.word_id}
                      </span>
                      <PronounceButton
                        speechKey={`explorer-word-${language}-${activeWord.word_id}`}
                        language={language}
                        text={activeWord.word}
                        transliteration={activeWord.transliteration}
                        label={
                          isBn
                            ? 'Listen (Bengali)'
                            : isMr
                            ? 'Listen (Marathi)'
                            : isKn
                            ? 'Listen (Kannada)'
                            : 'Listen (Indic)'
                        }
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
                    {activeMeanings.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setCorrectionModal({ entry: activeMeanings[0], scope: 'headword' })
                        }
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#1E40AF] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Correct Headword
                      </button>
                    )}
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
                    <VoiceSettingsControl language={language} />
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
                                : entry.source_name === 'Sanskrit WordNet' ||
                                  entry.source_name === 'Bengali WordNet' ||
                                  entry.source_name === 'Marathi WordNet' ||
                                  entry.source_name === 'Kannada WordNet'
                                ? 'Synset'
                                : entry.source_name === 'Curated Bengali' ||
                                  entry.source_name === 'Curated Marathi' ||
                                  entry.source_name === 'Curated Kannada'
                                ? 'Core'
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
                              onClick={() => setCorrectionModal({ entry, scope: 'meaning' })}
                              className="inline-flex min-h-[36px] sm:min-h-[30px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#1E40AF] whitespace-nowrap cursor-pointer"
                            >
                              <Edit3 className="h-3 w-3" />
                              Correct Entry
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-baseline">
                          <div className="sm:col-span-3 flex items-center gap-2">
                            <span className={`${scriptFont} text-lg font-semibold text-slate-900`}>
                              {entry.headword}
                            </span>
                            <PronounceButton
                              speechKey={`explorer-head-${language}-${entry.entry_id}`}
                              language={language}
                              text={entry.headword}
                              size="sm"
                              variant="subtle"
                            />
                          </div>
                          <div className="sm:col-span-9 space-y-1">
                            <p className="text-sm font-medium text-slate-900">{entry.meaning_en}</p>
                            {entry.meaning_sa && (
                              <p className={`${scriptFont} text-sm text-slate-600`}>
                                {entry.meaning_sa}
                              </p>
                            )}
                            {entry.example_sa ? (
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <p className={`${scriptFont} text-sm text-slate-700`}>
                                  <span className="font-sans text-xs font-medium text-slate-500 mr-2">
                                    Example:
                                  </span>
                                  {entry.example_sa}
                                </p>
                                <PronounceButton
                                  speechKey={`explorer-ex-${language}-${entry.entry_id}`}
                                  language={language}
                                  text={entry.example_sa}
                                  size="sm"
                                  variant="subtle"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCorrectionModal({ entry, scope: 'example_sentence' })
                                  }
                                  className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:border-[#1E40AF]/40 hover:bg-white hover:text-[#1E40AF] whitespace-nowrap cursor-pointer"
                                >
                                  <Edit3 className="h-3 w-3" />
                                  Correct Sentence
                                </button>
                              </div>
                            ) : (
                              <div className="pt-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCorrectionModal({ entry, scope: 'example_sentence' })
                                  }
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1E40AF] hover:underline cursor-pointer"
                                >
                                  <Edit3 className="h-3 w-3" />
                                  Add / Suggest Example Sentence
                                </button>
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
                                {(userCorrection.reviewedByName || userCorrection.reviewedByEmail) &&
                                  ` (${
                                    userCorrection.reviewedByName && userCorrection.reviewedByEmail
                                      ? `${userCorrection.reviewedByName} · ${userCorrection.reviewedByEmail}`
                                      : userCorrection.reviewedByName || userCorrection.reviewedByEmail
                                  })`}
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

              {/* Example Sentences in Context for this Headword */}
              {activeWordMcqs.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Example Sentences in Context ({activeWordMcqs.length})
                      </h3>
                      <p className="text-xs text-slate-500">
                        Inspect contextual sentences for{' '}
                        <span className={`${scriptFont} font-medium text-slate-700`}>
                          {activeWord.word}
                        </span>{' '}
                        or suggest a sentence correction for admin review.
                      </p>
                    </div>
                  </div>
                  <div className="divide-y divide-slate-200">
                    {activeWordMcqs.map((q) => {
                      const sentenceCorr = myCorrectionByMeaningId.get(q.mcq_id);
                      return (
                        <div key={q.mcq_id} className="p-5 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono-tabular font-medium text-slate-700">
                                {q.sentence_id} · {q.mcq_id}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {q.source_name} ({q.source_ref})
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <PronounceButton
                                speechKey={`explorer-mcq-sent-${language}-${q.mcq_id}`}
                                language={language}
                                text={q.sentence_sa}
                                label="Listen Sentence"
                                size="sm"
                                variant="subtle"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setCorrectionModal({ mcq: q, scope: 'sentence_mcq' })
                                }
                                className="inline-flex min-h-[34px] sm:min-h-[30px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#1E40AF] whitespace-nowrap cursor-pointer"
                              >
                                <Edit3 className="h-3 w-3" />
                                Correct Sentence
                              </button>
                            </div>
                          </div>
                          <p className={`${scriptFont} text-base font-medium text-slate-900`}>
                            {q.sentence_sa}
                          </p>
                          <p className="text-sm text-slate-600">{q.translation_en}</p>
                          <p className="text-xs text-slate-500">
                            Contextual sense:{' '}
                            <span className="font-medium text-slate-800">
                              {q.options[q.correct_index]}
                            </span>
                          </p>
                          {sentenceCorr && (
                            <p className="pt-1 text-xs text-slate-600">
                              Your sentence correction:{' '}
                              <span
                                className={`font-semibold ${
                                  sentenceCorr.status === 'pending'
                                    ? 'text-amber-700'
                                    : sentenceCorr.status === 'rejected'
                                    ? 'text-red-700'
                                    : 'text-emerald-700'
                                }`}
                              >
                                {sentenceCorr.status === 'pending'
                                  ? 'Pending admin review'
                                  : sentenceCorr.status === 'rejected'
                                  ? 'Rejected by admin'
                                  : sentenceCorr.status === 'edited_accepted'
                                  ? 'Edited & accepted by admin'
                                  : 'Accepted by admin'}
                              </span>
                              {(sentenceCorr.reviewedByName || sentenceCorr.reviewedByEmail) &&
                                ` (${
                                  sentenceCorr.reviewedByName && sentenceCorr.reviewedByEmail
                                    ? `${sentenceCorr.reviewedByName} · ${sentenceCorr.reviewedByEmail}`
                                    : sentenceCorr.reviewedByName || sentenceCorr.reviewedByEmail
                                })`}
                              {sentenceCorr.adminComment && ` — ${sentenceCorr.adminComment}`}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {correctionModal && (
        <WordCorrectionModal
          key={
            correctionModal.mcq
              ? `${correctionModal.mcq.mcq_id}-${correctionModal.scope}`
              : `${correctionModal.entry?.id}-${correctionModal.scope}`
          }
          entry={correctionModal.entry ?? null}
          mcq={correctionModal.mcq ?? null}
          language={language}
          initialScope={correctionModal.scope}
          onClose={() => setCorrectionModal(null)}
          onSubmitted={(record) => {
            setMyCorrections((prev) => [record, ...prev]);
            setCorrectionBanner(
              `Correction submitted for "${record.originalHeadword}" (${record.entry_id}). The admin has been notified for review.`
            );
          }}
        />
      )}
    </div>
  );
}
