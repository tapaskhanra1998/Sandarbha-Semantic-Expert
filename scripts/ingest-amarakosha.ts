import fs from 'node:fs';
import path from 'node:path';
import { CORE_WORDS } from '../shared/data/wordsAndMeanings.js';
import {
  canonicalizeHeadword,
  describeAmarakoshaLinga,
  devanagariToIast,
  extractTargetTokenInSentence,
  inflectCitationHeadword,
  normalizeSenseSignature,
  slp1ToDevanagari,
} from '../shared/sanskrit.js';
import type { CompactWordNetBundle } from '../shared/wordnetLoader.js';

const AMARAKOSHA_FILE = path.resolve(
  process.cwd(),
  'public/assets/aistudio/amarakosha_d82a5234.txt'
);
const WORDNET_TSV_FILE = path.resolve(
  process.cwd(),
  'public/assets/aistudio/_MConverter.eu_english-hindi-sanskrit-linked_f5f4a06f.txt'
);
const WORDNET_BUNDLE_FILE = path.resolve(
  process.cwd(),
  'public/data/wordnet-polysemous.json'
);
const OUTPUT_FILE = path.resolve(
  process.cwd(),
  'public/data/amarakosha-polysemous.json'
);

const VARGA_TO_KV: Record<string, string> = {
  svargavargaH: '1.1',
  vyomavargaH: '1.2',
  digvargaH: '1.3',
  kAlavargaH: '1.4',
  DIvargaH: '1.5',
  SabdAdivargaH: '1.6',
  nAwyavargaH: '1.7',
  pAtAlaBogivargaH: '1.8',
  narakavargaH: '1.9',
  vArivargaH: '1.10',
  BUmivargaH: '2.1',
  puravargaH: '2.2',
  SElavargaH: '2.3',
  vanOzaDivargaH: '2.4',
  siMhAdivargaH: '2.5',
  manuzyavargaH: '2.6',
  brahmavargaH: '2.7',
  kzatriyavargaH: '2.8',
  vESyavargaH: '2.9',
  SUdravargaH: '2.10',
  viSezyaniGnavargaH: '3.1',
  saNkIrRavargaH: '3.2',
  nAnArTavargaH: '3.3',
  avyayavargaH: '3.4',
};

interface WnSynsetRef {
  hindiId: string;
  pos: string;
  enSynShort: string;
  enGloss: string;
  synSet: Set<string>;
}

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
  return joined ? joined.charAt(0).toUpperCase() + joined.slice(1) : '';
}

function formatGlossClean(enGloss: string): string {
  const withoutQuotes = enGloss.replace(/;\s*"[^"]*"/g, '').trim();
  const clean = withoutQuotes.replace(/\s+/g, ' ').replace(/^[;:\s]+|[;:\s]+$/g, '').trim();
  return clean.length > 130 ? `${clean.slice(0, 127)}...` : clean;
}

function buildWordNetLookup(): Map<string, WnSynsetRef[]> {
  const raw = fs.readFileSync(WORDNET_TSV_FILE, 'utf8');
  const lines = raw.split(/\r?\n/);
  const map = new Map<string, WnSynsetRef[]>();

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line || !line.trim()) continue;
    const cols = line.split('\t');
    if (cols.length < 10) continue;

    const hindiId = cleanCell(cols[0]);
    const pos = cleanCell(cols[3]).toUpperCase();
    const enSynShort = formatSynsetShort(cleanCell(cols[4]));
    const enGloss = formatGlossClean(cleanCell(cols[5]));
    const saSyn = cleanCell(cols[8]);
    if (!saSyn || saSyn === 'NA' || !enSynShort) continue;

    const synSet = new Set(
      saSyn
        .split(',')
        .map((x) => canonicalizeHeadword(x.trim()))
        .filter((x) => x && Array.from(x).length >= 2)
    );
    const ref: WnSynsetRef = { hindiId, pos, enSynShort, enGloss, synSet };
    for (const lemma of synSet) {
      let arr = map.get(lemma);
      if (!arr) {
        arr = [];
        map.set(lemma, arr);
      }
      arr.push(ref);
    }
  }
  return map;
}

function lingaMatchesPos(linga: string, wnPos: string): boolean {
  if (!wnPos) return true;
  if (linga === 'tri') return wnPos === 'ADJECTIVE';
  if (linga === 'a') return wnPos === 'ADVERB' || wnPos === 'NOUN';
  return wnPos === 'NOUN';
}

function resolveParyayaEnglish(
  groupCanons: string[],
  targetCanon: string,
  linga: string,
  wnLookup: Map<string, WnSynsetRef[]>
): { enShort: string; enGloss: string; confidentForMcq: boolean } | null {
  if (groupCanons.length < 2) return null;

  const counts = new Map<
    string,
    { ref: WnSynsetRef; overlaps: number; hasTarget: boolean }
  >();

  for (const cw of new Set(groupCanons)) {
    for (const ref of wnLookup.get(cw) ?? []) {
      let entry = counts.get(ref.hindiId);
      if (!entry) {
        entry = { ref, overlaps: 0, hasTarget: ref.synSet.has(targetCanon) };
        counts.set(ref.hindiId, entry);
      }
      entry.overlaps += 1;
    }
  }

  // Require >= 2 distinct Amarakosha synonyms co-occurring, and filter out noisy encyclopedic catch-alls
  const qualified = Array.from(counts.values()).filter(
    (e) => e.overlaps >= 2 && (e.ref.synSet.size <= 45 || e.overlaps / e.ref.synSet.size >= 0.3)
  );
  if (qualified.length === 0) return null;

  const uniqueGroupSize = new Set(groupCanons).size;
  qualified.sort((a, b) => {
    const precA = a.overlaps / a.ref.synSet.size;
    const precB = b.overlaps / b.ref.synSet.size;
    const f1A = (2 * a.overlaps) / (uniqueGroupSize + a.ref.synSet.size);
    const f1B = (2 * b.overlaps) / (uniqueGroupSize + b.ref.synSet.size);
    const scoreA =
      f1A * 10 +
      precA * 6 +
      Math.min(a.overlaps, 6) * 0.4 +
      (a.hasTarget ? 0.5 : 0) +
      (lingaMatchesPos(linga, a.ref.pos) ? 0.25 : 0);
    const scoreB =
      f1B * 10 +
      precB * 6 +
      Math.min(b.overlaps, 6) * 0.4 +
      (b.hasTarget ? 0.5 : 0) +
      (lingaMatchesPos(linga, b.ref.pos) ? 0.25 : 0);
    return scoreB - scoreA;
  });

  const top = qualified[0];
  if (!top) return null;

  return {
    enShort: top.ref.enSynShort,
    enGloss: top.ref.enGloss,
    confidentForMcq: top.overlaps >= 2,
  };
}

function resolveNanarthaEnglish(
  senseCanons: string[],
  targetCanon: string,
  linga: string,
  wnLookup: Map<string, WnSynsetRef[]>
): { enShort: string; enGloss: string } | null {
  let best: { ref: WnSynsetRef; score: number } | null = null;

  for (const sw of senseCanons) {
    const allForSw = wnLookup.get(sw) ?? [];
    const posFiltered = allForSw.filter((r) => lingaMatchesPos(linga, r.pos));
    const candidates = posFiltered.length > 0 ? posFiltered : allForSw;

    for (const ref of candidates) {
      const hasTarget = ref.synSet.has(targetCanon);
      const isMonosemous = candidates.length === 1 && ref.synSet.size <= 8;
      if (!hasTarget && !isMonosemous) continue;

      let score = 0;
      if (hasTarget) score += 10;
      if (lingaMatchesPos(linga, ref.pos)) score += 3;
      if (isMonosemous) score += 2;
      score -= Math.min(5, Math.floor(ref.synSet.size / 15));

      if (!best || score > best.score) {
        best = { ref, score };
      }
    }
  }

  if (!best) return null;
  return {
    enShort: best.ref.enSynShort,
    enGloss: best.ref.enGloss,
  };
}

function cleanVerseDevanagari(slpLines: string[]): string {
  const joined = slpLines.join(' ').trim();
  const deva = slp1ToDevanagari(joined)
    // Remove verse numbering markers like ॥ २४ ॥ or (196) while preserving sentence endings
    .replace(/\s*॥\s*\d+\s*॥\s*/g, ' ॥ ')
    .replace(/\s*\(\d+\)\s*।?\s*/g, ' । ')
    .replace(/।\s*॥/g, '॥')
    .replace(/\s+/g, ' ')
    .trim();
  return deva;
}

interface ParsedEidBlock {
  eid: string;
  items: string[];
}

interface AmarakoshaCandidate {
  word: string;
  senseTuple: [
    string, // eid
    string, // ref (Kanda.Varga.Verse)
    string, // linga
    string, // hwInflected
    string, // meaningSa
    string, // enShort
    string, // enGloss
    number, // verseIdx
    string, // targetTok
    'P' | 'N', // Paryaya vs Nanartha
  ];
  senseSig: string;
  hasMcqCandidate: boolean;
}

function run() {
  const wnLookup = buildWordNetLookup();
  const wnBundle = JSON.parse(fs.readFileSync(WORDNET_BUNDLE_FILE, 'utf8')) as CompactWordNetBundle;

  // Map canonical Devanagari -> existing word_id (preserving W001..W8021 deterministically)
  const existingWordIdByCanon = new Map<string, string>();
  const existingWordRecordById = new Map<string, { word: string; translit: string }>();
  let maxWordNum = 14;

  for (const w of CORE_WORDS) {
    existingWordIdByCanon.set(canonicalizeHeadword(w.word), w.word_id);
    existingWordIdByCanon.set(w.word, w.word_id);
    existingWordRecordById.set(w.word_id, { word: w.word, translit: w.transliteration });
  }
  for (const [wordId, word, translit] of wnBundle.words) {
    const canon = canonicalizeHeadword(word);
    if (!existingWordIdByCanon.has(canon)) {
      existingWordIdByCanon.set(canon, wordId);
    }
    if (!existingWordIdByCanon.has(word)) {
      existingWordIdByCanon.set(word, wordId);
    }
    existingWordRecordById.set(wordId, { word, translit });
    const n = Number.parseInt(wordId.replace(/\D/g, ''), 10);
    if (!Number.isNaN(n) && n > maxWordNum) maxWordNum = n;
  }

  const lines = fs.readFileSync(AMARAKOSHA_FILE, 'utf8').split(/\r?\n/);

  interface RawBlock {
    kv: string;
    eids: ParsedEidBlock[];
    verseDeva: string;
  }

  const blocks: RawBlock[] = [];
  let curKV = '1.1';
  let inBlock = false;
  let curEids: ParsedEidBlock[] = [];
  let curVerseLines: string[] = [];

  // Count total occurrences across Amarakosha to detect Amarakosha polysemy
  const amarOccurrenceCounts = new Map<string, number>();

  for (const raw of lines) {
    const vm = raw.match(/^;v\{<s>([^<]+)<\/s>\}/);
    if (vm) {
      curKV = VARGA_TO_KV[vm[1]] || curKV;
    }

    if (raw.startsWith('<L>')) {
      inBlock = true;
      curEids = [];
      curVerseLines = [];
    } else if (raw.startsWith('<eid>')) {
      const em = raw.match(/^<eid>(\d+)<syns><s>([^<]+)<\/s>/);
      if (em) {
        curEids.push({
          eid: em[1],
          items: em[2]
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        });
      }
    } else if (inBlock && raw.startsWith('<s>')) {
      curVerseLines.push(raw.slice(3, -4));
    } else if (raw.startsWith('<LEND>')) {
      inBlock = false;
      const joinedRawVerse = curVerseLines.join(' ');
      const nums = Array.from(joinedRawVerse.matchAll(/\.\.\s*(\d+)\s*\.\.|\((\d+)\)/g)).map(
        (m) => m[1] || m[2]
      );
      const verseNum = nums.length > 0 ? nums[nums.length - 1] : '1';
      const ref = `${curKV}.${verseNum}`;
      const verseDeva = cleanVerseDevanagari(curVerseLines);

      blocks.push({ kv: ref, eids: curEids, verseDeva });

      const isNanartha = curKV === '3.3';
      for (const eb of curEids) {
        const heads = isNanartha ? [eb.items[0]] : eb.items;
        for (const it of heads) {
          const [hwSlp] = it.split('-');
          const canon = canonicalizeHeadword(slp1ToDevanagari(hwSlp));
          if (canon && Array.from(canon).length >= 2) {
            amarOccurrenceCounts.set(canon, (amarOccurrenceCounts.get(canon) ?? 0) + 1);
          }
        }
      }
    }
  }

  const verses: string[] = [];
  const verseToIdx = new Map<string, number>();
  function internVerse(v: string): number {
    let idx = verseToIdx.get(v);
    if (idx === undefined) {
      idx = verses.length;
      verses.push(v);
      verseToIdx.set(v, idx);
    }
    return idx;
  }

  const entriesByCanon = new Map<string, AmarakoshaCandidate[]>();

  for (const b of blocks) {
    const isNanartha = b.kv.startsWith('3.3.');
    const verseIdx = internVerse(b.verseDeva);

    for (const eb of b.eids) {
      if (isNanartha) {
        if (eb.items.length < 2) continue;
        const [hwPart, ...senseParts] = eb.items;
        const [hwSlp, linga = ''] = hwPart.split('-');
        const stemDeva = slp1ToDevanagari(hwSlp);
        const canon = canonicalizeHeadword(stemDeva);
        if (!canon || Array.from(canon).length < 2) continue;

        const isKnownWnOrCore = existingWordIdByCanon.has(canon);
        const isAmarPoly = (amarOccurrenceCounts.get(canon) ?? 0) >= 2;
        if (!isKnownWnOrCore && !isAmarPoly) continue;

        const hwInflected = inflectCitationHeadword(stemDeva, linga);
        const senseDevas = senseParts
          .map((sp) => {
            const [sSlp, sLinga = linga] = sp.split('-');
            const sStem = slp1ToDevanagari(sSlp);
            return inflectCitationHeadword(sStem, sLinga);
          })
          .filter(Boolean);
        const senseCanons = senseParts
          .map((sp) => canonicalizeHeadword(slp1ToDevanagari(sp.split('-')[0])))
          .filter(Boolean);

        const meaningSa = senseDevas.join(', ');
        const wnEn = resolveNanarthaEnglish(senseCanons, canon, linga, wnLookup);
        const lingaDesc = describeAmarakoshaLinga(linga);
        const enShort = wnEn?.enShort ?? `${meaningSa} (${lingaDesc.posShort})`;
        const enGloss =
          wnEn?.enGloss ??
          `Nānārthavarga ${b.kv} (${lingaDesc.label}): ${meaningSa} (${devanagariToIast(meaningSa)})`;

        const senseSig =
          normalizeSenseSignature(enShort) || normalizeSenseSignature(meaningSa) || meaningSa;

        let arr = entriesByCanon.get(canon);
        if (!arr) {
          arr = [];
          entriesByCanon.set(canon, arr);
        }
        // Avoid duplicating exact identical sense within Amarakosha for the same word
        if (arr.some((x) => x.senseSig === senseSig)) continue;

        arr.push({
          word: canon,
          senseTuple: [
            eb.eid,
            b.kv,
            linga,
            hwInflected,
            meaningSa,
            enShort,
            enGloss,
            verseIdx,
            '',
            'N',
          ],
          senseSig,
          hasMcqCandidate: false,
        });
      } else {
        // Paryāya varga (1.1..3.2, 3.4)
        const groupInfo = eb.items.map((it) => {
          const [slp, l = ''] = it.split('-');
          const stemDeva = slp1ToDevanagari(slp);
          const canon = canonicalizeHeadword(stemDeva);
          const inflected = inflectCitationHeadword(stemDeva, l);
          return { slp, l, stemDeva, canon, inflected };
        });

        const allGroupCanons = groupInfo.map((g) => g.canon).filter(Boolean);

        for (let gIdx = 0; gIdx < groupInfo.length; gIdx++) {
          const item = groupInfo[gIdx];
          if (!item.canon || Array.from(item.canon).length < 2) continue;

          const isKnownWnOrCore = existingWordIdByCanon.has(item.canon);
          const isAmarPoly = (amarOccurrenceCounts.get(item.canon) ?? 0) >= 2;
          if (!isKnownWnOrCore && !isAmarPoly) continue;

          // Collect fellow synonyms (up to 5 for crisp UI display)
          const fellows = groupInfo
            .filter((_, idx) => idx !== gIdx)
            .map((f) => f.inflected)
            .filter((f) => f && f !== item.inflected);
          const meaningSa =
            fellows.length > 0
              ? `${fellows.slice(0, 5).join(', ')}${fellows.length > 5 ? ', …' : ''}`
              : `अमरकोशः ${b.kv}`;

          const wnEn = resolveParyayaEnglish(allGroupCanons, item.canon, item.l, wnLookup);
          const lingaDesc = describeAmarakoshaLinga(item.l);

          const enShort =
            wnEn?.enShort ??
            (fellows.length > 0
              ? `Synonym of ${fellows.slice(0, 2).join(', ')} (${lingaDesc.posShort})`
              : `Classical entry (${lingaDesc.label})`);
          const enGloss = wnEn?.enGloss
            ? wnEn.enGloss
            : fellows.length > 0
            ? `Amarakosha ${b.kv} (${lingaDesc.label}) synonym group: ${fellows
                .slice(0, 4)
                .join(', ')}`
            : `Amarakosha ${b.kv} (${lingaDesc.label}) — see verse context`;

          const targetTok =
            wnEn?.confidentForMcq && b.verseDeva
              ? extractTargetTokenInSentence(b.verseDeva, item.inflected, item.canon) || ''
              : '';

          const senseSig =
            normalizeSenseSignature(wnEn?.enShort ?? '') ||
            `${b.kv}::${meaningSa.slice(0, 32)}`;

          let arr = entriesByCanon.get(item.canon);
          if (!arr) {
            arr = [];
            entriesByCanon.set(item.canon, arr);
          }

          const dupIdx = arr.findIndex((x) => x.senseSig === senseSig);
          if (dupIdx !== -1) {
            // Upgrade if new one has MCQ token match and existing didn't
            if (!arr[dupIdx].hasMcqCandidate && Boolean(targetTok)) {
              arr[dupIdx] = {
                word: item.canon,
                senseTuple: [
                  eb.eid,
                  b.kv,
                  item.l,
                  item.inflected,
                  meaningSa,
                  enShort,
                  enGloss,
                  verseIdx,
                  targetTok,
                  'P',
                ],
                senseSig,
                hasMcqCandidate: true,
              };
            }
            continue;
          }

          arr.push({
            word: item.canon,
            senseTuple: [
              eb.eid,
              b.kv,
              item.l,
              item.inflected,
              meaningSa,
              enShort,
              enGloss,
              verseIdx,
              targetTok,
              'P',
            ],
            senseSig,
            hasMcqCandidate: Boolean(targetTok),
          });
        }
      }
    }
  }

  // Build final compact word tuples:
  // 1. Words matching existing W001..W8021 keep exact IDs
  // 2. Brand-new Amarakosha-only polysemous words (>= 2 senses) get deterministic W8022+
  const existingMatchedWords: Array<[string, string, string, string, AmarakoshaCandidate['senseTuple'][]]> = [];
  const newAmarWords: Array<{
    canon: string;
    translit: string;
    posSummary: string;
    senses: AmarakoshaCandidate['senseTuple'][];
    mcqCount: number;
  }> = [];

  for (const [canon, candidates] of entriesByCanon.entries()) {
    if (candidates.length === 0) continue;
    const posSummary = Array.from(
      new Set(candidates.map((c) => describeAmarakoshaLinga(c.senseTuple[2]).posShort))
    ).join(' / ');

    const existingId = existingWordIdByCanon.get(canon);
    if (existingId) {
      const rec = existingWordRecordById.get(existingId);
      existingMatchedWords.push([
        existingId,
        rec?.word ?? canon,
        rec?.translit ?? devanagariToIast(canon),
        posSummary || 'n.',
        candidates.map((c) => c.senseTuple),
      ]);
    } else if (candidates.length >= 2) {
      newAmarWords.push({
        canon,
        translit: devanagariToIast(canon),
        posSummary: posSummary || 'n.',
        senses: candidates.map((c) => c.senseTuple),
        mcqCount: candidates.filter((c) => c.hasMcqCandidate).length,
      });
    }
  }

  existingMatchedWords.sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }));
  newAmarWords.sort((a, b) => {
    if (b.mcqCount !== a.mcqCount) return b.mcqCount - a.mcqCount;
    if (b.senses.length !== a.senses.length) return b.senses.length - a.senses.length;
    return a.canon.localeCompare(b.canon, 'sa');
  });

  const compactWords: Array<
    [string, string, string, string, AmarakoshaCandidate['senseTuple'][]]
  > = [...existingMatchedWords];

  let nextWordNum = maxWordNum + 1;
  for (const nw of newAmarWords) {
    const wordId = `W${String(nextWordNum++).padStart(3, '0')}`;
    compactWords.push([wordId, nw.canon, nw.translit, nw.posSummary, nw.senses]);
  }

  // Trim unused verses so JSON stays as compact as possible
  const usedVerseIndices = new Set<number>();
  for (const w of compactWords) {
    for (const s of w[4]) usedVerseIndices.add(s[7]);
  }
  const remappedVerses: string[] = [];
  const remap = new Map<number, number>();
  for (const oldIdx of usedVerseIndices) {
    remap.set(oldIdx, remappedVerses.length);
    remappedVerses.push(verses[oldIdx]);
  }
  for (const w of compactWords) {
    for (const s of w[4]) {
      s[7] = remap.get(s[7]) ?? 0;
    }
  }

  const payload = {
    version: 1,
    sourceName: 'Amarakosha' as const,
    totalWordsWithAmarakosha: compactWords.length,
    newPolysemousWords: newAmarWords.length,
    verses: remappedVerses,
    words: compactWords,
  };

  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  const jsonText = JSON.stringify(payload);
  fs.writeFileSync(OUTPUT_FILE, jsonText, 'utf8');

  let totalMeanings = 0;
  let totalMcqCandidates = 0;
  let nanarthaCount = 0;
  for (const w of compactWords) {
    totalMeanings += w[4].length;
    for (const s of w[4]) {
      if (s[8]) totalMcqCandidates++;
      if (s[9] === 'N') nanarthaCount++;
    }
  }

  console.log({
    output: OUTPUT_FILE,
    sizeMB: (jsonText.length / 1024 / 1024).toFixed(2),
    uniqueVerses: remappedVerses.length,
    existingWordsEnriched: existingMatchedWords.length,
    newPolysemousWords: newAmarWords.length,
    wordIdRangeNew:
      newAmarWords.length > 0
        ? `W${maxWordNum + 1}..W${nextWordNum - 1}`
        : 'none',
    totalAmarakoshaMeanings: totalMeanings,
    nanarthaSenses: nanarthaCount,
    mcqCandidates: totalMcqCandidates,
  });
}

run();
