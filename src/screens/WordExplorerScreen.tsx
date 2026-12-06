import { useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, Clock, ExternalLink, HelpCircle, Search } from 'lucide-react';
import type { HydratedMcq, MeaningRecord, SourceName, WordRecord } from '../../shared/types.js';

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
  const [search, setSearch] = useState(initialSearch);
  const [sourceFilter, setSourceFilter] = useState<'All' | SourceName>('All');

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
      return meanings.some(
        (m) =>
          m.word_id === w.word_id &&
          (m.meaning_en.toLowerCase().includes(q) ||
            m.meaning_sa.includes(q) ||
            m.headword.includes(q) ||
            m.source_ref.toLowerCase().includes(q))
      );
    });
  }, [words, meanings, search]);

  const activeWord =
    filteredWords.find((w) => w.word_id === selectedWordId) ??
    filteredWords[0] ??
    words[0];

  const activeMeanings = useMemo(() => {
    if (!activeWord) return [];
    const q = search.trim().toLowerCase();
    return meanings.filter((m) => {
      if (m.word_id !== activeWord.word_id) return false;
      if (sourceFilter !== 'All' && m.source_name !== sourceFilter) return false;
      if (!q) return true;
      // If query matched the headword itself, show all senses of that headword
      if (
        activeWord.word.includes(q) ||
        activeWord.transliteration.toLowerCase().includes(q)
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
  }, [activeWord, meanings, sourceFilter, search]);

  const activeMcqCount = activeWord
    ? verifiedMcqs.filter((q) => q.word_id === activeWord.word_id).length
    : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">Lexical Reference</p>
          <h1 className="font-display text-2xl font-semibold text-slate-900 sm:text-3xl">
            Sanskrit Word Explorer
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Inspect verified polysemous senses from Amarakosha and Sanskrit WordNet before practicing.
          </p>
        </div>

        {/* Search Input */}
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by Devanagari, gloss, or synset..."
            aria-label="Filter Sanskrit words"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus:outline-none"
          />
        </div>
      </div>

      {/* Mobile Horizontal Word Strip */}
      <div className="flex lg:hidden items-center gap-2 overflow-x-auto pb-1">
        {filteredWords.length === 0 ? (
          <p className="text-xs text-slate-500">No matching Sanskrit words found.</p>
        ) : (
          filteredWords.map((w) => {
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
          })
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Word Directory (Desktop) */}
        <aside className="hidden lg:block lg:col-span-4 space-y-2">
          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-medium text-slate-600 flex items-center justify-between">
              <span>Headwords ({filteredWords.length})</span>
              <span>Amarakosha · WordNet</span>
            </div>
            {filteredWords.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No matching Sanskrit words found for &ldquo;{search}&rdquo;.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[560px] overflow-y-auto">
                {filteredWords.map((w) => {
                  const isSelected = activeWord?.word_id === w.word_id;
                  const amCount = meanings.filter(
                    (m) => m.word_id === w.word_id && m.source_name === 'Amarakosha'
                  ).length;
                  const wnCount = meanings.filter(
                    (m) => m.word_id === w.word_id && m.source_name === 'Sanskrit WordNet'
                  ).length;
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
                        Amarakosha: {amCount} · WordNet: {wnCount}
                      </p>
                    </button>
                  );
                })}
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
                    <div className="flex items-baseline gap-3">
                      <h2 className="font-sa text-3xl font-semibold text-slate-900">
                        {activeWord.word}
                      </h2>
                      <span className="text-sm font-medium text-slate-500">
                        {activeWord.transliteration}
                      </span>
                      <span className="font-mono-tabular text-xs text-slate-400">
                        {activeWord.word_id}
                      </span>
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
                    {(['All', 'Amarakosha', 'Sanskrit WordNet'] as const).map((src) => (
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
                  <span className="font-mono-tabular text-xs text-slate-500">
                    Showing {activeMeanings.length} entries
                  </span>
                </div>
              </div>

              {/* Entries List */}
              <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-200">
                {activeMeanings.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No entries match the current source filter or search term.
                  </div>
                ) : (
                  activeMeanings.map((entry) => (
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
                            {entry.source_name === 'Amarakosha' ? 'Verse' : 'Synset'}{' '}
                            {entry.source_ref}
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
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
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-baseline">
                        <div className="sm:col-span-3">
                          <span className="font-sa text-lg font-semibold text-slate-900">
                            {entry.headword}
                          </span>
                        </div>
                        <div className="sm:col-span-9 space-y-1">
                          <p className="text-sm font-medium text-slate-900">{entry.meaning_en}</p>
                          {entry.meaning_sa && (
                            <p className="font-sa text-sm text-slate-600">{entry.meaning_sa}</p>
                          )}
                          {entry.example_sa && (
                            <p className="pt-1 font-sa text-sm text-slate-700">
                              <span className="font-sans text-xs font-medium text-slate-500 mr-2">
                                Example:
                              </span>
                              {entry.example_sa}
                            </p>
                          )}
                        </div>
                      </div>
                    </article>
                  ))
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
