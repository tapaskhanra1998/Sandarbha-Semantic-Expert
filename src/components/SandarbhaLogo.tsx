interface SandarbhaLogoProps {
  size?: 'sm' | 'md' | 'lg';
  tone?: 'dark' | 'light';
  scriptText?: string;
  scriptClass?: string;
  showSubtitle?: boolean;
  className?: string;
}

export function SandarbhaLogo({
  size = 'md',
  tone = 'dark',
  scriptText,
  scriptClass = 'font-sa',
  showSubtitle = false,
  className = '',
}: SandarbhaLogoProps) {
  const iconBoxSize =
    size === 'lg' ? 'h-12 w-12' : size === 'sm' ? 'h-8 w-8' : 'h-10 w-10';
  const titleSize =
    size === 'lg' ? 'text-2xl sm:text-3xl' : size === 'sm' ? 'text-base sm:text-lg' : 'text-xl';
  const scriptSize =
    size === 'lg' ? 'text-lg sm:text-xl' : size === 'sm' ? 'text-sm sm:text-base' : 'text-base';

  const wordmarkColor = tone === 'light' ? 'text-white' : 'text-[#0F172A]';
  const scriptColor = tone === 'light' ? 'text-amber-300' : 'text-[#1E40AF]';
  const subtitleColor = tone === 'light' ? 'text-slate-300' : 'text-slate-500';
  const emblemRing =
    tone === 'light'
      ? 'bg-white/10 ring-1 ring-amber-400/50 shadow-sm'
      : 'bg-[#0F1E4A] ring-1 ring-[#D97706]/50 shadow-sm';

  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <span
        aria-hidden="true"
        className={`inline-flex shrink-0 items-center justify-center rounded-xl ${iconBoxSize} ${emblemRing}`}
      >
        <svg viewBox="0 0 36 36" fill="none" className="h-[72%] w-[72%]">
          <rect
            x="4"
            y="6"
            width="28"
            height="24"
            rx="5"
            stroke="#F59E0B"
            strokeWidth="2"
            fill="#172B6B"
          />
          <path
            d="M18 9.5C15.2 9.5 11.5 10.4 9 11.8V25.2C11.5 23.9 15.2 23.1 18 23.1C20.8 23.1 24.5 23.9 27 25.2V11.8C24.5 10.4 20.8 9.5 18 9.5Z"
            fill="#F8FAFC"
            fillOpacity="0.95"
          />
          <path d="M18 10V23" stroke="#0F1E4A" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="18" cy="16.5" r="3.4" fill="#D97706" stroke="#0F1E4A" strokeWidth="1.3" />
          <circle cx="18" cy="16.5" r="1.2" fill="#FEF3C7" />
        </svg>
      </span>

      <span className="flex flex-col leading-none">
        <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
          <span className={`font-display font-semibold tracking-tight ${titleSize} ${wordmarkColor}`}>
            Sandarbha
          </span>
          {scriptText && (
            <span className={`${scriptClass} font-normal ${scriptSize} ${scriptColor}`}>
              · {scriptText}
            </span>
          )}
        </span>
        {showSubtitle && (
          <span className={`mt-1 text-[11px] font-medium tracking-wide ${subtitleColor}`}>
            Context-Aware Indic Lexicon
          </span>
        )}
      </span>
    </span>
  );
}
