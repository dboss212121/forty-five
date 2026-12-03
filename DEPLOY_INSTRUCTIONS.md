# Forty-Five — Project Deployment Instructions

This archive contains the complete, tested **Forty-Five** trick-taking card game ready for **GitHub Pages**.

## For an Antigravity Agent in a Project

1. **Create the GitHub repository** (if not already created & attached):
   - Call `create_github_repository` with `name: "forty-five"`, `private: false`, `auto_init: false`, `description: "Forty-Five — Classic trick-taking card game with fluid 3D card animations and P2P multiplayer for GitHub Pages"`.
2. **Extract this zip** into the repository working directory (so `index.html`, `css/`, `js/`, `tests/`, `.github/workflows/pages.yml`, and `README.md` sit at the repo root).
3. **Run the rules unit tests** to confirm everything passes:
   ```bash
   node --test tests/rules.test.mjs
   ```
4. **Commit and push to `main`**:
   ```bash
   git add -A
   git commit -m "Deploy Forty-Five card game to GitHub Pages"
   git push -u origin main
   ```
5. **Enable GitHub Pages (GitHub Actions source)** via `gh api`:
   ```bash
   gh api -X POST repos/<owner>/forty-five/pages -f build_type=workflow
   ```
   (Or enable **Settings → Pages → Source: GitHub Actions** in the GitHub UI.)
6. **Verify deployment**:
   - Check the workflow run with `gh run list -R <owner>/forty-five --limit 5`.
   - Once succeeded, share the live URL: `https://<owner>.github.io/forty-five/`.

## Included Files
- `index.html` — Poker-table layout, lobby, HUD, and rules drawer
- `css/styles.css` — Emerald felt table, mahogany rail, 3D card flip & fan styling
- `js/rules.js` — Authentic Bicycle Cards Forty-Five rules engine
- `js/cards.js` — High-DPI SVG playing card renderer
- `js/animator.js` — Parabolic 3D flying-card animations
- `js/ai.js` — Solo House Bot AI
- `js/audio.js` — Procedural Web Audio card-table sound synthesizer
- `js/network.js` — Zero-backend PeerJS (WebRTC) P2P multiplayer client
- `js/app.js` — Game controller & state synchronization
- `tests/rules.test.mjs` — 10 unit tests covering trump hierarchy, reneging, robbing, and scoring
- `.github/workflows/pages.yml` — Automatic GitHub Pages deployment workflow
