import { filterUniqueQuizMcqs } from '../../shared/dedupe.js';
import type { HydratedMcq, LearnerAttempt } from '../../shared/types.js';
import type { CorpusLanguage, QuizSessionConfig } from '../types/app.js';

export function getDifficultWordIds(attempts: LearnerAttempt[]): Set<string> {
  const stats = new Map<string, { total: number; correct: number }>();
  for (const a of attempts) {
    const cur = stats.get(a.word_id) ?? { total: 0, correct: 0 };
    cur.total += 1;
    if (a.is_correct) cur.correct += 1;
    stats.set(a.word_id, cur);
  }
  return new Set(
    Array.from(stats.entries())
      .filter(([, s]) => s.total > 0 && s.correct / s.total < 0.7)
      .map(([id]) => id)
  );
}

export function buildQuizDeck(
  verifiedMcqs: HydratedMcq[],
  sessionConfig: QuizSessionConfig,
  attempts: LearnerAttempt[],
  language: CorpusLanguage = 'sa'
): HydratedMcq[] {
  const uniqueMcqs = filterUniqueQuizMcqs(verifiedMcqs);
  const difficultWordIds = getDifficultWordIds(attempts);
  let list = uniqueMcqs;

  if (sessionConfig.mode === 'word' && sessionConfig.wordId) {
    list = uniqueMcqs.filter((q) => q.word_id === sessionConfig.wordId);
  } else if (sessionConfig.mode === 'difficult') {
    const diff = uniqueMcqs.filter((q) => difficultWordIds.has(q.word_id));
    list = diff.length > 0 ? diff : uniqueMcqs.slice(0, 10);
  } else if (sessionConfig.mode === 'demo10') {
    const demoIds =
      language === 'bn'
        ? ['BQ001', 'BQ002', 'BQ003', 'BQ004', 'BQ005', 'BQ006', 'BQ007', 'BQ008', 'BQ009', 'BQ010']
        : language === 'mr'
        ? ['MQ001', 'MQ002', 'MQ003', 'MQ004', 'MQ005', 'MQ006', 'MQ007', 'MQ008', 'MQ009', 'MQ010']
        : language === 'kn'
        ? ['KQ001', 'KQ002', 'KQ003', 'KQ004', 'KQ005', 'KQ006', 'KQ007', 'KQ008', 'KQ009', 'KQ010']
        : ['Q001', 'Q011', 'Q021', 'Q031', 'Q039', 'Q047', 'Q057', 'Q063', 'Q069', 'Q075'];
    const byId = new Map(uniqueMcqs.map((q) => [q.mcq_id, q]));
    const curated = demoIds.map((id) => byId.get(id)).filter((x): x is HydratedMcq => Boolean(x));
    list = curated.length > 0 ? curated : uniqueMcqs.slice(0, 10);
  }

  if (sessionConfig.startMcqId) {
    const foundIdx = list.findIndex((q) => q.mcq_id === sessionConfig.startMcqId);
    if (foundIdx > 0) {
      const target = list[foundIdx];
      return [target, ...list.slice(0, foundIdx), ...list.slice(foundIdx + 1)];
    }
    if (foundIdx === -1) {
      const fromAll = uniqueMcqs.find((q) => q.mcq_id === sessionConfig.startMcqId);
      if (fromAll) return [fromAll, ...list];
    }
  }

  return list;
}
