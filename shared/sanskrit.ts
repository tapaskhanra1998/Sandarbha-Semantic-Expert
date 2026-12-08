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

const SLP1_INDEP_VOWELS: Record<string, string> = {
  a: 'अ',
  A: 'आ',
  i: 'इ',
  I: 'ई',
  u: 'उ',
  U: 'ऊ',
  f: 'ऋ',
  F: 'ॠ',
  x: 'ऌ',
  X: 'ॡ',
  e: 'ए',
  E: 'ऐ',
  o: 'ओ',
  O: 'औ',
};

const SLP1_MATRAS: Record<string, string> = {
  a: '',
  A: 'ा',
  i: 'ि',
  I: 'ी',
  u: 'ु',
  U: 'ू',
  f: 'ृ',
  F: 'ॄ',
  x: 'ॢ',
  X: 'ॣ',
  e: 'े',
  E: 'ै',
  o: 'ो',
  O: 'ौ',
};

const SLP1_CONSONANTS: Record<string, string> = {
  k: 'क',
  K: 'ख',
  g: 'ग',
  G: 'घ',
  N: 'ङ',
  c: 'च',
  C: 'छ',
  j: 'ज',
  J: 'झ',
  Y: 'ञ',
  w: 'ट',
  W: 'ठ',
  q: 'ड',
  Q: 'ढ',
  R: 'ण',
  t: 'त',
  T: 'थ',
  d: 'द',
  D: 'ध',
  n: 'न',
  p: 'प',
  P: 'फ',
  b: 'ब',
  B: 'भ',
  m: 'म',
  y: 'य',
  r: 'र',
  l: 'ल',
  v: 'व',
  S: 'श',
  z: 'ष',
  s: 'स',
  h: 'ह',
  L: 'ळ',
};

const SLP1_MODIFIERS: Record<string, string> = {
  M: 'ं',
  H: 'ः',
  '~': 'ँ',
  "'": 'ऽ',
};

/**
 * Transliterates SLP1 (Sanskrit Library Phonetic) ASCII encoding into Devanagari.
 */
export function slp1ToDevanagari(slp1: string): string {
  const input = slp1.trim();
  if (!input) return '';

  let out = '';
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    const next = input[i + 1];

    if (SLP1_CONSONANTS[ch]) {
      out += SLP1_CONSONANTS[ch];
      if (next && SLP1_MATRAS[next] !== undefined) {
        out += SLP1_MATRAS[next];
        i += 2;
      } else {
        out += VIRAMA;
        i += 1;
      }
    } else if (SLP1_INDEP_VOWELS[ch]) {
      out += SLP1_INDEP_VOWELS[ch];
      i += 1;
    } else if (SLP1_MODIFIERS[ch]) {
      out += SLP1_MODIFIERS[ch];
      i += 1;
    } else if (ch === '.' && next === '.') {
      out += '॥';
      i += 2;
    } else if (ch === '.') {
      out += '।';
      i += 1;
    } else if (ch === '_') {
      out += '-';
      i += 1;
    } else {
      out += ch;
      i += 1;
    }
  }

  return out;
}

export function describeAmarakoshaLinga(lingaCode: string): {
  posShort: string;
  label: string;
} {
  const code = lingaCode.trim();
  switch (code) {
    case 'puM':
      return { posShort: 'm.', label: 'Masculine (पुंलिङ्ग)' };
    case 'strI':
      return { posShort: 'f.', label: 'Feminine (स्त्रीलिङ्ग)' };
    case 'klI':
      return { posShort: 'n.', label: 'Neuter (नपुंसकलिङ्ग)' };
    case 'tri':
      return { posShort: 'adj.', label: 'Three genders / Adjectival (त्रिलिङ्ग)' };
    case 'a':
      return { posShort: 'ind.', label: 'Indeclinable (अव्यय)' };
    case 'puMklI':
      return { posShort: 'm./n.', label: 'Masculine or Neuter (पुं-नपुंसक)' };
    case 'puMstrI':
      return { posShort: 'm./f.', label: 'Masculine or Feminine (पुं-स्त्री)' };
    case 'strIklI':
      return { posShort: 'f./n.', label: 'Feminine or Neuter (स्त्री-नपुंसक)' };
    case 'puMba':
      return { posShort: 'm. pl.', label: 'Masculine plural (पुं-बहुवचन)' };
    case 'strIba':
      return { posShort: 'f. pl.', label: 'Feminine plural (स्त्री-बहुवचन)' };
    case 'puMdvi':
      return { posShort: 'm. du.', label: 'Masculine dual (पुं-द्विवचन)' };
    case 'strIdvi':
      return { posShort: 'f. du.', label: 'Feminine dual (स्त्री-द्विवचन)' };
    case 'klIdvi':
      return { posShort: 'n. du.', label: 'Neuter dual (नपुंसक-द्विवचन)' };
    case 'klIa':
      return { posShort: 'n./ind.', label: 'Neuter / Indeclinable' };
    default:
      return { posShort: 'n.', label: code || 'Lexical entry' };
  }
}

export function inflectCitationHeadword(stemDeva: string, lingaCode: string): string {
  const s = stemDeva.trim();
  if (!s) return s;
  // For vowel-ending -a stems (final Devanagari consonant or independent अ/आ etc., not halanta or visarga)
  const lastChar = Array.from(s).pop() ?? '';
  const hasMatraOrHalant =
    lastChar === VIRAMA ||
    lastChar === 'ः' ||
    lastChar === 'म्' ||
    lastChar === 'ं' ||
    Boolean(MATRAS[lastChar]);

  if (!hasMatraOrHalant) {
    if (lingaCode === 'puM') return `${s}ः`;
    if (lingaCode === 'klI') return `${s}म्`;
  }
  return s;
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
  if (chars.length < 3) return null;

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

const PHONETIC_VOWELS: Record<string, string> = {
  अ: 'a',
  आ: 'aa',
  इ: 'i',
  ई: 'ee',
  उ: 'u',
  ऊ: 'oo',
  ऋ: 'ri',
  ॠ: 'ree',
  ऌ: 'lri',
  ॡ: 'lree',
  ए: 'ay',
  ऐ: 'ai',
  ओ: 'o',
  औ: 'au',
};

const PHONETIC_MATRAS: Record<string, string> = {
  'ा': 'aa',
  'ि': 'i',
  'ी': 'ee',
  'ु': 'u',
  'ू': 'oo',
  'ृ': 'ri',
  'ॄ': 'ree',
  'ॢ': 'lri',
  'ॣ': 'lree',
  'े': 'ay',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
};

const PHONETIC_CONSONANTS: Record<string, string> = {
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  ङ: 'ng',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  झ: 'jh',
  ञ: 'ny',
  ट: 't',
  ठ: 'th',
  ड: 'd',
  ढ: 'dh',
  ण: 'n',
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
  श: 'sh',
  ष: 'sh',
  स: 's',
  ह: 'h',
  ळ: 'l',
  क़: 'q',
  ख़: 'kh',
  ग़: 'gh',
  ज़: 'z',
  ड़: 'r',
  ढ़: 'rh',
  फ़: 'f',
  य़: 'y',
};

const VISARGA_ECHO_BY_VOWEL: Record<string, string> = {
  a: 'ha',
  aa: 'ha',
  i: 'hi',
  ee: 'hi',
  u: 'hu',
  oo: 'hu',
  ri: 'hi',
  ree: 'hi',
  lri: 'hi',
  lree: 'hi',
  ay: 'hay',
  ai: 'hi',
  o: 'ho',
  au: 'hu',
};

const VELAR_SET = new Set(['क', 'ख', 'ग', 'घ', 'ङ']);
const DENTAL_PALATAL_SET = new Set([
  'च',
  'छ',
  'ज',
  'झ',
  'ञ',
  'ट',
  'ठ',
  'ड',
  'ढ',
  'ण',
  'त',
  'थ',
  'द',
  'ध',
  'न',
]);

/**
 * Preserves the original Sanskrit text including sandhi, punctuation,
 * avagraha, and word order without translating or altering wording.
 */
export function prepareSanskritForIndicTts(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Converts Devanagari Sanskrit text into Classical Sanskrit phonetic syllables
 * for browser fallback voices when a native `sa-IN` voice is absent.
 * Avoids Hindi schwa deletion (`बल` -> `bala`, `धर्मः` -> `dharmaha`, `ज्ञानम्` -> `jnyaanam`).
 */
export function devanagariToIndicPhonetic(text: string): string {
  const cleaned = prepareSanskritForIndicTts(text);
  const chars = Array.from(cleaned);
  let out = '';
  let lastVowelSound = 'a';

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];

    // Special Sanskrit conjuncts with distinct Classical pronunciation
    if (ch === 'ज' && next === VIRAMA && chars[i + 2] === 'ञ') {
      out += 'jnya';
      const after = chars[i + 3];
      if (after === VIRAMA) {
        out = out.slice(0, -1);
        i += 3;
      } else if (after && PHONETIC_MATRAS[after]) {
        out = out.slice(0, -1) + PHONETIC_MATRAS[after];
        lastVowelSound = PHONETIC_MATRAS[after];
        i += 3;
      } else {
        lastVowelSound = 'a';
        i += 2;
      }
      continue;
    }

    if (PHONETIC_CONSONANTS[ch]) {
      out += PHONETIC_CONSONANTS[ch];
      if (next === VIRAMA) {
        i++;
      } else if (next && PHONETIC_MATRAS[next]) {
        const mSound = PHONETIC_MATRAS[next];
        out += mSound;
        lastVowelSound = mSound;
        i++;
      } else {
        // Strictly preserve inherent short 'a' (never Hindi schwa deletion)
        out += 'a';
        lastVowelSound = 'a';
      }
    } else if (PHONETIC_VOWELS[ch]) {
      const vSound = PHONETIC_VOWELS[ch];
      out += vSound;
      lastVowelSound = vSound;
    } else if (PHONETIC_MATRAS[ch]) {
      const mSound = PHONETIC_MATRAS[ch];
      out += mSound;
      lastVowelSound = mSound;
    } else if (ch === 'ं') {
      const lookahead = next === ' ' ? chars[i + 2] : next;
      if (lookahead && VELAR_SET.has(lookahead)) {
        out += 'ng';
      } else if (lookahead && DENTAL_PALATAL_SET.has(lookahead)) {
        out += 'n';
      } else {
        out += 'm';
      }
    } else if (ch === 'ँ') {
      out += 'n';
    } else if (ch === 'ः') {
      out += VISARGA_ECHO_BY_VOWEL[lastVowelSound] ?? 'ha';
    } else if (ch === 'ॐ') {
      out += 'om';
      lastVowelSound = 'o';
    } else if (ch === 'ऽ') {
      out += ' ';
    } else if (ch === '।' || ch === '॥') {
      out += ch === '॥' ? '. ' : ', ';
    } else if (ch === VIRAMA) {
      // skip stray virama
    } else {
      out += ch;
    }
  }

  return out.replace(/\s+/g, ' ').trim();
}


