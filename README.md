# Code Sensei — Intelligent Multi-Stage AI Code Reviewer

**Live Demo:** [https://code-sensei-intelligent-multi-stage.vercel.app](https://code-sensei-intelligent-multi-stage.vercel.app)  
**Development Timeline:** May 2025 – Nov 2025

An intelligent, multi-stage AI code review and auto-fix web application built with **React 19**, **Vite 6**, **Monaco Editor**, **Tailwind CSS 4**, and **Google Gemini** (`gemini-3.6-flash`), featuring a security-first **1-Free-Trial Serverless Proxy → BYOK (Bring Your Own Key)** flow.

---

## Key Features

- **1 Free Trial → BYOK Privacy Model:** First-time visitors get 1 free streaming Review or Auto-Fix request through a Vercel serverless proxy (`/api/review`, `/api/fix`) without exposing any server API key. After that, users seamlessly enter their own Google AI Studio key stored only in `sessionStorage`.
- **Real-Time Streaming Feedback:** Live token-by-token AI code reviews with a blinking cursor, deterministic skeleton loader, auto-scroll, and a **Stop** button to cancel mid-stream.
- **Multi-Stage Analysis:** Quality rating, step-by-step explanation, bug/security/logic checks, static syntax pre-checks, and line-numbered recommendations.
- **Auto-Fix with Undo:** Cleans and corrects code right inside Monaco Editor with one-click **Undo Fix**.
- **20+ Languages Supported:** JavaScript, TypeScript, Python, Java, C#, C++, C, Go, Rust, PHP, Ruby, Swift, Kotlin, Dart, Scala, Perl, Haskell, Elixir, R, MATLAB, and Bash.
- **Modern Accessible UI:** Responsive mobile-friendly split layout, working **Dark / Light** theme toggle, live AI status pill, syntax-highlighted Markdown responses with working copy buttons, keyboard-accessible controls, and `prefers-reduced-motion` support.
- **Security Hardening:** Strict CSP and HTTP security headers (`vercel.json`), server-side origin checks, HMAC-signed `HttpOnly` trial cookie, rate limiting, max payload cap (`50,000` chars), bundled `highlight.js` CSS (no external CDN stylesheet), and React `ErrorBoundary`.

---

## Architecture

```
First Visit (no BYOK key)
  └─▶ GET /api/status ──▶ { trialAvailable: true }
        └─▶ 1st Review/Fix ─▶ POST /api/review or /api/fix (server-side GEMINI_API_KEY)
                                └─▶ Sets HttpOnly signed cookie + IP record

Subsequent Visits / Requests
  └─▶ User enters own key (BYOK) ─▶ Stored in sessionStorage only
        └─▶ Direct browser ─▶ Google Gemini API (zero server storage)
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 19, Vite 6, Tailwind CSS 4 |
| **Editor** | Monaco Editor (`@monaco-editor/react`) |
| **AI Backend** | Vercel Serverless Functions (`api/`) + `@google/generative-ai` |
| **Markdown & Highlighting** | `react-markdown`, `rehype-highlight`, bundled `highlight.js` |
| **Icons & Loaders** | `lucide-react`, `react-spinners` |

---

## Local Setup

```bash
git clone https://github.com/A-Sujay-K/Code-Sensei-Intelligent-Multi-Stage-AI-Code-Reviewer.git
cd Code-Sensei-Intelligent-Multi-Stage-AI-Code-Reviewer
npm ci
npm run dev
```

App runs at `http://localhost:4173`. See [SETUP_GUIDE.md](SETUP_GUIDE.md) and [API_KEY_SETUP_GUIDE.md](API_KEY_SETUP_GUIDE.md) for testing the `/api/*` proxy with `npx vercel dev` and configuring environment variables.

---

## Project Structure

```text
├── api/
│   ├── _shared.js            # Security helpers, cookie signing, rate limit, prompts
│   ├── status.js             # GET /api/status — free trial availability check
│   ├── review.js             # POST /api/review — streaming trial code review
│   └── fix.js                # POST /api/fix — trial auto-fix
├── public/
│   └── favicon.svg           # Custom Code Sensei icon
├── src/
│   ├── components/
│   │   ├── ErrorBoundary.jsx # Crash recovery UI
│   │   └── Navbar.jsx        # Theme toggle + live AI status badge
│   ├── utils/
│   │   └── codeReview.js     # Shared languages, prompts, AST text extractor
│   ├── App.jsx               # Main editor, trial/BYOK flow, streaming panel
│   ├── App.css               # Responsive layout, theme tokens, animations
│   ├── index.css             # Tailwind entry
│   └── main.jsx              # Bundled highlight.js CSS + ErrorBoundary mount
├── vercel.json               # CSP, security headers & SPA rewrites
├── vite.config.js            # Vite build & manual chunk config
└── eslint.config.js          # ESLint config for src/ and api/
```

---

## Deploying to Vercel

1. Push to GitHub `main`.
2. Import this repo on [vercel.com](https://vercel.com) (Framework: **Vite**, Build: `npm run build`, Output: `dist`).
3. Set these **server-only** Environment Variables:
   - `GEMINI_API_KEY` (your key from Google AI Studio)
   - `TRIAL_COOKIE_SECRET` (random 32-byte hex string)
   - *(Optional)* `GEMINI_MODEL` (`gemini-3.6-flash`)
4. Do **not** set `VITE_GOOGLE_GENAI_API_KEY` on a public deployment.
5. Click **Deploy**.

> **Note:** On static-only hosts like GitHub Pages (`.github/workflows/static.yml`), `/api/*` functions do not exist, so the app gracefully starts directly in **BYOK** mode.

---

## License

Licensed under the [MIT License](LICENSE) — © 2025 Akarsh Sujay Kumar.
