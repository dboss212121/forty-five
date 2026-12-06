/**
 * Game Catalog & Registry for the Card Parlor Home Screen, Lobby Options, and Rules Drawer.
 */

export const GAMES = {
  'forty-five': {
    id: 'forty-five',
    title: 'Forty-Five',
    shortTitle: 'FORTY-FIVE',
    suitIcon: '♠',
    backLabel: '45',
    playersLabel: '2–4 Players',
    minPlayers: 2,
    maxPlayers: 4,
    arenaMode: 'trick',
    tagline: 'Auction 45s (120s) • Bid 15–30, 3-card kitty, discard & redraw • First to 120',
    accent: 'gold',
    defaultConfig: {
      playerCount: 4, // 2 | 3 | 4 (4P = 2v2 Teams)
      allowReneging: true, // 5, J, A♥ exempt when lower trump is led
      scoreHistoryInHand: true, // Expandable per-round score sheet during hand
      visualFlair: true, // Master toggle for all visual flairs
      trumpEmboss: true, // Subtle embossed trump suit watermark on the table felt
      inTheGreen: true, // Visual green highlight at 90+ points
    },
    getTargetSeats: (cfg) => Number(cfg?.playerCount || 4),
    options: [
      {
        key: 'playerCount',
        label: 'Players',
        choices: [
          { value: 2, title: '2 Players', sub: '1 vs 1' },
          { value: 3, title: '3 Players', sub: 'Cut-Throat' },
          { value: 4, title: '4 Players', sub: '2 vs 2 Teams' },
        ],
      },
      {
        key: 'allowReneging',
        label: 'Reneging (5, J, A♥)',
        choices: [
          { value: true, title: 'On', sub: 'Top 3 trumps exempt on low trump' },
          { value: false, title: 'Off', sub: 'Must always follow trump' },
        ],
      },
      {
        key: 'scoreHistoryInHand',
        label: 'Score Sheet During Hand',
        choices: [
          { value: true, title: 'On', sub: 'Tap score to view per-round' },
          { value: false, title: 'Off', sub: 'Between hands only' },
        ],
      },
      {
        type: 'group',
        key: 'visualFlair',
        label: 'Visual Flair',
        description: 'Table flourishes — toggle all or customize individually',
        items: [
          {
            key: 'trumpEmboss',
            label: 'Trump Suit Emboss',
            sub: 'Subtle embossed trump suit on the felt',
          },
          {
            key: 'inTheGreen',
            label: '"In the Green" at 90+ Pts',
            sub: 'Highlight table & cards green at 90+',
          },
        ],
      },
    ],
    rulesHtml: `
      <section class="rules-section">
        <h3>Bidding, Kitty & Discard (First to 120)</h3>
        <p>
          Each player is dealt <strong>5 cards</strong> with a <strong>3-card face-down Kitty</strong> in the center.
          Starting left of the dealer, each player gets <strong>one turn</strong> to bid <strong>15, 20, 25, or 30</strong> (outbidding by at least 5) or Pass — no second round of bidding. If everyone passes, the dealer must bid <strong>15</strong>.
        </p>
        <p style="margin-top:6px;">
          The bid winner chooses the <strong>trump suit</strong>, takes the 3-card Kitty (8 cards), and <strong>leads the first trick</strong>. Every player may discard down to at least <strong>1 card</strong> (non-bidders 0–4; bidder 3–7) and is dealt back up to 5 cards!
        </p>
      </section>
      <section class="rules-section">
        <h3>Scoring, 4-Player Teams & "In the Green"</h3>
        <ul class="rank-list">
          <li><strong>5 pts per trick</strong> (25 pts across 5 tricks) + <strong>5 pts for High Trump</strong> (30 pts max per hand).</li>
          <li>If the bidder (or bidder's team in 4P) hits their bid, they keep their points; if they miss, they <strong>lose the amount they bid</strong>.</li>
          <li>In <strong>4-Player mode</strong>, partners sit across from each other and share their bid & score. At <strong>90+ points</strong>, you're <strong>In the Green</strong> — first to <strong>120</strong> wins!</li>
        </ul>
      </section>
      <section class="rules-section">
        <h3>Trump Hierarchy ("Low in Black, High in Red")</h3>
        <p>
          The <strong>Ace of Hearts (A♥)</strong> is <em>always</em> the 3rd-best trump — even when another suit is trump!
        </p>
        <ul class="rank-list">
          <li><strong>Spades / Clubs:</strong> 5, J, A♥, A, K, Q, 2, 3, 4, 6, 7, 8, 9, 10</li>
          <li><strong>Diamonds:</strong> 5, J, A♥, A♦, K, Q, 10, 9, 8, 7, 6, 4, 3, 2</li>
          <li><strong>Hearts:</strong> 5, J, A♥, K, Q, 10, 9, 8, 7, 6, 4, 3, 2</li>
        </ul>
      </section>
      <section class="rules-section">
        <h3>Plain Suits & Reneging</h3>
        <ul class="rank-list">
          <li><strong>Black (♠ ♣):</strong> K, Q, J, A, 2, 3, 4, 5, 6, 7, 8, 9, 10</li>
          <li><strong>Red (♦ ♥):</strong> K, Q, J, 10, 9, 8, 7, 6, 5, 4, 3, 2, (A♦)</li>
        </ul>
        <p style="margin-top:6px;">
          When a lower trump is led, you are <strong>never forced</strong> to play the <strong>5 of trump, Jack of trump, or A♥</strong>.
        </p>
      </section>
    `,
  },

  sheepshead: {
    id: 'sheepshead',
    title: 'Sheepshead',
    shortTitle: 'SHEEPSHEAD',
    suitIcon: '♣',
    backLabel: 'Q♣',
    playersLabel: '3–5 Players',
    minPlayers: 3,
    maxPlayers: 5,
    arenaMode: 'trick',
    tagline: 'Wisconsin hidden-partner trick-taking • 14 trumps • 120 card points',
    accent: 'emerald',
    defaultConfig: {
      playerCount: 5, // 3 | 4 | 5
      partnerMode: 'called-ace', // 'called-ace' | 'jack-diamonds'
      noPickerMode: 'leaster', // 'leaster' | 'forced-pick' | 'doubler'
      doubleOnBump: true, // true | false
      spitz: false, // false | true
      scoreHistoryInHand: true,
      visualFlair: true,
      trumpEmboss: true,
    },
    getTargetSeats: (cfg) => Number(cfg?.playerCount || 5),
    options: [
      {
        key: 'playerCount',
        label: 'Players',
        choices: [
          { value: 5, title: '5-Handed', sub: '6 cards + 2 blind' },
          { value: 4, title: '4-Handed', sub: '7 cards + 4 blind' },
          { value: 3, title: '3-Handed', sub: '10 cards + 2 blind' },
        ],
      },
      {
        key: 'partnerMode',
        label: 'Partner Rule (5-Handed)',
        showIf: (cfg) => Number(cfg.playerCount) === 5,
        choices: [
          { value: 'called-ace', title: 'Called Ace', sub: 'Picker calls a fail Ace' },
          { value: 'jack-diamonds', title: 'Jack of ♦', sub: 'Holder of J♦ is partner' },
        ],
      },
      {
        key: 'noPickerMode',
        label: 'If Everyone Passes',
        choices: [
          { value: 'leaster', title: 'Leaster', sub: 'Lowest count wins' },
          { value: 'forced-pick', title: 'Forced Pick', sub: 'Dealer must pick' },
          { value: 'doubler', title: 'Doubler', sub: 'Redeal at 2× stakes' },
        ],
      },
      {
        key: 'doubleOnBump',
        label: 'Double on the Bump',
        choices: [
          { value: true, title: 'On (2×)', sub: 'Defenders win double' },
          { value: false, title: 'Off (1×)', sub: 'Standard stakes' },
        ],
      },
      {
        key: 'spitz',
        label: 'Spitz Variant (7♦)',
        choices: [
          { value: false, title: 'Standard', sub: '7♦ is lowest trump' },
          { value: true, title: 'Spitz On', sub: '7♦ is 2nd-highest trump' },
        ],
      },
      {
        key: 'scoreHistoryInHand',
        label: 'Score Sheet During Hand',
        choices: [
          { value: true, title: 'On', sub: 'Tap score to view per-round' },
          { value: false, title: 'Off', sub: 'Between hands only' },
        ],
      },
      {
        type: 'group',
        key: 'visualFlair',
        label: 'Visual Flair',
        description: 'Table flourishes — toggle all or customize individually',
        items: [
          {
            key: 'trumpEmboss',
            label: 'Trump Suit Emboss (♦)',
            sub: 'Subtle embossed Diamonds watermark on the felt',
          },
        ],
      },
    ],
    rulesHtml: `
      <section class="rules-section">
        <h3>Deck & 14 Permanent Trumps</h3>
        <p>
          Played with a 32-card deck (<strong>7 through Ace</strong>). All four <strong>Queens</strong>, all four <strong>Jacks</strong>, and all <strong>Diamonds</strong> are always Trump (they do not belong to their printed suit!):
        </p>
        <ul class="rank-list">
          <li><strong>Trump (High → Low):</strong> Q♣, Q♠, Q♥, Q♦, J♣, J♠, J♥, J♦, A♦, 10♦, K♦, 9♦, 8♦, 7♦</li>
          <li><strong>Fail Suits (♣ ♠ ♥):</strong> A, 10, K, 9, 8, 7</li>
        </ul>
      </section>
      <section class="rules-section">
        <h3>Card Point Values (120 Total)</h3>
        <ul class="rank-list">
          <li><strong>Ace = 11</strong> • <strong>Ten = 10</strong> • <strong>King = 4</strong> • <strong>Queen = 3</strong> • <strong>Jack = 2</strong> • <strong>9/8/7 = 0</strong></li>
        </ul>
        <p>The Picker's team needs <strong>61+ points</strong> to win (a 60–60 tie goes to the Defenders).</p>
      </section>
      <section class="rules-section">
        <h3>Picking, Burying & Secret Partner</h3>
        <p>
          Starting left of the dealer, players choose to <strong>Pick</strong> the blind or <strong>Pass</strong>. The Picker adds the blind to their hand and <strong>buries</strong> the same number of cards face-down (those points count for the Picker's team).
          In 5-handed games, the Picker gets a secret partner via <strong>Called Ace</strong> or <strong>Jack of Diamonds</strong> — revealed only when that card is played!
        </p>
      </section>
      <section class="rules-section">
        <h3>Zero-Sum Game Scoring</h3>
        <ul class="rank-list">
          <li><strong>Normal (61–89):</strong> 1× stake (Picker ±2, Partner ±1, Defenders ∓1)</li>
          <li><strong>Schneider (90+ / loser &lt;31):</strong> 2× stake</li>
          <li><strong>No Trick / Schwarz:</strong> 3× stake</li>
          <li><strong>Going Alone:</strong> Picker plays 1v4 for ±4× stake</li>
          <li><strong>Leaster (no picker):</strong> Lowest card points with ≥1 trick wins +1 from each opponent (blind goes to last trick).</li>
        </ul>
      </section>
    `,
  },

  holdem: {
    id: 'holdem',
    title: "Texas Hold'em",
    shortTitle: "HOLD'EM",
    suitIcon: '♦',
    backLabel: '♦',
    playersLabel: '2–8 Players',
    minPlayers: 2,
    maxPlayers: 8,
    arenaMode: 'poker',
    tagline: 'No-Limit poker • Community board, blinds, all-in side pots & showdown',
    accent: 'crimson',
    defaultConfig: {
      playerCount: 6, // 2..8
      startingChips: 1000, // 500 | 1000 | 2000
      blinds: '10/20', // '5/10' | '10/20' | '25/50'
      blindEscalation: false, // false | true
      scoreHistoryInHand: true,
    },
    getTargetSeats: (cfg) => Number(cfg?.playerCount || 6),
    options: [
      {
        key: 'playerCount',
        label: 'Table Size (Seats)',
        choices: [
          { value: 2, title: '2P', sub: 'Heads-Up' },
          { value: 4, title: '4P', sub: 'Short' },
          { value: 6, title: '6P', sub: '6-Max' },
          { value: 8, title: '8P', sub: 'Full Ring' },
        ],
      },
      {
        key: 'startingChips',
        label: 'Starting Stack',
        choices: [
          { value: 500, title: '$500', sub: 'Quick' },
          { value: 1000, title: '$1,000', sub: 'Standard' },
          { value: 2000, title: '$2,000', sub: 'Deep' },
        ],
      },
      {
        key: 'blinds',
        label: 'Starting Blinds',
        choices: [
          { value: '5/10', title: '$5 / $10', sub: 'Low' },
          { value: '10/20', title: '$10 / $20', sub: 'Standard' },
          { value: '25/50', title: '$25 / $50', sub: 'High' },
        ],
      },
      {
        key: 'blindEscalation',
        label: 'Turbo Blinds',
        choices: [
          { value: false, title: 'Fixed', sub: 'Blinds stay constant' },
          { value: true, title: 'Double / 6 Hands', sub: 'Tournament pace' },
        ],
      },
      {
        key: 'scoreHistoryInHand',
        label: 'Hand History During Hand',
        choices: [
          { value: true, title: 'On', sub: 'Tap stack/pot to view rounds' },
          { value: false, title: 'Off', sub: 'Between hands only' },
        ],
      },
    ],
    rulesHtml: `
      <section class="rules-section">
        <h3>How a Hand Plays</h3>
        <p>
          Each player receives <strong>2 private hole cards</strong>. Five shared <strong>community cards</strong> are dealt face-up across the <strong>Flop (3)</strong>, <strong>Turn (1)</strong>, and <strong>River (1)</strong>, with a betting round after each stage.
          Make the best 5-card poker hand using any combination of your hole cards and the board!
        </p>
      </section>
      <section class="rules-section">
        <h3>Hand Rankings (Highest → Lowest)</h3>
        <ul class="rank-list">
          <li><strong>Royal Flush:</strong> A-K-Q-J-10 of the same suit</li>
          <li><strong>Straight Flush:</strong> Five consecutive cards of the same suit</li>
          <li><strong>Four of a Kind:</strong> Four cards of the same rank</li>
          <li><strong>Full House:</strong> Three of a kind plus a pair</li>
          <li><strong>Flush:</strong> Any five cards of the same suit</li>
          <li><strong>Straight:</strong> Five consecutive ranks (A-2-3-4-5 wheel counts)</li>
          <li><strong>Three of a Kind / Two Pair / One Pair / High Card</strong></li>
        </ul>
      </section>
      <section class="rules-section">
        <h3>Blinds & All-In Side Pots</h3>
        <p>
          The Dealer button (<strong>D</strong>) rotates clockwise each hand. Small Blind (<strong>SB</strong>) and Big Blind (<strong>BB</strong>) seed the pot.
          If a short-stacked player goes <strong>All-In</strong>, separate main and side pots are automatically calculated and awarded at showdown.
        </p>
      </section>
    `,
  },
};

export const GAME_LIST = [GAMES['forty-five'], GAMES.sheepshead, GAMES.holdem];

export const BOT_NAMES = [
  'House Bot',
  'Ollie',
  'Marge',
  'Hanks',
  'Betsy',
  'Fritz',
  'Clara',
  'Vince',
];
