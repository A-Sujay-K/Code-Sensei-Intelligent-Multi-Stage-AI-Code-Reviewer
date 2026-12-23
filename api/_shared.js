import crypto from 'node:crypto';
import { GoogleGenerativeAI } from '@google/generative-ai';

export const DEFAULT_MODEL = process.env.GEMINI_MODEL || 'gemini-3.6-flash';
export const MAX_CODE_CHARS = 50000;
export const TRIAL_COOKIE_NAME = 'cs_trial_used';
const MAX_TRACKED_IPS = 5000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 5;

export const ALLOWED_LANGUAGES = new Set([
  'javascript', 'python', 'java', 'csharp', 'cpp', 'c', 'php', 'ruby',
  'go', 'swift', 'kotlin', 'typescript', 'rust', 'dart', 'scala', 'perl',
  'haskell', 'elixir', 'r', 'matlab', 'bash'
]);

// Bounded in-memory stores (best-effort within a warm serverless instance).
// For strict global persistence across cold starts/regions, back with Redis/KV.
const usedTrialIps = new Set();
const rateLimitBuckets = new Map();

const getSigningSecret = () => {
  const base = process.env.TRIAL_COOKIE_SECRET || process.env.GEMINI_API_KEY || '';
  return base ? crypto.createHash('sha256').update(`cs-trial:${base}`).digest() : null;
};

export const signTrialValue = (value = '1') => {
  const secret = getSigningSecret();
  if (!secret) return value;
  const sig = crypto.createHmac('sha256', secret).update(value).digest('hex').slice(0, 24);
  return `${value}.${sig}`;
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
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
};

export const isAllowedOrigin = (req) => {
  const origin = req.headers.origin;
  const host = req.headers.host;
  // Allow same-origin requests without Origin header (e.g., direct navigation/curl checks)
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

export const checkRateLimit = (ipHash) => {
  const now = Date.now();
  const existing = rateLimitBuckets.get(ipHash);
  if (!existing || now - existing.windowStart > RATE_LIMIT_WINDOW_MS) {
    if (rateLimitBuckets.size >= MAX_TRACKED_IPS) {
      const oldestKey = rateLimitBuckets.keys().next().value;
      if (oldestKey) rateLimitBuckets.delete(oldestKey);
    }
    rateLimitBuckets.set(ipHash, { windowStart: now, count: 1 });
    return true;
  }
  if (existing.count >= RATE_LIMIT_MAX_REQUESTS) {
    return false;
  }
  existing.count += 1;
  return true;
};

export const hasUsedTrial = (req) => {
  const cookies = parseCookies(req.headers.cookie);
  const rawCookie = cookies[TRIAL_COOKIE_NAME];
  if (rawCookie) {
    const expected = signTrialValue('1');
    if (rawCookie === expected || rawCookie === '1') {
      return true;
    }
    // Any tampered trial cookie is treated as already used to deter bypass
    if (getSigningSecret()) {
      return true;
    }
  }
  const ipHash = hashIp(getClientIp(req));
  return usedTrialIps.has(ipHash);
};

export const markTrialUsed = (req, res) => {
  const ipHash = hashIp(getClientIp(req));
  if (usedTrialIps.size >= MAX_TRACKED_IPS) {
    const firstKey = usedTrialIps.values().next().value;
    if (firstKey) usedTrialIps.delete(firstKey);
  }
  usedTrialIps.add(ipHash);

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
