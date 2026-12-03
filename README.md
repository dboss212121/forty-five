# The Card Parlor — Forty-Five, Sheepshead & Texas Hold'em

A zero-backend web card table featuring **Forty-Five**, **Sheepshead (3–5 players)**, and **Texas Hold'em (2–8 players)** — built with shared 3D SVG playing cards, smooth deal/trick animations, Web Audio card-table sound effects, AI bots, and multi-player WebRTC (PeerJS) online tables designed for **GitHub Pages** and mobile phones.

## Games Included

### 1. Forty-Five (2 Players)
- Authentic [Bicycle Cards rules](https://bicyclecards.com/how-to-play/forty-five/): *"Low in black, high in red"*, `A♥` always 3rd-best trump (`5`, `J`, `A♥`, …), Robbing the Trump, Reneging rule, and toggleable Standard (`5/10`) or Alternative (`5/15/25`) scoring to 45.

### 2. Sheepshead (3–5 Players)
- Authentic 32-card Piquet deck (`7–A`), 14 permanent trumps (`Q♣ Q♠ Q♥ Q♦ J♣ J♠ J♥ J♦ A♦ 10♦ K♦ 9♦ 8♦ 7♦`), 120 total card points (`A=11, 10=10, K=4, Q=3, J=2`), picking, burying, hidden partner reveal, and zero-sum scoring (Normal, Schneider `<31`, Schwarz / No Trick, Going Alone).
- Full house-rule toggles: **3 / 4 / 5 Players**, **Called Ace** or **Jack of ♦** partner, **Leaster / Forced Pick / Doubler** on all-pass, **Double on the Bump**, and **Spitz (`7♦`)**.

### 3. Texas Hold'em (2–8 Players)
- No-Limit Hold'em with rotating Dealer/SB/BB (including proper heads-up blind order), Flop/Turn/River community board, exact 5-of-7 hand evaluator with kicker tie-breakers, automatic multi-way **All-In Side Pots**, split pots, live hand-strength helper, and mobile thumb betting dock.
- Full table toggles: **2 / 4 / 6 / 8 Seats**, **Starting Stack (`$500` / `$1,000` / `$2,000`)**, **Blinds (`$5/$10` / `$10/$20` / `$25/$50`)**, and optional **Turbo Blinds**.

## Multi-Player Online Tables (Zero Backend)
- Host creates a 5-letter table code and shareable `?join=CODE` invite link via PeerJS (Host-Authoritative Star Topology supporting **2–8 seats**).
- Friends can join directly from the Home Screen without choosing the game first — the table automatically loads the host's game and house rules.
- Hosts can optionally **Fill empty seats with AI Bots** to start immediately with any group size.

## Running Locally

```bash
python3 -m http.server 8080
```

## Running Unit Tests

```bash
node --test tests/rules.test.mjs tests/sheepshead.test.mjs tests/holdem.test.mjs
```
