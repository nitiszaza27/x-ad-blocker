# Contributing to Ad Blocker for X

Thank you for helping keep this project clean and up to date!

## Reporting an Ad That Slipped Through

X frequently updates its DOM structure and GraphQL schema. When opening an issue, please include:
1. Browser & version (e.g., Microsoft Edge 159, Chrome 136).
2. Where the ad appeared (Home feed, Replies, Search, Explore, Sidebar, Video pre-roll).
3. UI language (e.g., English, Thai, Japanese).
4. If possible, the outer HTML snippet of the ad container (redact any personal info).

## Submitting a Pull Request

1. Fork the repository and create a feature branch (`git checkout -b fix/your-change`).
2. Keep changes minimal, zero-dependency, and strictly scoped to client-side ad blocking.
3. Run the verification suite before submitting:
   ```bash
   node tests/verify.mjs
   ```
4. Ensure no false positives are introduced (organic tweets mentioning "Ad" or "Promoted" must never be hidden).
5. Open a Pull Request describing what you changed and why.
