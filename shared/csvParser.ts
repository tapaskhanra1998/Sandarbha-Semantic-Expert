import {
  buildWordCanonicalLookup,
  isDuplicateMcqCandidate,
  isDuplicateMeaningCandidate,
  resolveCanonicalWordId,
} from './dedupe.js';
import {
  bengaliToLatin,
  canonicalizeBengaliHeadword,
  isBengaliText,
  selectBestBengaliExampleSegment,
} from './bengali.js';
import {
  canonicalizeKannadaHeadword,
  isKannadaText,
  kannadaToLatin,
  selectBestKannadaExampleSegment,
} from './kannada.js';
import {
  canonicalizeMarathiHeadword,
  marathiToLatin,
  selectBestMarathiExampleSegment,
} from './marathi.js';
import {
  canonicalizeHeadword,
  describeAmarakoshaLinga,
  devanagariToIast,
  extractTargetTokenInSentence,
  inflectCitationHeadword,
  normalizeSenseSignature,
  normalizeSentenceSignature,
  slp1ToDevanagari,
} from './sanskrit.js';
import type {
  DifficultyLevel,
  EditorialDataset,
  HydratedMcq,
  ImportValidationResult,
  MeaningRecord,
  SourceName,
  ValidationIssue,
  VerificationStatus,
  WordRecord,
} from './types.js';

/**
 * RFC-4180 compliant CSV/TSV parser supporting quoted fields, embedded newlines, and commas.
 */
export function parseDelimitedText(input: string): string[][] {
  const trimmed = input.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return [];

  const firstNewline = trimmed.indexOf('\n');
  const headerLine = firstNewline === -1 ? trimmed : trimmed.slice(0, firstNewline);
  const tabCount = (headerLine.match(/\t/g) || []).length;
  const commaCount = (headerLine.match(/,/g) || []).length;
  const delimiter = tabCount > commaCount ? '\t' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    const next = trimmed[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(cell.trim());
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell.trim());
        rows.push(row);
        row = [];
        cell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cell.trim());
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }

  return rows;
}

const KNOWN_WORD_BY_ID: Record<string, string> = {
  W001: 'बल',
  W002: 'गुरु',
  W003: 'गो',
  W004: 'कर',
  W005: 'अक्ष',
  W006: 'रस',
  W007: 'शास्त्र',
  W008: 'हरि',
  W009: 'अर्थ',
  W010: 'धर्म',
  W011: 'काल',
  W012: 'गुण',
  W013: 'फल',
  W014: 'पद',
  BW001: 'অর্থ',
  BW002: 'ভাগ',
  BW003: 'ফল',
  BW004: 'কাল',
  BW005: 'পাত্র',
  BW006: 'রস',
  BW007: 'তারা',
  BW008: 'খোলা',
  BW009: 'কাঁটা',
  BW010: 'নকল',
  MW001: 'अर्थ',
  MW002: 'भाग',
  MW003: 'फळ',
  MW004: 'काळ',
  MW005: 'पात्र',
  MW006: 'रस',
  MW007: 'पान',
  MW008: 'काटा',
  MW009: 'वर',
  MW010: 'अंग',
  KW001: 'ಅರ್ಥ',
  KW002: 'ಭಾಗ',
  KW003: 'ಕಾಲ',
  KW004: 'ದೊರೆ',
  KW005: 'ಕಟ್ಟು',
  KW006: 'ತೆರೆ',
  KW007: 'ರೂಪ',
  KW008: 'ವರ್ಗ',
  KW009: 'ಶಕ್ತಿ',
  KW010: 'ಆಧಾರ',
};

function normalizeVerificationStatus(raw: string): VerificationStatus {
  const val = raw.toLowerCase().trim();
  if (val === 'verified' || val === 'approved') return 'verified';
  if (val === 'needs_revision' || val === 'rejected') return 'needs_revision';
  return 'pending';
}

export function normalizeSourceName(raw: string, url: string): SourceName {
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  if (lower.includes('amarakosha') || url.includes('sanskritkosha.com')) {
    return 'Amarakosha';
  }
  if (lower.includes('bengali wordnet') || url.includes('langno=3')) {
    return 'Bengali WordNet';
  }
  if (lower.includes('curated bengali')) {
    return 'Curated Bengali';
  }
  if (lower.includes('marathi wordnet') || url.includes('langno=12')) {
    return 'Marathi WordNet';
  }
  if (lower.includes('curated marathi')) {
    return 'Curated Marathi';
  }
  if (lower.includes('kannada wordnet') || url.includes('langno=8')) {
    return 'Kannada WordNet';
  }
  if (lower.includes('curated kannada')) {
    return 'Curated Kannada';
  }
  if (lower.includes('wordnet') || url.includes('indowordnet')) {
    return 'Sanskrit WordNet';
  }
  if (trimmed) {
    return trimmed;
  }
  return 'Kosha';
}

function cleanTripleQuotedCell(raw: string): string {
  let s = (raw || '').trim();
  while (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    s = s.slice(1, -1).trim();
  }
  return s.replace(/""/g, '"').replace(/\s+/g, ' ').trim();
}

function parseKoshaTextImport(
  rawText: string,
  existingDataset?: EditorialDataset
): ImportValidationResult {
  const existingWords = existingDataset?.words ?? [];
  const existingMeanings = existingDataset?.meanings ?? [];
  const extraAllocated = new Map<string, WordRecord>();

  const titleMatch = rawText.match(/;title\{(?:<s>)?([^<}]+)(?:<\/s>)?\}/i);
  const shortMatch = rawText.match(/;shortCode\{([^}]+)\}/i);
  const rawTitle = titleMatch?.[1]?.trim() || shortMatch?.[1]?.trim() || 'Kosha';
  const sourceName: SourceName =
    rawTitle.toLowerCase().includes('namaliNg') ||
    rawTitle.toLowerCase().includes('amar')
      ? 'Amarakosha'
      : slp1ToDevanagari(rawTitle) || rawTitle;

  const lines = rawText.split(/\r?\n/);
  const previewMeanings: MeaningRecord[] = [];
  const seenKeys = new Set<string>();
  let duplicateRows = 0;
  let skippedRows = 0;
  let totalRows = 0;

  let curVarga = '';
  let inBlock = false;
  let blockIsNanartha = false;
  let curEids: Array<{ eid: string; items: string[] }> = [];
  let curVerseLines: string[] = [];

  for (const raw of lines) {
    const vm = raw.match(/^;v\{(?:<s>)?([^<}]+)(?:<\/s>)?\}/);
    if (vm) curVarga = slp1ToDevanagari(vm[1]);

    if (raw.startsWith('<L>')) {
      inBlock = true;
      blockIsNanartha = false;
      curEids = [];
      curVerseLines = [];
    } else if (raw.startsWith('<info')) {
      if (raw.includes('nAnArTa')) blockIsNanartha = true;
    } else if (raw.startsWith('<eid>')) {
      totalRows++;
      const em = raw.match(/^<eid>(\d+)<syns>(?:<s>)?([^<]+)(?:<\/s>)?/);
      if (em) {
        curEids.push({
          eid: em[1],
          items: em[2]
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        });
      } else {
        skippedRows++;
      }
    } else if (inBlock && raw.startsWith('<s>')) {
      curVerseLines.push(raw.slice(3, -4));
    } else if (raw.startsWith('<LEND>')) {
      inBlock = false;
      const joinedRaw = curVerseLines.join(' ');
      const nums = Array.from(joinedRaw.matchAll(/\.\.\s*(\d+)\s*\.\.|\((\d+)\)/g)).map(
        (m) => m[1] || m[2]
      );
      const verseNum = nums.length > 0 ? nums[nums.length - 1] : '';
      const ref = curVarga ? `${curVarga}${verseNum ? ` · ${verseNum}` : ''}` : verseNum || 'Kosha';
      const verseDeva = slp1ToDevanagari(joinedRaw).replace(/\s+/g, ' ').trim();
      const isNanartha = blockIsNanartha || curVarga.includes('नानार्थ');

      for (const eb of curEids) {
        if (eb.items.length === 0) {
          skippedRows++;
          continue;
        }
        const targetEntries = isNanartha ? [eb.items[0]] : eb.items;
        for (let tIdx = 0; tIdx < targetEntries.length; tIdx++) {
          const [hwSlp, linga = ''] = targetEntries[tIdx].split('-');
          const stemDeva = slp1ToDevanagari(hwSlp);
          const canon = canonicalizeHeadword(stemDeva);
          if (!canon) {
            skippedRows++;
            continue;
          }
          const hwInflected = inflectCitationHeadword(stemDeva, linga);
          const lingaDesc = describeAmarakoshaLinga(linga);
          const fellows = isNanartha
            ? eb.items.slice(1).map((sp) => {
                const [sSlp, sL = linga] = sp.split('-');
                return inflectCitationHeadword(slp1ToDevanagari(sSlp), sL);
              })
            : eb.items
                .filter((_, idx) => idx !== tIdx)
                .map((sp) => {
                  const [sSlp, sL = linga] = sp.split('-');
                  return inflectCitationHeadword(slp1ToDevanagari(sSlp), sL);
                });

          const meaningSa = fellows.slice(0, 5).join(', ') || hwInflected;
          const resolved = resolveCanonicalWordId('', canon, existingWords, extraAllocated);
          const senseSig = normalizeSenseSignature(meaningSa) || meaningSa;
          const dedupeKey = `${resolved.wordId}::${String(sourceName).toLowerCase()}::${senseSig}`;
          if (seenKeys.has(dedupeKey)) {
            duplicateRows++;
            continue;
          }

          const prefix =
            String(sourceName)
              .replace(/[^a-zA-Z]/g, '')
              .slice(0, 3)
              .toUpperCase() || 'KS';
          const candidate: MeaningRecord = {
            id: `${resolved.wordId}-${prefix}-${eb.eid}`,
            word_id: resolved.wordId,
            word: resolved.word,
            entry_id: `${prefix}-${eb.eid}`,
            source_name: sourceName,
            source_ref: ref,
            headword: hwInflected,
            meaning_sa: meaningSa,
            meaning_en: `${meaningSa} (${devanagariToIast(meaningSa)} · ${lingaDesc.posShort})`,
            example_sa: verseDeva,
            source_url: `https://sanskritkosha.com/?search=${encodeURIComponent(resolved.word)}`,
            verification_status: 'verified',
          };

          if (existingMeanings.length > 0 && isDuplicateMeaningCandidate(candidate, existingMeanings)) {
            duplicateRows++;
            continue;
          }
          seenKeys.add(dedupeKey);
          previewMeanings.push(candidate);
        }
      }
    }
  }

  return {
    sheetType: 'kosha_text',
    totalRows,
    validRows: previewMeanings.length,
    skippedRows,
    duplicateRows,
    issues: [],
    previewMeanings,
    previewMcqs: [],
  };
}

export function validateAndParseCsvImport(
  csvText: string,
  existingDataset?: EditorialDataset
): ImportValidationResult {
  const cleanedRaw = csvText.replace(/^\uFEFF/, '').trim();
  if (cleanedRaw.includes('<eid>') && cleanedRaw.includes('<syns>')) {
    return parseKoshaTextImport(cleanedRaw, existingDataset);
  }

  const rows = parseDelimitedText(cleanedRaw);
  const issues: ValidationIssue[] = [];

  if (rows.length < 2) {
    issues.push({
      row: 1,
      severity: 'error',
      field: 'file',
      message: 'Input must contain a header row and at least one data row.',
    });
    return {
      sheetType: 'unknown',
      totalRows: 0,
      validRows: 0,
      skippedRows: 0,
      duplicateRows: 0,
      issues,
      previewMeanings: [],
      previewMcqs: [],
    };
  }

  const headers = rows[0].map((h) => h.toLowerCase().trim());
  const existingWords = existingDataset?.words ?? [];
  const existingMeanings = existingDataset?.meanings ?? [];
  const existingMcqs = existingDataset?.mcqs ?? [];
  const extraAllocated = new Map<string, WordRecord>();

  // 1a. Detect Bengali WordNet linked TSV format
  if (headers.includes('bengali_synset') && headers.includes('bengali_gloss')) {
    const idx = (name: string) => headers.indexOf(name);
    const colIwnId = idx('iwn_id') !== -1 ? idx('iwn_id') : idx('hindi_id');
    const colEnId = idx('english_id');
    const colEnSyn = idx('english_synset_words');
    const colEnGloss = idx('english_gloss');
    const colBnSyn = idx('bengali_synset');
    const colBnGloss = idx('bengali_gloss');

    const previewMeanings: MeaningRecord[] = [];
    const seenKeys = new Set<string>();
    let skippedRows = 0;
    let duplicateRows = 0;

    for (let r = 1; r < rows.length; r++) {
      const cols = rows[r];
      const get = (c: number) => (c >= 0 && c < cols.length ? cleanTripleQuotedCell(cols[c]) : '');

      const bnSyn = get(colBnSyn);
      const enSyn = get(colEnSyn);
      if (!bnSyn || bnSyn === 'NA' || !enSyn) {
        skippedRows++;
        continue;
      }

      const iwnId = get(colIwnId);
      const enId = get(colEnId);
      const enGloss = get(colEnGloss);
      const bnGlossRaw = get(colBnGloss);

      let defBn = '';
      let exBnRaw = '';
      const pipeIdx = bnGlossRaw.indexOf('||');
      if (pipeIdx !== -1) {
        defBn = bnGlossRaw.slice(0, pipeIdx).replace(/[।.\s]+$/, '').trim();
        exBnRaw = bnGlossRaw.slice(pipeIdx + 2).trim();
      } else {
        defBn = bnGlossRaw.replace(/[।.\s]+$/, '').trim();
      }

      const shortLabel = enSyn
        .split(',')
        .map((p) => p.replace(/_/g, ' ').trim())
        .filter(Boolean)
        .slice(0, 2)
        .join(', ');
      const fullEn = enGloss ? `${shortLabel} — ${enGloss}` : shortLabel;

      const lemmas = bnSyn
        .split(',')
        .map((x) => x.trim())
        .filter((x) => x && !x.includes(' ') && /[\u0980-\u09FF]/.test(x));

      for (const lemma of lemmas) {
        const resolved = resolveCanonicalWordId('', lemma, existingWords, extraAllocated);
        const senseSig = normalizeSenseSignature(shortLabel);
        const dedupeKey = `${resolved.wordId}::bengali wordnet::${senseSig}`;
        if (seenKeys.has(dedupeKey)) {
          duplicateRows++;
          continue;
        }
        seenKeys.add(dedupeKey);

        const { example: exBn, targetTok } = exBnRaw
          ? selectBestBengaliExampleSegment(exBnRaw, lemma, resolved.word)
          : { example: '', targetTok: null };

        const candidate: MeaningRecord = {
          id: `${resolved.wordId}-BWN-${iwnId || enId || r + 1}`,
          word_id: resolved.wordId,
          word: resolved.word,
          entry_id: `BWN-${iwnId || enId || r + 1}`,
          source_name: 'Bengali WordNet',
          source_ref: iwnId || enId || `row-${r + 1}`,
          headword: lemma,
          meaning_sa: defBn,
          meaning_en: fullEn,
          example_sa: targetTok ? exBn : '',
          source_url: `https://www.cfilt.iitb.ac.in/indowordnet/wordnet?langno=3&query=${encodeURIComponent(lemma)}`,
          verification_status: 'verified',
        };

        if (isDuplicateMeaningCandidate(candidate, existingMeanings)) {
          duplicateRows++;
          continue;
        }
        previewMeanings.push(candidate);
      }
    }

    return {
      sheetType: 'wordnet_linked',
      totalRows: rows.length - 1,
      validRows: previewMeanings.length,
      skippedRows,
      duplicateRows,
      issues,
      previewMeanings,
      previewMcqs: [],
    };
  }

  // 1a-mr. Detect Marathi WordNet linked TSV/CSV format
  if (headers.includes('marathi_synset') && headers.includes('marathi_gloss')) {
    const idx = (name: string) => headers.indexOf(name);
    const colIwnId = idx('iwn_id') !== -1 ? idx('iwn_id') : idx('hindi_id');
    const colEnId = idx('english_id');
    const colEnSyn = idx('english_synset_words');
    const colEnGloss = idx('english_gloss');
    const colMrSyn = idx('marathi_synset');
    const colMrGloss = idx('marathi_gloss');

    const previewMeanings: MeaningRecord[] = [];
    const seenKeys = new Set<string>();
    let skippedRows = 0;
    let duplicateRows = 0;

    for (let r = 1; r < rows.length; r++) {
      const cols = rows[r];
      const get = (c: number) => (c >= 0 && c < cols.length ? cleanTripleQuotedCell(cols[c]) : '');

      const mrSyn = get(colMrSyn);
      const enSyn = get(colEnSyn);
      if (!mrSyn || mrSyn === 'NA' || !enSyn) {
        skippedRows++;
        continue;
      }

      const iwnId = get(colIwnId);
      const enId = get(colEnId);
      const enGloss = get(colEnGloss);
      const mrGlossRaw = get(colMrGloss);

      let defMr = '';
      let exMrRaw = '';
      const cqIdx = mrGlossRaw.indexOf(':"');
      if (cqIdx !== -1) {
        defMr = mrGlossRaw.slice(0, cqIdx).replace(/[।.\s:]+$/, '').trim();
        exMrRaw = mrGlossRaw.slice(cqIdx + 2).replace(/^["\s]+|["\s]+$/g, '').trim();
      } else {
        const cIdx = mrGlossRaw.indexOf(':');
        if (cIdx !== -1) {
          defMr = mrGlossRaw.slice(0, cIdx).replace(/[।.\s:]+$/, '').trim();
          exMrRaw = mrGlossRaw.slice(cIdx + 1).replace(/^["\s]+|["\s]+$/g, '').trim();
        } else {
          defMr = mrGlossRaw.replace(/[।.\s]+$/, '').trim();
        }
      }

      const shortLabel = enSyn
        .split(',')
        .map((p) => p.replace(/_/g, ' ').trim())
        .filter(Boolean)
        .slice(0, 2)
        .join(', ');
      const fullEn = enGloss ? `${shortLabel} — ${enGloss}` : shortLabel;

      const lemmas = mrSyn
        .split(',')
        .map((x) => x.trim())
        .filter((x) => x && !x.includes(' ') && /[\u0900-\u097F]/.test(x));

      for (const lemma of lemmas) {
        const resolved = resolveCanonicalWordId('', lemma, existingWords, extraAllocated);
        const senseSig = normalizeSenseSignature(shortLabel);
        const dedupeKey = `${resolved.wordId}::marathi wordnet::${senseSig}`;
        if (seenKeys.has(dedupeKey)) {
          duplicateRows++;
          continue;
        }
        seenKeys.add(dedupeKey);

        const { example: exMr, targetTok } = exMrRaw
          ? selectBestMarathiExampleSegment(exMrRaw, lemma, resolved.word)
          : { example: '', targetTok: null };

        const candidate: MeaningRecord = {
          id: `${resolved.wordId}-MWN-${iwnId || enId || r + 1}`,
          word_id: resolved.wordId,
          word: resolved.word,
          entry_id: `MWN-${iwnId || enId || r + 1}`,
          source_name: 'Marathi WordNet',
          source_ref: iwnId || enId || `row-${r + 1}`,
          headword: lemma,
          meaning_sa: defMr,
          meaning_en: fullEn,
          example_sa: targetTok ? exMr : '',
          source_url: `https://www.cfilt.iitb.ac.in/indowordnet/wordnet?langno=12&query=${encodeURIComponent(lemma)}`,
          verification_status: 'verified',
        };

        if (isDuplicateMeaningCandidate(candidate, existingMeanings)) {
          duplicateRows++;
          continue;
        }
        previewMeanings.push(candidate);
      }
    }

    return {
      sheetType: 'wordnet_linked',
      totalRows: rows.length - 1,
      validRows: previewMeanings.length,
      skippedRows,
      duplicateRows,
      issues,
      previewMeanings,
      previewMcqs: [],
    };
  }

  // 1a-kn. Detect Kannada WordNet linked TSV/CSV format
  if (headers.includes('kannada_synset') && headers.includes('kannada_gloss')) {
    const idx = (name: string) => headers.indexOf(name);
    const colIwnId = idx('iwn_id') !== -1 ? idx('iwn_id') : idx('hindi_id');
    const colEnId = idx('english_id');
    const colEnSyn = idx('english_synset_words');
    const colEnGloss = idx('english_gloss');
    const colKnSyn = idx('kannada_synset');
    const colKnGloss = idx('kannada_gloss');

    const previewMeanings: MeaningRecord[] = [];
    const seenKeys = new Set<string>();
    let skippedRows = 0;
    let duplicateRows = 0;

    for (let r = 1; r < rows.length; r++) {
      const cols = rows[r];
      const get = (c: number) => (c >= 0 && c < cols.length ? cleanTripleQuotedCell(cols[c]) : '');

      const knSyn = get(colKnSyn);
      const enSyn = get(colEnSyn);
      if (!knSyn || knSyn === 'NA' || !enSyn) {
        skippedRows++;
        continue;
      }

      const iwnId = get(colIwnId);
      const enId = get(colEnId);
      const enGloss = get(colEnGloss);
      const knGlossRaw = get(colKnGloss);

      let defKn = '';
      let exKnRaw = '';
      const semiIdx = knGlossRaw.indexOf(';');
      if (semiIdx !== -1) {
        defKn = knGlossRaw.slice(0, semiIdx).replace(/[।.\s;:]+$/, '').trim();
        exKnRaw = knGlossRaw.slice(semiIdx + 1).replace(/^["\s;]+|["\s;]+$/g, '').trim();
      } else {
        const pipeIdx = knGlossRaw.indexOf('||');
        if (pipeIdx !== -1) {
          defKn = knGlossRaw.slice(0, pipeIdx).replace(/[।.\s]+$/, '').trim();
          exKnRaw = knGlossRaw.slice(pipeIdx + 2).replace(/^["\s]+|["\s]+$/g, '').trim();
        } else {
          defKn = knGlossRaw.replace(/[।.\s]+$/, '').trim();
        }
      }

      const shortLabel = enSyn
        .split(',')
        .map((p) => p.replace(/_/g, ' ').trim())
        .filter(Boolean)
        .slice(0, 2)
        .join(', ');
      const fullEn = enGloss ? `${shortLabel} — ${enGloss}` : shortLabel;

      const lemmas = knSyn
        .split(',')
        .map((x) => x.trim())
        .filter((x) => x && !x.includes(' ') && !x.includes('_') && /[\u0C80-\u0CFF]/.test(x));

      for (const lemma of lemmas) {
        const resolved = resolveCanonicalWordId('', lemma, existingWords, extraAllocated);
        const senseSig = normalizeSenseSignature(shortLabel);
        const dedupeKey = `${resolved.wordId}::kannada wordnet::${senseSig}`;
        if (seenKeys.has(dedupeKey)) {
          duplicateRows++;
          continue;
        }
        seenKeys.add(dedupeKey);

        const { example: exKn, targetTok } = exKnRaw
          ? selectBestKannadaExampleSegment(exKnRaw, lemma, resolved.word)
          : { example: '', targetTok: null };

        const candidate: MeaningRecord = {
          id: `${resolved.wordId}-KWN-${iwnId || enId || r + 1}`,
          word_id: resolved.wordId,
          word: resolved.word,
          entry_id: `KWN-${iwnId || enId || r + 1}`,
          source_name: 'Kannada WordNet',
          source_ref: iwnId || enId || `row-${r + 1}`,
          headword: lemma,
          meaning_sa: defKn,
          meaning_en: fullEn,
          example_sa: targetTok ? exKn : '',
          source_url: `https://www.cfilt.iitb.ac.in/indowordnet/wordnet?langno=8&query=${encodeURIComponent(lemma)}`,
          verification_status: 'verified',
        };

        if (isDuplicateMeaningCandidate(candidate, existingMeanings)) {
          duplicateRows++;
          continue;
        }
        previewMeanings.push(candidate);
      }
    }

    return {
      sheetType: 'wordnet_linked',
      totalRows: rows.length - 1,
      validRows: previewMeanings.length,
      skippedRows,
      duplicateRows,
      issues,
      previewMeanings,
      previewMcqs: [],
    };
  }

  // 1b. Detect Sanskrit WordNet linked TSV format
  if (headers.includes('sanskrit_synset') && headers.includes('sanskrit_gloss')) {
    const idx = (name: string) => headers.indexOf(name);
    const colHindiId = idx('hindi_id');
    const colEnId = idx('english_id');
    const colEnSyn = idx('english_synset_words');
    const colEnGloss = idx('english_gloss');
    const colSaSyn = idx('sanskrit_synset');
    const colSaGloss = idx('sanskrit_gloss');

    const previewMeanings: MeaningRecord[] = [];
    const seenKeys = new Set<string>();
    let skippedRows = 0;
    let duplicateRows = 0;

    for (let r = 1; r < rows.length; r++) {
      const cols = rows[r];
      const get = (c: number) => (c >= 0 && c < cols.length ? cleanTripleQuotedCell(cols[c]) : '');

      const saSyn = get(colSaSyn);
      const enSyn = get(colEnSyn);
      if (!saSyn || saSyn === 'NA' || !enSyn) {
        skippedRows++;
        continue;
      }

      const hindiId = get(colHindiId);
      const enId = get(colEnId);
      const enGloss = get(colEnGloss);
      const saGlossRaw = get(colSaGloss);

      let defSa = '';
      let exSa = '';
      const semiIdx = saGlossRaw.indexOf(';');
      if (semiIdx !== -1) {
        defSa = saGlossRaw.slice(0, semiIdx).replace(/[।.\s]+$/, '').trim();
        exSa = saGlossRaw.slice(semiIdx + 1).replace(/^["\s;]+|["\s;]+$/g, '').trim();
      } else {
        exSa = saGlossRaw.replace(/^["\s;]+|["\s;]+$/g, '').trim();
      }

      const shortLabel = enSyn
        .split(',')
        .map((p) => p.replace(/_/g, ' ').trim())
        .filter(Boolean)
        .slice(0, 2)
        .join(', ');
      const fullEn = enGloss ? `${shortLabel} — ${enGloss}` : shortLabel;

      const lemmas = saSyn
        .split(',')
        .map((x) => x.trim())
        .filter((x) => x && !x.includes(' ') && /[\u0900-\u097F]/.test(x));

      for (const lemma of lemmas) {
        const resolved = resolveCanonicalWordId('', lemma, existingWords, extraAllocated);
        const senseSig = normalizeSenseSignature(shortLabel);
        const dedupeKey = `${resolved.wordId}::sanskrit wordnet::${senseSig}`;
        if (seenKeys.has(dedupeKey)) {
          duplicateRows++;
          continue;
        }
        seenKeys.add(dedupeKey);

        const targetTok = extractTargetTokenInSentence(exSa, lemma, resolved.word);
        const candidate: MeaningRecord = {
          id: `${resolved.wordId}-WN-${hindiId || enId || r + 1}`,
          word_id: resolved.wordId,
          word: resolved.word,
          entry_id: `WN-${hindiId || enId || r + 1}`,
          source_name: 'Sanskrit WordNet',
          source_ref: hindiId || enId || `row-${r + 1}`,
          headword: lemma,
          meaning_sa: defSa,
          meaning_en: fullEn,
          example_sa: targetTok ? exSa : '',
          source_url: `https://www.cfilt.iitb.ac.in/indowordnet/wordnet?langno=13&query=${encodeURIComponent(lemma)}`,
          verification_status: 'verified',
        };

        if (isDuplicateMeaningCandidate(candidate, existingMeanings)) {
          duplicateRows++;
          continue;
        }
        previewMeanings.push(candidate);
      }
    }

    return {
      sheetType: 'wordnet_linked',
      totalRows: rows.length - 1,
      validRows: previewMeanings.length,
      skippedRows,
      duplicateRows,
      issues,
      previewMeanings,
      previewMcqs: [],
    };
  }

  // 2. Detect Word Entries / Amarakosha / Kosha CSV format
  const hasMeaningCol =
    headers.includes('meaning_en') ||
    headers.includes('meaning') ||
    headers.includes('sense') ||
    headers.includes('gloss');
  const hasWordCol =
    headers.includes('entry_id') ||
    headers.includes('word') ||
    headers.includes('headword') ||
    headers.includes('word_id');

  if (hasMeaningCol && hasWordCol && !headers.includes('option_a')) {
    const firstIdx = (...names: string[]) => {
      for (const n of names) {
        const i = headers.indexOf(n);
        if (i !== -1) return i;
      }
      return -1;
    };

    const colWordId = firstIdx('word_id');
    const colWord = firstIdx('word', 'headword', 'lemma');
    const colEntryId = firstIdx('entry_id', 'id');
    const colSourceName = firstIdx('source_name', 'source', 'kosha', 'dictionary');
    const colSourceRef = firstIdx(
      'source_verse/synset_id',
      'source_ref',
      'verse',
      'kanda_verse',
      'synset_id',
      'ref'
    );
    const colHeadword = firstIdx('headword', 'word', 'lemma');
    const colMeaningSa = firstIdx('meaning_sa', 'sanskrit_meaning', 'synonym_sa', 'synonyms');
    const colMeaningEn = firstIdx('meaning_en', 'meaning', 'sense', 'gloss');
    const colExampleSa = firstIdx('example_sa', 'example', 'sentence_sa');
    const colSourceUrl = firstIdx('source_url', 'url');
    const colStatus = firstIdx('verification_status', 'status');

    const previewMeanings: MeaningRecord[] = [];
    const seenIds = new Set<string>();
    const seenSemanticKeys = new Set<string>();
    let skippedRows = 0;
    let duplicateRows = 0;

    let lastWordId = '';
    let lastWord = '';
    const { byCanonicalWord } = buildWordCanonicalLookup(existingWords);

    for (let r = 1; r < rows.length; r++) {
      const cols = rows[r];
      const rowNum = r + 1;
      const get = (c: number) => (c >= 0 && c < cols.length ? cols[c].trim() : '');

      const rawWordId = get(colWordId);
      const rawWord = get(colWord);
      const rawEntryId = get(colEntryId);
      const rawSourceName = get(colSourceName);
      const rawSourceRef = get(colSourceRef);
      const rawHeadword = get(colHeadword);
      const rawMeaningSa = get(colMeaningSa);
      const rawMeaningEn = get(colMeaningEn);
      const rawExampleSa = get(colExampleSa);
      const rawSourceUrl = get(colSourceUrl);
      const rawStatus = get(colStatus);

      const hasMeaning = Boolean(rawMeaningEn || rawMeaningSa);
      if (!rawWordId && !rawEntryId && !hasMeaning) {
        skippedRows++;
        continue;
      }
      if (!hasMeaning) {
        skippedRows++;
        issues.push({
          row: rowNum,
          severity: 'warning',
          field: 'meaning_en',
          message: `Skipped row ${rowNum} (${rawHeadword || 'empty'}) because both Sanskrit and English meanings are blank.`,
        });
        continue;
      }

      const candidateRawWord = rawWord || rawHeadword || lastWord || '';
      const isMarathiDataset =
        rawWordId.startsWith('MW') ||
        existingWords.some((w) => w.word_id.startsWith('MW')) ||
        rawSourceName.toLowerCase().includes('marathi');
      const canonCandidate = isBengaliText(candidateRawWord)
        ? canonicalizeBengaliHeadword(candidateRawWord)
        : isKannadaText(candidateRawWord)
        ? canonicalizeKannadaHeadword(candidateRawWord)
        : isMarathiDataset
        ? canonicalizeMarathiHeadword(candidateRawWord)
        : canonicalizeHeadword(candidateRawWord);

      let wordId = rawWordId || '';
      let word = candidateRawWord;

      if (wordId && KNOWN_WORD_BY_ID[wordId]) {
        word = KNOWN_WORD_BY_ID[wordId];
      } else if (canonCandidate && byCanonicalWord.has(canonCandidate)) {
        const matched = byCanonicalWord.get(canonCandidate)!;
        wordId = matched.word_id;
        word = matched.word;
      } else if (candidateRawWord && existingWords.length > 0) {
        const resolved = resolveCanonicalWordId(wordId, candidateRawWord, existingWords, extraAllocated);
        wordId = resolved.wordId;
        word = resolved.word;
      } else {
        wordId = wordId || lastWordId || 'W000';
        word = canonCandidate || lastWord || 'शब्द';
      }

      if (wordId) lastWordId = wordId;
      if (word) lastWord = word;

      const sourceName = normalizeSourceName(rawSourceName, rawSourceUrl);
      const cleanMeaningEn = rawMeaningEn.replace(/\s+/g, ' ').trim();
      const semanticKey = `${wordId}::${String(sourceName).toLowerCase()}::${
        normalizeSenseSignature(cleanMeaningEn) || rawMeaningSa
      }`;

      if (seenSemanticKeys.has(semanticKey)) {
        duplicateRows++;
        continue;
      }

      const entryPrefix =
        sourceName === 'Amarakosha'
          ? 'AM'
          : sourceName === 'Bengali WordNet'
          ? 'BWN'
          : sourceName === 'Curated Bengali'
          ? 'CB'
          : sourceName === 'Marathi WordNet'
          ? 'MWN'
          : sourceName === 'Curated Marathi'
          ? 'CM'
          : sourceName === 'Kannada WordNet'
          ? 'KWN'
          : sourceName === 'Curated Kannada'
          ? 'CK'
          : sourceName === 'Sanskrit WordNet'
          ? 'WN'
          : String(sourceName)
              .replace(/[^a-zA-Z]/g, '')
              .slice(0, 3)
              .toUpperCase() || 'KS';
      const entryId = rawEntryId || `${entryPrefix}-${rawSourceRef || rowNum}`;

      let uniqueId = `${wordId}-${entryId}-${rawSourceRef || rowNum}`;
      if (seenIds.has(uniqueId)) {
        uniqueId = `${uniqueId}-r${rowNum}`;
      }

      const record: MeaningRecord = {
        id: uniqueId,
        word_id: wordId,
        word,
        entry_id: entryId,
        source_name: sourceName,
        source_ref: rawSourceRef || '—',
        headword: rawHeadword || word,
        meaning_sa: rawMeaningSa,
        meaning_en: cleanMeaningEn,
        example_sa: rawExampleSa,
        source_url: rawSourceUrl,
        verification_status: normalizeVerificationStatus(rawStatus || 'pending'),
      };

      if (existingMeanings.length > 0 && isDuplicateMeaningCandidate(record, existingMeanings)) {
        duplicateRows++;
        continue;
      }

      seenIds.add(uniqueId);
      seenSemanticKeys.add(semanticKey);
      previewMeanings.push(record);
    }

    if (duplicateRows > 0) {
      issues.push({
        row: 1,
        severity: 'warning',
        field: 'deduplication',
        message: `Skipped ${duplicateRows} duplicate ${duplicateRows === 1 ? 'entry' : 'entries'} already present in the dataset or repeated within the same source.`,
      });
    }

    return {
      sheetType: 'word_entries',
      totalRows: rows.length - 1,
      validRows: previewMeanings.length,
      skippedRows,
      duplicateRows,
      issues,
      previewMeanings,
      previewMcqs: [],
    };
  }

  // 3. Detect MCQs sheet format
  if (headers.includes('sentence_sa') && (headers.includes('option_a') || headers.includes('options'))) {
    const idx = (name: string) => headers.indexOf(name);
    const previewMcqs: HydratedMcq[] = [];
    const seenMcqIds = new Set<string>();
    const seenSentKeys = new Set<string>();
    const seenSenseKeys = new Set<string>();
    let skippedRows = 0;
    let duplicateRows = 0;

    for (let r = 1; r < rows.length; r++) {
      const cols = rows[r];
      const rowNum = r + 1;
      const get = (c: number) => (c >= 0 && c < cols.length ? cols[c].trim() : '');

      const mcqId = get(idx('mcq_id')) || `Q-IMP-${rowNum}`;
      const rawWordId = get(idx('word_id'));
      const rawWord = get(idx('word'));
      const resolved =
        existingWords.length > 0 && rawWord
          ? resolveCanonicalWordId(rawWordId, rawWord, existingWords, extraAllocated)
          : {
              wordId: rawWordId || 'W001',
              word: rawWord || KNOWN_WORD_BY_ID[rawWordId] || 'शब्द',
            };

      const targetWord = get(idx('target_word')) || resolved.word;
      const sentenceSa = get(idx('sentence_sa'));
      const translationEn = get(idx('translation_en'));
      const optA = get(idx('option_a'));
      const optB = get(idx('option_b'));
      const optC = get(idx('option_c'));
      const optD = get(idx('option_d'));
      const rawCorrect = get(idx('correct_index'));
      const difficulty = (get(idx('difficulty')) || 'Intermediate') as DifficultyLevel;
      const status = normalizeVerificationStatus(get(idx('verification_status')) || 'pending');

      if (!sentenceSa || !optA || !optB || !optC || !optD) {
        skippedRows++;
        issues.push({
          row: rowNum,
          severity: 'error',
          field: 'sentence_sa / options',
          message: `Row ${rowNum} (${mcqId}) is missing the sentence or one of the four options.`,
        });
        continue;
      }

      const parsedCorrect = Number.parseInt(rawCorrect, 10);
      const correctIndex = (
        Number.isNaN(parsedCorrect) || parsedCorrect < 0 || parsedCorrect > 3 ? 0 : parsedCorrect
      ) as 0 | 1 | 2 | 3;

      const options: [string, string, string, string] = [optA, optB, optC, optD];
      const sentKey = `${resolved.wordId}::${normalizeSentenceSignature(sentenceSa)}`;
      const senseKey = `${resolved.wordId}::${normalizeSenseSignature(options[correctIndex])}`;

      if (seenSentKeys.has(sentKey) || seenSenseKeys.has(senseKey) || seenMcqIds.has(mcqId)) {
        duplicateRows++;
        continue;
      }

      const whyCorrect =
        get(idx('why_correct')) ||
        `Contextual clues in the sentence select "${options[correctIndex]}" as the intended sense of ${targetWord}.`;

      const candidate: HydratedMcq = {
        mcq_id: mcqId,
        word_id: resolved.wordId,
        word: resolved.word,
        transliteration:
          get(idx('transliteration')) ||
          (isBengaliText(resolved.word)
            ? bengaliToLatin(resolved.word)
            : isKannadaText(resolved.word)
            ? kannadaToLatin(resolved.word)
            : resolved.wordId.startsWith('MW')
            ? marathiToLatin(resolved.word)
            : devanagariToIast(resolved.word)),
        sentence_id: get(idx('sentence_id')) || `S-IMP-${rowNum}`,
        target_word: targetWord,
        sentence_sa: sentenceSa,
        translation_en: translationEn,
        options,
        correct_index: correctIndex,
        difficulty: ['Foundational', 'Intermediate', 'Advanced'].includes(difficulty)
          ? difficulty
          : 'Intermediate',
        meaning_ref: get(idx('meaning_ref')) || 'Imported',
        source_name: normalizeSourceName(get(idx('source_name')), ''),
        source_ref: get(idx('source_ref')) || 'Imported',
        verification_status: status,
        explanation: {
          explanation_id: `E-${mcqId}`,
          mcq_id: mcqId,
          context_clue_sa: get(idx('context_clue_sa')) || sentenceSa,
          context_clue_en: get(idx('context_clue_en')) || 'Imported contextual clue',
          grammatical_clue: get(idx('grammatical_clue')) || 'Imported grammatical structure',
          why_correct: whyCorrect,
          why_wrong: [
            get(idx('why_wrong_a')) ||
              (correctIndex === 0 ? whyCorrect : 'Does not fit the sentence context.'),
            get(idx('why_wrong_b')) ||
              (correctIndex === 1 ? whyCorrect : 'Does not fit the sentence context.'),
            get(idx('why_wrong_c')) ||
              (correctIndex === 2 ? whyCorrect : 'Does not fit the sentence context.'),
            get(idx('why_wrong_d')) ||
              (correctIndex === 3 ? whyCorrect : 'Does not fit the sentence context.'),
          ],
        },
      };

      if (existingMcqs.length > 0 && isDuplicateMcqCandidate(candidate, existingMcqs)) {
        duplicateRows++;
        continue;
      }

      seenMcqIds.add(mcqId);
      seenSentKeys.add(sentKey);
      seenSenseKeys.add(senseKey);
      previewMcqs.push(candidate);
    }

    if (duplicateRows > 0) {
      issues.push({
        row: 1,
        severity: 'warning',
        field: 'deduplication',
        message: `Prevented ${duplicateRows} duplicate quiz question(s) matching existing sentences or word senses across sources.`,
      });
    }

    return {
      sheetType: 'mcqs',
      totalRows: rows.length - 1,
      validRows: previewMcqs.length,
      skippedRows,
      duplicateRows,
      issues,
      previewMeanings: [],
      previewMcqs,
    };
  }

  issues.push({
    row: 1,
    severity: 'error',
    field: 'headers',
    message:
      'Unrecognized column headers. Expected Word Entries columns (word/headword, meaning_en/meaning, source_name), MCQ columns (sentence_sa, option_a..d, correct_index), or WordNet linked TSV columns.',
  });

  return {
    sheetType: 'unknown',
    totalRows: rows.length - 1,
    validRows: 0,
    skippedRows: rows.length - 1,
    duplicateRows: 0,
    issues,
    previewMeanings: [],
    previewMcqs: [],
  };
}
