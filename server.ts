import path from 'node:path';
import express, { NextFunction, Request, Response } from 'express';
import { validateAndParseCsvImport } from './shared/csvParser.js';
import type { VerificationStatus } from './shared/types.js';
import {
  ensureAdminArchivesInitialized,
  getAdminExportArchive,
  getEditorialDataset,
  getHydratedMcqs,
  publishImportedEntries,
  type ServerCorpusLanguage,
  syncProcessedAdminArchives,
  updateVerificationStatus,
} from './server/data/datasetStore.js';

function parseServerLang(raw: unknown): ServerCorpusLanguage {
  return raw === 'bn' ? 'bn' : raw === 'mr' ? 'mr' : raw === 'kn' ? 'kn' : 'sa';
}
import { ALL_ARCHIVE_KEYS, type ExportArchiveKey } from './shared/datasetExporter.js';
import {
  toGoogleSheetsCsvExportUrl,
  verifyAdminAuthorizationHeader,
} from './server/lib/adminAuth.js';
import {
  GEMINI_TTS_MODEL,
  isGeminiTtsConfigured,
  synthesizeIndicSanskritSpeech,
} from './server/lib/geminiTts.js';
import {
  getConfiguredHuggingFaceTtsModel,
  isHuggingFaceTtsConfigured,
  synthesizeHuggingFaceSanskritSpeech,
} from './server/lib/huggingfaceTts.js';

const PORT = 3000;
const HOST = '0.0.0.0';

async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const result = await verifyAdminAuthorizationHeader(req.headers.authorization);
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }
  return next();
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/tts', (_req: Request, res: Response) => {
    const geminiConfigured = isGeminiTtsConfigured();
    const huggingfaceConfigured = isHuggingFaceTtsConfigured();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      configured: geminiConfigured || huggingfaceConfigured,
      geminiConfigured,
      huggingfaceConfigured,
      model: GEMINI_TTS_MODEL,
      hfModel: getConfiguredHuggingFaceTtsModel(),
      vagdhenuModel: 'gnumanth/sanskrit-tts-wasm',
    });
  });

  app.post('/api/tts', async (req: Request, res: Response) => {
    const language = parseServerLang(req.body?.language);
    const input = {
      text: typeof req.body?.text === 'string' ? req.body.text : '',
      transliteration:
        typeof req.body?.transliteration === 'string' ? req.body.transliteration : undefined,
      slow: Boolean(req.body?.slow),
      voice: typeof req.body?.voice === 'string' ? req.body.voice : undefined,
      language,
    };
    const requestedProvider = typeof req.body?.provider === 'string' ? req.body.provider : 'auto';

    const useHf =
      language === 'sa' &&
      (requestedProvider === 'huggingface' ||
        (requestedProvider === 'auto' && !isGeminiTtsConfigured() && isHuggingFaceTtsConfigured()));

    const result = useHf
      ? await synthesizeHuggingFaceSanskritSpeech(input)
      : await synthesizeIndicSanskritSpeech(input);

    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }

    res.setHeader('Cache-Control', 'private, max-age=86400');
    return res.json({
      audioBase64: result.audioBase64,
      mimeType: result.mimeType,
      voice: result.voice,
    });
  });

  // Public read-only endpoints for Words, Meanings, Sentences, and Verified MCQs
  app.get('/api/dataset', (req: Request, res: Response) => {
    const language = parseServerLang(req.query.lang);
    const dataset = getEditorialDataset(language);
    const allMcqs = getHydratedMcqs(false, language);
    res.json({
      ...dataset,
      hydratedMcqs: allMcqs,
    });
  });

  app.get('/api/mcqs', (req: Request, res: Response) => {
    const language = parseServerLang(req.query.lang);
    let mcqs = getHydratedMcqs(true, language);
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
      const language = parseServerLang(req.body?.lang);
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

      const validation = validateAndParseCsvImport(csvText, getEditorialDataset(language));
      res.json(validation);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to validate import.',
      });
    }
  });

  app.post('/api/dataset/publish', requireAdmin, (req: Request, res: Response) => {
    const language = parseServerLang(req.body?.lang);
    const meanings = Array.isArray(req.body?.meanings) ? req.body.meanings : [];
    const mcqs = Array.isArray(req.body?.mcqs) ? req.body.mcqs : [];

    if (meanings.length === 0 && mcqs.length === 0) {
      return res.status(400).json({ error: 'No approved entries provided to publish.' });
    }

    const updated = publishImportedEntries({ meanings, mcqs }, language);
    res.json({
      ...updated,
      hydratedMcqs: getHydratedMcqs(false, language),
    });
  });

  app.patch('/api/dataset/review', requireAdmin, (req: Request, res: Response) => {
    const language = parseServerLang(req.body?.lang);
    const targetType = req.body?.targetType === 'meaning' ? 'meaning' : 'mcq';
    const targetId = typeof req.body?.targetId === 'string' ? req.body.targetId : '';
    const status = req.body?.status as VerificationStatus;
    const comment = typeof req.body?.comment === 'string' ? req.body.comment : undefined;

    if (!targetId || !['verified', 'pending', 'needs_revision'].includes(status)) {
      return res.status(400).json({ error: 'Valid targetId and verification status required.' });
    }

    const updated = updateVerificationStatus(targetType, targetId, status, comment, language);
    res.json({
      ...updated,
      hydratedMcqs: getHydratedMcqs(false, language),
    });
  });

  // Admin-only processed dataset archive manifest, snapshot trigger, and 1-click file downloads
  const VALID_EXPORT_KEYS = new Set<string>(ALL_ARCHIVE_KEYS);

  app.get('/api/dataset/export', requireAdmin, (req: Request, res: Response) => {
    const language = parseServerLang(req.query.lang);
    const rawFile = typeof req.query.file === 'string' ? req.query.file.trim() : '';
    if (!rawFile || rawFile === 'manifest') {
      const manifest = syncProcessedAdminArchives(undefined, language);
      return res.json(manifest);
    }
    if (!VALID_EXPORT_KEYS.has(rawFile)) {
      return res.status(400).json({ error: 'Unknown archive file key.' });
    }
    const file = getAdminExportArchive(rawFile as ExportArchiveKey, language);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(file.content);
  });

  app.post('/api/dataset/snapshot', requireAdmin, (req: Request, res: Response) => {
    const language = parseServerLang(req.query.lang ?? req.body?.lang);
    const manifest = syncProcessedAdminArchives(undefined, language);
    return res.json(manifest);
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
    setTimeout(() => {
      ensureAdminArchivesInitialized('sa');
      ensureAdminArchivesInitialized('bn');
      ensureAdminArchivesInitialized('mr');
      ensureAdminArchivesInitialized('kn');
    }, 50);
  });
}

startServer();
