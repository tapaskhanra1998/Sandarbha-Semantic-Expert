import fs from 'node:fs';
import path from 'node:path';
import {
  applyVerificationStatusUpdate,
  buildInitialEditorialDataset,
  computeHydratedMcqs,
  mergeImportedEntries,
} from '../../shared/data/defaultDataset.js';
import type {
  EditorialDataset,
  HydratedMcq,
  LearnerAttempt,
  MeaningRecord,
  VerificationStatus,
} from '../../shared/types.js';

const DATA_DIR = path.resolve(process.cwd(), 'server/runtime-data');
const EDITORIAL_FILE = path.join(DATA_DIR, 'editorial-dataset.json');
const PROGRESS_FILE = path.join(DATA_DIR, 'learner-attempts.json');

function safeEnsureDataDir(): boolean {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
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

function safeWriteJson(filePath: string, payload: unknown): void {
  try {
    if (safeEnsureDataDir()) {
      fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf-8');
    }
  } catch {
    // Read-only filesystems (e.g. Vercel serverless) keep state in memory & Firestore
  }
}

let cachedDataset: EditorialDataset | null = null;
let cachedAttempts: LearnerAttempt[] | null = null;

export function getEditorialDataset(): EditorialDataset {
  if (cachedDataset) return cachedDataset;

  const parsed = safeReadJson<EditorialDataset>(EDITORIAL_FILE);
  if (parsed && Array.isArray(parsed.mcqs) && parsed.mcqs.length > 0) {
    cachedDataset = parsed;
    return cachedDataset;
  }

  cachedDataset = buildInitialEditorialDataset();
  safeWriteJson(EDITORIAL_FILE, cachedDataset);
  return cachedDataset;
}

export function saveEditorialDataset(next: EditorialDataset): EditorialDataset {
  cachedDataset = next;
  safeWriteJson(EDITORIAL_FILE, next);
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
  safeWriteJson(PROGRESS_FILE, next);
  return next;
}

export function clearLearnerAttempts(): LearnerAttempt[] {
  cachedAttempts = [];
  safeWriteJson(PROGRESS_FILE, []);
  return cachedAttempts;
}
