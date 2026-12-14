import type { CorpusLanguage } from '../types/app.js';

interface SentenceHighlightProps {
  sentence: string;
  target: string;
  className?: string;
  language?: CorpusLanguage;
}

export function SentenceHighlight({
  sentence,
  target,
  className = '',
  language = 'sa',
}: SentenceHighlightProps) {
  const scriptFont =
    language === 'bn'
      ? 'font-bn'
      : language === 'mr'
      ? 'font-mr'
      : language === 'kn'
      ? 'font-kn'
      : 'font-sa';

  if (!target) {
    return <span className={`${scriptFont} ${className}`}>{sentence}</span>;
  }

  const idx = sentence.indexOf(target);
  if (idx === -1) {
    // Fallback: match base stem if inflection differs slightly
    const stem = target.slice(0, Math.max(2, target.length - 1));
    const stemIdx = sentence.indexOf(stem);
    if (stemIdx === -1) {
      return <span className={`${scriptFont} ${className}`}>{sentence}</span>;
    }
    const endIdx = sentence.indexOf(' ', stemIdx);
    const tokenEnd = endIdx === -1 ? sentence.length : endIdx;
    return (
      <span className={`${scriptFont} ${className}`}>
        {sentence.slice(0, stemIdx)}
        <mark className="rounded bg-[#E0E7FF] px-1.5 py-0.5 font-semibold text-[#1E3A8A] underline decoration-[#1E40AF]/45 underline-offset-4">
          {sentence.slice(stemIdx, tokenEnd)}
        </mark>
        {sentence.slice(tokenEnd)}
      </span>
    );
  }

  return (
    <span className={`${scriptFont} ${className}`}>
      {sentence.slice(0, idx)}
      <mark className="rounded bg-[#E0E7FF] px-1.5 py-0.5 font-semibold text-[#1E3A8A] underline decoration-[#1E40AF]/45 underline-offset-4">
        {sentence.slice(idx, idx + target.length)}
      </mark>
      {sentence.slice(idx + target.length)}
    </span>
  );
}

