export type CorpusLanguage = 'sa' | 'bn';

export type ScreenId =
  | 'home'
  | 'explorer'
  | 'learn'
  | 'quiz'
  | 'explanation'
  | 'progress'
  | 'admin';

export interface QuizSessionConfig {
  mode: 'demo10' | 'all100' | 'word' | 'difficult';
  wordId?: string;
  startMcqId?: string;
}

