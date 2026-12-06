import fs from 'node:fs';
import path from 'node:path';
import express, { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { validateAndParseCsvImport } from './shared/csvParser.js';
import type { VerificationStatus } from './shared/types.js';
import {
  getEditorialDataset,
  getHydratedMcqs,
  publishImportedEntries,
  updateVerificationStatus,
} from './server/data/datasetStore.js';

const PORT = 3000;
const HOST = '0.0.0.0';
const ADMIN_EMAIL = 'tapas.vyoma@gmail.com';

function initFirebaseAdmin() {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as { projectId?: string };
    if (!raw.projectId || raw.projectId === 'remixed-project-id') return null;
    const app = getApps().length ? getApp() : initializeApp({ projectId: raw.projectId });
    return getAuth(app);
  } catch (err) {
    console.warn('Firebase Admin Auth initialization skipped:', err);
    return null;
  }
}

const adminAuth = initFirebaseAdmin();

async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!adminAuth) {
    return res.status(503).json({ error: 'Authentication service is not initialized.' });
  }

  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Sign in with an authorized admin Google account.' });
  }

  const token = header.slice('Bearer '.length).trim();
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email_verified || decoded.email?.toLowerCase() !== ADMIN_EMAIL) {
      return res.status(403).json({ error: 'Dataset Admin access is restricted to authorized administrators.' });
    }
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authentication session.' });
  }
}

function toGoogleSheetsCsvExportUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    // Strict allowlist to prevent SSRF against internal/private hosts
    if (parsed.hostname !== 'docs.google.com') return null;
    const match = parsed.pathname.match(/^\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (!match) return null;
    const gid = parsed.searchParams.get('gid') || parsed.hash.replace('#gid=', '') || '0';
    if (!/^\d+$/.test(gid)) return null;
    return `https://docs.google.com/spreadsheets/d/${match[1]}/export?format=csv&gid=${gid}`;
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });

  // Public read-only endpoints for Words, Meanings, Sentences, and Verified MCQs
  app.get('/api/dataset', (_req: Request, res: Response) => {
    const dataset = getEditorialDataset();
    const allMcqs = getHydratedMcqs(false);
    res.json({
      ...dataset,
      hydratedMcqs: allMcqs,
    });
  });

  app.get('/api/mcqs', (req: Request, res: Response) => {
    let mcqs = getHydratedMcqs(true);
    const wordId = typeof req.query.word_id === 'string' ? req.query.word_id.trim() : '';
    const difficulty = typeof req.query.difficulty === 'string' ? req.query.difficulty.trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    if (wordId) {
      mcqs = mcqs.filter((m) => m.word_id === wordId);
    }
    if (difficulty) {
      mcqs = mcqs.filter((m) => m.difficulty === difficulty);
    }
    if (search) {
      mcqs = mcqs.filter(
        (m) =>
          m.word.includes(search) ||
          m.transliteration.toLowerCase().includes(search) ||
          m.sentence_sa.includes(search) ||
          m.translation_en.toLowerCase().includes(search)
      );
    }

    res.json({ mcqs, total: mcqs.length });
  });

  // Admin-only routes protected by verified Firebase ID token check
  app.post('/api/dataset/import', requireAdmin, async (req: Request, res: Response) => {
    try {
      let csvText = typeof req.body?.csvText === 'string' ? req.body.csvText : '';
      const sheetUrl = typeof req.body?.sheetUrl === 'string' ? req.body.sheetUrl : '';

      if (!csvText && sheetUrl) {
        const exportUrl = toGoogleSheetsCsvExportUrl(sheetUrl);
        if (!exportUrl) {
          return res.status(400).json({
            error: 'Please enter a valid https://docs.google.com/spreadsheets/d/... URL.',
          });
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          const resp = await fetch(exportUrl, { signal: controller.signal, redirect: 'error' });
          clearTimeout(timer);
          if (!resp.ok) {
            return res.status(400).json({
              error: `Could not fetch spreadsheet (HTTP ${resp.status}). Ensure link sharing is set to "Anyone with the link can view", or paste/upload the CSV directly.`,
            });
          }
          csvText = await resp.text();
        } catch (err) {
          clearTimeout(timer);
          return res.status(400).json({
            error: `Network error fetching Google Sheet: ${err instanceof Error ? err.message : 'Request failed'}. You can export CSV from Google Sheets and upload or paste it below.`,
          });
        }
      }

      if (!csvText.trim()) {
        return res.status(400).json({ error: 'Please provide CSV/TSV text or upload a file.' });
      }

      const validation = validateAndParseCsvImport(csvText);
      res.json(validation);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to validate import.',
      });
    }
  });

  app.post('/api/dataset/publish', requireAdmin, (req: Request, res: Response) => {
    const meanings = Array.isArray(req.body?.meanings) ? req.body.meanings : [];
    const mcqs = Array.isArray(req.body?.mcqs) ? req.body.mcqs : [];

    if (meanings.length === 0 && mcqs.length === 0) {
      return res.status(400).json({ error: 'No approved entries provided to publish.' });
    }

    const updated = publishImportedEntries({ meanings, mcqs });
    res.json({
      ...updated,
      hydratedMcqs: getHydratedMcqs(false),
    });
  });

  app.patch('/api/dataset/review', requireAdmin, (req: Request, res: Response) => {
    const targetType = req.body?.targetType === 'meaning' ? 'meaning' : 'mcq';
    const targetId = typeof req.body?.targetId === 'string' ? req.body.targetId : '';
    const status = req.body?.status as VerificationStatus;
    const comment = typeof req.body?.comment === 'string' ? req.body.comment : undefined;

    if (!targetId || !['verified', 'pending', 'needs_revision'].includes(status)) {
      return res.status(400).json({ error: 'Valid targetId and verification status required.' });
    }

    const updated = updateVerificationStatus(targetType, targetId, status, comment);
    res.json({
      ...updated,
      hydratedMcqs: getHydratedMcqs(false),
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Sandarbha server running at http://${HOST}:${PORT}`);
  });
}

startServer();
