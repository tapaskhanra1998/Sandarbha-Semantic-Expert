import { BookOpen, Compass, HelpCircle, LineChart, Lock, LogIn, LogOut, ShieldCheck } from 'lucide-react';
import {
  CORPUS_LANGUAGES,
  getCorpusLanguageMeta,
  type CorpusLanguage,
} from '../types/app.js';
import { SandarbhaLogo } from './SandarbhaLogo.js';

interface LoginGateScreenProps {
  language: CorpusLanguage;
  onSwitchLanguage: (lang: CorpusLanguage) => void;
  signingIn: boolean;
  authError: string | null;
  unverifiedEmail?: string | null;
  onSignInWithGoogle: () => void;
  onSignOut?: () => void;
  onClearAuthError: () => void;
}

export function LoginGateScreen({
  language,
  onSwitchLanguage,
  signingIn,
  authError,
  unverifiedEmail = null,
  onSignInWithGoogle,
  onSignOut,
  onClearAuthError,
}: LoginGateScreenProps) {
  const currentLang = getCorpusLanguageMeta(language);

  return (
    <section className="mx-auto w-full max-w-[1040px] px-4 py-10 sm:px-6 sm:py-14">
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Left Showcase Column */}
          <div className="lg:col-span-7 p-6 sm:p-8 lg:p-10 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <SandarbhaLogo
                size="lg"
                tone="dark"
                scriptText={currentLang.brandScript}
                scriptClass={currentLang.scriptClass}
                showSubtitle
              />
            </div>

            <div className="space-y-3">
              <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
                Sign in to access Sandarbha’s contextual lexicon &amp; practice workspace.
              </h1>
              <p className="text-sm sm:text-base leading-relaxed text-slate-600">
                Explore thousands of polysemous words across{' '}
                <strong className="font-semibold text-slate-800">
                  Sanskrit, Bengali, Marathi, and Kannada
                </strong>
                , listen to native script pronunciation, solve context-detective MCQs, and track your
                mastery across sessions.
              </p>
            </div>

            {/* Supported Language Editions Overview */}
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Included Language Editions (Select Active)
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {CORPUS_LANGUAGES.map((langItem) => {
                  const selected = langItem.id === language;
                  return (
                    <button
                      key={langItem.id}
                      type="button"
                      onClick={() => onSwitchLanguage(langItem.id)}
                      className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                        selected
                          ? 'border-[#1E40AF] bg-[#EFF6FF] ring-1 ring-[#93C5FD]'
                          : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`inline-flex rounded px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold ${
                            selected ? 'bg-[#1E40AF] text-white' : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {langItem.badgeText}
                        </span>
                      </div>
                      <p className={`${langItem.scriptClass} mt-2 text-base font-semibold text-slate-900`}>
                        {langItem.nativeName}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">{langItem.name}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Key Capabilities */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3">
                <Compass className="mt-0.5 h-4 w-4 text-[#1E40AF] shrink-0" />
                <div>
                  <p className="text-xs font-semibold text-slate-900">Word Explorer</p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Amarakosha &amp; IndoWordNet senses with authentic citations.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3">
                <HelpCircle className="mt-0.5 h-4 w-4 text-[#B45309] shrink-0" />
                <div>
                  <p className="text-xs font-semibold text-slate-900">Context Detective</p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Interactive sentence disambiguation quizzes with explanations.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3">
                <BookOpen className="mt-0.5 h-4 w-4 text-[#1E40AF] shrink-0" />
                <div>
                  <p className="text-xs font-semibold text-slate-900">Audio Pronunciation</p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    High-clarity native pronunciation across all four Indic scripts.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3">
                <LineChart className="mt-0.5 h-4 w-4 text-emerald-700 shrink-0" />
                <div>
                  <p className="text-xs font-semibold text-slate-900">Saved Progress</p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Your quiz attempts, accuracy, and difficult words stay synced.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right Sign-In Gate Card */}
          <div className="lg:col-span-5 flex flex-col justify-center border-t lg:border-t-0 lg:border-l border-slate-200 bg-slate-50/90 p-6 sm:p-8 lg:p-10 space-y-5">
            <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#0F1E4A] text-amber-300 shadow-xs">
              <Lock className="h-5 w-5" />
            </div>

            {unverifiedEmail ? (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <h2 className="font-display text-xl font-semibold text-slate-900">
                    Email verification required
                  </h2>
                  <p className="text-xs leading-relaxed text-slate-600">
                    You signed in as <span className="font-semibold text-slate-800">{unverifiedEmail}</span>,
                    but this account’s email address is not verified. Please sign in with a verified
                    Google account to use Sandarbha.
                  </p>
                </div>
                {onSignOut && (
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    <LogOut className="h-4 w-4" />
                    Sign out &amp; switch account
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <h2 className="font-display text-xl font-semibold text-slate-900">
                    Member Access Required
                  </h2>
                  <p className="text-xs leading-relaxed text-slate-600">
                    Sign in with Google to unlock word explorers, sentence quizzes, native audio
                    pronunciation, and personal progress tracking for{' '}
                    <span className="font-semibold text-slate-800">
                      {currentLang.name} (<span className={currentLang.scriptClass}>{currentLang.nativeName}</span>)
                    </span>
                    .
                  </p>
                </div>

                {authError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900 space-y-1.5">
                    <p>{authError}</p>
                    <button
                      type="button"
                      onClick={onClearAuthError}
                      className="font-semibold underline cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  disabled={signingIn}
                  onClick={onSignInWithGoogle}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl bg-[#0F1E4A] px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#172B6B] disabled:opacity-50 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF]"
                >
                  <LogIn className="h-4 w-4 text-amber-300" />
                  {signingIn ? 'Signing in with Google…' : 'Sign in with Google'}
                </button>

                <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-[11px] leading-relaxed text-slate-600">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 text-emerald-700 shrink-0" />
                  <span>
                    Verified sign-in keeps your quiz progress saved privately and links your
                    lexicon correction suggestions to your contributor profile.
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
