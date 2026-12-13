import fs from 'node:fs';
import path from 'node:path';
import { MARATHI_CORE_WORDS } from '../shared/data/marathiDataset.js';
import {
  canonicalizeMarathiHeadword,
  marathiToLatin,
  selectBestMarathiExampleSegment,
} from '../shared/marathi.js';
import { normalizeSenseSignature } from '../shared/sanskrit.js';

const INPUT_FILE = path.resolve(
  process.cwd(),
  'public/assets/aistudio/english-hindi-marathi-linked_32e43816.txt'
);
const OUTPUT_FILE = path.resolve(process.cwd(), 'public/data/marathi-wordnet-polysemous.json');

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

function splitMarathiGlossAndExample(glossRaw: string): { defMr: string; exMrRaw: string } {
  const cleaned = cleanCell(glossRaw);
  if (!cleaned) return { defMr: '', exMrRaw: '' };

  const colonQuoteIdx = cleaned.indexOf(':"');
  if (colonQuoteIdx !== -1) {
    return {
      defMr: cleaned.slice(0, colonQuoteIdx).replace(/[।.\s:]+$/, '').trim(),
      exMrRaw: cleaned.slice(colonQuoteIdx + 2).replace(/^["\s]+|["\s]+$/g, '').trim(),
    };
  }

  const pipeIdx = cleaned.indexOf('||');
  if (pipeIdx !== -1) {
    return {
      defMr: cleaned.slice(0, pipeIdx).replace(/[।.\s]+$/, '').trim(),
      exMrRaw: cleaned.slice(pipeIdx + 2).replace(/^["\s]+|["\s]+$/g, '').trim(),
    };
  }

  const colonIdx = cleaned.indexOf(':');
  if (colonIdx !== -1) {
    return {
      defMr: cleaned.slice(0, colonIdx).replace(/[।.\s:]+$/, '').trim(),
      exMrRaw: cleaned.slice(colonIdx + 1).replace(/^["\s]+|["\s]+$/g, '').trim(),
    };
  }

  return {
    defMr: cleaned.replace(/[।.\s]+$/, '').trim(),
    exMrRaw: '',
  };
}

interface RawMarathiSense {
  iwnId: string;
  enId: string;
  pos: string;
  enSynShort: string;
  enGloss: string;
  lemma: string;
  defMr: string;
  exMr: string;
  targetTok: string;
  senseSig: string;
}

function parseTwoBlockLinkedCorpus(rawText: string): Array<{
  iwnId: string;
  pos: string;
  enId: string;
  enSyn: string;
  enGloss: string;
  mrSyn: string;
  mrGlossRaw: string;
}> {
  const normalized = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\r\r\n/g, '\r')
    .replace(/\r\n/g, '\r')
    .replace(/\n/g, '\r');

  const cells = normalized.split('\r');
  const idxBlock2 = cells.indexOf('marathi_gloss');
  if (idxBlock2 === -1) {
    throw new Error('Could not locate marathi_gloss column block in source file.');
  }

  const posRe = /^(NOUN|VERB|ADJECTIVE|ADVERB)$/i;
  const isRowStart = (idx: number) =>
    /^\d+$/.test(cells[idx] || '') &&
    posRe.test(cells[idx + 1] || '') &&
    /^\d+$/.test(cells[idx + 2] || '') &&
    posRe.test(cells[idx + 3] || '');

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
    let k = j;
    while (k < cells.length && cells[k] !== 'Direct' && cells[k] !== 'Hypernymy') {
      k++;
    }
    if (k < cells.length) {
      block2Rows.push([cells.slice(j, k).join(' ').trim(), cells[k]]);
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
    combined.push({
      iwnId: cleanCell(b1[0]),
      pos: cleanCell(b1[1]),
      enId: cleanCell(b1[2]),
      enSyn: cleanCell(b1[4]),
      enGloss: formatGlossClean(cleanCell(b1[5])),
      mrSyn: cleanCell(b1[b1.length - 1]),
      mrGlossRaw: b2[0],
    });
  }

  return combined;
}

function run() {
  const raw = fs.readFileSync(INPUT_FILE, 'utf8');
  const rows = parseTwoBlockLinkedCorpus(raw);

  const coreByCanon = new Map<string, (typeof MARATHI_CORE_WORDS)[number]>();
  for (const w of MARATHI_CORE_WORDS) {
    coreByCanon.set(canonicalizeMarathiHeadword(w.word), w);
    coreByCanon.set(w.word, w);
  }

  const wordSenses = new Map<string, Map<string, RawMarathiSense>>();

  for (const row of rows) {
    const { iwnId, pos, enId, enSyn, enGloss, mrSyn, mrGlossRaw } = row;
    if (!mrSyn || mrSyn === 'NA' || !enSyn) continue;

    const { defMr, exMrRaw } = splitMarathiGlossAndExample(mrGlossRaw);
    const enSynShort = formatSynsetShort(enSyn);
    if (!enSynShort) continue;
    const senseSig = normalizeSenseSignature(enSynShort) || enSynShort.toLowerCase();
    const senseKey = `${enId || senseSig}::${senseSig}`;

    const rawLemmas = mrSyn
      .split(',')
      .map((l) => l.trim().replace(/[।॥.,;:"'()]+$/g, '').trim())
      .filter((l) => l && !l.includes(' ') && /^[\u0900-\u097F\-]+$/u.test(l));

    const seenInRow = new Set<string>();
    for (const lemma of rawLemmas) {
      const canon = canonicalizeMarathiHeadword(lemma);
      if (!canon || Array.from(canon).length < 2) continue;
      if (seenInRow.has(canon)) continue;
      seenInRow.add(canon);

      const { example: exMr, targetTok } = exMrRaw
        ? selectBestMarathiExampleSegment(exMrRaw, lemma, canon)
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
          defMr,
          exMr: targetTok ? exMr : '',
          targetTok: targetTok || '',
          senseSig,
        });
      } else {
        const existing = sm.get(matchedKey)!;
        if (!existing.targetTok && targetTok) {
          existing.exMr = exMr;
          existing.targetTok = targetTok;
          existing.iwnId = iwnId;
          existing.lemma = lemma;
        }
        if (!existing.defMr && defMr) {
          existing.defMr = defMr;
        }
      }
    }
  }

  const coreEntries: Array<{
    word_id: string;
    word: string;
    transliteration: string;
    posSummary: string;
    senses: RawMarathiSense[];
  }> = [];

  const newPolyEntries: Array<{
    word: string;
    transliteration: string;
    posSummary: string;
    senses: RawMarathiSense[];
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
        transliteration: marathiToLatin(canon),
        posSummary: posSet,
        senses,
        matchedCount,
      });
    }
  }

  newPolyEntries.sort((a, b) => {
    if (b.matchedCount !== a.matchedCount) return b.matchedCount - a.matchedCount;
    if (b.senses.length !== a.senses.length) return b.senses.length - a.senses.length;
    return a.word.localeCompare(b.word, 'mr');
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
        s.defMr,
        s.exMr,
        s.targetTok,
      ]),
    ]);
  }

  let nextWordNum = 11; // MW001..MW010 reserved for MARATHI_CORE_WORDS
  for (const entry of newPolyEntries) {
    const wordId = `MW${String(nextWordNum).padStart(3, '0')}`;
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
        s.defMr,
        s.exMr,
        s.targetTok,
      ]),
    ]);
  }

  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  const payload = {
    version: 1,
    sourceName: 'Marathi WordNet',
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
