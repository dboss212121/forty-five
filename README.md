# Forty-Five (45s)

A polished, zero-backend web edition of **Forty-Five**, the classic Irish/Atlantic trick-taking card game ([Bicycle Cards rules](https://bicyclecards.com/how-to-play/forty-five/)), designed to run directly on **GitHub Pages**.

## Features

- **Authentic Forty-Five Rules**:
  - *"Low in black, high in red"* spot-card rankings
  - **Ace of Hearts (`A♥`)** is always the 3rd-best trump (`5`, `J`, `A♥`, …)
  - **Robbing the Trump** (exchange for the turned trump if holding the trump Ace, or dealer claiming a turned Ace)
  - **Reneging rule** (`5`, `J`, and `A♥` are never forced out by a lower trump lead)
  - **Toggleable Scoring** in the lobby:
    - **Standard (to 45)**: 3–4 tricks = 5 pts, 5 tricks = 10 pts
    - **Alternative (to 45)**: 3 tricks = 5 pts, 4 tricks = 15 pts, 5 tricks = 25 pts
- **Fluid 3D Card Animations & Audio**:
  - Custom high-DPI SVG playing cards with authentic pip layouts and court crests
  - 3D CSS card flips, parabolic dealing arcs (3-then-2 packets), hover lift, and trick sweeps
  - Procedural Web Audio card-table sound effects (deal, flip, felt snap, sweep, chimes)
- **Play Solo or Peer-to-Peer Online**:
  - **House Bot** AI for instant solo games
  - **P2P Multiplayer** via WebRTC (PeerJS) with shareable 5-letter table codes and `?join=CODE` invite links — no server or database required

## Running Locally

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`.

## Running Rules Tests

```bash
node --test tests/rules.test.mjs
```

## Deploying to GitHub Pages

Push to the `main` branch and enable **Settings → Pages → Source: GitHub Actions**. The included `.github/workflows/pages.yml` deploys automatically.
