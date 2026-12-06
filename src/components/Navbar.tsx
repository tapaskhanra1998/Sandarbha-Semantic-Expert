import { useState } from 'react';
import { LogIn, LogOut, Menu, X } from 'lucide-react';
import type { ScreenId } from '../types/app.js';
import { useAuth } from '../contexts/AuthContext.js';

interface NavbarProps {
  activeScreen: ScreenId;
  onNavigate: (screen: ScreenId) => void;
}

export function Navbar({ activeScreen, onNavigate }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, isAdmin, signingIn, signInWithGoogle, signOutUser } = useAuth();

  const navItems: { id: ScreenId; label: string }[] = [
    { id: 'explorer', label: 'Explore Words' },
    { id: 'learn', label: 'Learn by Context' },
    { id: 'quiz', label: 'Context Detective' },
    { id: 'progress', label: 'My Progress' },
    ...(isAdmin ? [{ id: 'admin' as ScreenId, label: 'Dataset Admin' }] : []),
  ];

  const handleNav = (id: ScreenId) => {
    setMobileOpen(false);
    onNavigate(id);
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => handleNav('home')}
          className="font-display text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0 hover:text-[#1E40AF] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] cursor-pointer"
        >
          Sandarbha <span className="font-sa font-normal text-slate-500">· सन्दर्भः</span>
        </button>

        {/* Zone 2: 4-5 concise single-line navigation links (Dataset Admin visible ONLY to admin) */}
        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex items-center gap-6 text-sm font-medium"
        >
          {navItems.map((item) => {
            const isActive =
              activeScreen === item.id ||
              (activeScreen === 'explanation' && item.id === 'quiz');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer border-b-2 ${
                  isActive
                    ? 'border-[#1E40AF] text-[#1E40AF]'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Account Action */}
        <div className="flex items-center gap-3 shrink-0">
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
            className="inline-flex lg:hidden items-center justify-center rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-3 lg:hidden">
          <nav className="flex flex-col gap-1">
            <button
              type="button"
              onClick={() => handleNav('home')}
              className={`rounded-md px-3 py-2 text-left text-sm font-medium ${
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
                className={`rounded-md px-3 py-2 text-left text-sm font-medium ${
                  activeScreen === item.id
                    ? 'bg-slate-100 text-[#1E40AF]'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                {item.label}
              </button>
            ))}

            <div className="mt-2 border-t border-slate-200 pt-2 sm:hidden">
              {!user ? (
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => {
                    setMobileOpen(false);
                    void signInWithGoogle();
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#1E40AF] px-4 py-2.5 text-sm font-medium text-white"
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
                  className="flex w-full items-center justify-between rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800"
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
  );
}
