import fs from 'node:fs';
import path from 'node:path';
import { KANNADA_CORE_WORDS } from '../shared/data/kannadaDataset.js';
import {
  canonicalizeKannadaHeadword,
  kannadaToLatin,
  selectBestKannadaExampleSegment,
} from '../shared/kannada.js';
import { normalizeSenseSignature } from '../shared/sanskrit.js';

const INPUT_FILE = path.resolve(
  process.cwd(),
  'public/assets/aistudio/english-hindi-kannada-linked_9be589d2.txt'
);
const OUTPUT_FILE = path.resolve(process.cwd(), 'public/data/kannada-wordnet-polysemous.json');

function cleanCell(raw: string | undefined): string {
  let s = (raw || '').trim();
  while (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    s = s.slice(1, -1).trim();
  }
  return s.replace(/""/g, '"').replace(/\s+/g, ' ').trim();
}

function formatSynsetShort(enSyn: string): string {
  const parts = enSyn
    .split(',')
    .map((p) => p.replace(/_/g, ' ').trim())
    .filter((p) => p && !/^\d+$/.test(p) && p.length <= 36);
  const picked = (
    parts.length > 0 ? parts : enSyn.split(',').map((p) => p.replace(/_/g, ' ').trim())
  )
    .filter(Boolean)
    .slice(0, 2);
  const joined = picked.join(', ');
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

function formatGlossClean(enGloss: string): string {
  const withoutQuotes = enGloss.replace(/;\s*"[^"]*"/g, '').trim();
  const clean = withoutQuotes.replace(/\s+/g, ' ').replace(/^[;:\s]+|[;:\s]+$/g, '').trim();
  return clean.length > 140 ? `${clean.slice(0, 137)}...` : clean;
}

function posShort(pos: string): string {
  const upper = pos.toUpperCase().trim();
  if (upper === 'NOUN') return 'n.';
  if (upper === 'ADJECTIVE') return 'adj.';
  if (upper === 'VERB') return 'v.';
  if (upper === 'ADVERB') return 'adv.';
  return upper.toLowerCase() || 'lex.';
}

function splitKannadaGlossAndExample(glossRaw: string): { defKn: string; exKnRaw: string } {
  const cleaned = cleanCell(glossRaw);
  if (!cleaned) return { defKn: '', exKnRaw: '' };

  const semiQuoteIdx = cleaned.indexOf(';"');
  if (semiQuoteIdx !== -1) {
    return {
      defKn: cleaned.slice(0, semiQuoteIdx).replace(/[।.\s;:]+$/, '').trim(),
      exKnRaw: cleaned.slice(semiQuoteIdx + 2).replace(/^["\s]+|["\s]+$/g, '').trim(),
    };
  }

  const semiSpaceQuoteIdx = cleaned.indexOf('; "');
  if (semiSpaceQuoteIdx !== -1) {
    return {
      defKn: cleaned.slice(0, semiSpaceQuoteIdx).replace(/[।.\s;:]+$/, '').trim(),
      exKnRaw: cleaned.slice(semiSpaceQuoteIdx + 3).replace(/^["\s]+|["\s]+$/g, '').trim(),
    };
  }

  const pipeIdx = cleaned.indexOf('||');
  if (pipeIdx !== -1) {
    return {
      defKn: cleaned.slice(0, pipeIdx).replace(/[।.\s;:]+$/, '').trim(),
      exKnRaw: cleaned.slice(pipeIdx + 2).replace(/^["\s]+|["\s]+$/g, '').trim(),
    };
  }

  const semiIdx = cleaned.indexOf(';');
  if (semiIdx !== -1) {
    return {
      defKn: cleaned.slice(0, semiIdx).replace(/[।.\s;:]+$/, '').trim(),
      exKnRaw: cleaned.slice(semiIdx + 1).replace(/^["\s]+|["\s]+$/g, '').trim(),
    };
  }

  const colonQuoteIdx = cleaned.indexOf(':"');
  if (colonQuoteIdx !== -1) {
    return {
      defKn: cleaned.slice(0, colonQuoteIdx).replace(/[।.\s;:]+$/, '').trim(),
      exKnRaw: cleaned.slice(colonQuoteIdx + 2).replace(/^["\s]+|["\s]+$/g, '').trim(),
    };
  }

  return {
    defKn: cleaned.replace(/[।.\s]+$/, '').trim(),
    exKnRaw: '',
  };
}

interface RawKannadaSense {
  iwnId: string;
  enId: string;
  pos: string;
  enSynShort: string;
  enGloss: string;
  lemma: string;
  defKn: string;
  exKn: string;
  targetTok: string;
  senseSig: string;
}

const VALID_TYPE_LINKS = new Set([
  'Direct',
  'Hypernymy',
  'Hyponymy',
  'Meronymy',
  'Holonymy',
  'Antonymy',
  'Troponymy',
  'Entailment',
  'Causative',
  'Attribute',
  'Also_see',
  'Derivation',
  'Similar_to',
  'WordN',
  'WordNet',
]);

function parseTwoBlockLinkedCorpus(rawText: string): Array<{
  iwnId: string;
  pos: string;
  enId: string;
  enSyn: string;
  enGloss: string;
  knSyn: string;
  knGlossRaw: string;
}> {
  const normalized = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\r\r\n/g, '\r')
    .replace(/\r\n/g, '\r')
    .replace(/\n/g, '\r');

  const cells = normalized.split('\r');
  const idxBlock2 = cells.findIndex((c) => c.trim() === 'kannada_gloss');
  if (idxBlock2 === -1) {
    throw new Error('Could not locate kannada_gloss column block in source file.');
  }

  const posRe = /^(NOUN|VERB|ADJECTIVE|ADVERB)$/i;
  const isRowStart = (idx: number) =>
    /^\d+$/.test((cells[idx] || '').trim()) &&
    posRe.test((cells[idx + 1] || '').trim()) &&
    /^\d+$/.test((cells[idx + 2] || '').trim()) &&
    posRe.test((cells[idx + 3] || '').trim());

  const block1Rows: string[][] = [];
  let i = 9;
  while (i < idxBlock2) {
    if (isRowStart(i)) {
      let nextStart = i + 4;
      while (nextStart < idxBlock2 && !isRowStart(nextStart)) {
        nextStart++;
      }
      block1Rows.push(cells.slice(i, nextStart));
      i = nextStart;
    } else {
      i++;
    }
  }

  const block2Rows: Array<[string, string]> = [];
  let j = idxBlock2 + 2;
  while (j < cells.length) {
    while (j < cells.length && cells[j].trim() === '') j++;
    if (j >= cells.length) break;
    let k = j;
    while (k < cells.length && !VALID_TYPE_LINKS.has(cells[k].trim())) {
      k++;
    }
    if (k < cells.length) {
      block2Rows.push([
        cells.slice(j, k).join(' ').replace(/\s+/g, ' ').trim(),
        cells[k].trim(),
      ]);
      j = k + 1;
    } else {
      break;
    }
  }

  if (block1Rows.length !== block2Rows.length) {
    throw new Error(
      `Block alignment mismatch: block1=${block1Rows.length} vs block2=${block2Rows.length}`
    );
  }

  const combined = [];
  for (let r = 0; r < block1Rows.length; r++) {
    const b1 = block1Rows[r];
    const b2 = block2Rows[r];
    let knSyn = '';
    for (let idxCell = b1.length - 1; idxCell >= 7; idxCell--) {
      const candidate = cleanCell(b1[idxCell]);
      if (candidate) {
        knSyn = candidate;
        break;
      }
    }
    combined.push({
      iwnId: cleanCell(b1[0]),
      pos: cleanCell(b1[1]),
      enId: cleanCell(b1[2]),
      enSyn: cleanCell(b1[4]),
      enGloss: formatGlossClean(cleanCell(b1[5])),
      knSyn,
      knGlossRaw: b2[0],
    });
  }

  return combined;
}

function run() {
  const raw = fs.readFileSync(INPUT_FILE, 'utf8');
  const rows = parseTwoBlockLinkedCorpus(raw);

  const coreByCanon = new Map<string, (typeof KANNADA_CORE_WORDS)[number]>();
  for (const w of KANNADA_CORE_WORDS) {
    coreByCanon.set(canonicalizeKannadaHeadword(w.word), w);
    coreByCanon.set(w.word, w);
  }

  const wordSenses = new Map<string, Map<string, RawKannadaSense>>();

  for (const row of rows) {
    const { iwnId, pos, enId, enSyn, enGloss, knSyn, knGlossRaw } = row;
    if (!knSyn || knSyn === 'NA' || !enSyn) continue;

    const { defKn, exKnRaw } = splitKannadaGlossAndExample(knGlossRaw);
    const enSynShort = formatSynsetShort(enSyn);
    if (!enSynShort) continue;
    const senseSig = normalizeSenseSignature(enSynShort) || enSynShort.toLowerCase();
    const senseKey = `${enId || senseSig}::${senseSig}`;

    const rawLemmas = knSyn
      .split(',')
      .map((l) => l.trim().replace(/[।॥.,;:"'()]+$/g, '').trim())
      .filter((l) => l && !l.includes(' ') && !l.includes('_') && /^[\u0C80-\u0CFF\-]+$/u.test(l));

    const seenInRow = new Set<string>();
    for (const lemma of rawLemmas) {
      const canon = canonicalizeKannadaHeadword(lemma);
      if (!canon || Array.from(canon).length < 2) continue;
      if (seenInRow.has(canon)) continue;
      seenInRow.add(canon);

      const { example: exKn, targetTok } = exKnRaw
        ? selectBestKannadaExampleSegment(exKnRaw, lemma, canon)
        : { example: '', targetTok: null };

      let sm = wordSenses.get(canon);
      if (!sm) {
        sm = new Map();
        wordSenses.set(canon, sm);
      }

      let matchedKey: string | null = sm.has(senseKey) ? senseKey : null;
      if (!matchedKey) {
        for (const [k, existing] of sm.entries()) {
          if (existing.senseSig === senseSig || existing.enId === enId) {
            matchedKey = k;
            break;
          }
        }
      }

      if (!matchedKey) {
        sm.set(senseKey, {
          iwnId,
          enId,
          pos,
          enSynShort,
          enGloss,
          lemma,
          defKn,
          exKn: targetTok ? exKn : '',
          targetTok: targetTok || '',
          senseSig,
        });
      } else {
        const existing = sm.get(matchedKey)!;
        if (!existing.targetTok && targetTok) {
          existing.exKn = exKn;
          existing.targetTok = targetTok;
          existing.iwnId = iwnId;
          existing.lemma = lemma;
        }
        if (!existing.defKn && defKn) {
          existing.defKn = defKn;
        }
      }
    }
  }

  const coreEntries: Array<{
    word_id: string;
    word: string;
    transliteration: string;
    posSummary: string;
    senses: RawKannadaSense[];
  }> = [];

  const newPolyEntries: Array<{
    word: string;
    transliteration: string;
    posSummary: string;
    senses: RawKannadaSense[];
    matchedCount: number;
  }> = [];

  for (const [canon, sm] of wordSenses.entries()) {
    const senses = Array.from(sm.values());
    const coreMatch = coreByCanon.get(canon);
    if (coreMatch) {
      const posSet = Array.from(new Set(senses.map((s) => posShort(s.pos)))).join(' / ');
      coreEntries.push({
        word_id: coreMatch.word_id,
        word: coreMatch.word,
        transliteration: coreMatch.transliteration,
        posSummary: posSet || coreMatch.grammar_note,
        senses,
      });
    } else if (senses.length >= 2) {
      const matchedCount = senses.filter((s) => Boolean(s.targetTok)).length;
      const posSet = Array.from(new Set(senses.map((s) => posShort(s.pos)))).join(' / ');
      newPolyEntries.push({
        word: canon,
        transliteration: kannadaToLatin(canon),
        posSummary: posSet,
        senses,
        matchedCount,
      });
    }
  }

  newPolyEntries.sort((a, b) => {
    if (b.matchedCount !== a.matchedCount) return b.matchedCount - a.matchedCount;
    if (b.senses.length !== a.senses.length) return b.senses.length - a.senses.length;
    return a.word.localeCompare(b.word, 'kn');
  });

  const compactWords: Array<
    [
      string,
      string,
      string,
      string,
      Array<[string, string, string, string, string, string, string, string, string]>,
    ]
  > = [];

  for (const c of coreEntries) {
    compactWords.push([
      c.word_id,
      c.word,
      c.transliteration,
      c.posSummary,
      c.senses.map((s) => [
        s.iwnId,
        s.enId,
        posShort(s.pos),
        s.enSynShort,
        s.enGloss,
        s.lemma,
        s.defKn,
        s.exKn,
        s.targetTok,
      ]),
    ]);
  }

  let nextWordNum = 11; // KW001..KW010 reserved for KANNADA_CORE_WORDS
  for (const entry of newPolyEntries) {
    const wordId = `KW${String(nextWordNum).padStart(3, '0')}`;
    nextWordNum++;
    compactWords.push([
      wordId,
      entry.word,
      entry.transliteration,
      entry.posSummary,
      entry.senses.map((s) => [
        s.iwnId,
        s.enId,
        posShort(s.pos),
        s.enSynShort,
        s.enGloss,
        s.lemma,
        s.defKn,
        s.exKn,
        s.targetTok,
      ]),
    ]);
  }

  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  const payload = {
    version: 1,
    sourceName: 'Kannada WordNet',
    totalPolysemousWords: compactWords.length,
    words: compactWords,
  };
  const jsonText = JSON.stringify(payload);
  fs.writeFileSync(OUTPUT_FILE, jsonText, 'utf8');

  let totalMeanings = 0;
  let totalExampleMatched = 0;
  for (const w of compactWords) {
    totalMeanings += w[4].length;
    totalExampleMatched += w[4].filter((s) => Boolean(s[8])).length;
  }

  console.log({
    output: OUTPUT_FILE,
    sizeMB: (jsonText.length / 1024 / 1024).toFixed(2),
    coreWordsMatched: coreEntries.length,
    newPolysemousWords: newPolyEntries.length,
    totalBundleWords: compactWords.length,
    totalMeanings,
    totalExampleMatched,
  });
}

run();
