import path from 'node:path';
import express, { Request, Response } from 'express';
import { validateAndParseCsvImport } from './shared/csvParser.js';
import type { LearnerAttempt, VerificationStatus } from './shared/types.js';
import {
  clearLearnerAttempts,
  getEditorialDataset,
  getHydratedMcqs,
  getLearnerAttempts,
  publishImportedEntries,
  recordLearnerAttempt,
  updateVerificationStatus,
} from './server/data/datasetStore.js';

const PORT = 3000;
const HOST = '0.0.0.0';

function toGoogleSheetsCsvExportUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname !== 'docs.google.com') return parsed.toString();
    // Convert /spreadsheets/d/<id>/edit... into /export?format=csv
    const match = parsed.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (!match) return null;
    const gid = parsed.searchParams.get('gid') || parsed.hash.replace('#gid=', '') || '0';
    return `https://docs.google.com/spreadsheets/d/${match[1]}/export?format=csv&gid=${encodeURIComponent(gid)}`;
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

  // Full 6-sheet dataset for Word Explorer, Learn by Context, and Dataset Admin
  app.get('/api/dataset', (_req: Request, res: Response) => {
    const dataset = getEditorialDataset();
    const allMcqs = getHydratedMcqs(false);
    res.json({
      ...dataset,
      hydratedMcqs: allMcqs,
    });
  });

  // Learner-facing endpoint: strictly returns verified, approved MCQs only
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

  // Validate CSV / TSV / Google Sheets URL before publishing
  app.post('/api/dataset/import', async (req: Request, res: Response) => {
    try {
      let csvText = typeof req.body?.csvText === 'string' ? req.body.csvText : '';
      const sheetUrl = typeof req.body?.sheetUrl === 'string' ? req.body.sheetUrl : '';

      if (!csvText && sheetUrl) {
        const exportUrl = toGoogleSheetsCsvExportUrl(sheetUrl);
        if (!exportUrl) {
          return res.status(400).json({
            error: 'Invalid Google Sheets or HTTPS CSV URL.',
          });
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          const resp = await fetch(exportUrl, { signal: controller.signal });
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

  // Publish validated & approved entries into the editorial dataset
  app.post('/api/dataset/publish', (req: Request, res: Response) => {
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

  // Admin review status update (approve / mark pending / flag needs_revision)
  app.patch('/api/dataset/review', (req: Request, res: Response) => {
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

  // Separate Learner Progress endpoints (never mixed with editorial data)
  app.get('/api/progress', (_req: Request, res: Response) => {
    res.json({ attempts: getLearnerAttempts() });
  });

  app.post('/api/progress/attempt', (req: Request, res: Response) => {
    const body = req.body as Partial<LearnerAttempt>;
    if (
      !body.mcq_id ||
      !body.word_id ||
      typeof body.selected_index !== 'number' ||
      typeof body.correct_index !== 'number'
    ) {
      return res.status(400).json({ error: 'Invalid attempt payload.' });
    }

    const attempt: LearnerAttempt = {
      attempt_id: body.attempt_id || `ATT-${Date.now()}`,
      mcq_id: body.mcq_id,
      word_id: body.word_id,
      selected_index: body.selected_index,
      correct_index: body.correct_index,
      is_correct: body.selected_index === body.correct_index,
      timestamp: body.timestamp || new Date().toISOString(),
    };

    const attempts = recordLearnerAttempt(attempt);
    res.json({ attempt, attempts });
  });

  app.delete('/api/progress', (_req: Request, res: Response) => {
    const attempts = clearLearnerAttempts();
    res.json({ attempts });
  });

  // Vite dev middleware or static production serving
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
