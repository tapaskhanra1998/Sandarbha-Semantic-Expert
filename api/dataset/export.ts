import {
  getAdminExportArchive,
  syncProcessedAdminArchives,
} from '../../server/data/datasetStore.js';
import { verifyAdminAuthorizationHeader } from '../../server/lib/adminAuth.js';
import type { VercelRequestLike, VercelResponseLike } from '../../server/lib/vercelTypes.js';
import { ALL_ARCHIVE_KEYS, type ExportArchiveKey } from '../../shared/datasetExporter.js';

const VALID_KEYS = new Set<string>(ALL_ARCHIVE_KEYS);

export default async function handler(req: VercelRequestLike, res: VercelResponseLike) {
  const authHeader =
    typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
  const authResult = await verifyAdminAuthorizationHeader(authHeader);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ error: authResult.error });
  }

  const rawLang =
    typeof req.query.lang === 'string'
      ? req.query.lang.trim()
      : typeof req.body?.lang === 'string'
      ? String(req.body.lang).trim()
      : '';
  const language: 'sa' | 'bn' | 'mr' | 'kn' =
    rawLang === 'bn'
      ? 'bn'
      : rawLang === 'mr'
      ? 'mr'
      : rawLang === 'kn'
      ? 'kn'
      : 'sa';

  if (req.method === 'POST') {
    const manifest = syncProcessedAdminArchives(undefined, language);
    return res.status(200).json(manifest);
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const rawFile = typeof req.query.file === 'string' ? req.query.file.trim() : '';
  if (!rawFile || rawFile === 'manifest') {
    const manifest = syncProcessedAdminArchives(undefined, language);
    return res.status(200).json(manifest);
  }

  if (!VALID_KEYS.has(rawFile)) {
    return res.status(400).json({ error: 'Unknown archive file key.' });
  }

  const file = getAdminExportArchive(rawFile as ExportArchiveKey, language);
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  const out = res.status(200);
  if (out.send) {
    return out.send(file.content);
  }
  return out.json(file);
}
