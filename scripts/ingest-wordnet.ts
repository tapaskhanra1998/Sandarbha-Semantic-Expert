import fs from 'node:fs';
import path from 'node:path';
import { CORE_WORDS } from '../shared/data/wordsAndMeanings.js';
import {
  canonicalizeHeadword,
  devanagariToIast,
  extractTargetTokenInSentence,
  normalizeSenseSignature,
} from '../shared/sanskrit.js';

const INPUT_FILE = path.resolve(
  process.cwd(),
  'public/assets/aistudio/_MConverter.eu_english-hindi-sanskrit-linked_f5f4a06f.txt'
);
const OUTPUT_FILE = path.resolve(process.cwd(), 'public/data/wordnet-polysemous.json');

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
  const picked = (parts.length > 0 ? parts : enSyn.split(',').map((p) => p.replace(/_/g, ' ').trim()))
    .filter(Boolean)
    .slice(0, 2);
  const joined = picked.join(', ');
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

function formatGlossClean(enGloss: string): string {
  // Strip inline quoted English usage examples from Princeton WordNet glosses so sense stays concise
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

interface RawSense {
  hindiId: string;
  enId: string;
  pos: string;
  enSynShort: string;
  enGloss: string;
  lemma: string;
  defSa: string;
  exSa: string;
  targetTok: string;
  senseSig: string;
}

function run() {
  const raw = fs.readFileSync(INPUT_FILE, 'utf8');
  const lines = raw.split(/\r?\n/);

  const coreByCanon = new Map<string, (typeof CORE_WORDS)[number]>();
  for (const w of CORE_WORDS) {
    coreByCanon.set(canonicalizeHeadword(w.word), w);
    coreByCanon.set(w.word, w);
  }

  // Canonical Sanskrit word -> Map<senseKey, RawSense>
  const wordSenses = new Map<string, Map<string, RawSense>>();

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line || !line.trim()) continue;
    const cols = line.split('\t');
    if (cols.length < 10) continue;

    const hindiId = cleanCell(cols[0]);
    const enId = cleanCell(cols[2]);
    const pos = cleanCell(cols[3]);
    const enSyn = cleanCell(cols[4]);
    const enGloss = formatGlossClean(cleanCell(cols[5]));
    const saSyn = cleanCell(cols[8]);
    const saGlossRaw = cleanCell(cols[9]);

    if (!saSyn || saSyn === 'NA' || !enSyn) continue;

    let defSa = '';
    let exSa = '';
    const semiIdx = saGlossRaw.indexOf(';');
    if (semiIdx !== -1) {
      defSa = saGlossRaw.slice(0, semiIdx).replace(/[।.\s]+$/, '').trim();
      exSa = saGlossRaw
        .slice(semiIdx + 1)
        .replace(/^["\s;]+|["\s;]+$/g, '')
        .trim();
    } else {
      exSa = saGlossRaw.replace(/^["\s;]+|["\s;]+$/g, '').trim();
    }

    // Keep clean Sanskrit sentence fragments only
    if (exSa && (exSa.length < 12 || exSa.length > 220 || !/[\u0900-\u097F]/.test(exSa))) {
      exSa = '';
    }

    const enSynShort = formatSynsetShort(enSyn);
    if (!enSynShort) continue;
    const senseSig = normalizeSenseSignature(enSynShort) || enSynShort.toLowerCase();
    const senseKey = `${enId || senseSig}::${senseSig}`;

    const rawLemmas = saSyn
      .split(',')
      .map((l) => l.trim().replace(/[।॥.,;:"'()]+$/g, '').trim())
      .filter((l) => l && !l.includes(' ') && /^[\u0900-\u097F\-]+$/u.test(l));

    const seenInRow = new Set<string>();
    for (const lemma of rawLemmas) {
      const canon = canonicalizeHeadword(lemma);
      if (!canon || Array.from(canon).length < 2) continue;
      if (seenInRow.has(canon)) continue;
      seenInRow.add(canon);

      const targetTok = exSa ? extractTargetTokenInSentence(exSa, lemma, canon) || '' : '';

      let sm = wordSenses.get(canon);
      if (!sm) {
        sm = new Map();
        wordSenses.set(canon, sm);
      }

      // Also collapse near-identical normalized English sense for the same canonical word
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
          hindiId,
          enId,
          pos,
          enSynShort,
          enGloss,
          lemma,
          defSa,
          exSa: targetTok ? exSa : '',
          targetTok,
          senseSig,
        });
      } else {
        const existing = sm.get(matchedKey)!;
        // Prefer entry that has a valid target token match inside Sanskrit sentence + defSa
        if (!existing.targetTok && targetTok) {
          existing.exSa = exSa;
          existing.targetTok = targetTok;
          existing.hindiId = hindiId;
          existing.lemma = lemma;
        }
        if (!existing.defSa && defSa) {
          existing.defSa = defSa;
        }
      }
    }
  }

  // Separate matches for CORE_WORDS vs new polysemous words (>= 2 distinct senses)
  const coreEntries: Array<{
    word_id: string;
    word: string;
    transliteration: string;
    posSummary: string;
    senses: RawSense[];
  }> = [];

  const newPolyEntries: Array<{
    word: string;
    transliteration: string;
    posSummary: string;
    senses: RawSense[];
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
        transliteration: devanagariToIast(canon),
        posSummary: posSet,
        senses,
        matchedCount,
      });
    }
  }

  // Sort new polysemous words deterministically:
  // 1. Those with >= 2 example-backed senses first (best for contextual quiz & study)
  // 2. Total distinct senses descending
  // 3. Devanagari lexical order
  newPolyEntries.sort((a, b) => {
    if (b.matchedCount !== a.matchedCount) return b.matchedCount - a.matchedCount;
    if (b.senses.length !== a.senses.length) return b.senses.length - a.senses.length;
    return a.word.localeCompare(b.word, 'sa');
  });

  const compactWords: Array<[string, string, string, string, Array<[string, string, string, string, string, string, string, string, string]>]> = [];

  for (const c of coreEntries) {
    compactWords.push([
      c.word_id,
      c.word,
      c.transliteration,
      c.posSummary,
      c.senses.map((s) => [
        s.hindiId,
        s.enId,
        posShort(s.pos),
        s.enSynShort,
        s.enGloss,
        s.lemma,
        s.defSa,
        s.exSa,
        s.targetTok,
      ]),
    ]);
  }

  let nextWordNum = 15; // W001..W014 reserved for CORE_WORDS
  for (const entry of newPolyEntries) {
    const wordId = `W${String(nextWordNum).padStart(3, '0')}`;
    nextWordNum++;
    compactWords.push([
      wordId,
      entry.word,
      entry.transliteration,
      entry.posSummary,
      entry.senses.map((s) => [
        s.hindiId,
        s.enId,
        posShort(s.pos),
        s.enSynShort,
        s.enGloss,
        s.lemma,
        s.defSa,
        s.exSa,
        s.targetTok,
      ]),
    ]);
  }

  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  const payload = {
    version: 1,
    sourceName: 'Sanskrit WordNet',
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
