import { buildInitialBengaliDataset } from '../../shared/data/bengaliDataset.js';
import {
  applyVerificationStatusUpdate,
  buildInitialEditorialDataset,
  computeHydratedMcqs,
} from '../../shared/data/defaultDataset.js';
import { buildInitialMarathiDataset } from '../../shared/data/marathiDataset.js';
import { buildInitialKannadaDataset } from '../../shared/data/kannadaDataset.js';
import type { VerificationStatus } from '../../shared/types.js';
import { verifyAdminAuthorizationHeader } from '../../server/lib/adminAuth.js';
import type { VercelRequestLike, VercelResponseLike } from '../../server/lib/vercelTypes.js';

export default async function handler(req: VercelRequestLike, res: VercelResponseLike) {
  if (req.method !== 'PATCH' && req.method !== 'POST') {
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

  const targetType = req.body?.targetType === 'meaning' ? 'meaning' : 'mcq';
  const targetId = typeof req.body?.targetId === 'string' ? req.body.targetId : '';
  const status = req.body?.status as VerificationStatus;
  const comment = typeof req.body?.comment === 'string' ? req.body.comment : undefined;

  if (!targetId || !['verified', 'pending', 'needs_revision'].includes(status)) {
    return res.status(400).json({ error: 'Valid targetId and verification status required.' });
  }

  const updated = applyVerificationStatusUpdate(
    baseDataset,
    targetType,
    targetId,
    status,
    comment
  );
  return res.status(200).json({
    ...updated,
    hydratedMcqs: computeHydratedMcqs(updated, false),
  });
}
