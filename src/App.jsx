import React, { useState, useEffect, useRef, useCallback } from 'react';
import './App.css';
import Navbar from './components/Navbar';
import Editor from '@monaco-editor/react';
import { GoogleGenerativeAI } from '@google/generative-ai';
import Markdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import RingLoader from 'react-spinners/RingLoader';
import {
  AlertTriangle,
  CheckCircle,
  ClipboardCopy,
  Code,
  Eraser,
  Key,
  MessageCircle,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Wand2,
  XCircle,
  Zap
} from 'lucide-react';
import {
  DEFAULT_MODEL,
  LANGUAGE_OPTIONS,
  LEGACY_API_KEY_STORAGE,
  MAX_CODE_CHARS,
  SESSION_API_KEY_STORAGE,
  THEME_STORAGE,
  TRIAL_USED_STORAGE,
  buildFixPrompt,
  buildReviewPrompt,
  detectSyntaxErrors,
  extractNodeText,
  getMonacoLanguage,
  stripMarkdownFences
} from './utils/codeReview';

const SKELETON_ROWS = [
  ['88%', '72%', '54%'],
  ['94%', '66%', '48%'],
  ['80%', '78%', '60%'],
  ['85%', '62%', '42%']
];

const readLocalFlag = (key) => {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
};

const writeLocalFlag = (key, value) => {
  try {
    if (value) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
  } catch {
    // Storage blocked (e.g., private browsing restriction)
  }
};

const readSessionKey = () => {
  try {
    return sessionStorage.getItem(SESSION_API_KEY_STORAGE) || '';
  } catch {
    return '';
  }
};

const writeSessionKey = (value) => {
  try {
    if (value) sessionStorage.setItem(SESSION_API_KEY_STORAGE, value);
    else sessionStorage.removeItem(SESSION_API_KEY_STORAGE);
  } catch {
    // Ignore storage errors
  }
};

const CodeBlock = ({ node, children, isDark, ...props }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    const text = extractNodeText(node);
    if (!text) return;
    if (!navigator.clipboard?.writeText) {
      return;
    }
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => {
        setCopied(false);
      });
  };

  return (
    <div className="relative group my-4">
      <pre
        className={`border p-4 rounded-xl overflow-x-auto text-[13px] leading-relaxed ${
          isDark
            ? 'bg-gray-900/90 border-gray-800/70'
            : 'bg-[#282c34] border-slate-300 text-gray-100'
        }`}
        {...props}
      >
        {children}
      </pre>
      <button
        type="button"
        onClick={handleCopy}
        aria-label={copied ? 'Code copied' : 'Copy code block'}
        title={copied ? 'Copied!' : 'Copy code'}
        className="absolute top-2.5 right-2.5 p-1.5 rounded-lg bg-gray-700/80 text-gray-200 hover:text-white hover:bg-gray-600 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all duration-200 cursor-pointer"
      >
        {copied ? (
          <CheckCircle size={14} className="text-green-400" aria-hidden="true" />
        ) : (
          <ClipboardCopy size={14} aria-hidden="true" />
        )}
      </button>
    </div>
  );
};

const App = () => {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem(THEME_STORAGE) === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const isDark = theme === 'dark';

  const [selectedOption, setSelectedOption] = useState(LANGUAGE_OPTIONS[0]);
  const [apiKey, setApiKey] = useState('');
  const [showApiKeyInput, setShowApiKeyInput] = useState(false);
  const [apiKeyError, setApiKeyError] = useState('');
  const [apiKeyLoading, setApiKeyLoading] = useState(false);
  const [notification, setNotification] = useState(null);

  const [trialAvailable, setTrialAvailable] = useState(false);
  const [trialUsed, setTrialUsed] = useState(() => readLocalFlag(TRIAL_USED_STORAGE));
  const [statusChecked, setStatusChecked] = useState(false);

  const [code, setCode] = useState('');
  const [previousCode, setPreviousCode] = useState(null);
  const [markers, setMarkers] = useState([]);
  const [ai, setAi] = useState(null);
  const [loading, setLoading] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [response, setResponse] = useState('');

  const responseRef = useRef(null);
  const abortControllerRef = useRef(null);
  const cancelStreamRef = useRef(false);

  // Sync theme attribute on root element
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(THEME_STORAGE, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  // Auto-dismiss notifications
  useEffect(() => {
    if (!notification) return undefined;
    const timer = setTimeout(() => setNotification(null), 4500);
    return () => clearTimeout(timer);
  }, [notification]);

  // Auto-scroll while streaming
  useEffect(() => {
    if (streaming && responseRef.current) {
      responseRef.current.scrollTop = responseRef.current.scrollHeight;
    }
  }, [response, streaming]);

  // Clean up any in-flight request on unmount
  useEffect(() => {
    return () => {
      cancelStreamRef.current = true;
      abortControllerRef.current?.abort();
    };
  }, []);

  // Initialize from sessionStorage (BYOK) and check server free-trial availability.
  // Never burns an API call on page reload.
  useEffect(() => {
    // Purge legacy plaintext localStorage API key from older versions
    try {
      localStorage.removeItem(LEGACY_API_KEY_STORAGE);
    } catch {
      // Ignore
    }

    const savedKey = readSessionKey();
    if (savedKey) {
      try {
        const genai = new GoogleGenerativeAI(savedKey);
        setAi(genai);
        setApiKey(savedKey);
        setShowApiKeyInput(false);
      } catch {
        writeSessionKey('');
      }
    }

    const checkTrialStatus = async () => {
      if (readLocalFlag(TRIAL_USED_STORAGE)) {
        setTrialUsed(true);
        setTrialAvailable(false);
        setStatusChecked(true);
        if (!savedKey) setShowApiKeyInput(true);
        return;
      }

      try {
        const res = await fetch('/api/status', { credentials: 'same-origin' });
        if (!res.ok) throw new Error('Trial endpoint unavailable');
        const data = await res.json();
        const used = Boolean(data.trialUsed);
        const available = Boolean(data.trialAvailable) && !used;

        if (used) {
          writeLocalFlag(TRIAL_USED_STORAGE, true);
          setTrialUsed(true);
        }
        setTrialAvailable(available);

        if (!savedKey && !available) {
          setShowApiKeyInput(true);
        }
      } catch {
        // Static host or local Vite server without /api/* — gracefully fall back to BYOK
        setTrialAvailable(false);
        if (!savedKey) {
          setShowApiKeyInput(true);
        }
      } finally {
        setStatusChecked(true);
      }
    };

    checkTrialStatus();
  }, []);

  const markClientTrialUsed = useCallback(() => {
    setTrialUsed(true);
    setTrialAvailable(false);
    writeLocalFlag(TRIAL_USED_STORAGE, true);
  }, []);

  const stopGeneration = useCallback(() => {
    cancelStreamRef.current = true;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setLoading(false);
    setStreaming(false);
  }, []);

  // Validate and store user-supplied Gemini API key in sessionStorage (BYOK)
  const initializeBYOK = async (rawKey) => {
    const trimmed = rawKey.trim();
    if (!trimmed) {
      setApiKeyError('API key cannot be empty.');
      return;
    }
    if (trimmed.length < 20) {
      setApiKeyError('API key looks too short. Please copy the full key from Google AI Studio.');
      return;
    }

    setApiKeyLoading(true);
    setApiKeyError('');

    try {
      const genai = new GoogleGenerativeAI(trimmed);
      const model = genai.getGenerativeModel({ model: DEFAULT_MODEL });
      await model.generateContent('Respond with only the word OK.');

      setAi(genai);
      setApiKey(trimmed);
      writeSessionKey(trimmed);
      setShowApiKeyInput(false);
      setApiKeyError('');
      setNotification({ type: 'success', message: 'BYOK activated for this browser session!' });
    } catch (error) {
      const msg = error?.message || String(error);
      if (msg.includes('API_KEY_INVALID') || msg.includes('401') || msg.includes('UNAUTHENTICATED')) {
        setApiKeyError('Invalid API key. Please double-check your key in Google AI Studio.');
      } else if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        setApiKeyError('API quota exceeded for this key. Try again later or use a different key.');
      } else if (msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
        setApiKeyError('API key lacks permission. Enable the Generative Language API in Google Cloud.');
      } else {
        setApiKeyError('Could not validate API key. Please check your network and try again.');
      }
      setAi(null);
    } finally {
      setApiKeyLoading(false);
    }
  };

  const handleApiKeySubmit = () => {
    if (!apiKey.trim()) {
      setApiKeyError('Please enter your Google Gemini API key.');
      return;
    }
    initializeBYOK(apiKey);
  };

  const validateCodeInput = () => {
    if (!code.trim()) {
      setNotification({ type: 'error', message: 'Please enter some code first.' });
      return false;
    }
    if (code.length > MAX_CODE_CHARS) {
      setNotification({
        type: 'error',
        message: `Code exceeds ${MAX_CODE_CHARS.toLocaleString()} characters. Please shorten it.`
      });
      return false;
    }
    return true;
  };

  const canUseTrial = trialAvailable && !trialUsed && !ai;
  const aiStatus = ai ? 'byok' : canUseTrial ? 'trial' : 'needs-key';

  const promptForBYOK = (message) => {
    setShowApiKeyInput(true);
    setNotification({ type: 'error', message });
  };

  const handleActionError = (error) => {
    if (error?.name === 'AbortError' || cancelStreamRef.current) return;
    const msg = error?.message || String(error);
    if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
      setResponse('**API Quota Exceeded**\n\nYou hit the rate limit. Please wait a moment and try again.');
    } else if (
      msg.includes('401') ||
      msg.includes('UNAUTHENTICATED') ||
      msg.includes('API_KEY_INVALID')
    ) {
      setResponse('**Invalid API Key**\n\nYour API key is invalid or revoked. Please enter a new key.');
      writeSessionKey('');
      setAi(null);
      setApiKey('');
      setShowApiKeyInput(true);
    } else {
      setResponse(`**Error:** ${msg}`);
    }
  };

  // Review code via BYOK directly, or via Vercel free-trial proxy on first use
  async function reviewCode() {
    if (!validateCodeInput()) return;
    if (!ai && !canUseTrial) {
      promptForBYOK('Your free trial is used. Enter your own Gemini API key to continue.');
      return;
    }

    stopGeneration();
    cancelStreamRef.current = false;
    setResponse('');
    setLoading(true);
    setStreaming(true);

    const syntaxErrors = detectSyntaxErrors(code, selectedOption.value);

    try {
      if (ai) {
        const model = ai.getGenerativeModel({ model: DEFAULT_MODEL });
        const result = await model.generateContentStream(
          buildReviewPrompt(code, selectedOption.value, syntaxErrors)
        );
        let fullText = '';
        for await (const chunk of result.stream) {
          if (cancelStreamRef.current) break;
          fullText += chunk.text();
          setResponse(fullText);
        }
      } else {
        const controller = new AbortController();
        abortControllerRef.current = controller;

        const res = await fetch('/api/review', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          signal: controller.signal,
          body: JSON.stringify({
            code,
            language: selectedOption.value,
            syntaxErrors
          })
        });

        if (!res.ok) {
          let payload = {};
          try {
            payload = await res.json();
          } catch {
            // Non-JSON error
          }
          if (res.status === 403 && payload.code === 'TRIAL_EXHAUSTED') {
            markClientTrialUsed();
            promptForBYOK(payload.error || 'Free trial used. Enter your own Gemini API key to continue.');
          } else if (res.status === 503) {
            setTrialAvailable(false);
            promptForBYOK(payload.error || 'Free trial unavailable. Enter your own Gemini API key.');
          } else {
            setResponse(`**Error:** ${payload.error || 'Failed to get AI response.'}`);
          }
          return;
        }

        markClientTrialUsed();

        if (!res.body) {
          const text = await res.text();
          setResponse(text);
        } else {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let fullText = '';
          while (true) {
            const { done, value } = await reader.read();
            if (done || cancelStreamRef.current) break;
            fullText += decoder.decode(value, { stream: true });
            setResponse(fullText);
          }
        }

        setNotification({
          type: 'success',
          message: 'Free trial complete! Add your own Gemini API key for unlimited reviews.'
        });
      }
    } catch (error) {
      handleActionError(error);
    } finally {
      abortControllerRef.current = null;
      setLoading(false);
      setStreaming(false);
    }
  }

  // Auto-fix code via BYOK directly, or via Vercel free-trial proxy on first use
  async function fixCode() {
    if (!validateCodeInput()) return;
    if (!ai && !canUseTrial) {
      promptForBYOK('Your free trial is used. Enter your own Gemini API key to continue.');
      return;
    }

    stopGeneration();
    cancelStreamRef.current = false;
    setResponse('');
    setLoading(true);
    setStreaming(false);

    const syntaxErrors = detectSyntaxErrors(code, selectedOption.value);
    const snapshot = code;

    try {
      let fixedCode = '';

      if (ai) {
        const model = ai.getGenerativeModel({ model: DEFAULT_MODEL });
        const result = await model.generateContent(
          buildFixPrompt(code, selectedOption.value, syntaxErrors)
        );
        if (!result?.response) {
          throw new Error('No response from AI service.');
        }
        fixedCode = stripMarkdownFences(result.response.text());
      } else {
        const controller = new AbortController();
        abortControllerRef.current = controller;

        const res = await fetch('/api/fix', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          signal: controller.signal,
          body: JSON.stringify({
            code,
            language: selectedOption.value,
            syntaxErrors
          })
        });

        let payload = {};
        try {
          payload = await res.json();
        } catch {
          // Non-JSON error
        }

        if (!res.ok) {
          if (res.status === 403 && payload.code === 'TRIAL_EXHAUSTED') {
            markClientTrialUsed();
            promptForBYOK(payload.error || 'Free trial used. Enter your own Gemini API key to continue.');
          } else if (res.status === 503) {
            setTrialAvailable(false);
            promptForBYOK(payload.error || 'Free trial unavailable. Enter your own Gemini API key.');
          } else {
            setResponse(`**Error:** ${payload.error || 'Failed to fix code.'}`);
          }
          return;
        }

        markClientTrialUsed();
        fixedCode = stripMarkdownFences(payload.fixedCode || '');
      }

      if (cancelStreamRef.current) return;
      if (!fixedCode.trim()) {
        throw new Error('AI returned an empty response. Your original code was kept.');
      }

      setPreviousCode(snapshot);
      setCode(fixedCode);
      setResponse(
        ai
          ? 'Code has been fixed and updated in the editor. Click **Undo Fix** in the toolbar to revert.'
          : 'Code has been fixed using your **free trial request**! Click **Undo Fix** to revert, or add your own Gemini API key to continue.'
      );
      setNotification({ type: 'success', message: 'Code fixed successfully!' });
    } catch (error) {
      handleActionError(error);
    } finally {
      abortControllerRef.current = null;
      setLoading(false);
    }
  }

  const handleUndoFix = () => {
    if (previousCode === null) return;
    setCode(previousCode);
    setPreviousCode(null);
    setNotification({ type: 'success', message: 'Reverted to your previous code.' });
  };

  const resetApiKey = () => {
    stopGeneration();
    writeSessionKey('');
    setApiKey('');
    setAi(null);
    setApiKeyError('');
    setShowApiKeyInput(true);
  };

  const handleClear = () => {
    stopGeneration();
    setCode('');
    setPreviousCode(null);
    setResponse('');
    setMarkers([]);
  };

  const lineCount = code ? code.split('\n').length : 0;
  const charCount = code ? code.length : 0;

  return (
    <div className="app-shell">
      <Navbar
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        aiStatus={aiStatus}
        onOpenKeyModal={() => setShowApiKeyInput(true)}
      />

      {/* Toast notification */}
      {notification && (
        <div
          role={notification.type === 'error' ? 'alert' : 'status'}
          className={`fixed top-20 right-4 sm:right-6 z-50 flex items-center gap-3 px-4 py-3 rounded-xl shadow-2xl border backdrop-blur-md animate-slide-in max-w-[90vw] ${
            notification.type === 'success'
              ? 'bg-green-900/90 border-green-500/50 text-green-50'
              : 'bg-red-900/90 border-red-500/50 text-red-50'
          }`}
        >
          {notification.type === 'success' ? (
            <CheckCircle size={18} className="animate-pop shrink-0" aria-hidden="true" />
          ) : (
            <XCircle size={18} className="shrink-0" aria-hidden="true" />
          )}
          <span className="text-sm font-medium">{notification.message}</span>
          <button
            type="button"
            onClick={() => setNotification(null)}
            aria-label="Dismiss notification"
            className="ml-1 text-gray-200 hover:text-white transition-colors cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      <main className="main flex flex-col lg:flex-row">
        {/* ─── LEFT PANEL ─── */}
        <section
          aria-label="Code editor panel"
          className={`panel-left w-full lg:w-1/2 flex flex-col border-b lg:border-b-0 lg:border-r ${
            isDark ? 'border-gray-800/70' : 'border-slate-200'
          }`}
        >
          {showApiKeyInput ? (
            <div className="flex-1 flex items-center justify-center p-5 sm:p-8 overflow-y-auto animate-fade-in">
              <div
                className={`w-full max-w-md p-6 sm:p-8 rounded-2xl border shadow-2xl backdrop-blur-sm ${
                  isDark
                    ? 'bg-gradient-to-br from-gray-800/90 to-gray-900/95 border-gray-700/60'
                    : 'bg-white border-slate-200'
                }`}
              >
                <div className="text-center mb-6">
                  <div className="mx-auto w-16 h-16 rounded-2xl bg-gradient-to-br from-purple-600 to-indigo-600 flex items-center justify-center mb-4 shadow-lg shadow-purple-500/20 animate-float">
                    <Code size={32} color="#ffffff" aria-hidden="true" />
                  </div>
                  <h2 className={`text-xl sm:text-2xl font-bold mb-1.5 ${isDark ? 'text-white' : 'text-slate-900'}`}>
                    {trialUsed ? 'Continue with Your Own Key' : 'Welcome to Code Sensei'}
                  </h2>
                  <p className={`text-sm ${isDark ? 'text-gray-400' : 'text-slate-500'}`}>
                    {trialUsed
                      ? 'Your 1 free trial request has been used. Enter your free Google AI Studio key for unlimited reviews.'
                      : 'Bring your own Google Gemini API key for unlimited, private code reviews.'}
                  </p>
                </div>

                <div className="space-y-4">
                  <div>
                    <label
                      htmlFor="api-key-input"
                      className={`block text-sm font-medium mb-2 ${isDark ? 'text-gray-300' : 'text-slate-700'}`}
                    >
                      Google Gemini API Key (BYOK)
                    </label>
                    <input
                      id="api-key-input"
                      type="password"
                      autoComplete="off"
                      value={apiKey}
                      onChange={(e) => {
                        setApiKey(e.target.value);
                        setApiKeyError('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleApiKeySubmit();
                      }}
                      placeholder="Paste your key from Google AI Studio..."
                      className={`w-full px-4 py-3 border rounded-xl focus:outline-none focus:ring-2 focus:border-transparent transition-all duration-200 ${
                        isDark
                          ? 'bg-gray-900/80 text-white placeholder-gray-500'
                          : 'bg-slate-50 text-slate-900 placeholder-slate-400'
                      } ${
                        apiKeyError
                          ? 'border-red-500 focus:ring-red-500/50'
                          : isDark
                            ? 'border-gray-700 focus:ring-purple-500/50'
                            : 'border-slate-300 focus:ring-purple-500/40'
                      }`}
                    />
                    {apiKeyError && (
                      <p role="alert" className="mt-2 text-xs text-red-400 flex items-start gap-1.5 animate-shake">
                        <XCircle size={14} className="shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{apiKeyError}</span>
                      </p>
                    )}
                    <p className={`mt-2 text-xs flex items-start gap-1.5 ${isDark ? 'text-gray-400' : 'text-slate-500'}`}>
                      <ShieldCheck size={14} className="shrink-0 mt-0.5 text-emerald-500" aria-hidden="true" />
                      <span>
                        Stored only in <code className="font-mono">sessionStorage</code> (cleared when you close this tab)
                        and sent directly to Google. Get a free key at{' '}
                        <a
                          href="https://aistudio.google.com/app/apikey"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-purple-400 hover:text-purple-300 underline"
                        >
                          Google AI Studio
                        </a>
                        .
                      </span>
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleApiKeySubmit}
                    disabled={apiKeyLoading}
                    className="w-full px-4 py-3 bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold rounded-xl hover:from-purple-500 hover:to-indigo-500 transition-all duration-200 hover:shadow-xl hover:shadow-purple-500/25 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {apiKeyLoading ? (
                      <>
                        <RingLoader color="#ffffff" size={18} />
                        <span>Validating...</span>
                      </>
                    ) : (
                      <>
                        <Zap size={18} aria-hidden="true" />
                        <span>Activate BYOK</span>
                      </>
                    )}
                  </button>

                  {(canUseTrial || ai) && (
                    <button
                      type="button"
                      onClick={() => setShowApiKeyInput(false)}
                      className={`w-full px-4 py-2.5 text-sm font-medium rounded-xl border transition-colors cursor-pointer ${
                        isDark
                          ? 'border-gray-700 text-gray-300 hover:bg-gray-800'
                          : 'border-slate-300 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {ai ? 'Back to Editor' : 'Try 1 Free Review First'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* First-use free trial banner */}
              {canUseTrial && (
                <div
                  className={`shrink-0 px-4 py-2 border-b text-xs flex flex-wrap items-center justify-between gap-2 ${
                    isDark
                      ? 'bg-emerald-950/40 border-emerald-800/40 text-emerald-200'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  }`}
                >
                  <span className="flex items-center gap-1.5 font-medium">
                    <Sparkles size={13} className="shrink-0" aria-hidden="true" />
                    <span>
                      First-time visitor bonus: <strong>1 free AI request</strong> (Review or Fix), then Bring Your Own Key.
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowApiKeyInput(true)}
                    className="underline font-semibold hover:opacity-80 cursor-pointer shrink-0"
                  >
                    Use my own key
                  </button>
                </div>
              )}

              {/* Toolbar */}
              <div
                className={`shrink-0 toolbar px-3 py-2.5 border-b ${
                  isDark ? 'border-gray-800/70' : 'border-slate-200 bg-white/80'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-[140px] flex-1 sm:flex-none">
                    <div className="relative">
                      <select
                        aria-label="Select programming language"
                        value={selectedOption.value}
                        onChange={(e) => {
                          const selected = LANGUAGE_OPTIONS.find(
                            (option) => option.value === e.target.value
                          );
                          if (selected) setSelectedOption(selected);
                        }}
                      >
                        {LANGUAGE_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      <div className="absolute inset-y-0 right-0 flex items-center pr-2.5 pointer-events-none">
                        <svg
                          className={`w-4 h-4 ${isDark ? 'text-gray-400' : 'text-slate-500'}`}
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                          aria-hidden="true"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="2"
                            d="M19 9l-7 7-7-7"
                          />
                        </svg>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={fixCode}
                    disabled={loading || !code.trim()}
                    className="btn-action bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500"
                  >
                    <Wand2 size={15} aria-hidden="true" />
                    <span>Fix Code</span>
                  </button>

                  <button
                    type="button"
                    onClick={reviewCode}
                    disabled={loading || !code.trim()}
                    className="btn-action bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500"
                  >
                    <Sparkles size={15} aria-hidden="true" />
                    <span>Review</span>
                  </button>

                  {(loading || streaming) && (
                    <button
                      type="button"
                      onClick={stopGeneration}
                      className="btn-action bg-red-600 hover:bg-red-500"
                      aria-label="Stop AI generation"
                    >
                      <Square size={13} aria-hidden="true" />
                      <span>Stop</span>
                    </button>
                  )}

                  {previousCode !== null && !loading && (
                    <button
                      type="button"
                      onClick={handleUndoFix}
                      className="btn-action bg-amber-600 hover:bg-amber-500"
                      title="Restore code from before Auto-Fix"
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      <span>Undo Fix</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleClear}
                    disabled={loading || (!code && !response)}
                    className={`btn-action ${
                      isDark
                        ? 'bg-gray-700/80 hover:bg-gray-600/80'
                        : 'bg-slate-600 hover:bg-slate-500'
                    }`}
                  >
                    <Eraser size={15} aria-hidden="true" />
                    <span>Clear</span>
                  </button>

                  {markers.length > 0 && (
                    <div className="px-2.5 py-1.5 bg-red-900/60 text-red-100 text-xs font-medium rounded-lg flex items-center gap-1.5 border border-red-700/50 animate-pulse-soft">
                      <AlertTriangle size={13} aria-hidden="true" />
                      {markers.length} {markers.length === 1 ? 'Issue' : 'Issues'}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={ai ? resetApiKey : () => setShowApiKeyInput(true)}
                    className={`ml-auto btn-action ${
                      isDark
                        ? 'bg-gray-700/70 hover:bg-gray-600/80 text-gray-200'
                        : 'bg-slate-200 hover:bg-slate-300 text-slate-800'
                    }`}
                  >
                    <Key size={14} aria-hidden="true" />
                    <span className="hidden sm:inline">{ai ? 'Change Key' : 'API Key'}</span>
                  </button>
                </div>
              </div>

              {/* Monaco Editor */}
              <div className="editor-surface flex flex-col relative">
                <div className="flex-1 min-h-0 relative">
                  <Editor
                    height="100%"
                    theme={isDark ? 'vs-dark' : 'light'}
                    language={getMonacoLanguage(selectedOption.value)}
                    value={code}
                    onChange={(val) => setCode(val ?? '')}
                    onValidate={setMarkers}
                    options={{
                      minimap: { enabled: false },
                      fontSize: 14,
                      fontFamily: "'Fira Code', 'Cascadia Code', 'JetBrains Mono', Consolas, monospace",
                      fontLigatures: true,
                      scrollBeyondLastLine: false,
                      automaticLayout: true,
                      padding: { top: 14, bottom: 14 },
                      smoothScrolling: true,
                      cursorSmoothCaretAnimation: 'on',
                      cursorBlinking: 'smooth',
                      bracketPairColorization: { enabled: true },
                      renderLineHighlight: 'all',
                      lineHeight: 22
                    }}
                  />
                </div>

                {/* Status Bar */}
                <div
                  className={`shrink-0 h-8 backdrop-blur-sm border-t flex items-center px-4 text-xs gap-3 ${
                    isDark
                      ? 'bg-gray-900/95 border-gray-800/70 text-gray-400'
                      : 'bg-slate-100/95 border-slate-200 text-slate-600'
                  }`}
                >
                  <span>{selectedOption.label}</span>
                  <span className="opacity-40">|</span>
                  <span>Ln {lineCount}</span>
                  <span className="opacity-40">|</span>
                  <span className={charCount > MAX_CODE_CHARS ? 'text-red-400 font-semibold' : ''}>
                    {charCount.toLocaleString()} / {MAX_CODE_CHARS.toLocaleString()} chars
                  </span>
                  <span className="ml-auto flex items-center gap-1.5">
                    {!statusChecked ? (
                      <span>Checking...</span>
                    ) : ai ? (
                      <>
                        <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
                        <span>BYOK Ready</span>
                      </>
                    ) : canUseTrial ? (
                      <>
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        <span>Free Trial Ready</span>
                      </>
                    ) : (
                      <span>Key Required</span>
                    )}
                  </span>
                </div>
              </div>
            </>
          )}
        </section>

        {/* ─── RIGHT PANEL ─── */}
        <section
          aria-label="AI analysis panel"
          className={`panel-right w-full lg:w-1/2 flex flex-col ${
            isDark ? 'bg-gray-950/40' : 'bg-slate-50'
          }`}
        >
          <div
            className={`shrink-0 px-5 py-3.5 border-b backdrop-blur-sm ${
              isDark ? 'border-gray-800/70 bg-gray-900/40' : 'border-slate-200 bg-white/80'
            }`}
          >
            <div className="flex items-center justify-between">
              <h2
                className={`text-sm font-semibold flex items-center gap-2 uppercase tracking-wider ${
                  isDark ? 'text-gray-300' : 'text-slate-700'
                }`}
              >
                <MessageCircle size={16} className="text-purple-500" aria-hidden="true" />
                AI Analysis
              </h2>
              {(loading || streaming) && (
                <div className="flex items-center gap-2 text-purple-400">
                  <div className="flex gap-1" aria-hidden="true">
                    <div
                      className="w-1.5 h-1.5 rounded-full bg-purple-400 animate-bounce"
                      style={{ animationDelay: '0s' }}
                    />
                    <div
                      className="w-1.5 h-1.5 rounded-full bg-purple-400 animate-bounce"
                      style={{ animationDelay: '0.15s' }}
                    />
                    <div
                      className="w-1.5 h-1.5 rounded-full bg-purple-400 animate-bounce"
                      style={{ animationDelay: '0.3s' }}
                    />
                  </div>
                  <span className="text-xs font-medium">
                    {streaming ? 'Streaming...' : 'Thinking...'}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-auto p-5 scroll-smooth" ref={responseRef}>
            {loading && !response ? (
              <div className="space-y-4 animate-fade-in">
                <div className="flex items-center gap-3 mb-6">
                  <RingLoader color="#9333ea" size={38} />
                  <div>
                    <p className={`font-medium ${isDark ? 'text-gray-200' : 'text-slate-800'}`}>
                      Analyzing your code...
                    </p>
                    <p className={`text-xs mt-0.5 ${isDark ? 'text-gray-500' : 'text-slate-500'}`}>
                      This usually takes a few seconds
                    </p>
                  </div>
                </div>
                {SKELETON_ROWS.map((widths, rowIdx) => (
                  <div key={rowIdx} className="space-y-2.5">
                    {widths.map((w, colIdx) => (
                      <div
                        key={colIdx}
                        className={`${colIdx === 0 ? 'h-4' : 'h-3'} rounded-lg shimmer ${
                          isDark ? 'bg-gray-800/60' : 'bg-slate-200'
                        }`}
                        style={{ width: w }}
                      />
                    ))}
                  </div>
                ))}
              </div>
            ) : response ? (
              <div
                className={`prose max-w-none animate-fade-in ${
                  isDark ? 'prose-invert' : 'prose-light'
                } ${streaming ? 'streaming-cursor' : ''}`}
              >
                <Markdown
                  rehypePlugins={[rehypeHighlight]}
                  components={{
                    h1: ({ ...props }) => (
                      <h1
                        className={`text-xl font-bold mt-6 mb-3 pb-2 border-b ${
                          isDark ? 'text-white border-gray-800/60' : 'text-slate-900 border-slate-200'
                        }`}
                        {...props}
                      />
                    ),
                    h2: ({ ...props }) => (
                      <h2
                        className={`text-lg font-bold mt-5 mb-2.5 ${
                          isDark ? 'text-purple-300' : 'text-purple-700'
                        }`}
                        {...props}
                      />
                    ),
                    h3: ({ ...props }) => (
                      <h3
                        className={`text-base font-bold mt-4 mb-2 ${
                          isDark ? 'text-indigo-300' : 'text-indigo-700'
                        }`}
                        {...props}
                      />
                    ),
                    p: ({ ...props }) => (
                      <p
                        className={`mb-3 leading-relaxed text-[14px] ${
                          isDark ? 'text-gray-300' : 'text-slate-700'
                        }`}
                        {...props}
                      />
                    ),
                    ul: ({ ...props }) => (
                      <ul
                        className={`list-disc list-outside mb-4 space-y-1.5 pl-5 text-[14px] ${
                          isDark ? 'text-gray-300' : 'text-slate-700'
                        }`}
                        {...props}
                      />
                    ),
                    ol: ({ ...props }) => (
                      <ol
                        className={`list-decimal list-outside mb-4 space-y-1.5 pl-5 text-[14px] ${
                          isDark ? 'text-gray-300' : 'text-slate-700'
                        }`}
                        {...props}
                      />
                    ),
                    li: ({ ...props }) => <li className="leading-relaxed" {...props} />,
                    code: ({ className, children, ...props }) => {
                      if (!className) {
                        return (
                          <code
                            className={`px-1.5 py-0.5 rounded text-[13px] font-mono ${
                              isDark
                                ? 'bg-gray-800/80 text-purple-300'
                                : 'bg-purple-100 text-purple-800'
                            }`}
                            {...props}
                          >
                            {children}
                          </code>
                        );
                      }
                      return (
                        <code className={className} {...props}>
                          {children}
                        </code>
                      );
                    },
                    pre: ({ node, children, ...props }) => (
                      <CodeBlock node={node} isDark={isDark} {...props}>
                        {children}
                      </CodeBlock>
                    ),
                    strong: ({ ...props }) => (
                      <strong className={isDark ? 'text-white font-semibold' : 'text-slate-900 font-semibold'} {...props} />
                    ),
                    a: ({ ...props }) => (
                      <a
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-purple-500 hover:text-purple-400 underline underline-offset-2 transition-colors"
                        {...props}
                      />
                    ),
                    blockquote: ({ ...props }) => (
                      <blockquote
                        className={`border-l-4 border-purple-500 pl-4 my-4 italic ${
                          isDark ? 'text-gray-400' : 'text-slate-600'
                        }`}
                        {...props}
                      />
                    )
                  }}
                >
                  {response}
                </Markdown>
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center p-8 animate-fade-in">
                <div
                  className={`mb-5 p-5 rounded-2xl border animate-float ${
                    isDark
                      ? 'bg-gradient-to-br from-purple-900/30 to-indigo-900/30 border-purple-800/20'
                      : 'bg-purple-100/70 border-purple-200'
                  }`}
                >
                  <MessageCircle size={42} className="text-purple-500" aria-hidden="true" />
                </div>
                <h3 className={`text-lg font-bold mb-2 ${isDark ? 'text-white' : 'text-slate-900'}`}>
                  Awaiting Code Analysis
                </h3>
                <p className={`max-w-sm text-sm leading-relaxed ${isDark ? 'text-gray-400' : 'text-slate-600'}`}>
                  Paste your code in the editor and click{' '}
                  <strong className="text-purple-500">Review</strong> for AI-powered feedback on
                  quality, bugs, security, and improvements.
                </p>
                <div className="flex flex-wrap justify-center gap-2.5 mt-6">
                  <div
                    className={`px-3 py-1.5 rounded-full border text-xs flex items-center gap-1.5 ${
                      isDark
                        ? 'bg-purple-900/30 border-purple-800/30 text-purple-300'
                        : 'bg-purple-50 border-purple-200 text-purple-700'
                    }`}
                  >
                    <Sparkles size={12} aria-hidden="true" /> Multi-Stage Review
                  </div>
                  <div
                    className={`px-3 py-1.5 rounded-full border text-xs flex items-center gap-1.5 ${
                      isDark
                        ? 'bg-emerald-900/30 border-emerald-800/30 text-emerald-300'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    }`}
                  >
                    <Wand2 size={12} aria-hidden="true" /> Auto Fix + Undo
                  </div>
                </div>
              </div>
            )}

            {/* Monaco live diagnostics */}
            {markers.length > 0 && !loading && (
              <div
                className={`mt-6 p-4 border rounded-xl animate-fade-in ${
                  isDark
                    ? 'bg-red-950/30 border-red-800/30'
                    : 'bg-red-50 border-red-200'
                }`}
              >
                <h3
                  className={`font-semibold text-sm mb-3 flex items-center gap-2 ${
                    isDark ? 'text-red-300' : 'text-red-700'
                  }`}
                >
                  <AlertTriangle size={16} aria-hidden="true" />
                  Editor Issues ({markers.length})
                </h3>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {markers.map((marker) => (
                    <div
                      key={`${marker.startLineNumber}-${marker.startColumn}-${marker.message}`}
                      className={`p-2.5 rounded-lg flex items-start gap-2 text-xs ${
                        isDark ? 'bg-red-900/20' : 'bg-white border border-red-100'
                      }`}
                    >
                      <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-red-500 shrink-0" />
                      <div>
                        <span className={`font-mono font-semibold ${isDark ? 'text-red-300' : 'text-red-700'}`}>
                          Line {marker.startLineNumber}:{' '}
                        </span>
                        <span className={isDark ? 'text-red-200' : 'text-red-600'}>
                          {marker.message}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
};

export default App;
