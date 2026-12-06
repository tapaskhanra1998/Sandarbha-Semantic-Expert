import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import type { ScreenId } from '../types/app.js';

interface NavbarProps {
  activeScreen: ScreenId;
  onNavigate: (screen: ScreenId) => void;
  onStartQuiz: () => void;
}

const NAV_ITEMS: { id: ScreenId; label: string }[] = [
  { id: 'explorer', label: 'Explore Words' },
  { id: 'learn', label: 'Learn by Context' },
  { id: 'quiz', label: 'Context Detective' },
  { id: 'progress', label: 'My Progress' },
  { id: 'admin', label: 'Dataset Admin' },
];

export function Navbar({ activeScreen, onNavigate, onStartQuiz }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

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

        {/* Zone 2: 5 concise single-line navigation links */}
        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex items-center gap-6 text-sm font-medium"
        >
          {NAV_ITEMS.map((item) => {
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

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onStartQuiz();
            }}
            className="hidden sm:inline-flex items-center justify-center rounded-lg bg-[#1E40AF] px-4 py-2 text-xs font-medium text-white whitespace-nowrap shrink-0 hover:bg-[#1D4ED8] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] cursor-pointer"
          >
            Start Quiz
          </button>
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
            {NAV_ITEMS.map((item) => (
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
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onStartQuiz();
              }}
              className="mt-2 rounded-lg bg-[#1E40AF] px-4 py-2.5 text-center text-sm font-medium text-white sm:hidden"
            >
              Start Quiz
            </button>
          </nav>
        </div>
      )}
    </header>
  );
}
