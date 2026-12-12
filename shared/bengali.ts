const BN_INDEP_VOWELS: Record<string, string> = {
  অ: 'a',
  আ: 'ā',
  ই: 'i',
  ঈ: 'ī',
  উ: 'u',
  ऊ: 'ū',
  ঊ: 'ū',
  ঋ: 'ṛ',
  এ: 'e',
  ঐ: 'oi',
  ও: 'o',
  ঔ: 'ou',
};

const BN_MATRAS: Record<string, string> = {
  'া': 'ā',
  'ি': 'i',
  'ী': 'ī',
  'ু': 'u',
  'ূ': 'ū',
  'ৃ': 'ṛ',
  'ে': 'e',
  'ৈ': 'oi',
  'ো': 'o',
  'ৌ': 'ou',
};

const BN_CONSONANTS: Record<string, string> = {
  ক: 'k',
  খ: 'kh',
  গ: 'g',
  ঘ: 'gh',
  ঙ: 'ṅ',
  চ: 'c',
  ছ: 'ch',
  জ: 'j',
  ঝ: 'jh',
  ঞ: 'ñ',
  ট: 'ṭ',
  ঠ: 'ṭh',
  ড: 'ḍ',
  ঢ: 'ḍh',
  ণ: 'ṇ',
  ত: 't',
  থ: 'th',
  দ: 'd',
  ধ: 'dh',
  ন: 'n',
  প: 'p',
  ফ: 'ph',
  ব: 'b',
  ভ: 'bh',
  ম: 'm',
  য: 'j',
  র: 'r',
  ল: 'l',
  শ: 'ś',
  ষ: 'ṣ',
  স: 's',
  হ: 'h',
  ড়: 'ṛ',
  ঢ়: 'ṛh',
  য়: 'y',
  ৎ: 't',
};

const BN_MODIFIERS: Record<string, string> = {
  'ং': 'ṃ',
  'ঃ': 'ḥ',
  'ঁ': '̃',
};

const BN_HASANT = '্';

export function isBengaliText(text: string): boolean {
  return /[\u0980-\u09FF]/.test(text);
}

/**
 * Romanizes Bengali script into readable ISO-15919 / academic Latin transliteration.
 */
export function bengaliToLatin(text: string): string {
  const chars = Array.from(text.trim());
  let out = '';

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];

    if (BN_CONSONANTS[ch]) {
      out += BN_CONSONANTS[ch];
      if (ch === 'ৎ') {
        continue;
      }
      if (next === BN_HASANT) {
        i++;
      } else if (next && BN_MATRAS[next]) {
        out += BN_MATRAS[next];
        i++;
      } else if (next && (next === ' ' || /[।.,;:!?'"()\-]/.test(next)) && i > 0) {
        // Word-final inherent vowel is typically quiescent in modern Bengali except single-letter/conjunct words
      } else if (!next && i > 0) {
        // Final silent inherent vowel in multi-syllable Bengali words
      } else {
        out += 'a';
      }
    } else if (BN_INDEP_VOWELS[ch]) {
      out += BN_INDEP_VOWELS[ch];
    } else if (BN_MODIFIERS[ch]) {
      out += BN_MODIFIERS[ch];
    } else if (BN_MATRAS[ch]) {
      out += BN_MATRAS[ch];
    } else if (ch === BN_HASANT) {
      // skip
    } else if (ch === '।' || ch === '॥') {
      out += '.';
    } else {
      out += ch;
    }
  }

  return out;
}

/**
 * Canonicalizes a Bengali headword by trimming punctuation and whitespace.
 */
export function canonicalizeBengaliHeadword(raw: string): string {
  return raw
    .trim()
    .replace(/[।॥.,;:"'()\[\]]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeBengaliSentenceSignature(sentence: string): string {
  return sentence
    .trim()
    .replace(/[।॥.,;:!?'"“”‘’()\-–—]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Extracts the inflected Bengali token matching a lemma inside a Bengali sentence.
 * Handles common nominal case suffixes (-এ, -তে, -য়ে, -র, -এর, -কে, -টা, -টি, -গুলো, -রা, -য়)
 * and common verbal stems (e.g., খোলা -> খোলো / খুলে / খুলছে / খোলে).
 */
export function extractBengaliTargetTokenInSentence(
  sentence: string,
  headword: string,
  canonicalWord: string
): string | null {
  if (!sentence) return null;
  const tokens = sentence
    .trim()
    .split(/[\s,।॥?!."“”'()\-/]+/)
    .filter(Boolean);

  const variants = new Set([
    headword,
    canonicalWord,
    `${canonicalWord}ে`,
    `${canonicalWord}য়`,
    `${canonicalWord}র`,
    `${canonicalWord}ের`,
    `${canonicalWord}কে`,
    `${canonicalWord}তে`,
    `${canonicalWord}য়ে`,
    `${canonicalWord}টা`,
    `${canonicalWord}টি`,
    `${canonicalWord}গুলো`,
    `${canonicalWord}রা`,
    `${canonicalWord}দের`,
    `${canonicalWord}ও`,
    `${canonicalWord}ই`,
  ]);

  for (const tok of tokens) {
    if (variants.has(tok)) return tok;
  }

  const chars = Array.from(canonicalWord);
  if (chars.length < 2) return null;

  // Stem before trailing matra (e.g., খোলা -> খোল, কাঁটা -> কাঁট, তারা -> তার)
  const last = chars[chars.length - 1];
  const stem =
    chars.length >= 3 && BN_MATRAS[last] ? chars.slice(0, -1).join('') : canonicalWord;

  if (Array.from(stem).length >= 2) {
    for (const tok of tokens) {
      if (tok.startsWith(stem) && Array.from(tok).length <= chars.length + 5) {
        return tok;
      }
    }
  }

  // Bengali vowel alternation for verb roots (e.g. খোলা -> খুলছে / খুলেছিল)
  if (chars.length >= 3 && chars[1] === 'ো') {
    const uStem = `${chars[0]}ু${chars.slice(2, BN_MATRAS[last] ? -1 : undefined).join('')}`;
    if (Array.from(uStem).length >= 2) {
      for (const tok of tokens) {
        if (tok.startsWith(uStem) && Array.from(tok).length <= chars.length + 5) {
          return tok;
        }
      }
    }
  }

  return null;
}

/**
 * Picks the clearest Bengali example clause from slash-delimited WordNet gloss examples,
 * preferring one that actually contains the target token.
 */
export function selectBestBengaliExampleSegment(
  exRaw: string,
  headword: string,
  canonicalWord: string
): { example: string; targetTok: string | null } {
  const cleaned = exRaw.replace(/^["\s;|/]+|["\s;|/]+$/g, '').trim();
  if (!cleaned) return { example: '', targetTok: null };

  const segments = cleaned
    .split(/\s*\/\s*/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 8 && s.length <= 220 && isBengaliText(s));

  for (const seg of segments) {
    const tok = extractBengaliTargetTokenInSentence(seg, headword, canonicalWord);
    if (tok) {
      return { example: seg, targetTok: tok };
    }
  }

  if (cleaned.length >= 10 && cleaned.length <= 220 && isBengaliText(cleaned)) {
    const tok = extractBengaliTargetTokenInSentence(cleaned, headword, canonicalWord);
    if (tok) return { example: cleaned, targetTok: tok };
  }

  return { example: '', targetTok: null };
}

export function prepareBengaliForTts(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

const BN_PHONETIC_VOWELS: Record<string, string> = {
  অ: 'o',
  আ: 'aa',
  ই: 'i',
  ঈ: 'ee',
  উ: 'u',
  ঊ: 'oo',
  ঋ: 'ri',
  এ: 'e',
  ঐ: 'oi',
  ও: 'o',
  ঔ: 'ou',
};

const BN_PHONETIC_MATRAS: Record<string, string> = {
  'া': 'aa',
  'ি': 'i',
  'ী': 'ee',
  'ু': 'u',
  'ূ': 'oo',
  'ৃ': 'ri',
  'ে': 'e',
  'ৈ': 'oi',
  'ো': 'o',
  'ৌ': 'ou',
};

const BN_PHONETIC_CONSONANTS: Record<string, string> = {
  ক: 'k',
  খ: 'kh',
  গ: 'g',
  ঘ: 'gh',
  ঙ: 'ng',
  চ: 'ch',
  ছ: 'chh',
  জ: 'j',
  ঝ: 'jh',
  ঞ: 'n',
  ট: 't',
  ঠ: 'th',
  ड: 'd',
  ড: 'd',
  ঢ: 'dh',
  ণ: 'n',
  ত: 't',
  থ: 'th',
  দ: 'd',
  ध: 'dh',
  ধ: 'dh',
  ন: 'n',
  প: 'p',
  ফ: 'ph',
  ব: 'b',
  ভ: 'bh',
  ম: 'm',
  য: 'j',
  র: 'r',
  ল: 'l',
  শ: 'sh',
  ষ: 'sh',
  স: 's',
  হ: 'h',
  ড়: 'r',
  ঢ়: 'rh',
  য়: 'y',
  ৎ: 't',
};

/**
 * Fallback phonetic approximation for Standard Colloquial Bengali when no native `bn-IN` / `bn-BD`
 * browser speech synthesis voice is installed.
 */
export function bengaliToPhoneticVoiceFallback(text: string): string {
  const cleaned = prepareBengaliForTts(text);
  const chars = Array.from(cleaned);
  let out = '';

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];

    // ক্ষ -> kh (initial) / kkh (medial)
    if (ch === 'ক' && next === BN_HASANT && chars[i + 2] === 'ষ') {
      const prevIsBoundary = i === 0 || chars[i - 1] === ' ';
      out += prevIsBoundary ? 'kh' : 'kkh';
      const after = chars[i + 3];
      if (after && BN_PHONETIC_MATRAS[after]) {
        out += BN_PHONETIC_MATRAS[after];
        i += 3;
      } else {
        out += 'o';
        i += 2;
      }
      continue;
    }

    // জ্ঞ -> ggy / gg
    if (ch === 'জ' && next === BN_HASANT && chars[i + 2] === 'ঞ') {
      out += 'gg';
      const after = chars[i + 3];
      if (after && BN_PHONETIC_MATRAS[after]) {
        out += BN_PHONETIC_MATRAS[after];
        i += 3;
      } else {
        out += 'o';
        i += 2;
      }
      continue;
    }

    if (BN_PHONETIC_CONSONANTS[ch]) {
      out += BN_PHONETIC_CONSONANTS[ch];
      if (ch === 'ৎ') {
        continue;
      }
      if (next === BN_HASANT) {
        i++;
      } else if (next && BN_PHONETIC_MATRAS[next]) {
        out += BN_PHONETIC_MATRAS[next];
        i++;
      } else {
        const prevIsBoundary = i === 0 || chars[i - 1] === ' ';
        const nextIsBoundary = !next || next === ' ' || /[।.,;:!?'"()\-]/.test(next);
        if (!nextIsBoundary || prevIsBoundary) {
          out += 'o';
        }
      }
    } else if (BN_PHONETIC_VOWELS[ch]) {
      out += BN_PHONETIC_VOWELS[ch];
    } else if (BN_PHONETIC_MATRAS[ch]) {
      out += BN_PHONETIC_MATRAS[ch];
    } else if (ch === 'ং') {
      out += 'ng';
    } else if (ch === 'ঃ') {
      out += 'h';
    } else if (ch === 'ঁ') {
      out += 'n';
    } else if (ch === '।' || ch === '॥') {
      out += '. ';
    } else if (ch === BN_HASANT) {
      // skip
    } else {
      out += ch;
    }
  }

  return out.replace(/\s+/g, ' ').trim();
}
