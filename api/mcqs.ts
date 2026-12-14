import { buildInitialBengaliDataset } from '../shared/data/bengaliDataset.js';
import {
  buildInitialEditorialDataset,
  computeHydratedMcqs,
} from '../shared/data/defaultDataset.js';
import { buildInitialMarathiDataset } from '../shared/data/marathiDataset.js';
import { buildInitialKannadaDataset } from '../shared/data/kannadaDataset.js';
import type { VercelRequestLike, VercelResponseLike } from '../server/lib/vercelTypes.js';

export default function handler(req: VercelRequestLike, res: VercelResponseLike) {
  const ds =
    req.query?.lang === 'bn'
      ? buildInitialBengaliDataset()
      : req.query?.lang === 'mr'
      ? buildInitialMarathiDataset()
      : req.query?.lang === 'kn'
      ? buildInitialKannadaDataset()
      : buildInitialEditorialDataset();
  let mcqs = computeHydratedMcqs(ds, true);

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

  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');
  res.status(200).json({ mcqs, total: mcqs.length });
}
