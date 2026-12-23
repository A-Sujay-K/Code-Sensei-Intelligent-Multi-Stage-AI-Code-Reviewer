# API Key Setup & Security Guide — Code Sensei

Code Sensei uses a **hybrid First-Use Free Trial + BYOK (Bring Your Own Key)** architecture so you never leak your private Gemini API key in browser JavaScript.

## How It Works

1. **First Use (Optional Server-Side Free Trial)**
   - Hosted on **Vercel** with a serverless proxy at `/api/review` and `/api/fix`.
   - Uses the **server-only** environment variable `GEMINI_API_KEY` (never prefixed with `VITE_`).
   - Marks the visitor's trial as used via an `HttpOnly` signed cookie (`cs_trial_used`) plus best-effort IP tracking.
2. **Subsequent Uses (BYOK — Bring Your Own Key)**
   - Visitors enter their own free key from [Google AI Studio](https://aistudio.google.com/app/apikey).
   - Stored strictly in `sessionStorage` (cleared automatically when the browser tab closes).
   - Sent directly from the visitor's browser to Google's Gemini API — never stored on your server.

## Getting Your Free Google Gemini API Key

1. Open [Google AI Studio](https://aistudio.google.com/app/apikey).
2. Click **Create API Key**.
3. Copy the generated key (`<your_api_key>`).
4. **Never commit your key to GitHub** or share it publicly.

## Configuring Vercel (For the 1-Time Free Trial Proxy)

In **Vercel Project Settings → Environment Variables**, add:

| Variable | Required | Exposure | Description |
|---|---|---|---|
| `GEMINI_API_KEY` | Yes (for free trial) | Server-only | Your Gemini API key for first-use trial requests |
| `TRIAL_COOKIE_SECRET` | Recommended | Server-only | Random 32-byte hex string to sign trial cookies |
| `GEMINI_MODEL` | Optional | Server-only | Defaults to `gemini-3.6-flash` |
| `ALLOWED_ORIGINS` | Optional | Server-only | Extra comma-separated origins allowed to call `/api/*` |

> **Important:** Do **not** set `VITE_GOOGLE_GENAI_API_KEY` on a public deployment — Vite embeds every `VITE_*` variable into public browser bundles.

## Recommended Key Restrictions in Google Cloud Console

For your server key (`GEMINI_API_KEY`):
- Restrict the API scope to **Generative Language API** only.
- Set a daily/monthly quota or billing budget alert so unexpected traffic cannot cause surprise charges.
- Rotate the key immediately if it is ever exposed.
