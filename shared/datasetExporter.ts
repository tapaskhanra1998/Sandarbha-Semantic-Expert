import { computeHydratedMcqs } from './data/defaultDataset.js';
import type {
  EditorialDataset,
  HydratedMcq,
  MeaningRecord,
  WordRecord,
} from './types.js';

export type ExportArchiveKey =
  | 'full_json'
  | 'words_csv'
  | 'words_json'
  | 'meanings_csv'
  | 'meanings_json'
  | 'sentences_csv'
  | 'sentences_json'
  | 'mcqs_csv'
  | 'mcqs_json'
  | 'explanations_csv'
  | 'explanations_json'
  | 'reviews_csv'
  | 'reviews_json'
  | 'wordnet_csv'
  | 'wordnet_json'
  | 'amarakosha_csv'
  | 'amarakosha_json'
  | 'custom_csv'
  | 'custom_json';

export interface GeneratedExportFile {
  key: ExportArchiveKey;
  filename: string;
  mimeType: string;
  content: string;
  rowCount: number;
}

export interface AdminDatasetManifest {
  generatedAt: string;
  wordsCount: number;
  meaningsCount: number;
  sentencesCount: number;
  mcqsCount: number;
  verifiedMcqsCount: number;
  explanationsCount: number;
  reviewsCount: number;
  amarakoshaMeaningsCount: number;
  amarakoshaMcqsCount: number;
  wordnetMeaningsCount: number;
  wordnetMcqsCount: number;
  customMeaningsCount: number;
  customMcqsCount: number;
}

function escapeCsvCell(value: unknown): string {
  const str = value === undefined || value === null ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toUtf8BomCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const lines: string[] = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  // UTF-8 BOM ensures Excel / Numbers renders Devanagari Sanskrit cleanly
  return `\uFEFF${lines.join('\r\n')}`;
}

export function buildAdminDatasetManifest(
  ds: EditorialDataset,
  language: 'sa' | 'bn' | 'mr' | 'kn' = 'sa'
): AdminDatasetManifest {
  const curatedSource =
    language === 'bn'
      ? 'Curated Bengali'
      : language === 'mr'
      ? 'Curated Marathi'
      : language === 'kn'
      ? 'Curated Kannada'
      : 'Amarakosha';
  const wordnetSource =
    language === 'bn'
      ? 'Bengali WordNet'
      : language === 'mr'
      ? 'Marathi WordNet'
      : language === 'kn'
      ? 'Kannada WordNet'
      : 'Sanskrit WordNet';

  const amarakoshaMeaningsCount = ds.meanings.filter((m) => m.source_name === curatedSource).length;
  const wordnetMeaningsCount = ds.meanings.filter(
    (m) => m.source_name === wordnetSource
  ).length;
  const customMeaningsCount = ds.meanings.length - amarakoshaMeaningsCount - wordnetMeaningsCount;

  const amarakoshaMcqsCount = ds.mcqs.filter((q) => q.source_name === curatedSource).length;
  const wordnetMcqsCount = ds.mcqs.filter((q) => q.source_name === wordnetSource).length;
  const customMcqsCount = ds.mcqs.length - amarakoshaMcqsCount - wordnetMcqsCount;

  return {
    generatedAt: new Date().toISOString(),
    wordsCount: ds.words.length,
    meaningsCount: ds.meanings.length,
    sentencesCount: ds.sentences.length,
    mcqsCount: ds.mcqs.length,
    verifiedMcqsCount: ds.mcqs.filter((q) => q.verification_status === 'verified').length,
    explanationsCount: ds.explanations.length,
    reviewsCount: ds.reviews.length,
    amarakoshaMeaningsCount,
    amarakoshaMcqsCount,
    wordnetMeaningsCount,
    wordnetMcqsCount,
    customMeaningsCount,
    customMcqsCount,
  };
}

function buildSourceSlice(
  ds: EditorialDataset,
  sourceMatcher: (sourceName: string) => boolean
): {
  words: WordRecord[];
  meanings: MeaningRecord[];
  mcqs: HydratedMcq[];
} {
  const meanings = ds.meanings.filter((m) => sourceMatcher(m.source_name));
  const hydratedAll = computeHydratedMcqs(ds, false);
  const mcqs = hydratedAll.filter((q) => sourceMatcher(q.source_name));
  const referencedWordIds = new Set<string>();
  for (const m of meanings) referencedWordIds.add(m.word_id);
  for (const q of mcqs) referencedWordIds.add(q.word_id);
  const words = ds.words.filter((w) => referencedWordIds.has(w.word_id));
  return { words, meanings, mcqs };
}

function buildCombinedSourceCsv(
  meanings: MeaningRecord[],
  mcqs: HydratedMcq[]
): string {
  const headers = [
    'record_type',
    'id',
    'word_id',
    'word',
    'headword_or_target',
    'source_name',
    'source_ref',
    'meaning_en',
    'meaning_sa',
    'sentence_sa',
    'translation_en',
    'option_a',
    'option_b',
    'option_c',
    'option_d',
    'correct_index',
    'difficulty',
    'context_clue_sa',
    'grammatical_clue',
    'why_correct',
    'verification_status',
  ];

  const rows: Array<Array<unknown>> = [];
  for (const m of meanings) {
    rows.push([
      'meaning',
      m.id,
      m.word_id,
      m.word,
      m.headword,
      m.source_name,
      m.source_ref,
      m.meaning_en,
      m.meaning_sa,
      m.example_sa ?? '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      m.verification_status,
    ]);
  }
  for (const q of mcqs) {
    rows.push([
      'mcq',
      q.mcq_id,
      q.word_id,
      q.word,
      q.target_word,
      q.source_name,
      q.source_ref,
      q.options[q.correct_index] ?? '',
      '',
      q.sentence_sa,
      q.translation_en,
      q.options[0],
      q.options[1],
      q.options[2],
      q.options[3],
      q.correct_index,
      q.difficulty,
      q.explanation.context_clue_sa,
      q.explanation.grammatical_clue,
      q.explanation.why_correct,
      q.verification_status,
    ]);
  }
  return toUtf8BomCsv(headers, rows);
}

export function generateExportFile(
  ds: EditorialDataset,
  key: ExportArchiveKey,
  language: 'sa' | 'bn' | 'mr' | 'kn' = 'sa'
): GeneratedExportFile {
  const prefix =
    language === 'bn'
      ? 'sandarbha-bengali'
      : language === 'mr'
      ? 'sandarbha-marathi'
      : language === 'kn'
      ? 'sandarbha-kannada'
      : 'sandarbha';
  const wordnetSource =
    language === 'bn'
      ? 'Bengali WordNet'
      : language === 'mr'
      ? 'Marathi WordNet'
      : language === 'kn'
      ? 'Kannada WordNet'
      : 'Sanskrit WordNet';
  const curatedSource =
    language === 'bn'
      ? 'Curated Bengali'
      : language === 'mr'
      ? 'Curated Marathi'
      : language === 'kn'
      ? 'Curated Kannada'
      : 'Amarakosha';

  switch (key) {
    case 'full_json': {
      const full = {
        ...ds,
        hydratedMcqs: computeHydratedMcqs(ds, false),
        manifest: buildAdminDatasetManifest(ds, language),
      };
      return {
        key,
        filename: `${prefix}-full-processed-dataset.json`,
        mimeType: 'application/json;charset=utf-8',
        content: JSON.stringify(full, null, 2),
        rowCount: ds.words.length + ds.meanings.length + ds.mcqs.length,
      };
    }

    case 'words_json':
      return {
        key,
        filename: `${prefix}-words.json`,
        mimeType: 'application/json;charset=utf-8',
        content: JSON.stringify(ds.words, null, 2),
        rowCount: ds.words.length,
      };

    case 'words_csv':
      return {
        key,
        filename: `${prefix}-words.csv`,
        mimeType: 'text/csv;charset=utf-8',
        content: toUtf8BomCsv(
          ['word_id', 'word', 'transliteration', 'grammar_note', 'summary_en'],
          ds.words.map((w) => [w.word_id, w.word, w.transliteration, w.grammar_note, w.summary_en])
        ),
        rowCount: ds.words.length,
      };

    case 'meanings_json':
      return {
        key,
        filename: `${prefix}-meanings.json`,
        mimeType: 'application/json;charset=utf-8',
        content: JSON.stringify(ds.meanings, null, 2),
        rowCount: ds.meanings.length,
      };

    case 'meanings_csv':
      return {
        key,
        filename: `${prefix}-meanings.csv`,
        mimeType: 'text/csv;charset=utf-8',
        content: toUtf8BomCsv(
          [
            'id',
            'word_id',
            'word',
            'entry_id',
            'headword',
            'meaning_en',
            'meaning_sa',
            'source_name',
            'source_ref',
            'source_url',
            'example_sa',
            'verification_status',
          ],
          ds.meanings.map((m) => [
            m.id,
            m.word_id,
            m.word,
            m.entry_id,
            m.headword,
            m.meaning_en,
            m.meaning_sa,
            m.source_name,
            m.source_ref,
            m.source_url ?? '',
            m.example_sa ?? '',
            m.verification_status,
          ])
        ),
        rowCount: ds.meanings.length,
      };

    case 'sentences_json':
      return {
        key,
        filename: `${prefix}-sentences.json`,
        mimeType: 'application/json;charset=utf-8',
        content: JSON.stringify(ds.sentences, null, 2),
        rowCount: ds.sentences.length,
      };

    case 'sentences_csv':
      return {
        key,
        filename: `${prefix}-sentences.csv`,
        mimeType: 'text/csv;charset=utf-8',
        content: toUtf8BomCsv(
          [
            'sentence_id',
            'word_id',
            'target_word',
            'sentence_sa',
            'translation_en',
            'meaning_ref',
            'source_name',
            'source_ref',
            'context_clue_sa',
            'context_clue_en',
            'grammatical_clue',
          ],
          ds.sentences.map((s) => [
            s.sentence_id,
            s.word_id,
            s.target_word,
            s.sentence_sa,
            s.translation_en,
            s.meaning_ref,
            s.source_name,
            s.source_ref,
            s.context_clue_sa,
            s.context_clue_en,
            s.grammatical_clue,
          ])
        ),
        rowCount: ds.sentences.length,
      };

    case 'mcqs_json': {
      const hydrated = computeHydratedMcqs(ds, false);
      return {
        key,
        filename: `${prefix}-mcqs.json`,
        mimeType: 'application/json;charset=utf-8',
        content: JSON.stringify(hydrated, null, 2),
        rowCount: hydrated.length,
      };
    }

    case 'mcqs_csv': {
      const hydrated = computeHydratedMcqs(ds, false);
      return {
        key,
        filename: `${prefix}-mcqs.csv`,
        mimeType: 'text/csv;charset=utf-8',
        content: toUtf8BomCsv(
          [
            'mcq_id',
            'word_id',
            'word',
            'transliteration',
            'target_word',
            'sentence_sa',
            'translation_en',
            'option_a',
            'option_b',
            'option_c',
            'option_d',
            'correct_index',
            'difficulty',
            'source_name',
            'source_ref',
            'context_clue_sa',
            'context_clue_en',
            'grammatical_clue',
            'why_correct',
            'verification_status',
          ],
          hydrated.map((q) => [
            q.mcq_id,
            q.word_id,
            q.word,
            q.transliteration,
            q.target_word,
            q.sentence_sa,
            q.translation_en,
            q.options[0],
            q.options[1],
            q.options[2],
            q.options[3],
            q.correct_index,
            q.difficulty,
            q.source_name,
            q.source_ref,
            q.explanation.context_clue_sa,
            q.explanation.context_clue_en,
            q.explanation.grammatical_clue,
            q.explanation.why_correct,
            q.verification_status,
          ])
        ),
        rowCount: hydrated.length,
      };
    }

    case 'explanations_json':
      return {
        key,
        filename: `${prefix}-explanations.json`,
        mimeType: 'application/json;charset=utf-8',
        content: JSON.stringify(ds.explanations, null, 2),
        rowCount: ds.explanations.length,
      };

    case 'explanations_csv':
      return {
        key,
        filename: `${prefix}-explanations.csv`,
        mimeType: 'text/csv;charset=utf-8',
        content: toUtf8BomCsv(
          [
            'explanation_id',
            'mcq_id',
            'context_clue_sa',
            'context_clue_en',
            'grammatical_clue',
            'why_correct',
            'why_wrong_0',
            'why_wrong_1',
            'why_wrong_2',
            'why_wrong_3',
          ],
          ds.explanations.map((e) => [
            e.explanation_id,
            e.mcq_id,
            e.context_clue_sa,
            e.context_clue_en,
            e.grammatical_clue,
            e.why_correct,
            e.why_wrong[0],
            e.why_wrong[1],
            e.why_wrong[2],
            e.why_wrong[3],
          ])
        ),
        rowCount: ds.explanations.length,
      };

    case 'reviews_json':
      return {
        key,
        filename: `${prefix}-reviews.json`,
        mimeType: 'application/json;charset=utf-8',
        content: JSON.stringify(ds.reviews, null, 2),
        rowCount: ds.reviews.length,
      };

    case 'reviews_csv':
      return {
        key,
        filename: `${prefix}-reviews.csv`,
        mimeType: 'text/csv;charset=utf-8',
        content: toUtf8BomCsv(
          ['review_id', 'target_type', 'target_id', 'verification_status', 'reviewer', 'comment', 'updated_at'],
          ds.reviews.map((r) => [
            r.review_id,
            r.target_type,
            r.target_id,
            r.verification_status,
            r.reviewer,
            r.comment,
            r.updated_at,
          ])
        ),
        rowCount: ds.reviews.length,
      };

    case 'wordnet_json': {
      const slice = buildSourceSlice(ds, (src) => src === wordnetSource);
      return {
        key,
        filename: `${prefix}-wordnet-processed.json`,
        mimeType: 'application/json;charset=utf-8',
        content: JSON.stringify(
          { source: wordnetSource, exportedAt: new Date().toISOString(), ...slice },
          null,
          2
        ),
        rowCount: slice.meanings.length + slice.mcqs.length,
      };
    }

    case 'wordnet_csv': {
      const slice = buildSourceSlice(ds, (src) => src === wordnetSource);
      return {
        key,
        filename: `${prefix}-wordnet-processed.csv`,
        mimeType: 'text/csv;charset=utf-8',
        content: buildCombinedSourceCsv(slice.meanings, slice.mcqs),
        rowCount: slice.meanings.length + slice.mcqs.length,
      };
    }

    case 'amarakosha_json': {
      const slice = buildSourceSlice(ds, (src) => src === curatedSource);
      return {
        key,
        filename:
          language === 'bn' || language === 'mr' || language === 'kn'
            ? `${prefix}-curated-processed.json`
            : 'sandarbha-amarakosha-processed.json',
        mimeType: 'application/json;charset=utf-8',
        content: JSON.stringify(
          { source: curatedSource, exportedAt: new Date().toISOString(), ...slice },
          null,
          2
        ),
        rowCount: slice.meanings.length + slice.mcqs.length,
      };
    }

    case 'amarakosha_csv': {
      const slice = buildSourceSlice(ds, (src) => src === curatedSource);
      return {
        key,
        filename:
          language === 'bn' || language === 'mr' || language === 'kn'
            ? `${prefix}-curated-processed.csv`
            : 'sandarbha-amarakosha-processed.csv',
        mimeType: 'text/csv;charset=utf-8',
        content: buildCombinedSourceCsv(slice.meanings, slice.mcqs),
        rowCount: slice.meanings.length + slice.mcqs.length,
      };
    }

    case 'custom_json': {
      const slice = buildSourceSlice(
        ds,
        (src) => src !== curatedSource && src !== wordnetSource
      );
      return {
        key,
        filename: `${prefix}-custom-processed.json`,
        mimeType: 'application/json;charset=utf-8',
        content: JSON.stringify(
          { source: 'Custom / Other Sources', exportedAt: new Date().toISOString(), ...slice },
          null,
          2
        ),
        rowCount: slice.meanings.length + slice.mcqs.length,
      };
    }

    case 'custom_csv': {
      const slice = buildSourceSlice(
        ds,
        (src) => src !== curatedSource && src !== wordnetSource
      );
      return {
        key,
        filename: `${prefix}-custom-processed.csv`,
        mimeType: 'text/csv;charset=utf-8',
        content: buildCombinedSourceCsv(slice.meanings, slice.mcqs),
        rowCount: slice.meanings.length + slice.mcqs.length,
      };
    }
  }
}

export const ALL_ARCHIVE_KEYS: ExportArchiveKey[] = [
  'full_json',
  'words_csv',
  'words_json',
  'meanings_csv',
  'meanings_json',
  'sentences_csv',
  'sentences_json',
  'mcqs_csv',
  'mcqs_json',
  'explanations_csv',
  'explanations_json',
  'reviews_csv',
  'reviews_json',
  'wordnet_csv',
  'wordnet_json',
  'amarakosha_csv',
  'amarakosha_json',
  'custom_csv',
  'custom_json',
];
