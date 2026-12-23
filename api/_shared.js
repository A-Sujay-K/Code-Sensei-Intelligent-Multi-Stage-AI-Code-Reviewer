import crypto from 'node:crypto';
import { GoogleGenerativeAI } from '@google/generative-ai';

export const DEFAULT_MODEL = process.env.GEMINI_MODEL || 'gemini-3.6-flash';
export const MAX_CODE_CHARS = 50000;
export const TRIAL_COOKIE_NAME = 'cs_trial_used';
const MAX_TRACKED_IPS = 5000;

// Generous network-level abuse protection so multiple NEW users on the same
// Wi-Fi, campus, office NAT, or carrier CGNAT can each use their 1 free trial.
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_PER_MIN = Math.max(
  1,
  Number.parseInt(process.env.TRIAL_IP_RPM || '10', 10) || 10
);
const DAILY_WINDOW_MS = 24 * 60 * 60 * 1000;
const DAILY_IP_TRIAL_CAP = Math.max(
  1,
  Number.parseInt(process.env.TRIAL_IP_DAILY_LIMIT || '25', 10) || 25
);

export const ALLOWED_LANGUAGES = new Set([
  'javascript', 'python', 'java', 'csharp', 'cpp', 'c', 'php', 'ruby',
  'go', 'swift', 'kotlin', 'typescript', 'rust', 'dart', 'scala', 'perl',
  'haskell', 'elixir', 'r', 'matlab', 'bash'
]);

// Bounded in-memory rate-limit buckets (best-effort within a warm serverless instance).
// NOTE: Trial ownership is tracked PER USER via an HttpOnly signed cookie — NOT by IP —
// so a new user on the same network/Wi-Fi always gets their own 1 free trial.
const minuteRateBuckets = new Map();
const dailyIpTrialBuckets = new Map();

const getSigningSecret = () => {
  const base = process.env.TRIAL_COOKIE_SECRET || process.env.GEMINI_API_KEY || '';
  return base ? crypto.createHash('sha256').update(`cs-trial:${base}`).digest() : null;
};

export const signTrialValue = (value = '1') => {
  const secret = getSigningSecret();
  if (!secret) return value;
  const sig = crypto.createHmac('sha256', secret).update(value).digest('hex').slice(0, 32);
  return `${value}.${sig}`;
};

const safeEqual = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

export const parseCookies = (cookieHeader = '') => {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex === -1) continue;
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
};

export const getClientIp = (req) => {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown';
};

export const hashIp = (ip) =>
  crypto.createHash('sha256').update(`cs-ip:${ip}`).digest('hex');

export const applySecurityHeaders = (res) => {
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.setHeader('Vary', 'Cookie');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
};

export const isAllowedOrigin = (req) => {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (!origin || !host) return true;
  try {
    const parsedOrigin = new URL(origin);
    if (parsedOrigin.host === host) return true;
    const extraOrigins = (process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return extraOrigins.includes(parsedOrigin.origin);
  } catch {
    return false;
  }
};

const bumpBucket = (map, key, windowMs, maxCount) => {
  const now = Date.now();
  const existing = map.get(key);
  if (!existing || now - existing.windowStart > windowMs) {
    if (map.size >= MAX_TRACKED_IPS) {
      const oldestKey = map.keys().next().value;
      if (oldestKey) map.delete(oldestKey);
    }
    map.set(key, { windowStart: now, count: 1 });
    return { allowed: true, count: 1 };
  }
  if (existing.count >= maxCount) {
    return { allowed: false, count: existing.count };
  }
  existing.count += 1;
  return { allowed: true, count: existing.count };
};

export const checkNetworkRateLimit = (ipHash) => {
  const minuteCheck = bumpBucket(
    minuteRateBuckets,
    ipHash,
    RATE_LIMIT_WINDOW_MS,
    RATE_LIMIT_MAX_PER_MIN
  );
  if (!minuteCheck.allowed) {
    return {
      allowed: false,
      code: 'RATE_LIMITED',
      message:
        'High trial activity from your network right now. Wait a minute to use your free trial, or enter your own Gemini API key for instant unlimited access.'
    };
  }

  const dailyCheck = bumpBucket(
    dailyIpTrialBuckets,
    ipHash,
    DAILY_WINDOW_MS,
    DAILY_IP_TRIAL_CAP
  );
  if (!dailyCheck.allowed) {
    return {
      allowed: false,
      code: 'NETWORK_DAILY_LIMIT',
      message:
        'Today’s shared network trial quota has been reached. Try again later or enter your own free Gemini API key to continue immediately.'
    };
  }

  return { allowed: true };
};

// Backwards-compatible alias
export const checkRateLimit = (ipHash) => checkNetworkRateLimit(ipHash).allowed;

// Per-user trial check using ONLY this browser's signed HttpOnly cookie.
// Never locks out a genuinely new user because another user on the same IP used a trial.
export const hasUsedTrial = (req) => {
  const cookies = parseCookies(req.headers.cookie);
  const rawCookie = cookies[TRIAL_COOKIE_NAME];
  if (!rawCookie) return false;

  const secret = getSigningSecret();
  if (!secret) {
    return rawCookie === '1';
  }
  const expected = signTrialValue('1');
  if (safeEqual(rawCookie, expected)) {
    return true;
  }
  // Treat tampered cookie values for the trial flag as already used to deter bypass
  return true;
};

export const markTrialUsed = (_req, res) => {
  const value = encodeURIComponent(signTrialValue('1'));
  const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
  const maxAge = 60 * 60 * 24 * 365; // 1 year
  const flags = [
    `${TRIAL_COOKIE_NAME}=${value}`,
    `Max-Age=${maxAge}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    ...(isProd ? ['Secure'] : [])
  ];
  res.setHeader('Set-Cookie', flags.join('; '));
};

export const readJsonBody = async (req) => {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req.body === 'string') {
    return JSON.parse(req.body);
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_CODE_CHARS * 4 + 10_000) {
      const err = new Error('Request payload too large.');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
};

export const validateCodePayload = (body) => {
  if (!body || typeof body !== 'object') {
    return { error: 'Invalid request body.', status: 400 };
  }
  const code = typeof body.code === 'string' ? body.code : '';
  const language = typeof body.language === 'string' ? body.language.toLowerCase() : 'javascript';
  const syntaxErrors = Array.isArray(body.syntaxErrors) ? body.syntaxErrors.slice(0, 20) : [];

  if (!code.trim()) {
    return { error: 'Please provide non-empty code.', status: 400 };
  }
  if (code.length > MAX_CODE_CHARS) {
    return { error: `Code exceeds the maximum allowed size of ${MAX_CODE_CHARS.toLocaleString()} characters.`, status: 413 };
  }
  if (!ALLOWED_LANGUAGES.has(language)) {
    return { error: 'Unsupported programming language.', status: 400 };
  }

  const sanitizedErrors = syntaxErrors
    .filter((e) => e && Number.isInteger(e.line) && e.line > 0 && typeof e.message === 'string')
    .map((e) => ({
      line: e.line,
      message: e.message.slice(0, 200)
    }));

  return { code, language, syntaxErrors: sanitizedErrors };
};

export const getServerGeminiModel = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    return null;
  }
  const client = new GoogleGenerativeAI(apiKey.trim());
  return client.getGenerativeModel({ model: DEFAULT_MODEL });
};

export const buildReviewPrompt = (code, language, syntaxErrors = []) => `You are Code Sensei, an expert-level software developer and coding mentor, skilled in writing efficient, clean, and advanced code.
I'm sharing a piece of code written in ${language}.
Your job is to deeply review this code and provide the following:

1. A quality rating: **Better**, **Good**, **Normal**, or **Bad**.
2. Detailed suggestions for improvement, including best practices and advanced alternatives.
3. A clear explanation of what the code does, step by step.
4. A list of any potential bugs, security issues, or logical errors, if found.
5. Identification of syntax errors or runtime errors, if present.
6. Solutions and recommendations on how to fix each identified issue.
7. For each error, specify the exact line number where it occurs.

${syntaxErrors.length > 0 ? `The following syntax errors were detected statically:\n${syntaxErrors.map((err, idx) => `${idx + 1}. Line ${err.line}: ${err.message}`).join('\n')}` : ''}

Analyze it like a senior developer reviewing a pull request. Be specific about line numbers when identifying issues.

Code:
\`\`\`${language}
${code}
\`\`\`
`;

export const buildFixPrompt = (code, language, syntaxErrors = []) => `You are Code Sensei, an expert-level software developer and coding mentor.
I'm sharing a piece of code written in ${language} that needs to be fixed and improved.

Please provide a corrected version of this code that:
1. Fixes all syntax errors
2. Addresses logical and security issues
3. Improves code quality and follows best practices
4. Maintains the original functionality

${syntaxErrors.length > 0 ? `Detected syntax errors:\n${syntaxErrors.map((err, idx) => `${idx + 1}. Line ${err.line}: ${err.message}`).join('\n')}` : ''}

Return ONLY the corrected code without any additional explanations or markdown formatting. Do NOT wrap the code in code blocks.

Original Code:
${code}
`;

export const stripMarkdownFences = (text = '') =>
  text.replace(/^```[\w+-]*\r?\n?/, '').replace(/\r?\n?```\s*$/, '').trimEnd();

export const sendJsonError = (res, status, code, message) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ error: message, code }));
};

export const mapGeminiError = (error) => {
  const msg = String(error?.message || '');
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return { status: 429, code: 'QUOTA_EXCEEDED', message: 'Free trial rate limit reached. Please add your own Gemini API key to continue.' };
  }
  if (msg.includes('401') || msg.includes('403') || msg.includes('API_KEY_INVALID') || msg.includes('UNAUTHENTICATED')) {
    return { status: 503, code: 'TRIAL_UNAVAILABLE', message: 'The free trial service is temporarily unavailable. Please enter your own Gemini API key.' };
  }
  return { status: 502, code: 'UPSTREAM_ERROR', message: 'AI service failed to respond. Please try again or use your own Gemini API key.' };
};
