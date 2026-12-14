const KN_INDEP_VOWELS: Record<string, string> = {
  ಅ: 'a',
  ಆ: 'ā',
  ಇ: 'i',
  ಈ: 'ī',
  ಉ: 'u',
  ಊ: 'ū',
  ಋ: 'ṛ',
  ೠ: 'ṝ',
  ಎ: 'e',
  ಏ: 'ē',
  ಐ: 'ai',
  ಒ: 'o',
  ಓ: 'ō',
  ಔ: 'au',
};

const KN_MATRAS: Record<string, string> = {
  'ಾ': 'ā',
  'ಿ': 'i',
  'ೀ': 'ī',
  'ು': 'u',
  'ೂ': 'ū',
  'ೃ': 'ṛ',
  'ೄ': 'ṝ',
  'ೆ': 'e',
  'ೇ': 'ē',
  'ೈ': 'ai',
  'ೊ': 'o',
  'ೋ': 'ō',
  'ೌ': 'au',
};

const KN_CONSONANTS: Record<string, string> = {
  ಕ: 'k',
  ಖ: 'kh',
  ಗ: 'g',
  ಘ: 'gh',
  ಙ: 'ṅ',
  ಚ: 'c',
  ಛ: 'ch',
  ಜ: 'j',
  ಝ: 'jh',
  ಞ: 'ñ',
  ಟ: 'ṭ',
  ಠ: 'ṭh',
  ಡ: 'ḍ',
  ಢ: 'ḍh',
  ಣ: 'ṇ',
  ತ: 't',
  ಥ: 'th',
  ದ: 'd',
  ಧ: 'dh',
  ನ: 'n',
  ಪ: 'p',
  ಫ: 'ph',
  ಬ: 'b',
  ಭ: 'bh',
  ಮ: 'm',
  ಯ: 'y',
  ರ: 'r',
  ಱ: 'ṟ',
  ಲ: 'l',
  ಳ: 'ḷ',
  ೞ: 'ḻ',
  ವ: 'v',
  ಶ: 'ś',
  ಷ: 'ṣ',
  ಸ: 's',
  ಹ: 'h',
};

const KN_MODIFIERS: Record<string, string> = {
  'ಂ': 'ṃ',
  'ಃ': 'ḥ',
};

const KN_VIRAMA = '್';

export function isKannadaText(text: string): boolean {
  return /[\u0C80-\u0CFF]/.test(text);
}

/**
 * Romanizes Kannada script into ISO-15919 academic Latin transliteration.
 * Kannada natively retains inherent final short 'a' unless explicitly suppressed by virama (್).
 */
export function kannadaToLatin(text: string): string {
  const chars = Array.from(text.trim());
  let out = '';

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];

    if (KN_CONSONANTS[ch]) {
      out += KN_CONSONANTS[ch];
      if (next === KN_VIRAMA) {
        i++;
      } else if (next && KN_MATRAS[next]) {
        out += KN_MATRAS[next];
        i++;
      } else {
        out += 'a';
      }
    } else if (KN_INDEP_VOWELS[ch]) {
      out += KN_INDEP_VOWELS[ch];
    } else if (KN_MODIFIERS[ch]) {
      out += KN_MODIFIERS[ch];
    } else if (KN_MATRAS[ch]) {
      out += KN_MATRAS[ch];
    } else if (ch === KN_VIRAMA) {
      // skip stray halant
    } else if (ch === '।' || ch === '॥') {
      out += '.';
    } else {
      out += ch;
    }
  }

  return out;
}

export function canonicalizeKannadaHeadword(raw: string): string {
  return raw
    .trim()
    .replace(/[।॥.,;:"'()\[\]]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeKannadaSentenceSignature(sentence: string): string {
  return sentence
    .trim()
    .replace(/[।॥.,;:!?'"“”‘’()\-–—]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Extracts the inflected Kannada token matching a headword inside a Kannada sentence.
 * Handles common Kannada vibhakti / nominal & verbal suffixes (-ಉ, -ನ್ನು, -ಅನ್ನು, -ಗೆ, -ಕ್ಕೆ,
 * -ಇಂದ, -ದಿಂದ, -ಲ್ಲಿ, -ಅಲ್ಲಿ, -ದ, -ಗಳು, -ಗಳಿಗೆ, -ಗಳಲ್ಲಿ, -ಯ, -ವ, etc.) and vowel sandhi drops.
 */
export function extractKannadaTargetTokenInSentence(
  sentence: string,
  headword: string,
  canonicalWord: string
): string | null {
  if (!sentence) return null;
  const tokens = sentence
    .trim()
    .split(/[\s,।॥?!."“”'()\-/]+/)
    .filter(Boolean);

  const suffixes = [
    '',
    'ು',
    'ನ್ನು',
    'ಅನ್ನು',
    'ಗೆ',
    'ಕ್ಕೆ',
    'ಇಗೆ',
    'ಇಂದ',
    'ದಿಂದ',
    'ಲ್ಲಿ',
    'ಅಲ್ಲಿ',
    'ದ',
    'ಅದ',
    'ಗಳು',
    'ಗಳ',
    'ಗಳಿಗೆ',
    'ಗಳಲ್ಲಿ',
    'ಗಳಿಂದ',
    'ಗಳೂ',
    'ಯ',
    'ಯು',
    'ಯನ್ನು',
    'ಯಲ್ಲಿ',
    'ಯಿಂದ',
    'ವ',
    'ವು',
    'ವನ್ನು',
    'ವಲ್ಲಿ',
    'ವಾದ',
    'ೂ',
    'ೇ',
    'ನ್ನು',
    'ವುದು',
    'ತ್ತದೆ',
    'ದರು',
    'ದನು',
    'ದಳು',
  ];

  const variants = new Set<string>([headword, canonicalWord]);
  for (const s of suffixes) {
    variants.add(`${canonicalWord}${s}`);
  }

  // Stem after stripping final matra or -ು / -ಉ / -ಇ / -ಎ
  const chars = Array.from(canonicalWord);
  if (chars.length >= 2) {
    const last = chars[chars.length - 1];
    if (KN_MATRAS[last] || last === KN_VIRAMA) {
      const bareStem = chars.slice(0, -1).join('');
      for (const s of suffixes) {
        variants.add(`${bareStem}${s}`);
      }
    }
  }

  for (const tok of tokens) {
    if (variants.has(tok)) return tok;
  }

  if (chars.length < 2) return null;
  const last = chars[chars.length - 1];
  const stem =
    chars.length >= 2 && (KN_MATRAS[last] || last === KN_VIRAMA)
      ? chars.slice(0, -1).join('')
      : canonicalWord;

  if (Array.from(stem).length >= 2) {
    for (const tok of tokens) {
      if (tok.startsWith(stem) && Array.from(tok).length <= chars.length + 8) {
        return tok;
      }
    }
  }

  return null;
}

/**
 * Picks the clearest Kannada example sentence from slash-delimited gloss examples,
 * preferring one containing the target headword.
 */
export function selectBestKannadaExampleSegment(
  exRaw: string,
  headword: string,
  canonicalWord: string
): { example: string; targetTok: string | null } {
  const cleaned = exRaw.replace(/^["\s;|/]+|["\s;|/]+$/g, '').trim();
  if (!cleaned) return { example: '', targetTok: null };

  const segments = cleaned
    .split(/\s*\/\s*/)
    .map((s) => s.replace(/^["\s]+|["\s]+$/g, '').trim())
    .filter((s) => s.length >= 8 && s.length <= 240 && isKannadaText(s));

  for (const seg of segments) {
    const tok = extractKannadaTargetTokenInSentence(seg, headword, canonicalWord);
    if (tok) {
      return { example: seg, targetTok: tok };
    }
  }

  if (cleaned.length >= 10 && cleaned.length <= 240 && isKannadaText(cleaned)) {
    const tok = extractKannadaTargetTokenInSentence(cleaned, headword, canonicalWord);
    if (tok) return { example: cleaned, targetTok: tok };
  }

  return { example: '', targetTok: null };
}

export function prepareKannadaForTts(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

const KN_PHONETIC_VOWELS: Record<string, string> = {
  ಅ: 'a',
  ಆ: 'aa',
  ಇ: 'i',
  ಈ: 'ee',
  ಉ: 'u',
  ಊ: 'oo',
  ಋ: 'ru',
  ಎ: 'e',
  ಏ: 'ae',
  ಐ: 'ai',
  ಒ: 'o',
  ಓ: 'oh',
  ಔ: 'au',
};

const KN_PHONETIC_MATRAS: Record<string, string> = {
  'ಾ': 'aa',
  'ಿ': 'i',
  'ೀ': 'ee',
  'ು': 'u',
  'ೂ': 'oo',
  'ೃ': 'ru',
  'ೆ': 'e',
  'ೇ': 'ae',
  'ೈ': 'ai',
  'ೊ': 'o',
  'ೋ': 'oh',
  'ೌ': 'au',
};

const KN_PHONETIC_CONSONANTS: Record<string, string> = {
  ಕ: 'k',
  ಖ: 'kh',
  ಗ: 'g',
  ಘ: 'gh',
  ಙ: 'ng',
  ಚ: 'ch',
  ಛ: 'chh',
  ಜ: 'j',
  ಝ: 'jh',
  ಞ: 'n',
  ಟ: 't',
  ಠ: 'th',
  ಡ: 'd',
  ಢ: 'dh',
  ಣ: 'n',
  ತ: 't',
  ಥ: 'th',
  ದ: 'd',
  ಧ: 'dh',
  ನ: 'n',
  ಪ: 'p',
  ಫ: 'ph',
  ಬ: 'b',
  ಭ: 'bh',
  ಮ: 'm',
  ಯ: 'y',
  ರ: 'r',
  ಱ: 'r',
  ಲ: 'l',
  ಳ: 'l',
  ೞ: 'l',
  ವ: 'v',
  ಶ: 'sh',
  ಷ: 'sh',
  ಸ: 's',
  ಹ: 'h',
};

/**
 * Fallback phonetic approximation for Standard Kannada when no native `kn-IN`
 * browser speech synthesis voice is installed.
 */
export function kannadaToPhoneticVoiceFallback(text: string): string {
  const cleaned = prepareKannadaForTts(text);
  const chars = Array.from(cleaned);
  let out = '';

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];

    if (KN_PHONETIC_CONSONANTS[ch]) {
      out += KN_PHONETIC_CONSONANTS[ch];
      if (next === KN_VIRAMA) {
        i++;
      } else if (next && KN_PHONETIC_MATRAS[next]) {
        out += KN_PHONETIC_MATRAS[next];
        i++;
      } else {
        out += 'a';
      }
    } else if (KN_PHONETIC_VOWELS[ch]) {
      out += KN_PHONETIC_VOWELS[ch];
    } else if (KN_PHONETIC_MATRAS[ch]) {
      out += KN_PHONETIC_MATRAS[ch];
    } else if (ch === 'ಂ') {
      out += 'm';
    } else if (ch === 'ಃ') {
      out += 'ha';
    } else if (ch === '।' || ch === '॥') {
      out += '. ';
    } else if (ch === KN_VIRAMA) {
      // skip
    } else {
      out += ch;
    }
  }

  return out.replace(/\s+/g, ' ').trim();
}
