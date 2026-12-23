# Setup & Deployment Guide — Code Sensei

## Prerequisites

- **Node.js** 18+ (22 LTS recommended)
- **npm** 9+
- A free [Google Gemini API key](https://aistudio.google.com/app/apikey)

## Local Development

```bash
git clone https://github.com/A-Sujay-K/Code-Sensei-Intelligent-Multi-Stage-AI-Code-Reviewer.git
cd Code-Sensei-Intelligent-Multi-Stage-AI-Code-Reviewer
npm ci
npm run dev
```

Open `http://localhost:4173`.

- Plain `npm run dev` runs the frontend only, so `/api/*` routes are unavailable and the app automatically starts in **BYOK** mode (paste your key in the UI; stored only in `sessionStorage`).
- To test the **Vercel serverless free-trial proxy** locally:
  ```bash
  cp .env.example .env.local
  # Set GEMINI_API_KEY=<your_api_key_here> inside .env.local
  npx vercel dev
  ```

## Quality & Security Checks

```bash
git ls-files .env          # Must print nothing
npm audit                  # Check for dependency vulnerabilities
npm run lint               # ESLint checks for src/ and api/
npm run build              # Production Vite build into dist/
npm run preview            # Preview production dist/ bundle
```

## Deploying to Vercel (Recommended)

1. Push your repository to GitHub `main`.
2. Sign in to [vercel.com](https://vercel.com) and click **Add New → Project**.
3. Import `A-Sujay-K/Code-Sensei-Intelligent-Multi-Stage-AI-Code-Reviewer`.
4. Confirm settings:
   - **Framework Preset:** Vite
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
5. Add server-side **Environment Variables** (Production & Preview):
   - `GEMINI_API_KEY` = your Google Gemini API key
   - `TRIAL_COOKIE_SECRET` = a random 32-byte hex string (e.g., `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
   - *(Optional)* `GEMINI_MODEL` = `gemini-3.6-flash`
6. Click **Deploy**.

### Important Note on Trial Persistence

The `/api/*` proxy uses:
1. An `HttpOnly`, HMAC-signed cookie (`cs_trial_used`)
2. Best-effort in-memory per-IP tracking and rate limiting

Because serverless instances recycle on cold starts, IP tracking alone resets when instances restart. For strict global 1-trial enforcement across all regions/restarts, connect a Redis/KV store (such as Upstash Redis).

## Troubleshooting

- **Free trial unavailable (503):** Verify `GEMINI_API_KEY` is configured in Vercel Environment Variables and redeploy.
- **Invalid API key / 401 / 403:** Regenerate the key in Google AI Studio and confirm the Generative Language API is enabled.
- **Rate limit (429):** Free-tier Gemini keys have RPM/RPD limits. Wait and retry, or switch to your own key via **Change Key**.
