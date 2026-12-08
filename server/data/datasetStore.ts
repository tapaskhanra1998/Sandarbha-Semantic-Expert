import fs from 'node:fs';
import path from 'node:path';
import {
  mergeAmarakoshaBundleIntoDataset,
  type CompactAmarakoshaBundle,
} from '../../shared/amarakoshaLoader.js';
import {
  applyVerificationStatusUpdate,
  buildInitialEditorialDataset,
  computeHydratedMcqs,
  mergeEditorialDatasets,
  mergeImportedEntries,
} from '../../shared/data/defaultDataset.js';
import {
  ALL_ARCHIVE_KEYS,
  buildAdminDatasetManifest,
  generateExportFile,
  type AdminDatasetManifest,
  type ExportArchiveKey,
  type GeneratedExportFile,
} from '../../shared/datasetExporter.js';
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

const DATA_DIR = path.resolve(process.cwd(), 'server/runtime-data');
const ADMIN_ARCHIVE_DIR = path.join(DATA_DIR, 'admin-archives');
const EDITORIAL_FILE = path.join(DATA_DIR, 'editorial-dataset.json');
const PROGRESS_FILE = path.join(DATA_DIR, 'learner-attempts.json');
const WORDNET_BUNDLE_PATH = path.resolve(process.cwd(), 'public/data/wordnet-polysemous.json');
const AMARAKOSHA_BUNDLE_PATH = path.resolve(process.cwd(), 'public/data/amarakosha-polysemous.json');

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

let cachedDataset: EditorialDataset | null = null;
let cachedAttempts: LearnerAttempt[] | null = null;
let cachedFullProcessed: EditorialDataset | null = null;
let initialArchiveSyncDone = false;

export function getEditorialDataset(): EditorialDataset {
  if (cachedDataset) return cachedDataset;

  const parsed = safeReadJson<EditorialDataset>(EDITORIAL_FILE);
  if (parsed && Array.isArray(parsed.mcqs) && parsed.mcqs.length > 0) {
    cachedDataset = parsed;
    return cachedDataset;
  }

  cachedDataset = buildInitialEditorialDataset();
  safeWriteText(DATA_DIR, EDITORIAL_FILE, JSON.stringify(cachedDataset, null, 2));
  return cachedDataset;
}

/**
 * Combines the curated editorial dataset (and any server-saved overrides)
 * with the full processed WordNet and Amarakosha polysemous bundles.
 */
export function getFullProcessedDataset(): EditorialDataset {
  if (cachedFullProcessed) return cachedFullProcessed;

  let full = buildInitialEditorialDataset();

  const wnBundle = safeReadJson<CompactWordNetBundle>(WORDNET_BUNDLE_PATH);
  if (wnBundle && Array.isArray(wnBundle.words)) {
    full = mergeWordNetBundleIntoDataset(full, wnBundle);
  }

  const akBundle = safeReadJson<CompactAmarakoshaBundle>(AMARAKOSHA_BUNDLE_PATH);
  if (akBundle && Array.isArray(akBundle.words)) {
    full = mergeAmarakoshaBundleIntoDataset(full, akBundle);
  }

  const editorial = getEditorialDataset();
  full = mergeEditorialDatasets(full, editorial);

  cachedFullProcessed = full;
  return cachedFullProcessed;
}

/**
 * Writes every processed dataset file (CSV + JSON per sheet & per dictionary source)
 * to server/runtime-data/admin-archives/ for admin-only retention and 1-click download.
 */
export function syncProcessedAdminArchives(overrideDataset?: EditorialDataset): SavedAdminManifest {
  const full = overrideDataset
    ? mergeEditorialDatasets(getFullProcessedDataset(), overrideDataset)
    : getFullProcessedDataset();
  if (overrideDataset) {
    cachedFullProcessed = full;
  }

  const baseManifest = buildAdminDatasetManifest(full);
  const fileEntries: Array<{
    key: ExportArchiveKey;
    filename: string;
    rowCount: number;
    bytes: number;
  }> = [];

  let allSaved = true;
  for (const key of ALL_ARCHIVE_KEYS) {
    const file = generateExportFile(full, key);
    const bytes = Buffer.byteLength(file.content, 'utf-8');
    fileEntries.push({
      key,
      filename: file.filename,
      rowCount: file.rowCount,
      bytes,
    });
    const wrote = safeWriteText(
      ADMIN_ARCHIVE_DIR,
      path.join(ADMIN_ARCHIVE_DIR, file.filename),
      file.content
    );
    if (!wrote) allSaved = false;
  }

  const savedManifest: SavedAdminManifest = {
    ...baseManifest,
    savedToDisk: allSaved,
    archiveDirectory: 'server/runtime-data/admin-archives',
    files: fileEntries,
  };

  safeWriteText(
    ADMIN_ARCHIVE_DIR,
    path.join(ADMIN_ARCHIVE_DIR, 'manifest.json'),
    JSON.stringify(savedManifest, null, 2)
  );
  initialArchiveSyncDone = true;
  return savedManifest;
}

export function ensureAdminArchivesInitialized(): void {
  if (initialArchiveSyncDone) return;
  const manifestPath = path.join(ADMIN_ARCHIVE_DIR, 'manifest.json');
  const existing = safeReadJson<SavedAdminManifest>(manifestPath);
  if (existing && existing.savedToDisk && existing.files?.length === ALL_ARCHIVE_KEYS.length) {
    const full = getFullProcessedDataset();
    if (
      existing.wordsCount === full.words.length &&
      existing.meaningsCount === full.meanings.length &&
      existing.mcqsCount === full.mcqs.length
    ) {
      initialArchiveSyncDone = true;
      return;
    }
  }
  syncProcessedAdminArchives();
}

export function getAdminExportArchive(key: ExportArchiveKey): GeneratedExportFile {
  ensureAdminArchivesInitialized();
  return generateExportFile(getFullProcessedDataset(), key);
}

export function saveEditorialDataset(next: EditorialDataset): EditorialDataset {
  cachedDataset = next;
  cachedFullProcessed = null;
  safeWriteText(DATA_DIR, EDITORIAL_FILE, JSON.stringify(next, null, 2));
  syncProcessedAdminArchives();
  return cachedDataset;
}

export function getHydratedMcqs(onlyVerified = false): HydratedMcq[] {
  return computeHydratedMcqs(getEditorialDataset(), onlyVerified);
}

export function updateVerificationStatus(
  targetType: 'meaning' | 'mcq',
  targetId: string,
  status: VerificationStatus,
  comment?: string
): EditorialDataset {
  const updated = applyVerificationStatusUpdate(
    getEditorialDataset(),
    targetType,
    targetId,
    status,
    comment
  );
  return saveEditorialDataset(updated);
}

export function publishImportedEntries(payload: {
  meanings?: MeaningRecord[];
  mcqs?: HydratedMcq[];
}): EditorialDataset {
  const updated = mergeImportedEntries(getEditorialDataset(), payload);
  return saveEditorialDataset(updated);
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
