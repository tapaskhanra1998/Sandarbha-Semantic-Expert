import { buildFullBengaliDataset } from '../shared/data/bengaliDataset.js';
import { buildFullEditorialDataset } from '../shared/data/defaultDataset.js';
import { buildFullMarathiDataset } from '../shared/data/marathiDataset.js';
import { buildFullKannadaDataset } from '../shared/data/kannadaDataset.js';
import type { VercelRequestLike, VercelResponseLike } from '../server/lib/vercelTypes.js';

export default function handler(req: VercelRequestLike, res: VercelResponseLike) {
  const full =
    req.query?.lang === 'bn'
      ? buildFullBengaliDataset()
      : req.query?.lang === 'mr'
      ? buildFullMarathiDataset()
      : req.query?.lang === 'kn'
      ? buildFullKannadaDataset()
      : buildFullEditorialDataset();
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');
  res.status(200).json(full);
}
