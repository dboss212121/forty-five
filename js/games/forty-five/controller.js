import {
  SUITS,
  SUIT_META,
  TARGET_SCORE,
  GREEN_THRESHOLD,
  HAND_SIZE,
  KITTY_SIZE,
  MIN_BID,
  MAX_BID,
  createDeck,
  shuffleDeck,
  isTrump,
  isAceOfHearts,
  getTeamIndex,
  getPartnerSeat,
  getLegalBids,
  getDiscardLimits,
  getLegalPlays,
  determineTrickWinner,
  findHighTrumpAward,
  scoreAuctionHand,
  sortHand,
  getTrumpHierarchyLabels,
  cardLabel,
} from './rules.js';
import {
  chooseAiBid,
  chooseAiTrumpSuit,
  chooseAiDiscards,
  chooseAiCard,
} from './ai.js';
import { getFortyFiveAdvice } from './assist.js';
import { createCardElement } from '../../core/cards.js';
import { flyCard, getRelativeRect, wait } from '../../core/animator.js';
import { sound } from '../../core/audio.js';

export class FortyFiveController {
  constructor({ ui, network, gameMeta }) {
    this.ui = ui;
    this.network = network;
    this.gameMeta = gameMeta;
    this.destroyed = false;

    this.suitModal = document.getElementById('suit-picker-modal');
    this.suitGrid = document.getElementById('suit-picker-grid');
    this.suitSubtitle = document.getElementById('suit-picker-subtitle');

    this.state = {
      mode: 'solo', // 'solo' | 'host' | 'guest'
      mySeat: 0,
      roster: [], // [{ seatIndex, name, isBot }]
      config: {
        inTheGreen: true,
        allowReneging: true,
      },
      scores: [], // per-team scores (length 2 for 2P/4P Teams, length 3 for 3P)
      dealerIndex: 0,
      handNumber: 0,

      phase: 'idle', // 'idle' | 'dealing' | 'bidding' | 'choose-trump' | 'discarding' | 'playing' | 'resolving' | 'hand-end' | 'match-end'
      deck: [], // remaining undealt cards (authoritative on host)
      hands: [],
      kitty: [],
      kittyCount: 0,

      // Bidding state
      currentTurn: 0,
      highBid: 0,
      highBidder: null,
      passedSeats: [], // boolean per seat
      bidsPlacedCount: 0,
      bidTurnsTaken: 0, // single-round auction: each seat gets exactly 1 turn to bid or pass

      // Trump & Discard state
      trumpSuit: null,
      discardDone: [], // boolean per seat
      pendingDiscards: [], // authoritative card IDs per seat
      selectedDiscardIds: [],

      // Trick play state
      trick: [],
      allTricks: [],
      tricksWon: [],
      busy: false,
    };
  }

  playerCount() {
    return this.state.roster.length;
  }

  isTeams() {
    return this.playerCount() === 4;
  }

  isAuthoritative() {
    return this.state.mode === 'solo' || this.state.mode === 'host';
  }

  isSeatBot(seat) {
    return Boolean(this.state.roster[seat]?.isBot);
  }

  myTeam() {
    return getTeamIndex(this.state.mySeat, this.playerCount());
  }

  isTeamInGreen(teamIndex) {
    return (
      Boolean(this.state.config.visualFlair && this.state.config.inTheGreen) &&
      (this.state.scores[teamIndex] || 0) >= GREEN_THRESHOLD
    );
  }

  isTrumpEmbossEnabled() {
    return Boolean(this.state.config.visualFlair && this.state.config.trumpEmboss);
  }

  isSeatInGreen(seatIndex) {
    return this.isTeamInGreen(getTeamIndex(seatIndex, this.playerCount()));
  }

  destroy() {
    this.destroyed = true;
    this.hideSuitPicker();
    this.ui.clearTable();
    this.ui.hideSummary();
  }

  updateLiveConfig(cfg) {
    if (!cfg) return;
    if (typeof cfg.visualFlair === 'boolean') {
      this.state.config.visualFlair = cfg.visualFlair;
    }
    if (typeof cfg.trumpEmboss === 'boolean') {
      this.state.config.trumpEmboss = cfg.trumpEmboss;
    }
    if (typeof cfg.inTheGreen === 'boolean') {
      this.state.config.inTheGreen = cfg.inTheGreen;
    }
    if (typeof cfg.allowReneging === 'boolean') {
      this.state.config.allowReneging = cfg.allowReneging;
    }
    if (typeof cfg.scoreHistoryInHand === 'boolean') {
      this.state.config.scoreHistoryInHand = cfg.scoreHistoryInHand;
      this.ui.setAllowScoreHistoryInHand(cfg.scoreHistoryInHand);
    }
    this.ui.setTrumpEmboss(this.state.trumpSuit, { enabled: this.isTrumpEmbossEnabled() });
    this.updateHudAndPlates();
    this.renderTrickSlots();
    this.renderHands();
  }

  async startMatch({ mode, mySeat, roster, config = {}, roomCode = null }) {
    const count = roster.length;
    const teamCount = count === 4 ? 2 : count;

    this.state.mode = mode;
    this.state.mySeat = mySeat;
    this.state.roster = roster;
    this.state.config = {
      visualFlair: config.visualFlair !== false,
      trumpEmboss: config.trumpEmboss !== false,
      inTheGreen: config.inTheGreen !== false,
      allowReneging: config.allowReneging !== false,
      scoreHistoryInHand: config.scoreHistoryInHand !== false,
    };
    this.state.scores = Array(teamCount).fill(0);
    this.state.dealerIndex = 0;
    this.state.handNumber = 0;
    this.state.tricksWon = Array(count).fill(0);

    const pTag = count === 4 ? '4P Teams • To 120' : `${count}P • To 120`;
    this.ui.setGameHeader({
      title: this.gameMeta.shortTitle,
      suitIcon: this.gameMeta.suitIcon,
      modeText: mode === 'solo' ? `Solo • ${pTag}` : `Table ${roomCode} • ${pTag}`,
      arenaMode: 'trick',
      backLabel: this.gameMeta.backLabel,
      rulesHtml: this.gameMeta.rulesHtml,
    });

    this.ui.buildSeats({
      seatCount: count,
      mySeat,
      names: roster.map((r) => r.name),
      isPoker: false,
    });

    const historyColumns =
      count === 4
        ? [
            `${roster[0]?.name || 'P1'} & ${roster[2]?.name || 'P3'}`,
            `${roster[1]?.name || 'P2'} & ${roster[3]?.name || 'P4'}`,
          ]
        : roster.map((r) => r.name);

    this.ui.configureScoreHistory({
      columns: historyColumns,
      allowInHand: this.state.config.scoreHistoryInHand,
    });

    this.ui.dom.trumpPedestal.classList.remove('hidden');
    this.ui.hideSummary();
    this.hideSuitPicker();
    this.updateHudAndPlates();

    if (this.isAuthoritative()) {
      await this.startNewHandAuthoritative();
    }
  }

  // ==========================================================================
  // HUD, Pedestal & Hand Rendering
  // ==========================================================================

  updateHudAndPlates() {
    const me = this.state.mySeat;
    const count = this.playerCount();
    const myTeam = this.myTeam();

    let bidText = `TO ${TARGET_SCORE}`;
    if (this.state.highBid > 0 && this.state.highBidder !== null) {
      const bName = this.state.roster[this.state.highBidder]?.name || 'Bidder';
      const trumpSym = this.state.trumpSuit ? ` ${SUIT_META[this.state.trumpSuit].symbol}` : '';
      bidText = `BID ${this.state.highBid}${trumpSym} (${bName})`;
    }

    if (count === 2 || count === 4) {
      const oppTeam = myTeam === 0 ? 1 : 0;
      const myLabel = count === 4 ? 'Your Team' : this.state.roster[me]?.name || 'You';
      const oppLabel = count === 4 ? 'Opponents' : this.state.roster[me === 0 ? 1 : 0]?.name || 'Opponent';
      const myInGreen = this.isTeamInGreen(myTeam);
      const oppInGreen = this.isTeamInGreen(oppTeam);

      let myTeamTricks = 0;
      let oppTeamTricks = 0;
      for (let s = 0; s < count; s++) {
        if (getTeamIndex(s, count) === myTeam) myTeamTricks += this.state.tricksWon[s] || 0;
        else oppTeamTricks += this.state.tricksWon[s] || 0;
      }

      this.ui.setScoreboardHtml(`
        <div class="score-side score-self${myInGreen ? ' is-in-the-green' : ''}">
          ${myInGreen ? '<span class="green-hud-pill" title="90+ points — In the Green!">GREEN</span>' : ''}
          <span class="score-name">${myLabel}</span>
          <span class="score-value">${this.state.scores[myTeam]}</span>
        </div>
        <div class="score-divider">
          <span class="score-target">${bidText}</span>
          <span class="score-tricks">Tricks ${myTeamTricks} – ${oppTeamTricks}</span>
        </div>
        <div class="score-side score-opp${oppInGreen ? ' is-in-the-green' : ''}">
          <span class="score-value">${this.state.scores[oppTeam]}</span>
          <span class="score-name">${oppLabel}</span>
          ${oppInGreen ? '<span class="green-hud-pill" title="90+ points — In the Green!">GREEN</span>' : ''}
        </div>
      `);
    } else {
      // 3-Player scoreboard
      const myInGreen = this.isTeamInGreen(me);
      this.ui.setScoreboardHtml(`
        <div class="score-side score-self${myInGreen ? ' is-in-the-green' : ''}">
          ${myInGreen ? '<span class="green-hud-pill" title="90+ points — In the Green!">GREEN</span>' : ''}
          <span class="score-name">Score</span>
          <span class="score-value">${this.state.scores[me]}</span>
        </div>
        <div class="score-divider">
          <span class="score-target">${bidText}</span>
          <span class="score-tricks">Hand #${this.state.handNumber || 1} • Tricks ${this.state.tricksWon[me] || 0}</span>
        </div>
      `);
    }

    const showDealer = this.state.phase !== 'idle';
    const partnerSeat = getPartnerSeat(me, count);

    for (let s = 0; s < count; s++) {
      const isTurn =
        !this.state.busy &&
        (((this.state.phase === 'bidding' ||
          this.state.phase === 'choose-trump' ||
          this.state.phase === 'playing') &&
          this.state.currentTurn === s) ||
          (this.state.phase === 'discarding' && !this.state.discardDone[s]));

      const seatGreen = this.isSeatInGreen(s);
      let roleText = '';
      let roleTone = 'gold';
      if (this.state.highBidder === s && this.state.highBid > 0) {
        roleText = `BID ${this.state.highBid}`;
        roleTone = 'gold';
      } else if (seatGreen) {
        roleText = 'IN GREEN';
        roleTone = 'emerald';
      } else if (partnerSeat === s) {
        roleText = 'PARTNER';
        roleTone = 'emerald';
      }

      const t = this.state.tricksWon[s] || 0;
      const tScore = this.state.scores[getTeamIndex(s, count)] || 0;

      this.ui.updateSeatPlate({
        seatIndex: s,
        mySeat: me,
        name: this.state.roster[s]?.name || `Seat ${s + 1}`,
        subText: `${t} ${t === 1 ? 'trick' : 'tricks'}`,
        scoreText: `${tScore} pts`,
        isDealer: showDealer && this.state.dealerIndex === s,
        isActiveTurn: isTurn,
        roleText,
        roleTone,
        inGreen: seatGreen,
      });
    }

    // Subtle helper for 4P teams / In the Green
    if (this.isSeatInGreen(me) && this.state.phase === 'playing') {
      this.ui.setSelfHelper('In the Green (90+ pts) — Close out 120 to win!');
    } else if (count === 4 && partnerSeat !== null && this.state.phase === 'playing') {
      const pName = this.state.roster[partnerSeat]?.name || 'Partner';
      this.ui.setSelfHelper(`Team Play with ${pName} • 5 pts/trick + 5 High Trump`);
    } else if (this.state.phase === 'bidding') {
      this.ui.setSelfHelper('Bid 15–30 (5 pts/trick + 5 High Trump) • Winner gets 3-card Kitty');
    } else {
      this.ui.setSelfHelper('');
    }
  }

  renderKittyAndTrumpPedestal() {
    this.ui.dom.trumpCardSlot.innerHTML = '';
    this.ui.setTrumpEmboss(this.state.trumpSuit, { enabled: this.isTrumpEmbossEnabled() });

    if (this.state.kittyCount > 0) {
      const el = createCardElement(null, { faceUp: false });
      this.ui.dom.trumpCardSlot.appendChild(el);
      this.ui.dom.trumpBadgeLabel.textContent = 'KITTY';
      this.ui.dom.trumpBadgeSuit.textContent = String(this.state.kittyCount);
      this.ui.dom.trumpBadgeSuit.classList.remove('is-red');
      this.ui.dom.trumpBadge.classList.remove('hidden');
      this.ui.dom.trumpOrderStrip.classList.add('hidden');
      return;
    }

    if (this.state.trumpSuit) {
      const meta = SUIT_META[this.state.trumpSuit];
      const badgeCard = document.createElement('div');
      badgeCard.className = `trump-suit-emblem${meta.color === 'red' ? ' is-red' : ''}`;
      badgeCard.innerHTML = `
        <span class="emblem-suit">${meta.symbol}</span>
        <span class="emblem-name">${meta.name.toUpperCase()}</span>
      `;
      this.ui.dom.trumpCardSlot.appendChild(badgeCard);

      this.ui.dom.trumpBadgeLabel.textContent = 'TRUMP';
      this.ui.dom.trumpBadgeSuit.textContent = meta.symbol;
      this.ui.dom.trumpBadgeSuit.classList.toggle('is-red', meta.color === 'red');
      this.ui.dom.trumpBadge.classList.remove('hidden');

      this.ui.renderTrumpOrderStrip({
        heading: 'TRUMP ORDER',
        labels: getTrumpHierarchyLabels(this.state.trumpSuit),
        footnote: '★ A♥ is always 3rd-best • High Trump = +5 pts',
        topHighlightCount: 3,
      });
    } else {
      this.ui.dom.trumpBadge.classList.add('hidden');
      this.ui.dom.trumpOrderStrip.classList.add('hidden');
    }
  }

  renderTrickPiles() {
    for (let s = 0; s < this.playerCount(); s++) {
      this.ui.renderTrickPile(s, this.state.mySeat, this.state.tricksWon[s] || 0);
    }
  }

  renderHands() {
    const me = this.state.mySeat;
    const count = this.playerCount();

    for (let s = 0; s < count; s++) {
      if (s === me) continue;
      this.ui.renderOpponentCards(s, this.state.hands[s] || [], { faceUp: false });
    }

    const myCards = this.state.hands[me] || [];
    const leadCard = this.state.trick.length > 0 ? this.state.trick[0].card : null;
    const isMyPlay = this.state.phase === 'playing' && this.state.currentTurn === me && !this.state.busy;
    const isMyDiscard =
      this.state.phase === 'discarding' && !this.state.discardDone[me] && !this.state.busy;

    const legalIds = new Set(
      isMyPlay
        ? getLegalPlays(myCards, leadCard, this.state.trumpSuit, {
            allowReneging: this.state.config.allowReneging,
          }).map((c) => c.id)
        : []
    );

    const selfHand = this.ui.dom.selfHand;
    selfHand.innerHTML = '';
    selfHand.dataset.cardCount = String(myCards.length);
    selfHand.dataset.selecting = isMyDiscard ? 'true' : 'false';
    selfHand.classList.toggle('is-in-the-green', this.isSeatInGreen(me));

    const fanSpread = myCards.length >= 7 ? 3.0 : 4.6;

    myCards.forEach((card, idx) => {
      const cardIsTrump = this.state.trumpSuit ? isTrump(card, this.state.trumpSuit) : false;
      const el = createCardElement(card, {
        faceUp: true,
        isTrump: cardIsTrump,
        trumpTitle: isAceOfHearts(card) ? 'Ace of Hearts — Always 3rd-Best Trump' : 'Trump Card',
      });
      const mid = (myCards.length - 1) / 2;
      const offset = idx - mid;
      el.style.setProperty('--card-idx', String(idx));
      el.style.setProperty('--fan-rot', `${offset * fanSpread}deg`);
      el.style.setProperty('--fan-y', `${Math.abs(offset) * 3.8}px`);

      if (isMyPlay) {
        if (legalIds.has(card.id)) {
          el.classList.add('is-playable');
          el.addEventListener('click', () => this.handleSelfCardClick(card, el));
        } else {
          el.classList.add('is-unplayable');
        }
      } else if (isMyDiscard) {
        el.classList.add('is-playable');
        if (this.state.selectedDiscardIds.includes(card.id)) {
          el.classList.add('is-selected-rob');
          const chk = document.createElement('span');
          chk.className = 'select-check-tag';
          chk.textContent = '✓';
          el.appendChild(chk);
        }
        el.addEventListener('click', () => this.toggleDiscardCard(card.id));
      }

      selfHand.appendChild(el);
    });

    this.refreshAssist();
  }

  renderTrickSlots(winnerSeat = null) {
    for (let s = 0; s < this.playerCount(); s++) {
      const slot = this.ui.getTrickSlotEl(s);
      slot.innerHTML = '';
      slot.classList.remove('is-winner', 'is-in-the-green');
    }

    for (const play of this.state.trick) {
      const slot = this.ui.getTrickSlotEl(play.playerIndex);
      const cardEl = createCardElement(play.card, {
        faceUp: true,
        isTrump: isTrump(play.card, this.state.trumpSuit),
      });
      slot.appendChild(cardEl);
      if (this.isSeatInGreen(play.playerIndex)) {
        slot.classList.add('is-in-the-green');
      }
      if (winnerSeat !== null && play.playerIndex === winnerSeat) {
        slot.classList.add('is-winner');
      }
    }
  }

  refreshAssist() {
    if (this.destroyed || !this.ui.assistEnabled) {
      this.ui.clearAssist();
      return;
    }

    const me = this.state.mySeat;
    const isMyTurn =
      !this.state.busy &&
      (((this.state.phase === 'bidding' ||
        this.state.phase === 'choose-trump' ||
        this.state.phase === 'playing') &&
        this.state.currentTurn === me) ||
        (this.state.phase === 'discarding' && !this.state.discardDone[me]));

    if (!isMyTurn) {
      this.ui.clearAssist();
      return;
    }

    const isForcedDealer =
      this.state.phase === 'bidding' &&
      this.state.highBid === 0 &&
      me === this.state.dealerIndex;

    const advice = getFortyFiveAdvice({
      phase: this.state.phase,
      hand: this.state.hands[me],
      trick: this.state.trick,
      trumpSuit: this.state.trumpSuit,
      highBid: this.state.highBid,
      isForcedDealer,
      mySeat: me,
      playerCount: this.playerCount(),
      isBidder: this.state.highBidder === me,
      allowReneging: this.state.config.allowReneging,
      isMyTurn,
    });

    this.ui.renderAssist(advice);

    // Also highlight recommended suit inside the Choose Trump modal if visible
    if (this.state.phase === 'choose-trump' && advice?.recommendedAction && this.suitGrid) {
      this.suitGrid.querySelectorAll('[data-assist-action]').forEach((btn) => {
        btn.classList.toggle('is-recommended-btn', btn.dataset.assistAction === advice.recommendedAction);
      });
    }
  }

  // ==========================================================================
  // Deal Phase (5 Cards Each + 3-Card Kitty)
  // ==========================================================================

  async startNewHandAuthoritative() {
    if (this.destroyed) return;
    const count = this.playerCount();
    this.state.handNumber += 1;
    if (this.state.handNumber > 1) {
      this.state.dealerIndex = (this.state.dealerIndex + 1) % count;
    }

    const deck = shuffleDeck(createDeck());
    const startSeat = (this.state.dealerIndex + 1) % count;
    const dealt = Array.from({ length: count }, () => []);
    let cursor = 0;

    // 3 cards then 2 cards clockwise + 3-card kitty
    for (let offset = 0; offset < count; offset++) {
      const s = (startSeat + offset) % count;
      for (let i = 0; i < 3; i++) dealt[s].push(deck[cursor++]);
    }
    const kitty = [];
    for (let i = 0; i < KITTY_SIZE; i++) kitty.push(deck[cursor++]);
    for (let offset = 0; offset < count; offset++) {
      const s = (startSeat + offset) % count;
      for (let i = 0; i < 2; i++) dealt[s].push(deck[cursor++]);
    }

    for (let s = 0; s < count; s++) {
      dealt[s] = sortHand(dealt[s], null);
    }

    this.state.deck = deck.slice(cursor);
    this.state.kitty = kitty;

    if (this.state.mode === 'host') {
      for (let s = 1; s < count; s++) {
        if (this.isSeatBot(s)) continue;
        this.network.sendToSeat(s, {
          type: 'ff-deal',
          handNumber: this.state.handNumber,
          dealerIndex: this.state.dealerIndex,
          scores: this.state.scores,
          yourHand: dealt[s],
        });
      }
    }

    await this.runDealSequence({ hands: dealt });
  }

  async runDealSequence({ hands }) {
    if (this.destroyed) return;
    const count = this.playerCount();
    this.state.busy = true;
    this.state.phase = 'dealing';
    this.state.hands = Array.from({ length: count }, () => []);
    this.state.kittyCount = 0;
    this.state.trumpSuit = null;
    this.state.highBid = 0;
    this.state.highBidder = null;
    this.state.passedSeats = Array(count).fill(false);
    this.state.bidsPlacedCount = 0;
    this.state.bidTurnsTaken = 0;
    this.state.discardDone = Array(count).fill(false);
    this.state.pendingDiscards = Array(count).fill(null);
    this.state.selectedDiscardIds = [];
    this.state.trick = [];
    this.state.allTricks = [];
    this.state.tricksWon = Array(count).fill(0);

    this.ui.hideSummary();
    this.hideSuitPicker();
    this.ui.clearTable();
    this.updateHudAndPlates();
    this.ui.setStatus(`Dealing Hand #${this.state.handNumber}…`);

    const deckRect = getRelativeRect(this.ui.dom.deckStack, this.ui.dom.fxLayer);
    const kittyRect = getRelativeRect(this.ui.dom.trumpCardSlot, this.ui.dom.fxLayer);
    const startSeat = (this.state.dealerIndex + 1) % count;

    const rounds = [3, 2];
    const dealtCounts = Array(count).fill(0);

    for (let r = 0; r < rounds.length; r++) {
      const pkt = rounds[r];
      for (let offset = 0; offset < count; offset++) {
        if (this.destroyed) return;
        const seat = (startSeat + offset) % count;
        const isMe = seat === this.state.mySeat;
        const targetRect = this.ui.getSeatTargetRect(seat, this.state.mySeat);

        sound.playDeal();
        flyCard({
          fxLayer: this.ui.dom.fxLayer,
          card: null,
          fromRect: deckRect,
          toRect: targetRect,
          startFaceUp: false,
          endFaceUp: false,
          duration: 240,
          arcLift: 16,
          cardWidth: deckRect.width,
          cardHeight: deckRect.height,
          keepScale: true,
        });

        await wait(65);
        if (this.destroyed) return;
        for (let k = 0; k < pkt; k++) {
          this.state.hands[seat].push(hands[seat][dealtCounts[seat]++] || null);
        }
        if (isMe) {
          this.state.hands[seat] = sortHand(this.state.hands[seat], null);
        }
        this.renderHands();
      }

      if (r === 0) {
        sound.playDeal();
        await flyCard({
          fxLayer: this.ui.dom.fxLayer,
          card: null,
          fromRect: deckRect,
          toRect: kittyRect,
          startFaceUp: false,
          endFaceUp: false,
          duration: 260,
          arcLift: 18,
          cardWidth: deckRect.width,
          cardHeight: deckRect.height,
          keepScale: true,
        });
        if (this.destroyed) return;
        this.state.kittyCount = KITTY_SIZE;
        this.renderKittyAndTrumpPedestal();
      }
    }

    await wait(200);
    if (this.destroyed) return;

    this.state.busy = false;
    this.state.phase = 'bidding';
    this.state.currentTurn = (this.state.dealerIndex + 1) % count;
    this.enterBiddingTurn();
  }

  // ==========================================================================
  // Bidding Phase (Single-Round: 1 Turn Each, 15–30 or Pass; Dealer Forced 15)
  // ==========================================================================

  enterBiddingTurn() {
    if (this.destroyed) return;
    const seat = this.state.currentTurn;
    const isForcedDealer =
      this.state.highBid === 0 && seat === this.state.dealerIndex;

    this.updateHudAndPlates();
    this.renderHands();

    if (seat === this.state.mySeat) {
      const { bids, canPass } = getLegalBids(this.state.highBid, { isForcedDealer });
      this.ui.setStatus(
        isForcedDealer
          ? 'Everyone passed — Dealer must bid at least 15!'
          : this.state.highBid === 0
          ? 'Your turn to Bid (15–30) or Pass'
          : `Current bid is ${this.state.highBid} — Bid higher or Pass`
      );

      const wrap = document.createElement('div');
      wrap.className = 'rob-bar bid-bar';
      wrap.innerHTML = `
        <span class="rob-prompt">${isForcedDealer ? 'Dealer Forced Bid:' : 'Your Bid:'}</span>
        <div class="rob-actions bid-actions">
          ${canPass ? '<button class="btn btn-ghost btn-sm" data-bid="0" data-assist-action="pass" type="button">Pass</button>' : ''}
          ${bids
            .map(
              (b) =>
                `<button class="btn btn-gold btn-sm" data-bid="${b}" data-assist-action="bid-${b}" type="button">${b}</button>`
            )
            .join('')}
        </div>
      `;

      wrap.querySelectorAll('button').forEach((btn) => {
        btn.addEventListener('click', () => this.submitBid(Number(btn.dataset.bid)));
      });
      this.ui.setActionBar(wrap);
      this.refreshAssist();
    } else {
      this.ui.clearActionBar();
      const name = this.state.roster[seat]?.name || `Seat ${seat + 1}`;
      this.ui.setStatus(`Waiting for ${name} to bid…`);

      if (this.isAuthoritative() && this.isSeatBot(seat)) {
        setTimeout(async () => {
          if (this.destroyed || this.state.phase !== 'bidding' || this.state.currentTurn !== seat) return;
          const bid = chooseAiBid(this.state.hands[seat], this.state.highBid, { isForcedDealer });
          await this.resolveBidAuthoritative(seat, bid);
        }, 620);
      }
    }
  }

  async submitBid(amount) {
    if (this.state.busy || this.state.phase !== 'bidding' || this.state.currentTurn !== this.state.mySeat) {
      return;
    }
    this.ui.clearActionBar();
    if (this.isAuthoritative()) {
      await this.resolveBidAuthoritative(this.state.mySeat, amount);
    } else {
      this.state.busy = true;
      this.network.sendToHost({ type: 'ff-bid', amount });
    }
  }

  async resolveBidAuthoritative(seat, amount) {
    if (this.destroyed || this.state.phase !== 'bidding' || this.state.currentTurn !== seat) return;

    const isForcedDealer =
      this.state.highBid === 0 && seat === this.state.dealerIndex;

    const { bids, canPass } = getLegalBids(this.state.highBid, { isForcedDealer });
    let validAmount = 0;
    if (amount === 0 && canPass) {
      validAmount = 0;
    } else if (bids.includes(amount)) {
      validAmount = amount;
    } else if (!canPass && bids.length > 0) {
      validAmount = bids[0];
    } else {
      return;
    }

    if (validAmount === 0) {
      this.state.passedSeats[seat] = true;
    } else {
      this.state.highBid = validAmount;
      this.state.highBidder = seat;
      this.state.bidsPlacedCount += 1;
    }
    this.state.bidTurnsTaken += 1;

    // Single-round auction: ends immediately on MAX_BID (30) or once all N players have had their 1 turn
    const count = this.playerCount();
    const auctionWon =
      this.state.highBid >= MAX_BID || this.state.bidTurnsTaken >= count;

    const nextSeat = auctionWon ? this.state.highBidder : (seat + 1) % count;

    if (this.state.mode === 'host') {
      this.network.broadcast({
        type: 'ff-bid-event',
        seat,
        amount: validAmount,
        highBid: this.state.highBid,
        highBidder: this.state.highBidder,
        passedSeats: this.state.passedSeats,
        bidTurnsTaken: this.state.bidTurnsTaken,
        auctionWon,
        nextSeat,
      });
    }

    await this.animateBidEvent({
      seat,
      amount: validAmount,
      auctionWon,
      nextSeat,
    });
  }

  async animateBidEvent({ seat, amount, auctionWon, nextSeat }) {
    if (this.destroyed) return;
    const name = this.state.roster[seat]?.name || `Seat ${seat + 1}`;

    if (amount === 0) {
      sound.playFold();
      if (seat !== this.state.mySeat) this.ui.showSeatBubble(seat, 'Pass', 'neutral', 1800);
      this.ui.setStatus(`${name} passed.`);
    } else {
      sound.playChip();
      if (seat !== this.state.mySeat) this.ui.showSeatBubble(seat, `Bid ${amount}`, 'gold', 2000);
      this.ui.setStatus(`${name} bids ${amount}!`);
    }

    this.updateHudAndPlates();
    await wait(420);
    if (this.destroyed) return;

    if (auctionWon) {
      this.state.phase = 'choose-trump';
      this.state.currentTurn = this.state.highBidder;
      this.state.busy = false;
      this.enterChooseTrumpPhase();
    } else {
      this.state.currentTurn = nextSeat;
      this.state.busy = false;
      this.enterBiddingTurn();
    }
  }

  // ==========================================================================
  // Choose Trump Suit Popup (Winner Picks Suit -> Receives 3-Card Kitty)
  // ==========================================================================

  hideSuitPicker() {
    if (this.suitModal) this.suitModal.classList.add('hidden');
  }

  enterChooseTrumpPhase() {
    if (this.destroyed) return;
    const bidder = this.state.highBidder;
    const bidderName = this.state.roster[bidder]?.name || 'Bidder';
    this.updateHudAndPlates();
    this.renderHands();

    if (bidder === this.state.mySeat) {
      this.ui.setStatus(`You won the bid (${this.state.highBid})! Choose the trump suit.`);
      this.showSuitPickerModal();
      this.refreshAssist();
    } else {
      this.hideSuitPicker();
      this.ui.setStatus(`${bidderName} won the bid (${this.state.highBid}) — choosing trump suit…`);
      if (this.isAuthoritative() && this.isSeatBot(bidder)) {
        setTimeout(async () => {
          if (this.destroyed || this.state.phase !== 'choose-trump') return;
          const suit = chooseAiTrumpSuit(this.state.hands[bidder]);
          await this.resolveTrumpChoiceAuthoritative(bidder, suit);
        }, 720);
      }
    }
  }

  showSuitPickerModal() {
    if (!this.suitModal || !this.suitGrid) return;
    this.suitSubtitle.textContent = `You won the bid for ${this.state.highBid} — pick the trump suit, then collect the 3-card kitty!`;

    this.suitGrid.innerHTML = SUITS.map((s) => {
      const m = SUIT_META[s];
      return `
        <button type="button" class="suit-pick-btn${m.color === 'red' ? ' is-red' : ''}" data-suit="${s}" data-assist-action="suit-${s}">
          <span class="suit-pick-sym">${m.symbol}</span>
          <span class="suit-pick-name">${m.name}</span>
        </button>
      `;
    }).join('');

    this.suitGrid.querySelectorAll('.suit-pick-btn').forEach((btn) => {
      btn.addEventListener('click', () => this.submitTrumpChoice(btn.dataset.suit));
    });

    this.suitModal.classList.remove('hidden');
  }

  async submitTrumpChoice(suit) {
    if (this.state.busy || this.state.phase !== 'choose-trump' || this.state.highBidder !== this.state.mySeat) {
      return;
    }
    this.hideSuitPicker();
    if (this.isAuthoritative()) {
      await this.resolveTrumpChoiceAuthoritative(this.state.mySeat, suit);
    } else {
      this.state.busy = true;
      this.network.sendToHost({ type: 'ff-trump', suit });
    }
  }

  async resolveTrumpChoiceAuthoritative(seat, suit) {
    if (this.destroyed || this.state.phase !== 'choose-trump' || seat !== this.state.highBidder) return;
    if (!SUITS.includes(suit)) return;

    this.state.trumpSuit = suit;
    const kittyCards = this.state.kitty.slice();
    this.state.kitty = [];
    this.state.kittyCount = 0;

    // Add 3-card kitty to bidder's hand (now 8 cards) and re-sort all hands by trump
    this.state.hands[seat] = sortHand([...this.state.hands[seat], ...kittyCards], suit);
    for (let s = 0; s < this.playerCount(); s++) {
      if (s !== seat) {
        this.state.hands[s] = sortHand(this.state.hands[s], suit);
      }
    }

    if (this.state.mode === 'host') {
      for (let s = 1; s < this.playerCount(); s++) {
        if (this.isSeatBot(s)) continue;
        this.network.sendToSeat(s, {
          type: 'ff-trump-chosen',
          bidderSeat: seat,
          suit,
          yourHand: this.state.hands[s],
          kittyCount: kittyCards.length,
        });
      }
    }

    await this.animateKittyToBidder(seat, suit, kittyCards.length);
    if (this.destroyed) return;
    this.enterDiscardPhase();
  }

  async animateKittyToBidder(bidderSeat, suit, kittyCount) {
    this.state.busy = true;
    this.hideSuitPicker();
    const meta = SUIT_META[suit];
    const bName = this.state.roster[bidderSeat]?.name || 'Bidder';

    sound.playRob();
    this.ui.setStatus(`${bName} chose ${meta.name} ${meta.symbol} as Trump and takes the 3-card Kitty!`);
    if (bidderSeat !== this.state.mySeat) {
      this.ui.showSeatBubble(bidderSeat, `Trump ${meta.symbol}!`, 'gold', 2400);
    }

    const kittyRect = getRelativeRect(this.ui.dom.trumpCardSlot, this.ui.dom.fxLayer);
    const targetRect = this.ui.getSeatTargetRect(bidderSeat, this.state.mySeat);

    this.state.kittyCount = 0;
    this.renderKittyAndTrumpPedestal();

    for (let i = 0; i < kittyCount; i++) {
      flyCard({
        fxLayer: this.ui.dom.fxLayer,
        card: null,
        fromRect: kittyRect,
        toRect: targetRect,
        startFaceUp: false,
        endFaceUp: false,
        duration: 300,
        arcLift: 20,
        cardWidth: kittyRect.width,
        cardHeight: kittyRect.height,
        keepScale: true,
      });
      await wait(85);
    }

    await wait(240);
    if (this.destroyed) return;
    this.state.busy = false;
  }

  // ==========================================================================
  // Discard & Redraw Phase (All Players Keep >= 1 Card, Redraw Back to 5)
  // ==========================================================================

  enterDiscardPhase() {
    if (this.destroyed) return;
    const count = this.playerCount();
    this.state.phase = 'discarding';
    this.state.discardDone = Array(count).fill(false);
    this.state.pendingDiscards = Array(count).fill(null);
    this.state.selectedDiscardIds = [];

    this.updateHudAndPlates();
    this.renderHands();
    this.renderDiscardBar();

    // Bots immediately choose their discards on the authoritative host
    if (this.isAuthoritative()) {
      for (let s = 0; s < count; s++) {
        if (this.isSeatBot(s)) {
          const botDiscards = chooseAiDiscards(this.state.hands[s], this.state.trumpSuit);
          this.state.pendingDiscards[s] = botDiscards.map((c) => c.id);
          this.state.discardDone[s] = true;
        }
      }
      this.updateHudAndPlates();
    }
  }

  toggleDiscardCard(cardId) {
    const myHand = this.state.hands[this.state.mySeat] || [];
    const { maxDiscard } = getDiscardLimits(myHand.length);
    const idx = this.state.selectedDiscardIds.indexOf(cardId);
    if (idx !== -1) {
      this.state.selectedDiscardIds.splice(idx, 1);
    } else if (this.state.selectedDiscardIds.length < maxDiscard) {
      this.state.selectedDiscardIds.push(cardId);
    }
    this.renderHands();
    this.renderDiscardBar();
  }

  renderDiscardBar() {
    const me = this.state.mySeat;
    if (this.state.phase !== 'discarding') {
      this.ui.clearActionBar();
      return;
    }

    if (this.state.discardDone[me]) {
      this.ui.clearActionBar();
      this.ui.setStatus('Discards locked in — waiting for other players…');
      return;
    }

    const myHand = this.state.hands[me] || [];
    const { minDiscard, maxDiscard } = getDiscardLimits(myHand.length);
    const sel = this.state.selectedDiscardIds.length;
    const valid = sel >= minDiscard && sel <= maxDiscard;
    const kept = myHand.length - sel;
    const willDraw = Math.max(0, HAND_SIZE - kept);

    this.ui.setStatus(
      minDiscard > 0
        ? `Bid Winner: discard ${minDiscard}–${maxDiscard} cards (keep at least 1), then draw back to 5.`
        : `Select 0–${maxDiscard} cards to discard & redraw back to 5.`
    );

    const wrap = document.createElement('div');
    wrap.className = 'rob-bar';
    const btnLabel =
      sel === 0
        ? 'Keep All 5'
        : willDraw > 0
        ? `Discard ${sel} & Draw ${willDraw}`
        : `Discard ${sel} (Keep 5)`;

    wrap.innerHTML = `
      <span class="rob-prompt">Selected ${sel} (${minDiscard}–${maxDiscard} allowed • Keep ${kept})</span>
      <div class="rob-actions">
        <button class="btn btn-gold btn-sm" id="ff-confirm-discard" data-assist-action="confirm-discard" type="button" ${valid ? '' : 'disabled'}>
          ${btnLabel}
        </button>
      </div>
    `;
    wrap.querySelector('#ff-confirm-discard').addEventListener('click', () => this.submitDiscards());
    this.ui.setActionBar(wrap);
    this.refreshAssist();
  }

  async submitDiscards() {
    const me = this.state.mySeat;
    const myHand = this.state.hands[me] || [];
    const { minDiscard, maxDiscard } = getDiscardLimits(myHand.length);
    const ids = this.state.selectedDiscardIds.slice();
    if (this.state.busy || ids.length < minDiscard || ids.length > maxDiscard) return;

    this.state.discardDone[me] = true;
    this.state.selectedDiscardIds = [];
    this.ui.clearActionBar();
    this.ui.clearAssist();

    if (this.isAuthoritative()) {
      await this.recordDiscardAuthoritative(me, ids);
    } else {
      this.renderHands();
      this.renderDiscardBar();
      this.network.sendToHost({ type: 'ff-discard', cardIds: ids });
    }
  }

  async recordDiscardAuthoritative(seat, cardIds) {
    if (this.destroyed || this.state.phase !== 'discarding') return;
    const hand = this.state.hands[seat] || [];
    const { minDiscard, maxDiscard } = getDiscardLimits(hand.length);
    if (!Array.isArray(cardIds) || cardIds.length < minDiscard || cardIds.length > maxDiscard) return;

    this.state.pendingDiscards[seat] = cardIds.slice();
    this.state.discardDone[seat] = true;
    this.updateHudAndPlates();

    // Check if ALL seats have confirmed discards
    if (!this.state.discardDone.every(Boolean)) {
      this.renderHands();
      this.renderDiscardBar();
      return;
    }

    // Apply discards & deal replacement cards back up to HAND_SIZE (5) clockwise from left of dealer
    const count = this.playerCount();
    const drawCounts = Array(count).fill(0);
    const discardCounts = Array(count).fill(0);
    const startSeat = (this.state.dealerIndex + 1) % count;

    for (let s = 0; s < count; s++) {
      const toRemove = new Set(this.state.pendingDiscards[s] || []);
      discardCounts[s] = toRemove.size;
      this.state.hands[s] = this.state.hands[s].filter((c) => !toRemove.has(c.id));
    }

    for (let offset = 0; offset < count; offset++) {
      const s = (startSeat + offset) % count;
      const needed = Math.max(0, HAND_SIZE - this.state.hands[s].length);
      drawCounts[s] = needed;
      for (let i = 0; i < needed; i++) {
        const nextCard = this.state.deck.shift();
        if (nextCard) this.state.hands[s].push(nextCard);
      }
      this.state.hands[s] = sortHand(this.state.hands[s], this.state.trumpSuit);
    }

    if (this.state.mode === 'host') {
      for (let s = 1; s < count; s++) {
        if (this.isSeatBot(s)) continue;
        this.network.sendToSeat(s, {
          type: 'ff-redrawn',
          yourHand: this.state.hands[s],
          discardCounts,
          drawCounts,
        });
      }
    }

    await this.animateRedraw(discardCounts, drawCounts);
    if (this.destroyed) return;
    this.beginPlayingPhase();
  }

  async animateRedraw(discardCounts, drawCounts) {
    this.state.busy = true;
    this.ui.clearActionBar();
    this.ui.setStatus('Dealing replacement cards…');

    const count = this.playerCount();
    const deckRect = getRelativeRect(this.ui.dom.deckStack, this.ui.dom.fxLayer);
    const startSeat = (this.state.dealerIndex + 1) % count;

    for (let offset = 0; offset < count; offset++) {
      if (this.destroyed) return;
      const s = (startSeat + offset) % count;
      const drew = drawCounts[s] || 0;
      const disc = discardCounts[s] || 0;

      if (s !== this.state.mySeat) {
        this.ui.showSeatBubble(
          s,
          drew > 0 ? `Drew ${drew}` : disc > 0 ? `Discarded ${disc}` : 'Kept 5',
          'neutral',
          1800
        );
      }

      if (drew > 0) {
        const toRect = this.ui.getSeatTargetRect(s, this.state.mySeat);
        sound.playDeal();
        flyCard({
          fxLayer: this.ui.dom.fxLayer,
          card: null,
          fromRect: deckRect,
          toRect,
          startFaceUp: false,
          endFaceUp: false,
          duration: 260,
          arcLift: 16,
          cardWidth: deckRect.width,
          cardHeight: deckRect.height,
          keepScale: true,
        });
        await wait(95);
      }
    }

    await wait(240);
    if (this.destroyed) return;
    this.state.busy = false;
  }

  // ==========================================================================
  // Trick Play Phase (5 Tricks)
  // ==========================================================================

  beginPlayingPhase() {
    if (this.destroyed) return;
    this.state.phase = 'playing';
    this.state.currentTurn =
      this.state.highBidder !== null
        ? this.state.highBidder
        : (this.state.dealerIndex + 1) % this.playerCount();
    this.state.busy = false;
    this.ui.clearActionBar();
    this.updateHudAndPlates();
    this.renderHands();
    this.promptCurrentPlayTurn();
  }

  promptCurrentPlayTurn() {
    if (this.destroyed) return;
    const seat = this.state.currentTurn;
    const meta = SUIT_META[this.state.trumpSuit];
    this.updateHudAndPlates();
    this.renderHands();

    if (seat === this.state.mySeat) {
      this.ui.setStatus(
        this.state.trick.length === 0
          ? `Trump is ${meta.name} ${meta.symbol} — Your lead!`
          : `Your turn to follow ${cardLabel(this.state.trick[0].card)}`
      );
    } else {
      const name = this.state.roster[seat]?.name || `Seat ${seat + 1}`;
      this.ui.setStatus(`Waiting for ${name}…`);
      if (this.isAuthoritative() && this.isSeatBot(seat)) {
        setTimeout(async () => {
          if (this.destroyed || this.state.phase !== 'playing' || this.state.currentTurn !== seat) return;
          const card = chooseAiCard(this.state.hands[seat], this.state.trick, this.state.trumpSuit, {
            seatIndex: seat,
            playerCount: this.playerCount(),
            allowReneging: this.state.config.allowReneging,
          });
          if (card) {
            await this.executeCardPlayAuthoritative(seat, card.id);
          }
        }, 580);
      }
    }
  }

  async handleSelfCardClick(card, cardEl) {
    if (this.state.busy || this.state.phase !== 'playing' || this.state.currentTurn !== this.state.mySeat) {
      return;
    }
    const fromRect = getRelativeRect(cardEl, this.ui.dom.fxLayer);
    if (this.isAuthoritative()) {
      await this.executeCardPlayAuthoritative(this.state.mySeat, card.id, fromRect);
    } else {
      this.state.busy = true;
      this.network.sendToHost({ type: 'ff-play', cardId: card.id });
    }
  }

  async executeCardPlayAuthoritative(seat, cardId, customFromRect = null) {
    if (this.destroyed || this.state.phase !== 'playing' || this.state.currentTurn !== seat) return;

    const hand = this.state.hands[seat];
    const idx = hand.findIndex((c) => c.id === cardId);
    if (idx === -1) return;

    const card = hand[idx];
    const leadCard = this.state.trick.length > 0 ? this.state.trick[0].card : null;
    const legal = getLegalPlays(hand, leadCard, this.state.trumpSuit, {
      allowReneging: this.state.config.allowReneging,
    });
    if (!legal.some((c) => c.id === card.id)) return;

    hand.splice(idx, 1);

    if (this.state.mode === 'host') {
      this.network.broadcast({ type: 'ff-played', playerIndex: seat, card });
    }

    await this.animateCardPlayed(seat, card, customFromRect);
    if (this.destroyed) return;

    if (this.state.trick.length === this.playerCount()) {
      await this.resolveTrickAuthoritative();
    } else {
      this.state.currentTurn = (seat + 1) % this.playerCount();
      this.promptCurrentPlayTurn();
    }
  }

  async animateCardPlayed(seat, card, customFromRect = null) {
    this.state.busy = true;
    const isMe = seat === this.state.mySeat;

    let fromRect = customFromRect;
    if (!fromRect) {
      if (isMe) {
        const el = this.ui.dom.selfHand.querySelector(`[data-card-id="${card.id}"]`);
        fromRect = getRelativeRect(el || this.ui.dom.selfHand, this.ui.dom.fxLayer);
      } else {
        fromRect = this.ui.getSeatTargetRect(seat, this.state.mySeat);
      }
    }

    const slot = this.ui.getTrickSlotEl(seat);
    const toRect = getRelativeRect(slot, this.ui.dom.fxLayer);
    this.renderHands();
    sound.playCard();

    await flyCard({
      fxLayer: this.ui.dom.fxLayer,
      card,
      fromRect,
      toRect,
      startFaceUp: isMe,
      endFaceUp: true,
      duration: 340,
      arcLift: 22,
      isTrump: isTrump(card, this.state.trumpSuit),
      cardWidth: toRect.width,
      cardHeight: toRect.height,
    });

    if (this.destroyed) return;
    this.state.trick.push({ playerIndex: seat, card });
    this.renderTrickSlots();
    this.state.busy = false;
  }

  async resolveTrickAuthoritative() {
    this.state.phase = 'resolving';
    this.state.busy = true;

    const winnerSeat = determineTrickWinner(this.state.trick, this.state.trumpSuit);
    this.state.tricksWon[winnerSeat] += 1;
    this.state.allTricks.push({ trick: this.state.trick.slice(), winnerSeat });

    const totalTricks = this.state.allTricks.length;
    const isHandOver = totalTricks >= HAND_SIZE;

    let handSummary = null;
    let highTrumpAward = null;
    let matchWinnerTeam = null;

    if (isHandOver) {
      highTrumpAward = findHighTrumpAward(this.state.allTricks, this.state.trumpSuit);
      handSummary = scoreAuctionHand({
        playerCount: this.playerCount(),
        tricksWonBySeat: this.state.tricksWon,
        highTrumpSeat: highTrumpAward?.seatIndex ?? null,
        bidderSeat: this.state.highBidder,
        bidAmount: this.state.highBid,
      });

      for (let t = 0; t < this.state.scores.length; t++) {
        this.state.scores[t] += handSummary.teamDeltas[t];
      }

      // Check 120 winner (if bidder made bid and crossed 120, bidder wins first!)
      if (handSummary.bidderMade && this.state.scores[handSummary.bidderTeam] >= TARGET_SCORE) {
        matchWinnerTeam = handSummary.bidderTeam;
      } else {
        let bestTeam = null;
        for (let t = 0; t < this.state.scores.length; t++) {
          if (this.state.scores[t] >= TARGET_SCORE) {
            if (bestTeam === null || this.state.scores[t] > this.state.scores[bestTeam]) {
              bestTeam = t;
            }
          }
        }
        matchWinnerTeam = bestTeam;
      }
    }

    if (this.state.mode === 'host') {
      this.network.broadcast({
        type: 'ff-trick-resolved',
        winnerSeat,
        tricksWon: this.state.tricksWon,
        scores: this.state.scores,
        handSummary,
        highTrumpAward,
        matchWinnerTeam,
      });
    }

    await this.animateTrickSweep(winnerSeat);
    if (this.destroyed) return;

    if (isHandOver) {
      this.showHandSummary(handSummary, highTrumpAward, matchWinnerTeam);
    } else {
      this.state.phase = 'playing';
      this.state.currentTurn = winnerSeat;
      this.state.busy = false;
      this.promptCurrentPlayTurn();
    }
  }

  async animateTrickSweep(winnerSeat) {
    this.state.busy = true;
    this.renderTrickSlots(winnerSeat);
    sound.playWinTrick(winnerSeat === this.state.mySeat);

    const wName = this.state.roster[winnerSeat]?.name || 'Player';
    this.ui.setStatus(
      winnerSeat === this.state.mySeat ? 'You won the trick (+5 pts)!' : `${wName} won the trick (+5 pts)`
    );

    await wait(780);
    if (this.destroyed) return;

    const toRect = this.ui.getSeatPileRect(winnerSeat, this.state.mySeat);
    const trickCopy = this.state.trick.slice();
    const slotRects = new Map(
      trickCopy.map((p) => [
        p.playerIndex,
        getRelativeRect(this.ui.getTrickSlotEl(p.playerIndex), this.ui.dom.fxLayer),
      ])
    );

    this.state.trick = [];
    this.renderTrickSlots();
    sound.playSweep();

    await Promise.all(
      trickCopy.map((play) => {
        const fRect = slotRects.get(play.playerIndex);
        return flyCard({
          fxLayer: this.ui.dom.fxLayer,
          card: play.card,
          fromRect: fRect,
          toRect,
          startFaceUp: true,
          endFaceUp: false,
          duration: 360,
          arcLift: 14,
          cardWidth: fRect.width * 0.78,
          cardHeight: fRect.height * 0.78,
        });
      })
    );

    if (this.destroyed) return;
    this.renderTrickPiles();
    this.updateHudAndPlates();
  }

  showHandSummary(summary, highTrumpAward, matchWinnerTeam) {
    this.state.phase = matchWinnerTeam !== null ? 'match-end' : 'hand-end';
    this.state.busy = false;
    this.updateHudAndPlates();

    const count = this.playerCount();
    const myTeam = this.myTeam();
    const bidderName = this.state.roster[summary.bidderSeat]?.name || 'Bidder';

    if (matchWinnerTeam !== null && matchWinnerTeam === myTeam) {
      sound.playVictory();
    } else if (summary.bidderMade && summary.bidderTeam === myTeam) {
      sound.playVictory();
    }

    const highTrumpHtml = highTrumpAward
      ? `
        <div class="summary-bury-box">
          <span class="summary-bury-label">High Trump Bonus (+5 pts):</span>
          <div class="summary-bury-chips">
            <span class="bury-chip${SUIT_META[highTrumpAward.card.suit].color === 'red' ? ' is-red' : ''}">${cardLabel(highTrumpAward.card)}</span>
            <span class="pot-line">${this.state.roster[highTrumpAward.seatIndex]?.name || 'Player'}</span>
          </div>
        </div>
      `
      : '';

    let rows;
    if (count === 4) {
      rows = [0, 1].map((t) => {
        const n1 = this.state.roster[t]?.name || `Seat ${t + 1}`;
        const n2 = this.state.roster[t + 2]?.name || `Seat ${t + 3}`;
        const delta = summary.teamDeltas[t];
        const isBidTeam = t === summary.bidderTeam;
        return {
          name: `${n1} & ${n2}`,
          isSelf: t === myTeam,
          badge: `${summary.teamTricks[t]}T${isBidTeam ? ` • Bid ${summary.bidAmount}` : ''}`,
          deltaText: delta > 0 ? `+${delta}` : String(delta),
          deltaTone: delta > 0 ? 'pos' : delta < 0 ? 'neg' : 'neutral',
          totalText: `${this.state.scores[t]} / ${TARGET_SCORE}`,
        };
      });
    } else {
      rows = this.state.roster.map((r, s) => {
        const delta = summary.teamDeltas[s];
        const isBidder = s === summary.bidderSeat;
        return {
          name: r.name,
          isSelf: s === this.state.mySeat,
          badge: `${this.state.tricksWon[s]}T${isBidder ? ` • Bid ${summary.bidAmount}` : ''}`,
          deltaText: delta > 0 ? `+${delta}` : String(delta),
          deltaTone: delta > 0 ? 'pos' : delta < 0 ? 'neg' : 'neutral',
          totalText: `${this.state.scores[s]} / ${TARGET_SCORE}`,
        };
      });
    }

    const winnerTeamLabel =
      matchWinnerTeam !== null
        ? count === 4
          ? matchWinnerTeam === myTeam
            ? 'Victory! Your Team Reached 120!'
            : 'Opponents Reached 120!'
          : matchWinnerTeam === myTeam
          ? 'Victory! You Reached 120!'
          : `${this.state.roster[matchWinnerTeam]?.name} Reached 120!`
        : summary.bidderMade
        ? `${count === 4 && summary.bidderTeam === myTeam ? 'Your Team' : bidderName} Made the ${summary.bidAmount} Bid!`
        : `${count === 4 && summary.bidderTeam === myTeam ? 'Your Team Was' : `${bidderName} Was`} Set! (-${summary.bidAmount})`;

    const desc = summary.bidderMade
      ? `Scored ${summary.bidderRawPoints} points on a ${summary.bidAmount} bid.`
      : `Only took ${summary.bidderRawPoints} of ${summary.bidAmount} needed — loses ${summary.bidAmount} points.`;

    const trumpSym = this.state.trumpSuit ? SUIT_META[this.state.trumpSuit].symbol : '';
    const historyCells = this.state.scores.map((total, idx) => {
      const d = summary.teamDeltas[idx] || 0;
      return {
        delta: d > 0 ? `+${d}` : String(d),
        deltaTone: d > 0 ? 'pos' : d < 0 ? 'neg' : 'neutral',
        total: String(total),
      };
    });
    this.ui.pushScoreHistoryRow({
      handNumber: this.state.handNumber,
      detail: `Bid ${summary.bidAmount}${trumpSym}`,
      cells: historyCells,
    });

    this.ui.showSummary({
      kicker:
        matchWinnerTeam !== null
          ? 'GAME TO 120 COMPLETE'
          : `HAND #${this.state.handNumber} COMPLETE`,
      title: winnerTeamLabel,
      desc,
      extraHtml: highTrumpHtml,
      rows,
      canAdvance: this.isAuthoritative(),
      nextLabel: matchWinnerTeam !== null ? 'Play Rematch' : 'Deal Next Hand',
      showBackLobby: matchWinnerTeam !== null,
      waitText:
        matchWinnerTeam !== null
          ? 'Waiting for host to start a rematch…'
          : 'Waiting for host to deal the next hand…',
      onNext: async () => {
        if (this.state.phase === 'match-end') {
          this.state.scores = Array(this.state.scores.length).fill(0);
          this.state.handNumber = 0;
          this.state.dealerIndex = 0;
          this.ui.resetScoreHistory();
        }
        await this.startNewHandAuthoritative();
      },
    });
  }

  // ==========================================================================
  // Multiplayer Message Handlers (2, 3, or 4 Players)
  // ==========================================================================

  async handleHostMessage(fromSeat, msg) {
    if (this.destroyed || !msg?.type) return;
    if (msg.type === 'ff-bid') {
      await this.resolveBidAuthoritative(fromSeat, Number(msg.amount));
    } else if (msg.type === 'ff-trump') {
      await this.resolveTrumpChoiceAuthoritative(fromSeat, msg.suit);
    } else if (msg.type === 'ff-discard') {
      await this.recordDiscardAuthoritative(fromSeat, msg.cardIds);
    } else if (msg.type === 'ff-play') {
      await this.executeCardPlayAuthoritative(fromSeat, msg.cardId);
    } else if (msg.type === '__reconnected') {
      this.network.sendToSeat(fromSeat, {
        type: 'ff-sync',
        state: {
          handNumber: this.state.handNumber,
          dealerIndex: this.state.dealerIndex,
          scores: this.state.scores,
          phase: this.state.phase,
          yourHand: this.state.hands[fromSeat],
          handCounts: this.state.hands.map((h) => h.length),
          kittyCount: this.state.kittyCount,
          currentTurn: this.state.currentTurn,
          highBid: this.state.highBid,
          highBidder: this.state.highBidder,
          passedSeats: this.state.passedSeats,
          bidTurnsTaken: this.state.bidTurnsTaken,
          trumpSuit: this.state.trumpSuit,
          discardDone: this.state.discardDone,
          trick: this.state.trick,
          tricksWon: this.state.tricksWon,
        },
      });
    }
  }

  async handleGuestMessage(msg) {
    if (this.destroyed || !msg?.type) return;
    const count = this.playerCount();

    if (msg.type === 'ff-deal') {
      this.state.handNumber = msg.handNumber;
      this.state.dealerIndex = msg.dealerIndex;
      this.state.scores = msg.scores;
      const hands = Array.from({ length: count }, (_, s) =>
        s === this.state.mySeat ? msg.yourHand : Array.from({ length: HAND_SIZE }, () => null)
      );
      await this.runDealSequence({ hands });
    } else if (msg.type === 'ff-bid-event') {
      this.state.highBid = msg.highBid;
      this.state.highBidder = msg.highBidder;
      this.state.passedSeats = msg.passedSeats;
      if (typeof msg.bidTurnsTaken === 'number') {
        this.state.bidTurnsTaken = msg.bidTurnsTaken;
      }
      await this.animateBidEvent({
        seat: msg.seat,
        amount: msg.amount,
        auctionWon: msg.auctionWon,
        nextSeat: msg.nextSeat,
      });
    } else if (msg.type === 'ff-trump-chosen') {
      this.state.trumpSuit = msg.suit;
      this.state.hands[this.state.mySeat] = msg.yourHand;
      if (msg.bidderSeat !== this.state.mySeat) {
        for (let i = 0; i < msg.kittyCount; i++) this.state.hands[msg.bidderSeat].push(null);
      }
      await this.animateKittyToBidder(msg.bidderSeat, msg.suit, msg.kittyCount);
      this.enterDiscardPhase();
    } else if (msg.type === 'ff-redrawn') {
      this.state.hands[this.state.mySeat] = msg.yourHand;
      for (let s = 0; s < count; s++) {
        if (s !== this.state.mySeat) {
          this.state.hands[s] = Array.from({ length: HAND_SIZE }, () => null);
        }
      }
      await this.animateRedraw(msg.discardCounts, msg.drawCounts);
      this.beginPlayingPhase();
    } else if (msg.type === 'ff-played') {
      if (msg.playerIndex === this.state.mySeat) {
        const idx = this.state.hands[this.state.mySeat].findIndex((c) => c.id === msg.card.id);
        if (idx !== -1) this.state.hands[this.state.mySeat].splice(idx, 1);
      } else {
        this.state.hands[msg.playerIndex].pop();
      }
      await this.animateCardPlayed(msg.playerIndex, msg.card);
      if (this.state.trick.length < count) {
        this.state.currentTurn = (msg.playerIndex + 1) % count;
        this.promptCurrentPlayTurn();
      }
    } else if (msg.type === 'ff-trick-resolved') {
      this.state.tricksWon = msg.tricksWon;
      this.state.scores = msg.scores;
      await this.animateTrickSweep(msg.winnerSeat);
      if (msg.handSummary) {
        this.showHandSummary(msg.handSummary, msg.highTrumpAward, msg.matchWinnerTeam);
      } else {
        this.state.phase = 'playing';
        this.state.currentTurn = msg.winnerSeat;
        this.state.busy = false;
        this.promptCurrentPlayTurn();
      }
    } else if (msg.type === 'ff-sync') {
      const s = msg.state;
      this.state.handNumber = s.handNumber;
      this.state.dealerIndex = s.dealerIndex;
      this.state.scores = s.scores;
      this.state.phase = s.phase;
      this.state.hands = s.handCounts.map((len, seat) =>
        seat === this.state.mySeat ? s.yourHand : Array.from({ length: len }, () => null)
      );
      this.state.kittyCount = s.kittyCount;
      this.state.currentTurn = s.currentTurn;
      this.state.highBid = s.highBid;
      this.state.highBidder = s.highBidder;
      this.state.passedSeats = s.passedSeats;
      this.state.bidTurnsTaken = s.bidTurnsTaken || 0;
      this.state.trumpSuit = s.trumpSuit;
      this.state.discardDone = s.discardDone;
      this.state.trick = s.trick;
      this.state.tricksWon = s.tricksWon;
      this.state.busy = false;

      this.renderKittyAndTrumpPedestal();
      this.renderTrickSlots();
      this.renderTrickPiles();
      this.updateHudAndPlates();
      this.renderHands();
      if (s.phase === 'bidding') this.enterBiddingTurn();
      else if (s.phase === 'choose-trump') this.enterChooseTrumpPhase();
      else if (s.phase === 'discarding') this.renderDiscardBar();
      else if (s.phase === 'playing') this.promptCurrentPlayTurn();
    }
  }
}
