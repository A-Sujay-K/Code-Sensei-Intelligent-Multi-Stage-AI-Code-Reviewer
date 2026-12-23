import {
  DEFAULT_MODEL,
  applySecurityHeaders,
  hasUsedTrial,
  isAllowedOrigin,
  sendJsonError
} from './_shared.js';

export default async function handler(req, res) {
  applySecurityHeaders(res);

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJsonError(res, 405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
  }

  if (!isAllowedOrigin(req)) {
    return sendJsonError(res, 403, 'FORBIDDEN_ORIGIN', 'Origin not allowed.');
  }

  const configured = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim());
  const trialUsed = hasUsedTrial(req);

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(
    JSON.stringify({
      trialAvailable: configured && !trialUsed,
      trialConfigured: configured,
      trialUsed,
      model: DEFAULT_MODEL
    })
  );
}
