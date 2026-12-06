import type { HydratedMcq, LearnerAttempt } from '../../shared/types.js';
import type { QuizSessionConfig } from '../types/app.js';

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
  attempts: LearnerAttempt[]
): HydratedMcq[] {
  const difficultWordIds = getDifficultWordIds(attempts);
  let list = verifiedMcqs;

  if (sessionConfig.mode === 'word' && sessionConfig.wordId) {
    list = verifiedMcqs.filter((q) => q.word_id === sessionConfig.wordId);
  } else if (sessionConfig.mode === 'difficult') {
    const diff = verifiedMcqs.filter((q) => difficultWordIds.has(q.word_id));
    list = diff.length > 0 ? diff : verifiedMcqs.slice(0, 10);
  } else if (sessionConfig.mode === 'demo10') {
    const demoIds = ['Q001', 'Q011', 'Q021', 'Q031', 'Q039', 'Q047', 'Q057', 'Q063', 'Q069', 'Q075'];
    const byId = new Map(verifiedMcqs.map((q) => [q.mcq_id, q]));
    const curated = demoIds.map((id) => byId.get(id)).filter((x): x is HydratedMcq => Boolean(x));
    list = curated.length > 0 ? curated : verifiedMcqs.slice(0, 10);
  }

  if (sessionConfig.startMcqId) {
    const foundIdx = list.findIndex((q) => q.mcq_id === sessionConfig.startMcqId);
    if (foundIdx > 0) {
      const target = list[foundIdx];
      return [target, ...list.slice(0, foundIdx), ...list.slice(foundIdx + 1)];
    }
    if (foundIdx === -1) {
      const fromAll = verifiedMcqs.find((q) => q.mcq_id === sessionConfig.startMcqId);
      if (fromAll) return [fromAll, ...list];
    }
  }

  return list;
}
