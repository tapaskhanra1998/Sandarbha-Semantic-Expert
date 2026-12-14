export type CorpusLanguage = 'sa' | 'bn' | 'mr' | 'kn';

export interface CorpusLanguageOption {
  id: CorpusLanguage;
  name: string;
  nativeName: string;
  brandScript: string;
  scriptClass: 'font-sa' | 'font-bn' | 'font-mr' | 'font-kn';
  href: string;
  subtitle: string;
  badgeText: string;
}

export const CORPUS_LANGUAGES: CorpusLanguageOption[] = [
  {
    id: 'sa',
    name: 'Sanskrit',
    nativeName: 'संस्कृतम्',
    brandScript: 'सन्दर्भः',
    scriptClass: 'font-sa',
    href: '/',
    subtitle: 'Amarakosha & Sanskrit WordNet',
    badgeText: 'SA',
  },
  {
    id: 'bn',
    name: 'Bengali',
    nativeName: 'বাংলা',
    brandScript: 'সন্দর্ভ',
    scriptClass: 'font-bn',
    href: '/bengali',
    subtitle: 'Bengali WordNet & Curated Lexicon',
    badgeText: 'BN',
  },
  {
    id: 'mr',
    name: 'Marathi',
    nativeName: 'मराठी',
    brandScript: 'संदर्भ',
    scriptClass: 'font-mr',
    href: '/marathi',
    subtitle: 'Marathi WordNet & Curated Lexicon',
    badgeText: 'MR',
  },
  {
    id: 'kn',
    name: 'Kannada',
    nativeName: 'ಕನ್ನಡ',
    brandScript: 'ಸಂದರ್ಭ',
    scriptClass: 'font-kn',
    href: '/kannada',
    subtitle: 'Kannada WordNet & Curated Lexicon',
    badgeText: 'KN',
  },
];

export function getCorpusLanguageMeta(language: CorpusLanguage): CorpusLanguageOption {
  return CORPUS_LANGUAGES.find((item) => item.id === language) ?? CORPUS_LANGUAGES[0];
}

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
