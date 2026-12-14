import { buildInitialBengaliDataset } from '../../shared/data/bengaliDataset.js';
import {
  buildInitialEditorialDataset,
  computeHydratedMcqs,
  mergeImportedEntries,
} from '../../shared/data/defaultDataset.js';
import { buildInitialMarathiDataset } from '../../shared/data/marathiDataset.js';
import { buildInitialKannadaDataset } from '../../shared/data/kannadaDataset.js';
import type { HydratedMcq, MeaningRecord } from '../../shared/types.js';
import { verifyAdminAuthorizationHeader } from '../../server/lib/adminAuth.js';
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

  const lang = req.body?.lang;
  const baseDataset =
    lang === 'bn'
      ? buildInitialBengaliDataset()
      : lang === 'mr'
      ? buildInitialMarathiDataset()
      : lang === 'kn'
      ? buildInitialKannadaDataset()
      : buildInitialEditorialDataset();

  const meanings = Array.isArray(req.body?.meanings)
    ? (req.body.meanings as MeaningRecord[])
    : [];
  const mcqs = Array.isArray(req.body?.mcqs) ? (req.body.mcqs as HydratedMcq[]) : [];

  if (meanings.length === 0 && mcqs.length === 0) {
    return res.status(400).json({ error: 'No approved entries provided to publish.' });
  }

  const updated = mergeImportedEntries(baseDataset, { meanings, mcqs });
  return res.status(200).json({
    ...updated,
    hydratedMcqs: computeHydratedMcqs(updated, false),
  });
}
