const MR_INDEP_VOWELS: Record<string, string> = {
  अ: 'a',
  आ: 'ā',
  इ: 'i',
  ई: 'ī',
  उ: 'u',
  ऊ: 'ū',
  ऋ: 'ṛ',
  ए: 'e',
  ॲ: 'æ',
  ऐ: 'ai',
  ओ: 'o',
  ऑ: 'ô',
  औ: 'au',
};

const MR_MATRAS: Record<string, string> = {
  'ा': 'ā',
  'ि': 'i',
  'ী': 'ī',
  'ी': 'ī',
  'ु': 'u',
  'ू': 'ū',
  'ृ': 'ṛ',
  'े': 'e',
  'ॅ': 'æ',
  'ै': 'ai',
  'ो': 'o',
  'ॉ': 'ô',
  'ौ': 'au',
};

const MR_CONSONANTS: Record<string, string> = {
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  ङ: 'ṅ',
  च: 'c',
  छ: 'ch',
  ज: 'j',
  झ: 'jh',
  ञ: 'ñ',
  ट: 'ṭ',
  ঠ: 'ṭh',
  ठ: 'ṭh',
  ड: 'ḍ',
  ढ: 'ḍh',
  ण: 'ṇ',
  त: 't',
  थ: 'th',
  द: 'd',
  ध: 'dh',
  न: 'n',
  प: 'p',
  फ: 'ph',
  ब: 'b',
  भ: 'bh',
  म: 'm',
  य: 'y',
  र: 'r',
  ऱ: 'r',
  ल: 'l',
  ळ: 'ḷ',
  ऴ: 'ḻ',
  व: 'v',
  श: 'ś',
  ष: 'ṣ',
  स: 's',
  ह: 'h',
  क़: 'q',
  ख़: 'kh',
  ग़: 'gh',
  ज़: 'z',
  ड़: 'ṛ',
  ढ़: 'ṛh',
  फ़: 'f',
};

const MR_MODIFIERS: Record<string, string> = {
  'ं': 'ṃ',
  'ः': 'ḥ',
  'ँ': '̃',
};

const MR_VIRAMA = '्';

export function isMarathiDevanagariText(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

/**
 * Romanizes Marathi Devanagari script into readable ISO-15919 / academic Latin transliteration,
 * accounting for Marathi schwa deletion at word boundaries and preserving clusters like -tra / -rtha.
 */
export function marathiToLatin(text: string): string {
  const chars = Array.from(text.trim());
  let out = '';

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];
    const prev = chars[i - 1];

    // Marathi ज्ञ -> dny
    if (ch === 'ज' && next === MR_VIRAMA && chars[i + 2] === 'ञ') {
      out += 'dny';
      const after = chars[i + 3];
      if (after && MR_MATRAS[after]) {
        out += MR_MATRAS[after];
        i += 3;
      } else {
        out += 'a';
        i += 2;
      }
      continue;
    }

    if (MR_CONSONANTS[ch]) {
      out += MR_CONSONANTS[ch];
      if (next === MR_VIRAMA) {
        i++;
      } else if (next && MR_MATRAS[next]) {
        out += MR_MATRAS[next];
        i++;
      } else {
        const nextIsBoundary = !next || next === ' ' || /[।॥.,;:!?'"()\-]/.test(next);
        const afterCluster = prev === MR_VIRAMA;
        if (nextIsBoundary && i > 0 && !afterCluster) {
          // Word-final quiescent schwa in modern Marathi
        } else {
          out += 'a';
        }
      }
    } else if (MR_INDEP_VOWELS[ch]) {
      out += MR_INDEP_VOWELS[ch];
    } else if (MR_MODIFIERS[ch]) {
      out += MR_MODIFIERS[ch];
    } else if (MR_MATRAS[ch]) {
      out += MR_MATRAS[ch];
    } else if (ch === MR_VIRAMA) {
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
 * Canonicalizes a Marathi headword by trimming punctuation and whitespace while preserving
 * Marathi nominal/adjectival endings intact.
 */
export function canonicalizeMarathiHeadword(raw: string): string {
  return raw
    .trim()
    .replace(/[।॥.,;:"'()\[\]]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeMarathiSentenceSignature(sentence: string): string {
  return sentence
    .trim()
    .replace(/[।॥.,;:!?'"“”‘’()\-–—]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Extracts the inflected Marathi token matching a lemma inside a Marathi sentence.
 * Handles direct case suffixes (-ला, -ना, -त, -ने, -नी, -चा/-ची/-चे/-च्या, -वर, -मध्ये, -शी, -हून, -कडे)
 * as well as Marathi oblique stems (-ा -> -्या, consonant -> -ा).
 */
export function extractMarathiTargetTokenInSentence(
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
    'ा',
    'ी',
    'े',
    'ं',
    'ो',
    'ला',
    'ना',
    'त',
    'ने',
    'नी',
    'शी',
    'हून',
    'वर',
    'मध्ये',
    'कडे',
    'चा',
    'ची',
    'चे',
    'च्या',
    'तून',
    'ही',
    'च',
  ];

  const variants = new Set<string>([headword, canonicalWord]);
  for (const s of suffixes) {
    variants.add(`${canonicalWord}${s}`);
    variants.add(`${canonicalWord}ा${s}`);
  }

  for (const tok of tokens) {
    if (variants.has(tok)) return tok;
  }

  const chars = Array.from(canonicalWord);
  if (chars.length < 2) return null;

  const last = chars[chars.length - 1];
  const stem =
    chars.length >= 2 && MR_MATRAS[last] ? chars.slice(0, -1).join('') : canonicalWord;

  if (Array.from(stem).length >= 2) {
    for (const tok of tokens) {
      if (tok.startsWith(stem) && Array.from(tok).length <= chars.length + 7) {
        return tok;
      }
      // Handle oblique palatal stem (e.g., काटा -> काट्या...)
      if (last === 'ा' && tok.startsWith(`${stem}्या`) && Array.from(tok).length <= chars.length + 7) {
        return tok;
      }
    }
  }

  return null;
}

/**
 * Picks the clearest Marathi example clause from slash-delimited WordNet gloss examples,
 * preferring one that actually contains the target token.
 */
export function selectBestMarathiExampleSegment(
  exRaw: string,
  headword: string,
  canonicalWord: string
): { example: string; targetTok: string | null } {
  const cleaned = exRaw.replace(/^["\s;|/]+|["\s;|/]+$/g, '').trim();
  if (!cleaned) return { example: '', targetTok: null };

  const segments = cleaned
    .split(/\s*\/\s*/)
    .map((s) => s.replace(/^["\s]+|["\s]+$/g, '').trim())
    .filter((s) => s.length >= 8 && s.length <= 220 && isMarathiDevanagariText(s));

  for (const seg of segments) {
    const tok = extractMarathiTargetTokenInSentence(seg, headword, canonicalWord);
    if (tok) {
      return { example: seg, targetTok: tok };
    }
  }

  if (cleaned.length >= 10 && cleaned.length <= 220 && isMarathiDevanagariText(cleaned)) {
    const tok = extractMarathiTargetTokenInSentence(cleaned, headword, canonicalWord);
    if (tok) return { example: cleaned, targetTok: tok };
  }

  return { example: '', targetTok: null };
}

export function prepareMarathiForTts(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

const MR_PHONETIC_VOWELS: Record<string, string> = {
  अ: 'a',
  आ: 'aa',
  इ: 'i',
  ई: 'ee',
  उ: 'u',
  ऊ: 'oo',
  ऋ: 'ri',
  ए: 'e',
  ॲ: 'ae',
  ऐ: 'ai',
  ओ: 'o',
  ऑ: 'au',
  औ: 'au',
};

const MR_PHONETIC_MATRAS: Record<string, string> = {
  'ा': 'aa',
  'ि': 'i',
  'ी': 'ee',
  'ु': 'u',
  'ू': 'oo',
  'ृ': 'ri',
  'े': 'e',
  'ॅ': 'ae',
  'ै': 'ai',
  'ो': 'o',
  'ॉ': 'au',
  'ौ': 'au',
};

const MR_PHONETIC_CONSONANTS: Record<string, string> = {
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  ङ: 'ng',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  झ: 'jh',
  ञ: 'n',
  ट: 't',
  ठ: 'th',
  ड: 'd',
  ढ: 'dh',
  ण: 'n',
  त: 't',
  থ: 'th',
  थ: 'th',
  द: 'd',
  ध: 'dh',
  न: 'n',
  प: 'p',
  फ: 'ph',
  ब: 'b',
  भ: 'bh',
  म: 'm',
  य: 'y',
  र: 'r',
  ऱ: 'r',
  ल: 'l',
  ळ: 'l',
  ऴ: 'l',
  व: 'v',
  श: 'sh',
  ष: 'sh',
  स: 's',
  ह: 'h',
};

/**
 * Fallback phonetic approximation for Standard Marathi when no native `mr-IN`
 * browser speech synthesis voice is installed.
 */
export function marathiToPhoneticVoiceFallback(text: string): string {
  const cleaned = prepareMarathiForTts(text);
  const chars = Array.from(cleaned);
  let out = '';

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];
    const prev = chars[i - 1];

    // Marathi ज्ञ -> dny
    if (ch === 'ज' && next === MR_VIRAMA && chars[i + 2] === 'ञ') {
      out += 'dny';
      const after = chars[i + 3];
      if (after && MR_PHONETIC_MATRAS[after]) {
        out += MR_PHONETIC_MATRAS[after];
        i += 3;
      } else {
        out += 'a';
        i += 2;
      }
      continue;
    }

    if (MR_PHONETIC_CONSONANTS[ch]) {
      out += MR_PHONETIC_CONSONANTS[ch];
      if (next === MR_VIRAMA) {
        i++;
      } else if (next && MR_PHONETIC_MATRAS[next]) {
        out += MR_PHONETIC_MATRAS[next];
        i++;
      } else {
        const prevIsBoundary = i === 0 || chars[i - 1] === ' ';
        const nextIsBoundary = !next || next === ' ' || /[।॥.,;:!?'"()\-]/.test(next);
        const afterCluster = prev === MR_VIRAMA;
        if (!nextIsBoundary || prevIsBoundary || afterCluster) {
          out += 'a';
        }
      }
    } else if (MR_PHONETIC_VOWELS[ch]) {
      out += MR_PHONETIC_VOWELS[ch];
    } else if (MR_PHONETIC_MATRAS[ch]) {
      out += MR_PHONETIC_MATRAS[ch];
    } else if (ch === 'ं') {
      out += 'n';
    } else if (ch === 'ः') {
      out += 'h';
    } else if (ch === 'ँ') {
      out += 'n';
    } else if (ch === '।' || ch === '॥') {
      out += '. ';
    } else if (ch === MR_VIRAMA) {
      // skip
    } else {
      out += ch;
    }
  }

  return out.replace(/\s+/g, ' ').trim();
}
