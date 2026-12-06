import type {
  ImportValidationResult,
  MeaningRecord,
  HydratedMcq,
  SourceName,
  ValidationIssue,
  VerificationStatus,
  DifficultyLevel,
} from './types.js';

/**
 * RFC-4180 compliant CSV/TSV parser supporting quoted fields, embedded newlines, and commas.
 */
export function parseDelimitedText(input: string): string[][] {
  const trimmed = input.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return [];

  // Auto-detect tab vs comma on the header line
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
};

function normalizeVerificationStatus(raw: string): VerificationStatus {
  const val = raw.toLowerCase().trim();
  if (val === 'verified' || val === 'approved') return 'verified';
  if (val === 'needs_revision' || val === 'rejected') return 'needs_revision';
  return 'pending';
}

function normalizeSourceName(raw: string, url: string): SourceName {
  const lower = raw.toLowerCase();
  if (lower.includes('amarakosha')) return 'Amarakosha';
  if (lower.includes('wordnet')) return 'Sanskrit WordNet';
  if (url.includes('sanskritkosha.com')) return 'Amarakosha';
  if (url.includes('indowordnet')) return 'Sanskrit WordNet';
  return 'Other';
}

export function validateAndParseCsvImport(csvText: string): ImportValidationResult {
  const rows = parseDelimitedText(csvText);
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
      issues,
      previewMeanings: [],
      previewMcqs: [],
    };
  }

  const headers = rows[0].map((h) => h.toLowerCase().trim());

  // Detect Word Entries format (matches Sanskrit_Word_Dataset_Yask_Project.xlsx_-_Word_Entries.csv)
  if (headers.includes('entry_id') && headers.includes('meaning_en')) {
    const idx = (name: string) => headers.indexOf(name);
    const colWordId = idx('word_id');
    const colWord = idx('word');
    const colEntryId = idx('entry_id');
    const colSourceName = idx('source_name');
    const colSourceRef =
      idx('source_verse/synset_id') !== -1
        ? idx('source_verse/synset_id')
        : idx('source_ref');
    const colHeadword = idx('headword');
    const colMeaningSa = idx('meaning_sa');
    const colMeaningEn = idx('meaning_en');
    const colExampleSa = idx('example_sa');
    const colSourceUrl = idx('source_url');
    const colStatus = idx('verification_status');

    const previewMeanings: MeaningRecord[] = [];
    const seenIds = new Set<string>();
    let skippedRows = 0;

    let lastWordId = '';
    let lastWord = '';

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

      // Skip trailing blank/placeholder spreadsheet rows (e.g., ",,,,0,,,,,,")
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

      const wordId = rawWordId || lastWordId || 'W000';
      if (rawWordId) lastWordId = rawWordId;

      let word = rawWord || lastWord || rawHeadword.replace(/[ःम्]$/, '');
      if (KNOWN_WORD_BY_ID[wordId] && rawWord && rawWord !== KNOWN_WORD_BY_ID[wordId]) {
        issues.push({
          row: rowNum,
          severity: 'warning',
          field: 'word',
          message: `Normalized word '${rawWord}' to '${KNOWN_WORD_BY_ID[wordId]}' for ${wordId} (${rawHeadword}).`,
        });
        word = KNOWN_WORD_BY_ID[wordId];
      } else if (!rawWord && KNOWN_WORD_BY_ID[wordId]) {
        word = KNOWN_WORD_BY_ID[wordId];
      }
      if (word) lastWord = word;

      const sourceName = normalizeSourceName(rawSourceName, rawSourceUrl);
      const entryId =
        rawEntryId ||
        `${sourceName === 'Amarakosha' ? 'AM' : 'WN'}-${rawSourceRef || rowNum}`;

      let uniqueId = `${wordId}-${entryId}-${rawSourceRef || rowNum}`;
      if (seenIds.has(uniqueId)) {
        uniqueId = `${uniqueId}-r${rowNum}`;
        issues.push({
          row: rowNum,
          severity: 'warning',
          field: 'entry_id',
          message: `Duplicate entry identifier '${entryId}' for ${wordId}; assigned unique key '${uniqueId}'.`,
        });
      }
      seenIds.add(uniqueId);

      previewMeanings.push({
        id: uniqueId,
        word_id: wordId,
        word,
        entry_id: entryId,
        source_name: sourceName,
        source_ref: rawSourceRef || '—',
        headword: rawHeadword || word,
        meaning_sa: rawMeaningSa,
        meaning_en: rawMeaningEn.replace(/\s+/g, ' ').trim(),
        example_sa: rawExampleSa,
        source_url: rawSourceUrl,
        verification_status: normalizeVerificationStatus(rawStatus || 'pending'),
      });
    }

    return {
      sheetType: 'word_entries',
      totalRows: rows.length - 1,
      validRows: previewMeanings.length,
      skippedRows,
      issues,
      previewMeanings,
      previewMcqs: [],
    };
  }

  // Detect MCQs sheet format (mcq_id, word_id, sentence_sa, option_a..d, correct_index...)
  if (headers.includes('sentence_sa') && (headers.includes('option_a') || headers.includes('options'))) {
    const idx = (name: string) => headers.indexOf(name);
    const previewMcqs: HydratedMcq[] = [];
    const seenMcqIds = new Set<string>();
    let skippedRows = 0;

    for (let r = 1; r < rows.length; r++) {
      const cols = rows[r];
      const rowNum = r + 1;
      const get = (c: number) => (c >= 0 && c < cols.length ? cols[c].trim() : '');

      const mcqId = get(idx('mcq_id')) || `Q-IMP-${rowNum}`;
      const wordId = get(idx('word_id')) || 'W001';
      const word = get(idx('word')) || KNOWN_WORD_BY_ID[wordId] || 'शब्द';
      const targetWord = get(idx('target_word')) || word;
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
          message: `Row ${rowNum} (${mcqId}) is missing the Sanskrit sentence or one of the four options.`,
        });
        continue;
      }

      if (seenMcqIds.has(mcqId)) {
        issues.push({
          row: rowNum,
          severity: 'warning',
          field: 'mcq_id',
          message: `Duplicate MCQ ID '${mcqId}' at row ${rowNum}.`,
        });
      }
      seenMcqIds.add(mcqId);

      const parsedCorrect = Number.parseInt(rawCorrect, 10);
      const correctIndex = (
        Number.isNaN(parsedCorrect) || parsedCorrect < 0 || parsedCorrect > 3 ? 0 : parsedCorrect
      ) as 0 | 1 | 2 | 3;

      const options: [string, string, string, string] = [optA, optB, optC, optD];
      const whyCorrect =
        get(idx('why_correct')) ||
        `Contextual clues in the sentence select "${options[correctIndex]}" as the intended sense of ${targetWord}.`;

      previewMcqs.push({
        mcq_id: mcqId,
        word_id: wordId,
        word,
        transliteration: get(idx('transliteration')) || wordId,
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
      });
    }

    return {
      sheetType: 'mcqs',
      totalRows: rows.length - 1,
      validRows: previewMcqs.length,
      skippedRows,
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
      'Unrecognized column headers. Expected either Word Entries columns (word_id, entry_id, meaning_en...) or MCQ columns (mcq_id, sentence_sa, option_a, option_b, option_c, option_d, correct_index).',
  });

  return {
    sheetType: 'unknown',
    totalRows: rows.length - 1,
    validRows: 0,
    skippedRows: rows.length - 1,
    issues,
    previewMeanings: [],
    previewMcqs: [],
  };
}
