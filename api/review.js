import {
  applySecurityHeaders,
  buildReviewPrompt,
  checkRateLimit,
  getClientIp,
  getServerGeminiModel,
  hasUsedTrial,
  hashIp,
  isAllowedOrigin,
  mapGeminiError,
  markTrialUsed,
  readJsonBody,
  sendJsonError,
  validateCodePayload
} from './_shared.js';

export default async function handler(req, res) {
  applySecurityHeaders(res);

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJsonError(res, 405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
  }

  if (!isAllowedOrigin(req)) {
    return sendJsonError(res, 403, 'FORBIDDEN_ORIGIN', 'Origin not allowed.');
  }

  const model = getServerGeminiModel();
  if (!model) {
    return sendJsonError(
      res,
      503,
      'TRIAL_UNAVAILABLE',
      'Free trial is not configured on this server. Please enter your own Gemini API key.'
    );
  }

  if (hasUsedTrial(req)) {
    return sendJsonError(
      res,
      403,
      'TRIAL_EXHAUSTED',
      'Your free trial request has been used. Please enter your own Gemini API key to continue.'
    );
  }

  const ipHash = hashIp(getClientIp(req));
  if (!checkRateLimit(ipHash)) {
    return sendJsonError(
      res,
      429,
      'RATE_LIMITED',
      'Too many requests. Please wait a minute or enter your own Gemini API key.'
    );
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJsonError(res, err.status || 400, 'INVALID_JSON', err.message || 'Invalid JSON body.');
  }

  const validated = validateCodePayload(body);
  if (validated.error) {
    return sendJsonError(res, validated.status, 'INVALID_INPUT', validated.error);
  }

  try {
    const prompt = buildReviewPrompt(validated.code, validated.language, validated.syntaxErrors);
    const result = await model.generateContentStream(prompt);

    markTrialUsed(req, res);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('X-Trial-Used', '1');
    res.setHeader('X-Accel-Buffering', 'no');

    for await (const chunk of result.stream) {
      const text = chunk.text();
      if (text) {
        res.write(text);
      }
    }
    res.end();
  } catch (error) {
    console.error('Trial review error:', error?.message || error);
    if (!res.headersSent) {
      const mapped = mapGeminiError(error);
      return sendJsonError(res, mapped.status, mapped.code, mapped.message);
    }
    res.end();
  }
}
