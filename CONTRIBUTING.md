# Contributing to Code Sensei

Thank you for your interest in contributing to Code Sensei!

## How to Contribute

1. Fork the repository and create a feature branch (`git checkout -b feat/your-feature`).
2. Install dependencies with `npm ci`.
3. Never commit API keys, `.env` files, or secrets.
4. Run quality checks before opening a pull request:
   ```bash
   npm run lint
   npm run build
   ```
5. Open a Pull Request describing what changed and why.

## Reporting Security Issues

If you discover a security vulnerability, please do **not** open a public issue with sensitive details. Rotate any affected keys immediately and open a minimal report via GitHub Security Advisories.
