import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Languages } from 'lucide-react';
import {
  CORPUS_LANGUAGES,
  getCorpusLanguageMeta,
  type CorpusLanguage,
} from '../types/app.js';

interface LanguageDropdownProps {
  language: CorpusLanguage;
  onSwitchLanguage: (lang: CorpusLanguage) => void;
  align?: 'left' | 'right';
  compactOnMobile?: boolean;
  variant?: 'default' | 'header';
}

export function LanguageDropdown({
  language,
  onSwitchLanguage,
  align = 'right',
  compactOnMobile = false,
  variant = 'default',
}: LanguageDropdownProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const current = getCorpusLanguageMeta(language);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const triggerClasses =
    variant === 'header'
      ? open
        ? 'border-amber-300 bg-white/20 text-white shadow-sm ring-2 ring-amber-400/40'
        : 'border-white/25 bg-white/10 text-white hover:bg-white/20 hover:border-white/40'
      : open
      ? 'border-[#1E40AF] bg-[#DBEAFE] text-[#1E3A8A] shadow-sm ring-2 ring-[#BFDBFE]'
      : 'border-[#93C5FD] bg-[#EFF6FF] text-[#1E3A8A] hover:bg-[#DBEAFE] hover:border-[#60A5FA]';

  return (
    <div ref={containerRef} className="relative inline-block text-left">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Select language edition (current: ${current.name})`}
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex items-center gap-2 rounded-lg border px-2.5 sm:px-3 py-1.5 min-h-[38px] text-xs font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${triggerClasses}`}
      >
        <Languages
          className={`h-3.5 w-3.5 shrink-0 ${
            variant === 'header' ? 'text-amber-300' : 'text-[#1E40AF]'
          }`}
        />
        <span className="inline-flex items-center gap-1.5">
          <span
            className={`inline-flex items-center justify-center rounded px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold tracking-wide ${
              variant === 'header'
                ? 'bg-[#D97706] text-white'
                : 'bg-[#1E40AF] text-white'
            }`}
          >
            {current.badgeText}
          </span>
          <span
            className={`${current.scriptClass} font-semibold ${
              variant === 'header' ? 'text-white' : 'text-slate-900'
            }`}
          >
            {current.nativeName}
          </span>
          <span
            className={`${compactOnMobile ? 'hidden sm:inline' : 'inline'} ${
              variant === 'header' ? 'text-slate-200' : 'text-slate-600'
            }`}
          >
            ({current.name})
          </span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform shrink-0 ${
            variant === 'header' ? 'text-amber-300' : 'text-[#1E40AF]'
          } ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Language editions"
          className={`absolute ${
            align === 'left' ? 'left-0' : 'right-0'
          } mt-2 w-72 rounded-xl border border-slate-200 bg-white py-1.5 shadow-lg ring-1 ring-slate-900/5 z-50`}
        >
          <div className="px-3 py-1.5 border-b border-slate-100 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Language Edition
            </span>
            <span className="text-[11px] font-mono-tabular text-slate-400">
              {CORPUS_LANGUAGES.length} active
            </span>
          </div>

          <div className="py-1 px-1.5 space-y-0.5">
            {CORPUS_LANGUAGES.map((item) => {
              const isSelected = item.id === language;
              return (
                <a
                  key={item.id}
                  role="option"
                  aria-selected={isSelected}
                  href={item.href}
                  onClick={(e) => {
                    e.preventDefault();
                    setOpen(false);
                    if (item.id !== language) {
                      onSwitchLanguage(item.id);
                    }
                  }}
                  className={`flex items-start justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                    isSelected
                      ? 'bg-[#EFF6FF] text-[#1E3A8A] ring-1 ring-[#BFDBFE]'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span
                      className={`mt-0.5 inline-flex items-center justify-center rounded px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold tracking-wide shrink-0 ${
                        isSelected
                          ? 'bg-[#1E40AF] text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {item.badgeText}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-semibold">
                        <span className={item.scriptClass}>{item.nativeName}</span>
                        <span className={isSelected ? 'text-[#1E40AF]' : 'text-slate-600'}>
                          · {item.name}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 truncate mt-0.5">{item.subtitle}</p>
                    </div>
                  </div>

                  {isSelected && (
                    <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#1E40AF] shrink-0">
                      <Check className="h-3.5 w-3.5" />
                    </span>
                  )}
                </a>
              );
            })}
          </div>

          <div className="mt-1 border-t border-slate-100 px-3 pt-1.5 pb-1 text-[11px] text-slate-500">
            Extensible multi-language edition switcher
          </div>
        </div>
      )}
    </div>
  );
}
