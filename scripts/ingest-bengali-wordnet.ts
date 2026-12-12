import fs from 'node:fs';
import path from 'node:path';
import {
  bengaliToLatin,
  canonicalizeBengaliHeadword,
  selectBestBengaliExampleSegment,
} from '../shared/bengali.js';
import { BENGALI_CORE_WORDS } from '../shared/data/bengaliDataset.js';
import { normalizeSenseSignature } from '../shared/sanskrit.js';

const INPUT_FILE = path.resolve(
  process.cwd(),
  'public/assets/aistudio/_MConverter.eu_english-hindi-bengali-linked_6498583b.txt'
);
const OUTPUT_FILE = path.resolve(process.cwd(), 'public/data/bengali-wordnet-polysemous.json');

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

interface RawBengaliSense {
  iwnId: string;
  enId: string;
  pos: string;
  enSynShort: string;
  enGloss: string;
  lemma: string;
  defBn: string;
  exBn: string;
  targetTok: string;
  senseSig: string;
}

function run() {
  const raw = fs.readFileSync(INPUT_FILE, 'utf8');
  const lines = raw.split(/\r?\n/);

  const coreByCanon = new Map<string, (typeof BENGALI_CORE_WORDS)[number]>();
  for (const w of BENGALI_CORE_WORDS) {
    coreByCanon.set(canonicalizeBengaliHeadword(w.word), w);
    coreByCanon.set(w.word, w);
  }

  const wordSenses = new Map<string, Map<string, RawBengaliSense>>();

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line || !line.trim()) continue;
    const cols = line.split('\t');
    if (cols.length < 10) continue;

    const iwnId = cleanCell(cols[0]);
    const enId = cleanCell(cols[2]);
    const pos = cleanCell(cols[3]);
    const enSyn = cleanCell(cols[4]);
    const enGloss = formatGlossClean(cleanCell(cols[5]));
    const bnSyn = cleanCell(cols[8]);
    const bnGlossRaw = cleanCell(cols[9]);

    if (!bnSyn || bnSyn === 'NA' || !enSyn) continue;

    let defBn = '';
    let exBnRaw = '';
    const pipeIdx = bnGlossRaw.indexOf('||');
    if (pipeIdx !== -1) {
      defBn = bnGlossRaw.slice(0, pipeIdx).replace(/[।.\s]+$/, '').trim();
      exBnRaw = bnGlossRaw.slice(pipeIdx + 2).trim();
    } else {
      defBn = bnGlossRaw.replace(/[।.\s]+$/, '').trim();
    }

    const enSynShort = formatSynsetShort(enSyn);
    if (!enSynShort) continue;
    const senseSig = normalizeSenseSignature(enSynShort) || enSynShort.toLowerCase();
    const senseKey = `${enId || senseSig}::${senseSig}`;

    const rawLemmas = bnSyn
      .split(',')
      .map((l) => l.trim().replace(/[।॥.,;:"'()]+$/g, '').trim())
      .filter((l) => l && !l.includes(' ') && /^[\u0980-\u09FF\-]+$/u.test(l));

    const seenInRow = new Set<string>();
    for (const lemma of rawLemmas) {
      const canon = canonicalizeBengaliHeadword(lemma);
      if (!canon || Array.from(canon).length < 2) continue;
      if (seenInRow.has(canon)) continue;
      seenInRow.add(canon);

      const { example: exBn, targetTok } = exBnRaw
        ? selectBestBengaliExampleSegment(exBnRaw, lemma, canon)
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
          defBn,
          exBn: targetTok ? exBn : '',
          targetTok: targetTok || '',
          senseSig,
        });
      } else {
        const existing = sm.get(matchedKey)!;
        if (!existing.targetTok && targetTok) {
          existing.exBn = exBn;
          existing.targetTok = targetTok;
          existing.iwnId = iwnId;
          existing.lemma = lemma;
        }
        if (!existing.defBn && defBn) {
          existing.defBn = defBn;
        }
      }
    }
  }

  const coreEntries: Array<{
    word_id: string;
    word: string;
    transliteration: string;
    posSummary: string;
    senses: RawBengaliSense[];
  }> = [];

  const newPolyEntries: Array<{
    word: string;
    transliteration: string;
    posSummary: string;
    senses: RawBengaliSense[];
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
        transliteration: bengaliToLatin(canon),
        posSummary: posSet,
        senses,
        matchedCount,
      });
    }
  }

  newPolyEntries.sort((a, b) => {
    if (b.matchedCount !== a.matchedCount) return b.matchedCount - a.matchedCount;
    if (b.senses.length !== a.senses.length) return b.senses.length - a.senses.length;
    return a.word.localeCompare(b.word, 'bn');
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
        s.defBn,
        s.exBn,
        s.targetTok,
      ]),
    ]);
  }

  let nextWordNum = 11; // BW001..BW010 reserved for BENGALI_CORE_WORDS
  for (const entry of newPolyEntries) {
    const wordId = `BW${String(nextWordNum).padStart(3, '0')}`;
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
        s.defBn,
        s.exBn,
        s.targetTok,
      ]),
    ]);
  }

  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  const payload = {
    version: 1,
    sourceName: 'Bengali WordNet',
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
