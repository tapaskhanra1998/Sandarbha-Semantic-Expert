const INDEPENDENT_VOWELS: Record<string, string> = {
  अ: 'a',
  आ: 'ā',
  इ: 'i',
  ई: 'ī',
  उ: 'u',
  ऊ: 'ū',
  ऋ: 'ṛ',
  ॠ: 'ṝ',
  ऌ: 'ḷ',
  ॡ: 'ḹ',
  ए: 'e',
  ऐ: 'ai',
  ओ: 'o',
  औ: 'au',
};

const MATRAS: Record<string, string> = {
  'ा': 'ā',
  'ि': 'i',
  'ी': 'ī',
  'ु': 'u',
  'ू': 'ū',
  'ृ': 'ṛ',
  'ॄ': 'ṝ',
  'ॢ': 'ḷ',
  'ॣ': 'ḹ',
  'े': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
};

const CONSONANTS: Record<string, string> = {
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
  ल: 'l',
  व: 'v',
  श: 'ś',
  ष: 'ṣ',
  स: 's',
  ह: 'h',
  ळ: 'ḻ',
  क़: 'q',
  ख़: 'khh',
  ग़: 'ghh',
  ज़: 'z',
  ड़: 'ṛ',
  ढ़: 'ṛh',
  फ़: 'f',
  य़: 'y',
};

const MODIFIERS: Record<string, string> = {
  'ं': 'ṃ',
  'ः': 'ḥ',
  'ँ': 'm̐',
  'ऽ': "'",
  'ॐ': 'oṃ',
};

const VIRAMA = '्';

export function devanagariToIast(text: string): string {
  const chars = Array.from(text.trim());
  let out = '';

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];

    if (CONSONANTS[ch]) {
      out += CONSONANTS[ch];
      if (next === VIRAMA) {
        i++;
      } else if (next && MATRAS[next]) {
        out += MATRAS[next];
        i++;
      } else {
        out += 'a';
      }
    } else if (INDEPENDENT_VOWELS[ch]) {
      out += INDEPENDENT_VOWELS[ch];
    } else if (MODIFIERS[ch]) {
      out += MODIFIERS[ch];
    } else if (MATRAS[ch]) {
      out += MATRAS[ch];
    } else if (ch === VIRAMA) {
      // Skip stray virama
    } else if (ch === '।' || ch === '॥') {
      out += '.';
    } else {
      out += ch;
    }
  }

  return out;
}

/**
 * Canonicalizes a Sanskrit citation headword (e.g., बलः / बलम् / बलं -> बल)
 * while preserving short words and halanta stems (फल्, दिश्).
 */
export function canonicalizeHeadword(raw: string): string {
  let s = raw
    .trim()
    .replace(/[।॥.,;:"'()\[\]]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';

  // Strip common nominal citation endings (visarga, neuter -म्/-ं) when word has > 2 chars
  if (Array.from(s).length > 2) {
    s = s.replace(/(?:ः|म्|ं)$/u, '').trim();
  }
  return s || raw.trim();
}

export function normalizeSentenceSignature(sentence: string): string {
  return sentence
    .trim()
    .replace(/[।॥.,;:!?'"“”‘’()\-–—]+/g, ' ')
    .replace(/म्(?=\s|$)/gu, 'ं')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const SENSE_STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'of',
  'to',
  'in',
  'on',
  'for',
  'with',
  'by',
  'or',
  'and',
  'from',
  'as',
  'that',
  'which',
  'who',
  'is',
  'are',
  'be',
  'being',
  'having',
  'any',
  'one',
  'someone',
  'something',
  'act',
  'state',
  'quality',
  'sense',
  'noun',
  'adjective',
  'verb',
  'adverb',
]);

/**
 * Produces a normalized semantic signature from an English gloss/option
 * so cross-dictionary equivalents (e.g., "Army" vs "Army / military force")
 * are detected cleanly without collapsing unrelated senses.
 */
export function normalizeSenseSignature(sense: string): string {
  if (!sense) return '';
  // Split at em-dash / semicolon / slash to examine core head sense first
  const primary = sense
    .split(/[—;(/]/)[0]
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ');

  const tokens = primary
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !SENSE_STOPWORDS.has(t));

  if (tokens.length === 0) {
    return sense.toLowerCase().replace(/[^a-z0-9]/g, '');
  }
  // Use sorted unique top 3 lexical stems for matching within the same word_id
  const unique = Array.from(new Set(tokens)).slice(0, 3).sort();
  return unique.join('|');
}

export function extractTargetTokenInSentence(
  sentence: string,
  headword: string,
  canonicalWord: string
): string | null {
  if (!sentence) return null;
  const tokens = sentence
    .trim()
    .split(/[\s,।॥?!."“”'()\-]+/)
    .filter(Boolean);

  // Pass 1: exact headword, canonical word, or minimal anusvara/visarga/m variant
  const variants = new Set([
    headword,
    canonicalWord,
    `${canonicalWord}ः`,
    `${canonicalWord}म्`,
    `${canonicalWord}ं`,
  ]);
  for (const tok of tokens) {
    if (variants.has(tok)) return tok;
  }

  const chars = Array.from(canonicalWord);
  const stem = chars.length >= 4 ? chars.slice(0, -1).join('') : canonicalWord;
  if (Array.from(stem).length < 2) return null;

  // Pass 2: close inflected case/number form (e.g. दण्डेन, दण्डस्य, पत्राणि)
  for (const tok of tokens) {
    if (tok.startsWith(stem) && Array.from(tok).length <= chars.length + 3) {
      return tok;
    }
  }

  // Pass 3: broader compound/sandhi token fallback
  for (const tok of tokens) {
    if (tok.startsWith(stem) && Array.from(tok).length <= chars.length + 5) {
      return tok;
    }
  }
  return null;
}

export function sharesMeaningToken(a: string, b: string): boolean {
  const tokA = new Set(normalizeSenseSignature(a).split('|').filter(Boolean));
  const tokB = normalizeSenseSignature(b).split('|').filter(Boolean);
  for (const t of tokB) {
    if (tokA.has(t)) return true;
  }
  return false;
}
