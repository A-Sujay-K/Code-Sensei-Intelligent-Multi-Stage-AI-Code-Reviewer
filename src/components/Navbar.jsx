import React from 'react';
import { Code, KeyRound, Moon, Sparkles, Sun } from 'lucide-react';

const Navbar = ({ theme = 'dark', onToggleTheme, aiStatus = 'needs-key', onOpenKeyModal }) => {
  const isDark = theme === 'dark';

  const statusConfig = {
    trial: {
      label: '1 Free Trial',
      dot: 'bg-emerald-400',
      pill: isDark
        ? 'bg-emerald-950/60 border-emerald-700/50 text-emerald-300'
        : 'bg-emerald-50 border-emerald-300 text-emerald-700',
      icon: Sparkles
    },
    byok: {
      label: 'AI Ready (BYOK)',
      dot: 'bg-green-500',
      pill: isDark
        ? 'bg-zinc-800/90 border-zinc-700/80 text-gray-200'
        : 'bg-slate-100 border-slate-300 text-slate-700',
      icon: null
    },
    'needs-key': {
      label: 'Key Required',
      dot: 'bg-amber-400',
      pill: isDark
        ? 'bg-amber-950/50 border-amber-700/50 text-amber-300'
        : 'bg-amber-50 border-amber-300 text-amber-700',
      icon: KeyRound
    }
  };

  const current = statusConfig[aiStatus] || statusConfig['needs-key'];
  const StatusIcon = current.icon;

  return (
    <header
      className={`nav shrink-0 w-full flex items-center justify-between h-[70px] backdrop-blur-md border-b px-4 sm:px-8 transition-colors duration-200 ${
        isDark
          ? 'bg-gradient-to-r from-purple-950/40 via-slate-950/60 to-indigo-950/40 border-purple-500/20'
          : 'bg-white/90 border-slate-200 shadow-sm'
      }`}
    >
      <div className="logo flex items-center gap-3 min-w-0">
        <div className="p-2 rounded-xl bg-gradient-to-br from-purple-600 to-indigo-600 shadow-lg shadow-purple-500/20 shrink-0">
          <Code size={22} color="#ffffff" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h1 className="text-lg sm:text-2xl font-bold bg-gradient-to-r from-purple-500 to-indigo-400 bg-clip-text text-transparent truncate">
            Code Sensei
          </h1>
          <p className={`text-[11px] sm:text-xs -mt-0.5 truncate ${isDark ? 'text-gray-400' : 'text-slate-500'}`}>
            Intelligent Multi-Stage AI Code Reviewer
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        <button
          type="button"
          onClick={onOpenKeyModal}
          className={`px-2.5 sm:px-3 py-1.5 rounded-full border text-[11px] sm:text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${current.pill}`}
          title={aiStatus === 'trial' ? 'Click to add your own API key anytime' : 'Manage Gemini API key'}
        >
          <span className={`w-2 h-2 rounded-full ${current.dot} animate-pulse`} aria-hidden="true" />
          {StatusIcon && <StatusIcon size={12} aria-hidden="true" />}
          <span className="hidden xs:inline sm:inline">{current.label}</span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          className={`p-2 rounded-lg border transition-all duration-200 cursor-pointer ${
            isDark
              ? 'bg-zinc-800/90 border-zinc-700 hover:bg-zinc-700 text-yellow-300'
              : 'bg-slate-100 border-slate-300 hover:bg-slate-200 text-indigo-600'
          }`}
        >
          {isDark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
        </button>
      </div>
    </header>
  );
};

export default Navbar;
