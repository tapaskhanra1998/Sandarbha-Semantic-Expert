import { buildInitialBengaliDataset } from '../../shared/data/bengaliDataset.js';
import { buildInitialEditorialDataset } from '../../shared/data/defaultDataset.js';
import { buildInitialMarathiDataset } from '../../shared/data/marathiDataset.js';
import { buildInitialKannadaDataset } from '../../shared/data/kannadaDataset.js';
import { validateAndParseCsvImport } from '../../shared/csvParser.js';
import {
  toGoogleSheetsCsvExportUrl,
  verifyAdminAuthorizationHeader,
} from '../../server/lib/adminAuth.js';
import type { VercelRequestLike, VercelResponseLike } from '../../server/lib/vercelTypes.js';

export default async function handler(req: VercelRequestLike, res: VercelResponseLike) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const authHeader =
    typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
  const authResult = await verifyAdminAuthorizationHeader(authHeader);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ error: authResult.error });
  }

  try {
    const lang = req.body?.lang;
    const baseDataset =
      lang === 'bn'
        ? buildInitialBengaliDataset()
        : lang === 'mr'
        ? buildInitialMarathiDataset()
        : lang === 'kn'
        ? buildInitialKannadaDataset()
        : buildInitialEditorialDataset();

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

    const validation = validateAndParseCsvImport(csvText, baseDataset);
    return res.status(200).json(validation);
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to validate import.',
    });
  }
}
