import { buildFullBengaliDataset } from '../shared/data/bengaliDataset.js';
import { buildFullEditorialDataset } from '../shared/data/defaultDataset.js';
import type { VercelRequestLike, VercelResponseLike } from '../server/lib/vercelTypes.js';

export default function handler(req: VercelRequestLike, res: VercelResponseLike) {
  const isBn = req.query?.lang === 'bn';
  const full = isBn ? buildFullBengaliDataset() : buildFullEditorialDataset();
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');
  res.status(200).json(full);
}
