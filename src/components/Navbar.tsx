import { useState } from 'react';
import {
  BookOpen,
  Check,
  Compass,
  HelpCircle,
  Home,
  LineChart,
  LogIn,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import {
  CORPUS_LANGUAGES,
  getCorpusLanguageMeta,
  type CorpusLanguage,
  type ScreenId,
} from '../types/app.js';
import { useAuth } from '../contexts/AuthContext.js';
import { LanguageDropdown } from './LanguageDropdown.js';
import { SandarbhaLogo } from './SandarbhaLogo.js';

interface NavbarProps {
  activeScreen: ScreenId;
  language: CorpusLanguage;
  onNavigate: (screen: ScreenId) => void;
  onSwitchLanguage: (lang: CorpusLanguage) => void;
  pendingCorrectionsCount?: number;
}

export function Navbar({
  activeScreen,
  language,
  onNavigate,
  onSwitchLanguage,
  pendingCorrectionsCount = 0,
}: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, isAdmin, signingIn, signInWithGoogle, signOutUser } = useAuth();
  const currentLang = getCorpusLanguageMeta(language);
  const isAuthenticated = Boolean(user && user.emailVerified);

  const navItems: { id: ScreenId; label: string }[] = isAuthenticated
    ? [
        { id: 'explorer', label: 'Explore Words' },
        { id: 'learn', label: 'Learn by Context' },
        { id: 'quiz', label: 'Context Detective' },
        { id: 'progress', label: 'My Progress' },
        ...(isAdmin ? [{ id: 'admin' as ScreenId, label: 'Dataset Admin' }] : []),
      ]
    : [];

  const mobileTabs: {
    id: ScreenId;
    label: string;
    icon: typeof Home;
    isQuiz?: boolean;
  }[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'explorer', label: 'Words', icon: Compass },
    { id: 'quiz', label: 'Quiz', icon: HelpCircle, isQuiz: true },
    { id: 'learn', label: 'Context', icon: BookOpen },
    { id: 'progress', label: 'Progress', icon: LineChart },
  ];

  const handleNav = (id: ScreenId) => {
    setMobileOpen(false);
    onNavigate(id);
  };

  return (
    <>
      <header className="sticky top-0 z-30 border-b-2 border-[#D97706] bg-[#0F1E4A] text-white shadow-md">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-3 lg:gap-6 px-4 py-2.5 lg:py-3 sm:px-6">
          {/* Zone 1: Highlighted Brand Logo */}
          <button
            type="button"
            onClick={() => handleNav('home')}
            className="whitespace-nowrap shrink-0 rounded-lg py-0.5 pr-1 transition-opacity hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 cursor-pointer min-h-[40px] inline-flex items-center"
          >
            <SandarbhaLogo
              size="sm"
              tone="light"
              scriptText={currentLang.brandScript}
              scriptClass={currentLang.scriptClass}
            />
          </button>

          {/* Zone 2: Authenticated Navigation Links */}
          {isAuthenticated ? (
            <nav
              aria-label="Primary navigation"
              className="hidden lg:flex items-center gap-4 text-sm font-medium"
            >
              {navItems.map((item) => {
                const isActive =
                  activeScreen === item.id ||
                  (activeScreen === 'explanation' && item.id === 'quiz');

                if (item.id === 'quiz') {
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNav(item.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#D97706] text-white shadow-sm ring-1 ring-amber-300'
                          : 'bg-[#F59E0B] text-[#0F172A] hover:bg-[#FBBF24]'
                      }`}
                    >
                      <HelpCircle className="h-3.5 w-3.5" />
                      {item.label}
                    </button>
                  );
                }

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNav(item.id)}
                    className={`whitespace-nowrap shrink-0 py-1.5 transition-colors cursor-pointer border-b-2 inline-flex items-center ${
                      isActive
                        ? 'border-amber-400 text-white font-semibold'
                        : 'border-transparent text-slate-200 hover:text-white hover:border-white/40'
                    }`}
                  >
                    <span>{item.label}</span>
                    {item.id === 'admin' && pendingCorrectionsCount > 0 && (
                      <span
                        aria-label={`${pendingCorrectionsCount} pending word corrections`}
                        className="ml-1.5 inline-flex items-center rounded-md bg-amber-400 px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-[#0F172A]"
                      >
                        {pendingCorrectionsCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          ) : (
            <div className="hidden lg:flex items-center text-xs font-medium text-slate-200 whitespace-nowrap">
              Contextual Polysemous Learning · Sanskrit · Bengali · Marathi · Kannada
            </div>
          )}

          {/* Zone 3: Language Switcher + Account Control + Mobile Menu */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <LanguageDropdown
              language={language}
              onSwitchLanguage={(lang) => {
                setMobileOpen(false);
                onSwitchLanguage(lang);
              }}
              compactOnMobile
              variant="header"
            />
            {!user ? (
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void signInWithGoogle()}
                className="hidden sm:inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#D97706] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 hover:bg-[#B45309] disabled:opacity-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 cursor-pointer shadow-xs"
              >
                <LogIn className="h-3.5 w-3.5" />
                {signingIn ? 'Signing in…' : 'Sign in with Google'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void signOutUser()}
                title={`${user.email ?? 'Signed in'} — Click to sign out`}
                className="hidden sm:inline-flex items-center justify-center gap-2 rounded-lg border border-white/25 bg-white/10 px-3 py-2 text-xs font-medium text-white whitespace-nowrap shrink-0 hover:bg-white/20 transition-colors cursor-pointer"
              >
                <span className="max-w-[140px] truncate">
                  {user.displayName || user.email}
                </span>
                <LogOut className="h-3.5 w-3.5 text-amber-300" />
              </button>
            )}

            <button
              type="button"
              aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
              onClick={() => setMobileOpen((prev) => !prev)}
              className="inline-flex lg:hidden min-h-[42px] min-w-[42px] items-center justify-center rounded-lg border border-white/25 bg-white/10 text-white hover:bg-white/20 cursor-pointer"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Menu Drawer */}
        {mobileOpen && (
          <div className="border-t border-white/15 bg-[#0B1739] px-4 py-3 text-white lg:hidden">
            <nav className="flex flex-col gap-1.5">
              {isAuthenticated && (
                <>
                  <button
                    type="button"
                    onClick={() => handleNav('home')}
                    className={`min-h-[44px] rounded-lg px-3.5 py-2 text-left text-sm font-medium ${
                      activeScreen === 'home'
                        ? 'bg-white/15 text-white font-semibold'
                        : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    Home
                  </button>
                  {navItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNav(item.id)}
                      className={`min-h-[44px] rounded-lg px-3.5 py-2 text-left text-sm font-medium flex items-center justify-between ${
                        item.id === 'quiz'
                          ? 'bg-[#D97706] text-white font-semibold'
                          : activeScreen === item.id
                          ? 'bg-white/15 text-white font-semibold'
                          : 'text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      <span>{item.label}</span>
                      {item.id === 'quiz' && <HelpCircle className="h-4 w-4 text-amber-200" />}
                      {item.id === 'admin' && pendingCorrectionsCount > 0 && (
                        <span className="inline-flex items-center rounded-md bg-amber-400 px-2 py-0.5 font-mono-tabular text-xs font-semibold text-[#0F172A]">
                          {pendingCorrectionsCount}
                        </span>
                      )}
                    </button>
                  ))}
                </>
              )}

              <div className={`${isAuthenticated ? 'mt-2 border-t border-white/15 pt-2.5' : ''}`}>
                <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                  Language Edition
                </p>
                <div className="space-y-1">
                  {CORPUS_LANGUAGES.map((langOption) => {
                    const isSelected = langOption.id === language;
                    return (
                      <a
                        key={langOption.id}
                        href={langOption.href}
                        onClick={(e) => {
                          e.preventDefault();
                          setMobileOpen(false);
                          if (langOption.id !== language) {
                            onSwitchLanguage(langOption.id);
                          }
                        }}
                        className={`min-h-[44px] rounded-lg px-3.5 py-2 text-left text-sm font-medium flex items-center justify-between border ${
                          isSelected
                            ? 'border-amber-400 bg-white/15 text-white'
                            : 'border-white/15 text-slate-200 hover:bg-white/10'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className={`inline-flex items-center justify-center rounded px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold ${
                              isSelected
                                ? 'bg-[#D97706] text-white'
                                : 'bg-white/10 text-slate-200'
                            }`}
                          >
                            {langOption.badgeText}
                          </span>
                          <span className={langOption.scriptClass}>{langOption.nativeName}</span>
                          <span className="text-xs text-slate-300">({langOption.name})</span>
                        </span>
                        {isSelected && <Check className="h-4 w-4 text-amber-300" />}
                      </a>
                    );
                  })}
                </div>
              </div>

              <div className="mt-2 border-t border-white/15 pt-2.5 sm:hidden">
                {!user ? (
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={() => {
                      setMobileOpen(false);
                      void signInWithGoogle();
                    }}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#D97706] px-4 py-2.5 text-sm font-semibold text-white"
                  >
                    <LogIn className="h-4 w-4" />
                    {signingIn ? 'Signing in…' : 'Sign in with Google'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      void signOutUser();
                    }}
                    className="flex min-h-[44px] w-full items-center justify-between rounded-lg border border-white/25 bg-white/10 px-3.5 py-2 text-sm font-medium text-white"
                  >
                    <span className="truncate">{user.email}</span>
                    <span className="text-xs text-amber-300">Sign out</span>
                  </button>
                )}
              </div>
            </nav>
          </div>
        )}
      </header>

      {/* Mobile Bottom Thumb Navigation Bar (authenticated workspace only) */}
      {isAuthenticated && (
        <nav
          aria-label="Mobile quick navigation"
          className="fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md lg:hidden pb-[env(safe-area-inset-bottom)]"
        >
          <div className="grid grid-cols-5 items-center h-14 px-1.5">
            {mobileTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive =
                activeScreen === tab.id ||
                (activeScreen === 'explanation' && tab.id === 'quiz');

              if (tab.isQuiz) {
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleNav(tab.id)}
                    className={`mx-0.5 flex h-11 flex-col items-center justify-center rounded-xl transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#92400E] text-white shadow-sm ring-2 ring-[#FDE68A]'
                        : 'bg-[#B45309] text-white shadow-sm hover:bg-[#92400E]'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span className="mt-0.5 text-[10px] font-semibold tracking-tight whitespace-nowrap">
                      {tab.label}
                    </span>
                  </button>
                );
              }

              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleNav(tab.id)}
                  className={`flex h-11 flex-col items-center justify-center rounded-lg transition-colors cursor-pointer ${
                    isActive
                      ? 'text-[#1E40AF] font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span className="mt-0.5 text-[10px] font-medium tracking-tight whitespace-nowrap">
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </>
  );
}
