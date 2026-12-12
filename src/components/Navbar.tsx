import { useState } from 'react';
import { Check, BookOpen, Compass, HelpCircle, Home, LineChart, LogIn, LogOut, Menu, X } from 'lucide-react';
import {
  CORPUS_LANGUAGES,
  getCorpusLanguageMeta,
  type CorpusLanguage,
  type ScreenId,
} from '../types/app.js';
import { useAuth } from '../contexts/AuthContext.js';
import { LanguageDropdown } from './LanguageDropdown.js';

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

  const navItems: { id: ScreenId; label: string }[] = [
    { id: 'explorer', label: 'Explore Words' },
    { id: 'learn', label: 'Learn by Context' },
    { id: 'quiz', label: 'Context Detective' },
    { id: 'progress', label: 'My Progress' },
    ...(isAdmin ? [{ id: 'admin' as ScreenId, label: 'Dataset Admin' }] : []),
  ];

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
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-4 lg:gap-8 px-4 py-2.5 lg:py-3.5 sm:px-6">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => handleNav('home')}
            className="font-display text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0 hover:text-[#1E40AF] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] cursor-pointer min-h-[40px] inline-flex items-center"
          >
            Sandarbha{' '}
            <span className={`${currentLang.scriptClass} font-normal text-slate-500 ml-1`}>
              · {currentLang.brandScript}
            </span>
          </button>

          {/* Zone 2: 4-5 concise single-line navigation links (Dataset Admin visible ONLY to admin) */}
          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center gap-5 text-sm font-medium"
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
                        ? 'bg-[#B45309] text-white shadow-sm'
                        : 'border border-[#F59E0B] bg-[#FEF3C7]/80 text-[#92400E] hover:bg-[#FDE68A]'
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
                  className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer border-b-2 inline-flex items-center ${
                    isActive
                      ? 'border-[#1E40AF] text-[#1E40AF]'
                      : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
                  }`}
                >
                  <span>{item.label}</span>
                  {item.id === 'admin' && pendingCorrectionsCount > 0 && (
                    <span
                      aria-label={`${pendingCorrectionsCount} pending word corrections`}
                      className="ml-1.5 inline-flex items-center rounded-md bg-amber-100 px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-amber-900"
                    >
                      {pendingCorrectionsCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Language Dropdown + Account Action + Mobile Menu Trigger */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <LanguageDropdown
              language={language}
              onSwitchLanguage={(lang) => {
                setMobileOpen(false);
                onSwitchLanguage(lang);
              }}
              compactOnMobile
            />
            {!user ? (
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void signInWithGoogle()}
                className="hidden sm:inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1E40AF] px-4 py-2 text-xs font-medium text-white whitespace-nowrap shrink-0 hover:bg-[#1D4ED8] disabled:opacity-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] cursor-pointer"
              >
                <LogIn className="h-3.5 w-3.5" />
                {signingIn ? 'Signing in…' : 'Sign in with Google'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void signOutUser()}
                title={user.email ?? 'Signed in'}
                className="hidden sm:inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 whitespace-nowrap shrink-0 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <span className="max-w-[140px] truncate">
                  {user.displayName || user.email}
                </span>
                <LogOut className="h-3.5 w-3.5 text-slate-500" />
              </button>
            )}

            <button
              type="button"
              aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
              onClick={() => setMobileOpen((prev) => !prev)}
              className="inline-flex lg:hidden min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Menu Drawer */}
        {mobileOpen && (
          <div className="border-t border-slate-200 bg-white px-4 py-3 lg:hidden">
            <nav className="flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() => handleNav('home')}
                className={`min-h-[44px] rounded-lg px-3.5 py-2 text-left text-sm font-medium ${
                  activeScreen === 'home'
                    ? 'bg-slate-100 text-[#1E40AF]'
                    : 'text-slate-700 hover:bg-slate-50'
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
                      ? 'bg-[#FEF3C7] text-[#92400E] font-semibold border border-[#F59E0B]/60'
                      : activeScreen === item.id
                      ? 'bg-slate-100 text-[#1E40AF]'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span>{item.label}</span>
                  {item.id === 'quiz' && <HelpCircle className="h-4 w-4 text-[#B45309]" />}
                  {item.id === 'admin' && pendingCorrectionsCount > 0 && (
                    <span className="inline-flex items-center rounded-md bg-amber-100 px-2 py-0.5 font-mono-tabular text-xs font-semibold text-amber-900">
                      {pendingCorrectionsCount}
                    </span>
                  )}
                </button>
              ))}
              <div className="mt-2 border-t border-slate-200 pt-2.5">
                <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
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
                            ? 'border-[#93C5FD] bg-[#EFF6FF] text-[#1E3A8A]'
                            : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className={`inline-flex items-center justify-center rounded px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold ${
                              isSelected ? 'bg-[#1E40AF] text-white' : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {langOption.badgeText}
                          </span>
                          <span className={langOption.scriptClass}>{langOption.nativeName}</span>
                          <span className="text-xs text-slate-500">({langOption.name})</span>
                        </span>
                        {isSelected && <Check className="h-4 w-4 text-[#1E40AF]" />}
                      </a>
                    );
                  })}
                </div>
              </div>

              <div className="mt-2 border-t border-slate-200 pt-2.5 sm:hidden">
                {!user ? (
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={() => {
                      setMobileOpen(false);
                      void signInWithGoogle();
                    }}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#1E40AF] px-4 py-2.5 text-sm font-medium text-white"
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
                    className="flex min-h-[44px] w-full items-center justify-between rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800"
                  >
                    <span className="truncate">{user.email}</span>
                    <span className="text-xs text-slate-500">Sign out</span>
                  </button>
                )}
              </div>
            </nav>
          </div>
        )}
      </header>

      {/* Mobile Bottom Thumb Navigation Bar */}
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
    </>
  );
}
