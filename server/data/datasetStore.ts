import fs from 'node:fs';
import path from 'node:path';
import {
  mergeAmarakoshaBundleIntoDataset,
  type CompactAmarakoshaBundle,
} from '../../shared/amarakoshaLoader.js';
import {
  mergeBengaliWordNetBundleIntoDataset,
  type CompactBengaliWordNetBundle,
} from '../../shared/bengaliWordnetLoader.js';
import { buildInitialBengaliDataset } from '../../shared/data/bengaliDataset.js';
import {
  applyVerificationStatusUpdate,
  buildInitialEditorialDataset,
  computeHydratedMcqs,
  mergeEditorialDatasets,
  mergeImportedEntries,
} from '../../shared/data/defaultDataset.js';
import { buildInitialMarathiDataset } from '../../shared/data/marathiDataset.js';
import { buildInitialKannadaDataset } from '../../shared/data/kannadaDataset.js';
import {
  ALL_ARCHIVE_KEYS,
  buildAdminDatasetManifest,
  generateExportFile,
  type AdminDatasetManifest,
  type ExportArchiveKey,
  type GeneratedExportFile,
} from '../../shared/datasetExporter.js';
import {
  mergeMarathiWordNetBundleIntoDataset,
  type CompactMarathiWordNetBundle,
} from '../../shared/marathiWordnetLoader.js';
import {
  mergeKannadaWordNetBundleIntoDataset,
  type CompactKannadaWordNetBundle,
} from '../../shared/kannadaWordnetLoader.js';
import type {
  EditorialDataset,
  HydratedMcq,
  LearnerAttempt,
  MeaningRecord,
  VerificationStatus,
} from '../../shared/types.js';
import {
  mergeWordNetBundleIntoDataset,
  type CompactWordNetBundle,
} from '../../shared/wordnetLoader.js';

export type ServerCorpusLanguage = 'sa' | 'bn' | 'mr' | 'kn';

const DATA_DIR = path.resolve(process.cwd(), 'server/runtime-data');
const ADMIN_ARCHIVE_DIR = path.join(DATA_DIR, 'admin-archives');
const BENGALI_ADMIN_ARCHIVE_DIR = path.join(ADMIN_ARCHIVE_DIR, 'bengali');
const MARATHI_ADMIN_ARCHIVE_DIR = path.join(ADMIN_ARCHIVE_DIR, 'marathi');
const KANNADA_ADMIN_ARCHIVE_DIR = path.join(ADMIN_ARCHIVE_DIR, 'kannada');
const EDITORIAL_FILE = path.join(DATA_DIR, 'editorial-dataset.json');
const BENGALI_EDITORIAL_FILE = path.join(DATA_DIR, 'bengali-editorial-dataset.json');
const MARATHI_EDITORIAL_FILE = path.join(DATA_DIR, 'marathi-editorial-dataset.json');
const KANNADA_EDITORIAL_FILE = path.join(DATA_DIR, 'kannada-editorial-dataset.json');
const PROGRESS_FILE = path.join(DATA_DIR, 'learner-attempts.json');
const WORDNET_BUNDLE_PATH = path.resolve(process.cwd(), 'public/data/wordnet-polysemous.json');
const AMARAKOSHA_BUNDLE_PATH = path.resolve(process.cwd(), 'public/data/amarakosha-polysemous.json');
const BENGALI_WORDNET_BUNDLE_PATH = path.resolve(
  process.cwd(),
  'public/data/bengali-wordnet-polysemous.json'
);
const MARATHI_WORDNET_BUNDLE_PATH = path.resolve(
  process.cwd(),
  'public/data/marathi-wordnet-polysemous.json'
);
const KANNADA_WORDNET_BUNDLE_PATH = path.resolve(
  process.cwd(),
  'public/data/kannada-wordnet-polysemous.json'
);

export interface SavedAdminManifest extends AdminDatasetManifest {
  savedToDisk: boolean;
  archiveDirectory: string;
  files: Array<{ key: ExportArchiveKey; filename: string; rowCount: number; bytes: number }>;
}

function safeEnsureDir(dirPath: string): boolean {
  try {
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
    return true;
  } catch {
    return false;
  }
}

function safeReadJson<T>(filePath: string): T | null {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
    }
  } catch {
    // Ignore read/parse errors on read-only or ephemeral filesystems
  }
  return null;
}

function safeWriteText(dirPath: string, filePath: string, content: string): boolean {
  try {
    if (safeEnsureDir(dirPath)) {
      fs.writeFileSync(filePath, content, 'utf-8');
      return true;
    }
  } catch {
    // Read-only filesystems (e.g. Vercel serverless) keep state in memory & Firestore
  }
  return false;
}

let cachedDatasetSa: EditorialDataset | null = null;
let cachedDatasetBn: EditorialDataset | null = null;
let cachedDatasetMr: EditorialDataset | null = null;
let cachedDatasetKn: EditorialDataset | null = null;
let cachedAttempts: LearnerAttempt[] | null = null;
let cachedFullProcessedSa: EditorialDataset | null = null;
let cachedFullProcessedBn: EditorialDataset | null = null;
let cachedFullProcessedMr: EditorialDataset | null = null;
let cachedFullProcessedKn: EditorialDataset | null = null;
let initialArchiveSyncDoneSa = false;
let initialArchiveSyncDoneBn = false;
let initialArchiveSyncDoneMr = false;
let initialArchiveSyncDoneKn = false;

export function getEditorialDataset(language: ServerCorpusLanguage = 'sa'): EditorialDataset {
  if (language === 'bn') {
    if (cachedDatasetBn) return cachedDatasetBn;
    const parsed = safeReadJson<EditorialDataset>(BENGALI_EDITORIAL_FILE);
    if (parsed && Array.isArray(parsed.mcqs) && parsed.mcqs.length > 0) {
      cachedDatasetBn = parsed;
      return cachedDatasetBn;
    }
    cachedDatasetBn = buildInitialBengaliDataset();
    safeWriteText(DATA_DIR, BENGALI_EDITORIAL_FILE, JSON.stringify(cachedDatasetBn, null, 2));
    return cachedDatasetBn;
  }

  if (language === 'mr') {
    if (cachedDatasetMr) return cachedDatasetMr;
    const parsed = safeReadJson<EditorialDataset>(MARATHI_EDITORIAL_FILE);
    if (parsed && Array.isArray(parsed.mcqs) && parsed.mcqs.length > 0) {
      cachedDatasetMr = parsed;
      return cachedDatasetMr;
    }
    cachedDatasetMr = buildInitialMarathiDataset();
    safeWriteText(DATA_DIR, MARATHI_EDITORIAL_FILE, JSON.stringify(cachedDatasetMr, null, 2));
    return cachedDatasetMr;
  }

  if (language === 'kn') {
    if (cachedDatasetKn) return cachedDatasetKn;
    const parsed = safeReadJson<EditorialDataset>(KANNADA_EDITORIAL_FILE);
    if (parsed && Array.isArray(parsed.mcqs) && parsed.mcqs.length > 0) {
      cachedDatasetKn = parsed;
      return cachedDatasetKn;
    }
    cachedDatasetKn = buildInitialKannadaDataset();
    safeWriteText(DATA_DIR, KANNADA_EDITORIAL_FILE, JSON.stringify(cachedDatasetKn, null, 2));
    return cachedDatasetKn;
  }

  if (cachedDatasetSa) return cachedDatasetSa;

  const parsed = safeReadJson<EditorialDataset>(EDITORIAL_FILE);
  if (parsed && Array.isArray(parsed.mcqs) && parsed.mcqs.length > 0) {
    cachedDatasetSa = parsed;
    return cachedDatasetSa;
  }

  cachedDatasetSa = buildInitialEditorialDataset();
  safeWriteText(DATA_DIR, EDITORIAL_FILE, JSON.stringify(cachedDatasetSa, null, 2));
  return cachedDatasetSa;
}

/**
 * Combines the curated editorial dataset (and any server-saved overrides)
 * with the full processed WordNet (Sanskrit/Bengali/Marathi) and Amarakosha polysemous bundles.
 */
export function getFullProcessedDataset(language: ServerCorpusLanguage = 'sa'): EditorialDataset {
  if (language === 'bn') {
    if (cachedFullProcessedBn) return cachedFullProcessedBn;

    let full = buildInitialBengaliDataset();
    const bnWnBundle = safeReadJson<CompactBengaliWordNetBundle>(BENGALI_WORDNET_BUNDLE_PATH);
    if (bnWnBundle && Array.isArray(bnWnBundle.words)) {
      full = mergeBengaliWordNetBundleIntoDataset(full, bnWnBundle);
    }

    const editorial = getEditorialDataset('bn');
    full = mergeEditorialDatasets(full, editorial);

    cachedFullProcessedBn = full;
    return cachedFullProcessedBn;
  }

  if (language === 'mr') {
    if (cachedFullProcessedMr) return cachedFullProcessedMr;

    let full = buildInitialMarathiDataset();
    const mrWnBundle = safeReadJson<CompactMarathiWordNetBundle>(MARATHI_WORDNET_BUNDLE_PATH);
    if (mrWnBundle && Array.isArray(mrWnBundle.words)) {
      full = mergeMarathiWordNetBundleIntoDataset(full, mrWnBundle);
    }

    const editorial = getEditorialDataset('mr');
    full = mergeEditorialDatasets(full, editorial);

    cachedFullProcessedMr = full;
    return cachedFullProcessedMr;
  }

  if (language === 'kn') {
    if (cachedFullProcessedKn) return cachedFullProcessedKn;

    let full = buildInitialKannadaDataset();
    const knWnBundle = safeReadJson<CompactKannadaWordNetBundle>(KANNADA_WORDNET_BUNDLE_PATH);
    if (knWnBundle && Array.isArray(knWnBundle.words)) {
      full = mergeKannadaWordNetBundleIntoDataset(full, knWnBundle);
    }

    const editorial = getEditorialDataset('kn');
    full = mergeEditorialDatasets(full, editorial);

    cachedFullProcessedKn = full;
    return cachedFullProcessedKn;
  }

  if (cachedFullProcessedSa) return cachedFullProcessedSa;

  let full = buildInitialEditorialDataset();

  const wnBundle = safeReadJson<CompactWordNetBundle>(WORDNET_BUNDLE_PATH);
  if (wnBundle && Array.isArray(wnBundle.words)) {
    full = mergeWordNetBundleIntoDataset(full, wnBundle);
  }

  const akBundle = safeReadJson<CompactAmarakoshaBundle>(AMARAKOSHA_BUNDLE_PATH);
  if (akBundle && Array.isArray(akBundle.words)) {
    full = mergeAmarakoshaBundleIntoDataset(full, akBundle);
  }

  const editorial = getEditorialDataset('sa');
  full = mergeEditorialDatasets(full, editorial);

  cachedFullProcessedSa = full;
  return cachedFullProcessedSa;
}

/**
 * Writes every processed dataset file (CSV + JSON per sheet & per dictionary source)
 * to server/runtime-data/admin-archives/ (or .../bengali/ or .../marathi/) for admin-only retention.
 */
export function syncProcessedAdminArchives(
  overrideDataset?: EditorialDataset,
  language: ServerCorpusLanguage = 'sa'
): SavedAdminManifest {
  const full = overrideDataset
    ? mergeEditorialDatasets(getFullProcessedDataset(language), overrideDataset)
    : getFullProcessedDataset(language);
  if (overrideDataset) {
    if (language === 'bn') cachedFullProcessedBn = full;
    else if (language === 'mr') cachedFullProcessedMr = full;
    else if (language === 'kn') cachedFullProcessedKn = full;
    else cachedFullProcessedSa = full;
  }

  const targetDir =
    language === 'bn'
      ? BENGALI_ADMIN_ARCHIVE_DIR
      : language === 'mr'
      ? MARATHI_ADMIN_ARCHIVE_DIR
      : language === 'kn'
      ? KANNADA_ADMIN_ARCHIVE_DIR
      : ADMIN_ARCHIVE_DIR;
  const archiveRelPath =
    language === 'bn'
      ? 'server/runtime-data/admin-archives/bengali'
      : language === 'mr'
      ? 'server/runtime-data/admin-archives/marathi'
      : language === 'kn'
      ? 'server/runtime-data/admin-archives/kannada'
      : 'server/runtime-data/admin-archives';

  const baseManifest = buildAdminDatasetManifest(full, language);
  const fileEntries: Array<{
    key: ExportArchiveKey;
    filename: string;
    rowCount: number;
    bytes: number;
  }> = [];

  let allSaved = true;
  for (const key of ALL_ARCHIVE_KEYS) {
    const file = generateExportFile(full, key, language);
    const bytes = Buffer.byteLength(file.content, 'utf-8');
    fileEntries.push({
      key,
      filename: file.filename,
      rowCount: file.rowCount,
      bytes,
    });
    const wrote = safeWriteText(targetDir, path.join(targetDir, file.filename), file.content);
    if (!wrote) allSaved = false;
  }

  const savedManifest: SavedAdminManifest = {
    ...baseManifest,
    savedToDisk: allSaved,
    archiveDirectory: archiveRelPath,
    files: fileEntries,
  };

  safeWriteText(
    targetDir,
    path.join(targetDir, 'manifest.json'),
    JSON.stringify(savedManifest, null, 2)
  );
  if (language === 'bn') initialArchiveSyncDoneBn = true;
  else if (language === 'mr') initialArchiveSyncDoneMr = true;
  else if (language === 'kn') initialArchiveSyncDoneKn = true;
  else initialArchiveSyncDoneSa = true;
  return savedManifest;
}

export function ensureAdminArchivesInitialized(language: ServerCorpusLanguage = 'sa'): void {
  const alreadyDone =
    language === 'bn'
      ? initialArchiveSyncDoneBn
      : language === 'mr'
      ? initialArchiveSyncDoneMr
      : language === 'kn'
      ? initialArchiveSyncDoneKn
      : initialArchiveSyncDoneSa;
  if (alreadyDone) return;

  const targetDir =
    language === 'bn'
      ? BENGALI_ADMIN_ARCHIVE_DIR
      : language === 'mr'
      ? MARATHI_ADMIN_ARCHIVE_DIR
      : language === 'kn'
      ? KANNADA_ADMIN_ARCHIVE_DIR
      : ADMIN_ARCHIVE_DIR;
  const manifestPath = path.join(targetDir, 'manifest.json');
  const existing = safeReadJson<SavedAdminManifest>(manifestPath);
  if (existing && existing.savedToDisk && existing.files?.length === ALL_ARCHIVE_KEYS.length) {
    const full = getFullProcessedDataset(language);
    if (
      existing.wordsCount === full.words.length &&
      existing.meaningsCount === full.meanings.length &&
      existing.mcqsCount === full.mcqs.length
    ) {
      if (language === 'bn') initialArchiveSyncDoneBn = true;
      else if (language === 'mr') initialArchiveSyncDoneMr = true;
      else if (language === 'kn') initialArchiveSyncDoneKn = true;
      else initialArchiveSyncDoneSa = true;
      return;
    }
  }
  syncProcessedAdminArchives(undefined, language);
}

export function getAdminExportArchive(
  key: ExportArchiveKey,
  language: ServerCorpusLanguage = 'sa'
): GeneratedExportFile {
  ensureAdminArchivesInitialized(language);
  return generateExportFile(getFullProcessedDataset(language), key, language);
}

export function saveEditorialDataset(
  next: EditorialDataset,
  language: ServerCorpusLanguage = 'sa'
): EditorialDataset {
  if (language === 'bn') {
    cachedDatasetBn = next;
    cachedFullProcessedBn = null;
    safeWriteText(DATA_DIR, BENGALI_EDITORIAL_FILE, JSON.stringify(next, null, 2));
    syncProcessedAdminArchives(undefined, 'bn');
    return cachedDatasetBn;
  }

  if (language === 'mr') {
    cachedDatasetMr = next;
    cachedFullProcessedMr = null;
    safeWriteText(DATA_DIR, MARATHI_EDITORIAL_FILE, JSON.stringify(next, null, 2));
    syncProcessedAdminArchives(undefined, 'mr');
    return cachedDatasetMr;
  }

  if (language === 'kn') {
    cachedDatasetKn = next;
    cachedFullProcessedKn = null;
    safeWriteText(DATA_DIR, KANNADA_EDITORIAL_FILE, JSON.stringify(next, null, 2));
    syncProcessedAdminArchives(undefined, 'kn');
    return cachedDatasetKn;
  }

  cachedDatasetSa = next;
  cachedFullProcessedSa = null;
  safeWriteText(DATA_DIR, EDITORIAL_FILE, JSON.stringify(next, null, 2));
  syncProcessedAdminArchives(undefined, 'sa');
  return cachedDatasetSa;
}

export function getHydratedMcqs(
  onlyVerified = false,
  language: ServerCorpusLanguage = 'sa'
): HydratedMcq[] {
  return computeHydratedMcqs(getEditorialDataset(language), onlyVerified);
}

export function updateVerificationStatus(
  targetType: 'meaning' | 'mcq',
  targetId: string,
  status: VerificationStatus,
  comment?: string,
  language: ServerCorpusLanguage = 'sa'
): EditorialDataset {
  const updated = applyVerificationStatusUpdate(
    getEditorialDataset(language),
    targetType,
    targetId,
    status,
    comment
  );
  return saveEditorialDataset(updated, language);
}

export function publishImportedEntries(
  payload: {
    meanings?: MeaningRecord[];
    mcqs?: HydratedMcq[];
  },
  language: ServerCorpusLanguage = 'sa'
): EditorialDataset {
  const updated = mergeImportedEntries(getEditorialDataset(language), payload);
  return saveEditorialDataset(updated, language);
}

// ==================== Separate Learner Progress Store ====================
export function getLearnerAttempts(): LearnerAttempt[] {
  if (cachedAttempts) return cachedAttempts;
  const parsed = safeReadJson<LearnerAttempt[]>(PROGRESS_FILE);
  if (Array.isArray(parsed)) {
    cachedAttempts = parsed;
    return cachedAttempts;
  }
  cachedAttempts = [];
  return cachedAttempts;
}

export function recordLearnerAttempt(attempt: LearnerAttempt): LearnerAttempt[] {
  const attempts = getLearnerAttempts();
  const next = [attempt, ...attempts].slice(0, 1000);
  cachedAttempts = next;
  safeWriteText(DATA_DIR, PROGRESS_FILE, JSON.stringify(next, null, 2));
  return next;
}

export function clearLearnerAttempts(): LearnerAttempt[] {
  cachedAttempts = [];
  safeWriteText(DATA_DIR, PROGRESS_FILE, JSON.stringify([], null, 2));
  return cachedAttempts;
}
