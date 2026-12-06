import { buildFullEditorialDataset } from '../shared/data/defaultDataset.js';
import type { VercelRequestLike, VercelResponseLike } from '../server/lib/vercelTypes.js';

export default function handler(_req: VercelRequestLike, res: VercelResponseLike) {
  const full = buildFullEditorialDataset();
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');
  res.status(200).json(full);
}
