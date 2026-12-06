import {
  createHoldemDeck,
  shuffleDeck,
  evaluateHand,
  calculateSidePots,
  resolveShowdown,
  getBlindSeats,
  getLegalPokerActions,
} from './rules.js';
import { chooseAiPokerAction } from './ai.js';
import { getHoldemAdvice } from './assist.js';
import { createCardElement } from '../../core/cards.js';
import { flyCard, flyChip, getRelativeRect, wait } from '../../core/animator.js';
import { sound } from '../../core/audio.js';

export class HoldemController {
  constructor({ ui, network, gameMeta }) {
    this.ui = ui;
    this.network = network;
    this.gameMeta = gameMeta;
    this.destroyed = false;

    this.state = {
      mode: 'solo', // 'solo' | 'host' | 'guest'
      mySeat: 0,
      roster: [],
      config: {
        playerCount: 6,
        startingChips: 1000,
        smallBlind: 10,
        bigBlind: 20,
        blindEscalation: false,
      },
      handNumber: 0,
      dealerSeat: 0,
      sbSeat: 0,
      bbSeat: 1,
      smallBlind: 10,
      bigBlind: 20,

      phase: 'idle', // 'idle' | 'dealing' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'hand-end' | 'match-end'
      deck: [],
      chips: [],
      startingHandChips: [],
      holeCards: [], // array of 2 cards per seat (placeholders for hidden opponents on guest)
      communityCards: [],
      folded: [], // boolean per seat
      allIn: [], // boolean per seat
      busted: [], // boolean per seat
      streetBets: [], // chips committed in current betting round
      handContribs: [], // total chips committed this hand
      actedThisStreet: [], // boolean per seat
      currentBet: 0,
      minRaiseIncrement: 20,
      currentTurn: -1,
      showdownRevealed: false,
      winningCardIds: new Set(),
      busy: false,
    };
  }

  isAuthoritative() {
    return this.state.mode === 'solo' || this.state.mode === 'host';
  }

  isSeatBot(seat) {
    return Boolean(this.state.roster[seat]?.isBot);
  }

  playerCount() {
    return this.state.roster.length;
  }

  totalPot() {
    return this.state.handContribs.reduce((a, b) => a + b, 0);
  }

  destroy() {
    this.destroyed = true;
    this.ui.clearTable();
    this.ui.hideSummary();
  }

  async startMatch({ mode, mySeat, roster, config, roomCode = null }) {
    const [sb, bb] = String(config.blinds || '10/20')
      .split('/')
      .map((n) => Number(n) || 10);

    this.state.mode = mode;
    this.state.mySeat = mySeat;
    this.state.roster = roster;
    this.state.config = {
      playerCount: roster.length,
      startingChips: Number(config.startingChips) || 1000,
      smallBlind: sb,
      bigBlind: bb,
      blindEscalation: Boolean(config.blindEscalation),
    };
    this.state.smallBlind = sb;
    this.state.bigBlind = bb;
    this.state.handNumber = 0;
    this.state.dealerSeat = 0;
    this.state.chips = Array(roster.length).fill(this.state.config.startingChips);
    this.state.busted = Array(roster.length).fill(false);

    this.ui.setGameHeader({
      title: this.gameMeta.shortTitle,
      suitIcon: this.gameMeta.suitIcon,
      modeText:
        mode === 'solo'
          ? `Solo • ${roster.length}P • $${sb}/$${bb}`
          : `Table ${roomCode} • ${roster.length}P`,
      arenaMode: 'poker',
      backLabel: this.gameMeta.backLabel,
      rulesHtml: this.gameMeta.rulesHtml,
    });

    this.ui.buildSeats({
      seatCount: roster.length,
      mySeat,
      names: roster.map((r) => r.name),
      isPoker: true,
    });

    this.ui.configureScoreHistory({
      columns: roster.map((r) => r.name),
      allowInHand: config.scoreHistoryInHand !== false,
    });

    this.ui.hideSummary();
    this.renderCommunityBoard();
    this.updateHudAndPlates();

    if (this.isAuthoritative()) {
      await this.startNewHandAuthoritative();
    }
  }

  // ==========================================================================
  // UI Rendering
  // ==========================================================================

  updateHudAndPlates() {
    const me = this.state.mySeat;
    const count = this.playerCount();
    const pot = this.totalPot();

    this.ui.setScoreboardHtml(`
      <div class="score-side score-self">
        <span class="score-name">Stack</span>
        <span class="score-value">$${this.state.chips[me] || 0}</span>
      </div>
      <div class="score-divider">
        <span class="score-target">BLINDS $${this.state.smallBlind}/$${this.state.bigBlind}</span>
        <span class="score-tricks">Hand #${this.state.handNumber || 1} • Pot $${pot}</span>
      </div>
    `);

    const streetNames = {
      idle: 'WAITING',
      dealing: 'DEALING',
      preflop: 'PRE-FLOP',
      flop: 'FLOP',
      turn: 'TURN',
      river: 'RIVER',
      showdown: 'SHOWDOWN',
      'hand-end': 'HAND OVER',
      'match-end': 'CHAMPION',
    };
    this.ui.dom.pokerStreetPill.textContent = streetNames[this.state.phase] || '';
    this.ui.dom.pokerPotPill.textContent = `POT $${pot}`;

    // Render side pots if more than 1 pot exists
    const foldedSet = new Set();
    this.state.folded.forEach((f, idx) => {
      if (f) foldedSet.add(idx);
    });
    const pots = calculateSidePots(this.state.handContribs, foldedSet);
    if (pots.length > 1) {
      this.ui.dom.pokerSidePots.innerHTML = pots
        .map((p, i) => `<span class="side-pot-chip">${i === 0 ? 'Main' : `Side ${i}`} $${p.amount}</span>`)
        .join('');
    } else {
      this.ui.dom.pokerSidePots.innerHTML = '';
    }

    const showTableTags = this.state.phase !== 'idle';
    for (let s = 0; s < count; s++) {
      const isBusted = this.state.busted[s];
      const isFolded = this.state.folded[s];
      const isAllIn = this.state.allIn[s];
      const bet = this.state.streetBets[s] || 0;

      let roleText = '';
      let roleTone = 'gold';
      if (isBusted) {
        roleText = 'OUT';
        roleTone = 'muted';
      } else if (isFolded) {
        roleText = 'FOLD';
        roleTone = 'muted';
      } else if (isAllIn) {
        roleText = 'ALL-IN';
        roleTone = 'crimson';
      } else if (showTableTags && s === this.state.sbSeat) {
        roleText = 'SB';
        roleTone = 'emerald';
      } else if (showTableTags && s === this.state.bbSeat) {
        roleText = 'BB';
        roleTone = 'gold';
      }

      const isTurn =
        !isBusted &&
        !isFolded &&
        !isAllIn &&
        this.state.currentTurn === s &&
        ['preflop', 'flop', 'turn', 'river'].includes(this.state.phase);

      this.ui.updateSeatPlate({
        seatIndex: s,
        mySeat: me,
        name: this.state.roster[s]?.name || `Seat ${s + 1}`,
        subText: bet > 0 ? `Bet $${bet}` : isBusted ? 'Eliminated' : '',
        scoreText: `$${this.state.chips[s] || 0}`,
        isDealer: showTableTags && !isBusted && this.state.dealerSeat === s,
        isActiveTurn: isTurn,
        roleText,
        roleTone,
        dimmed: isBusted || isFolded,
        betText: bet > 0 ? `$${bet}` : '',
      });
    }

    // Show live hand evaluation helper above player's own hole cards
    const myHole = this.state.holeCards[me] || [];
    if (!this.state.folded[me] && !this.state.busted[me] && myHole.length === 2) {
      const ev = evaluateHand([...myHole, ...this.state.communityCards]);
      this.ui.setSelfHelper(ev ? `Your Hand: ${ev.name}` : '');
    } else if (this.state.folded[me]) {
      this.ui.setSelfHelper('Folded — watching hand');
    } else if (this.state.busted[me]) {
      this.ui.setSelfHelper('Out of chips — spectating table');
    } else {
      this.ui.setSelfHelper('');
    }
    this.refreshAssist();
  }

  renderCommunityBoard() {
    const boardEl = this.ui.dom.communityBoard;
    boardEl.innerHTML = '';
    for (let i = 0; i < 5; i++) {
      const slot = document.createElement('div');
      slot.className = 'board-slot';
      const card = this.state.communityCards[i];
      if (card) {
        const el = createCardElement(card, { faceUp: true });
        if (this.state.winningCardIds.has(card.id)) {
          el.classList.add('is-winning-card');
        }
        slot.appendChild(el);
      }
      boardEl.appendChild(slot);
    }
  }

  renderHands() {
    const me = this.state.mySeat;
    const count = this.playerCount();

    for (let s = 0; s < count; s++) {
      if (s === me) continue;
      const cards = this.state.holeCards[s] || [];
      const reveal = this.state.showdownRevealed && !this.state.folded[s] && cards.every(Boolean);
      this.ui.renderOpponentCards(s, this.state.folded[s] ? [] : cards, {
        faceUp: reveal,
        highlightIds: this.state.winningCardIds,
      });
    }

    const selfHand = this.ui.dom.selfHand;
    selfHand.innerHTML = '';
    const myCards = this.state.holeCards[me] || [];
    selfHand.dataset.cardCount = String(myCards.length);

    myCards.forEach((card, idx) => {
      if (!card) return;
      const el = createCardElement(card, { faceUp: true });
      const offset = idx === 0 ? -0.5 : 0.5;
      el.style.setProperty('--fan-rot', `${offset * 6}deg`);
      el.style.setProperty('--fan-y', '0px');
      if (this.state.folded[me]) {
        el.classList.add('is-unplayable');
      }
      if (this.state.winningCardIds.has(card.id)) {
        el.classList.add('is-winning-card');
      }
      selfHand.appendChild(el);
    });
  }

  renderBettingDock() {
    const me = this.state.mySeat;
    const isMyTurn =
      !this.state.busy &&
      this.state.currentTurn === me &&
      !this.state.folded[me] &&
      !this.state.allIn[me] &&
      !this.state.busted[me] &&
      ['preflop', 'flop', 'turn', 'river'].includes(this.state.phase);

    if (!isMyTurn) {
      this.ui.clearActionBar();
      return;
    }

    const legal = getLegalPokerActions({
      chips: this.state.chips[me],
      currentBet: this.state.currentBet,
      playerBet: this.state.streetBets[me],
      minRaiseIncrement: this.state.minRaiseIncrement,
      bigBlind: this.state.bigBlind,
    });

    const pot = this.totalPot();
    let raiseVal = legal.minRaiseTo;

    const dock = document.createElement('div');
    dock.className = 'poker-dock';

    const primaryCallLabel = legal.canCheck
      ? 'Check'
      : legal.isAllInCall
      ? `All-In $${legal.callAmount}`
      : `Call $${legal.callAmount}`;

    const raiseActionWord = legal.isBet ? 'Bet' : 'Raise';

    const halfPot = Math.min(
      legal.maxRaiseTo,
      Math.max(legal.minRaiseTo, Math.round((this.state.currentBet + Math.max(this.state.bigBlind, pot * 0.5)) / 5) * 5)
    );
    const fullPot = Math.min(
      legal.maxRaiseTo,
      Math.max(legal.minRaiseTo, Math.round((this.state.currentBet + Math.max(this.state.bigBlind * 2, pot)) / 5) * 5)
    );

    dock.innerHTML = `
      <div class="poker-dock-main">
        <button class="btn btn-ghost btn-sm poker-btn-fold" id="pk-fold" data-assist-action="fold" type="button">Fold</button>
        <button class="btn btn-emerald btn-sm poker-btn-call" id="pk-call" data-assist-action="${legal.canCheck ? 'check' : 'call'}" type="button">${primaryCallLabel}</button>
        ${
          legal.canRaise
            ? `<button class="btn btn-gold btn-sm poker-btn-raise" id="pk-raise" data-assist-action="raise" type="button">${raiseActionWord} $${raiseVal}</button>`
            : ''
        }
      </div>
      ${
        legal.canRaise
          ? `
        <div class="poker-dock-slider-row">
          <div class="poker-presets">
            <button type="button" class="preset-chip" data-val="${legal.minRaiseTo}">Min</button>
            <button type="button" class="preset-chip" data-val="${halfPot}">½ Pot</button>
            <button type="button" class="preset-chip" data-val="${fullPot}">Pot</button>
            <button type="button" class="preset-chip preset-allin" data-val="${legal.maxRaiseTo}">All-In</button>
          </div>
          <input
            class="poker-range"
            id="pk-slider"
            type="range"
            min="${legal.minRaiseTo}"
            max="${legal.maxRaiseTo}"
            step="${Math.min(5, Math.max(1, legal.maxRaiseTo - legal.minRaiseTo))}"
            value="${raiseVal}"
          />
        </div>
      `
          : ''
      }
    `;

    const raiseBtn = dock.querySelector('#pk-raise');
    const slider = dock.querySelector('#pk-slider');

    const syncRaiseVal = (v) => {
      raiseVal = Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, Number(v)));
      if (slider) slider.value = String(raiseVal);
      if (raiseBtn) {
        raiseBtn.textContent =
          raiseVal >= legal.maxRaiseTo ? `All-In $${raiseVal}` : `${raiseActionWord} $${raiseVal}`;
      }
    };

    if (slider) {
      slider.addEventListener('input', (e) => syncRaiseVal(e.target.value));
    }
    dock.querySelectorAll('.preset-chip').forEach((btn) => {
      btn.addEventListener('click', () => syncRaiseVal(btn.dataset.val));
    });

    dock.querySelector('#pk-fold').addEventListener('click', () => this.submitPlayerAction({ action: 'fold' }));
    dock.querySelector('#pk-call').addEventListener('click', () =>
      this.submitPlayerAction({ action: legal.canCheck ? 'check' : 'call' })
    );
    if (raiseBtn) {
      raiseBtn.addEventListener('click', () => this.submitPlayerAction({ action: 'raise', amount: raiseVal }));
    }

    this.ui.setActionBar(dock);
    this.refreshAssist(true);
  }

  refreshAssist(force = false) {
    if (this.destroyed || !this.ui.assistEnabled) {
      this.ui.clearAssist();
      return;
    }

    const me = this.state.mySeat;
    const myHole = this.state.holeCards[me] || [];
    const inLiveHand =
      ['preflop', 'flop', 'turn', 'river'].includes(this.state.phase) &&
      !this.state.folded[me] &&
      !this.state.busted[me] &&
      myHole.length === 2;

    if (!inLiveHand) {
      this._lastAssistKey = '';
      this.ui.clearAssist();
      return;
    }

    let activeOpps = 0;
    for (let s = 0; s < this.playerCount(); s++) {
      if (s !== me && !this.state.folded[s] && !this.state.busted[s]) activeOpps += 1;
    }
    const isMyTurn =
      !this.state.busy && this.state.currentTurn === me && !this.state.allIn[me];

    const key = [
      this.state.handNumber,
      this.state.phase,
      this.state.communityCards.map((c) => c.id).join(','),
      activeOpps,
      this.state.currentBet,
      this.state.streetBets[me],
      this.totalPot(),
      isMyTurn ? '1' : '0',
    ].join('|');

    if (!force && this._lastAssistKey === key) return;
    this._lastAssistKey = key;

    const advice = getHoldemAdvice({
      holeCards: myHole,
      communityCards: this.state.communityCards,
      activeOpponents: activeOpps,
      chips: this.state.chips[me],
      pot: this.totalPot(),
      currentBet: this.state.currentBet,
      playerBet: this.state.streetBets[me],
      minRaiseIncrement: this.state.minRaiseIncrement,
      bigBlind: this.state.bigBlind,
      isMyTurn,
    });
    this.ui.renderAssist(advice);
  }

  async submitPlayerAction(payload) {
    if (this.state.busy || this.state.currentTurn !== this.state.mySeat) return;
    this.ui.clearActionBar();
    if (this.isAuthoritative()) {
      await this.applyActionAuthoritative(this.state.mySeat, payload);
    } else {
      this.state.busy = true;
      this.network.sendToHost({ type: 'pk-action', ...payload });
    }
  }

  // ==========================================================================
  // Hand Lifecycle (Authoritative)
  // ==========================================================================

  getActiveSeatIndices() {
    const active = [];
    for (let s = 0; s < this.playerCount(); s++) {
      if (!this.state.busted[s] && this.state.chips[s] > 0) active.push(s);
    }
    return active;
  }

  async startNewHandAuthoritative() {
    if (this.destroyed) return;
    const count = this.playerCount();
    const activeSeats = this.getActiveSeatIndices();
    if (activeSeats.length < 2) {
      this.showMatchWinner(activeSeats[0] ?? 0);
      return;
    }

    this.state.handNumber += 1;

    // Turbo blinds escalation every 6 hands if enabled
    if (this.state.config.blindEscalation && this.state.handNumber > 1 && (this.state.handNumber - 1) % 6 === 0) {
      this.state.smallBlind *= 2;
      this.state.bigBlind *= 2;
    }

    // Rotate dealer clockwise to next active seat
    if (this.state.handNumber > 1) {
      let next = (this.state.dealerSeat + 1) % count;
      while (this.state.busted[next] || this.state.chips[next] <= 0) {
        next = (next + 1) % count;
      }
      this.state.dealerSeat = next;
    } else {
      this.state.dealerSeat = activeSeats[0];
    }

    const blindSeats = getBlindSeats(activeSeats, this.state.dealerSeat);
    this.state.dealerSeat = blindSeats.dealerSeat;
    this.state.sbSeat = blindSeats.sbSeat;
    this.state.bbSeat = blindSeats.bbSeat;

    const deck = shuffleDeck(createHoldemDeck());
    this.state.deck = deck;

    let cursor = 0;
    const holeCards = Array.from({ length: count }, () => []);
    for (let round = 0; round < 2; round++) {
      for (const s of activeSeats) {
        holeCards[s].push(deck[cursor++]);
      }
    }
    this.state.deck = deck.slice(cursor);

    this.state.startingHandChips = this.state.chips.slice();
    this.state.holeCards = holeCards;
    this.state.communityCards = [];
    this.state.folded = Array.from({ length: count }, (_, s) => !activeSeats.includes(s));
    this.state.allIn = Array(count).fill(false);
    this.state.streetBets = Array(count).fill(0);
    this.state.handContribs = Array(count).fill(0);
    this.state.actedThisStreet = Array(count).fill(false);
    this.state.showdownRevealed = false;
    this.state.winningCardIds = new Set();

    // Post Small Blind & Big Blind
    const postBlind = (seat, amt) => {
      const actual = Math.min(this.state.chips[seat], amt);
      this.state.chips[seat] -= actual;
      this.state.streetBets[seat] += actual;
      this.state.handContribs[seat] += actual;
      if (this.state.chips[seat] === 0) this.state.allIn[seat] = true;
    };

    postBlind(this.state.sbSeat, this.state.smallBlind);
    postBlind(this.state.bbSeat, this.state.bigBlind);

    this.state.currentBet = Math.max(
      this.state.streetBets[this.state.sbSeat],
      this.state.streetBets[this.state.bbSeat]
    );
    this.state.minRaiseIncrement = this.state.bigBlind;
    this.state.currentTurn = blindSeats.preflopFirstSeat;

    if (this.state.mode === 'host') {
      for (let s = 1; s < count; s++) {
        if (this.isSeatBot(s)) continue;
        this.network.sendToSeat(s, {
          type: 'pk-deal',
          handNumber: this.state.handNumber,
          dealerSeat: this.state.dealerSeat,
          sbSeat: this.state.sbSeat,
          bbSeat: this.state.bbSeat,
          smallBlind: this.state.smallBlind,
          bigBlind: this.state.bigBlind,
          chips: this.state.chips,
          busted: this.state.busted,
          folded: this.state.folded,
          allIn: this.state.allIn,
          streetBets: this.state.streetBets,
          handContribs: this.state.handContribs,
          currentBet: this.state.currentBet,
          minRaiseIncrement: this.state.minRaiseIncrement,
          currentTurn: this.state.currentTurn,
          yourHole: holeCards[s],
          activeSeats,
        });
      }
    }

    await this.animateHoleDeal(activeSeats);
    if (this.destroyed) return;

    this.state.phase = 'preflop';
    this.updateHudAndPlates();

    // If blinds put everyone all-in immediately, run out the board!
    if (this.shouldAutoRunout()) {
      await this.runOutBoardAuthoritative();
      return;
    }

    // Ensure currentTurn can act
    if (this.state.allIn[this.state.currentTurn] || this.state.folded[this.state.currentTurn]) {
      this.state.currentTurn = this.findNextActingSeat(this.state.currentTurn);
    }

    this.promptCurrentTurn();
  }

  async animateHoleDeal(activeSeats) {
    this.state.busy = true;
    this.state.phase = 'dealing';
    this.ui.hideSummary();
    this.ui.clearTable();
    this.renderCommunityBoard();
    this.updateHudAndPlates();
    this.ui.setStatus(`Hand #${this.state.handNumber} — Blinds $${this.state.smallBlind}/$${this.state.bigBlind}`);

    const boardRect = getRelativeRect(this.ui.dom.communityBoard, this.ui.dom.fxLayer);
    const cardW = Math.min(68, Math.max(48, boardRect.height * 0.65));
    const cardH = cardW * 1.4;
    const fromRect = { cx: boardRect.cx, cy: boardRect.cy, width: cardW, height: cardH };

    sound.playChip();
    for (const s of activeSeats) {
      if (this.destroyed) return;
      const toRect = this.ui.getSeatTargetRect(s, this.state.mySeat);
      sound.playDeal();
      flyCard({
        fxLayer: this.ui.dom.fxLayer,
        card: null,
        fromRect,
        toRect,
        startFaceUp: false,
        endFaceUp: false,
        duration: 240,
        arcLift: 16,
        cardWidth: cardW,
        cardHeight: cardH,
        keepScale: true,
      });
      await wait(70);
    }

    await wait(200);
    if (this.destroyed) return;
    this.renderHands();
    this.state.busy = false;
  }

  findNextActingSeat(fromSeat) {
    const count = this.playerCount();
    for (let step = 1; step <= count; step++) {
      const s = (fromSeat + step) % count;
      if (!this.state.busted[s] && !this.state.folded[s] && !this.state.allIn[s]) {
        return s;
      }
    }
    return -1;
  }

  countNonFolded() {
    let n = 0;
    for (let s = 0; s < this.playerCount(); s++) {
      if (!this.state.busted[s] && !this.state.folded[s]) n += 1;
    }
    return n;
  }

  countAbleToAct() {
    let n = 0;
    for (let s = 0; s < this.playerCount(); s++) {
      if (!this.state.busted[s] && !this.state.folded[s] && !this.state.allIn[s]) n += 1;
    }
    return n;
  }

  shouldAutoRunout() {
    if (this.countNonFolded() <= 1) return false;
    // If 0 or 1 player can act AND everyone able to act has matched currentBet, run out remaining streets
    if (this.countAbleToAct() > 1) return false;
    for (let s = 0; s < this.playerCount(); s++) {
      if (!this.state.busted[s] && !this.state.folded[s] && !this.state.allIn[s]) {
        if (this.state.streetBets[s] < this.state.currentBet) return false;
      }
    }
    return true;
  }

  isBettingRoundComplete() {
    for (let s = 0; s < this.playerCount(); s++) {
      if (this.state.busted[s] || this.state.folded[s] || this.state.allIn[s]) continue;
      if (!this.state.actedThisStreet[s]) return false;
      if (this.state.streetBets[s] < this.state.currentBet) return false;
    }
    return true;
  }

  promptCurrentTurn() {
    if (this.destroyed) return;
    const seat = this.state.currentTurn;
    this.updateHudAndPlates();
    this.renderHands();

    if (seat === this.state.mySeat) {
      const toCall = Math.max(0, this.state.currentBet - this.state.streetBets[seat]);
      this.ui.setStatus(toCall === 0 ? 'Your turn — Check or Bet' : `Your turn — $${toCall} to call`);
      this.renderBettingDock();
    } else {
      this.ui.clearActionBar();
      const name = this.state.roster[seat]?.name || `Seat ${seat + 1}`;
      this.ui.setStatus(`Waiting for ${name}…`);

      if (this.isAuthoritative() && this.isSeatBot(seat)) {
        setTimeout(async () => {
          if (this.destroyed || this.state.currentTurn !== seat) return;
          if (!['preflop', 'flop', 'turn', 'river'].includes(this.state.phase)) return;
          const decision = chooseAiPokerAction({
            hole: this.state.holeCards[seat],
            board: this.state.communityCards,
            chips: this.state.chips[seat],
            pot: this.totalPot(),
            currentBet: this.state.currentBet,
            playerBet: this.state.streetBets[seat],
            minRaiseIncrement: this.state.minRaiseIncrement,
            bigBlind: this.state.bigBlind,
          });
          await this.applyActionAuthoritative(seat, decision);
        }, 660);
      }
    }
  }

  async applyActionAuthoritative(seat, { action, amount = 0 }) {
    if (this.destroyed || this.state.currentTurn !== seat) return;
    if (!['preflop', 'flop', 'turn', 'river'].includes(this.state.phase)) return;

    const legal = getLegalPokerActions({
      chips: this.state.chips[seat],
      currentBet: this.state.currentBet,
      playerBet: this.state.streetBets[seat],
      minRaiseIncrement: this.state.minRaiseIncrement,
      bigBlind: this.state.bigBlind,
    });

    let finalAction = action;
    let addedChips = 0;
    let label = '';

    if (action === 'fold' && legal.canFold) {
      this.state.folded[seat] = true;
      this.state.actedThisStreet[seat] = true;
      label = 'Fold';
    } else if (action === 'check' && legal.canCheck) {
      this.state.actedThisStreet[seat] = true;
      label = 'Check';
    } else if (action === 'raise' && legal.canRaise) {
      const targetTotal = Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, Math.round(amount)));
      addedChips = Math.min(this.state.chips[seat], Math.max(0, targetTotal - this.state.streetBets[seat]));
      const prevBet = this.state.currentBet;
      this.state.chips[seat] -= addedChips;
      this.state.streetBets[seat] += addedChips;
      this.state.handContribs[seat] += addedChips;
      if (this.state.chips[seat] === 0) this.state.allIn[seat] = true;

      if (this.state.streetBets[seat] > prevBet) {
        const raiseDiff = this.state.streetBets[seat] - prevBet;
        if (raiseDiff >= this.state.minRaiseIncrement) {
          this.state.minRaiseIncrement = raiseDiff;
        }
        this.state.currentBet = this.state.streetBets[seat];
        // Everyone else who isn't folded/all-in needs to respond
        for (let i = 0; i < this.playerCount(); i++) {
          if (i !== seat && !this.state.folded[i] && !this.state.allIn[i] && !this.state.busted[i]) {
            this.state.actedThisStreet[i] = false;
          }
        }
      }
      this.state.actedThisStreet[seat] = true;
      label = this.state.allIn[seat]
        ? `All-In $${this.state.streetBets[seat]}`
        : prevBet === 0
        ? `Bet $${this.state.streetBets[seat]}`
        : `Raise $${this.state.streetBets[seat]}`;
    } else {
      // Call (or fallback check if toCall === 0)
      if (legal.canCheck) {
        finalAction = 'check';
        this.state.actedThisStreet[seat] = true;
        label = 'Check';
      } else {
        finalAction = 'call';
        addedChips = legal.callAmount;
        this.state.chips[seat] -= addedChips;
        this.state.streetBets[seat] += addedChips;
        this.state.handContribs[seat] += addedChips;
        if (this.state.chips[seat] === 0) this.state.allIn[seat] = true;
        this.state.actedThisStreet[seat] = true;
        label = this.state.allIn[seat] ? `All-In $${addedChips}` : `Call $${addedChips}`;
      }
    }

    const willEndUncontested = this.countNonFolded() === 1;
    const willAdvance = !willEndUncontested && (this.isBettingRoundComplete() || this.shouldAutoRunout());
    const nextTurnSeat = willEndUncontested || willAdvance ? -1 : this.findNextActingSeat(seat);

    if (this.state.mode === 'host') {
      this.network.broadcast({
        type: 'pk-acted',
        seat,
        action: finalAction,
        label,
        addedChips,
        nextTurn: nextTurnSeat,
        chips: this.state.chips,
        folded: this.state.folded,
        allIn: this.state.allIn,
        streetBets: this.state.streetBets,
        handContribs: this.state.handContribs,
        currentBet: this.state.currentBet,
        minRaiseIncrement: this.state.minRaiseIncrement,
      });
    }

    await this.animateActionFeedback(seat, finalAction, label, addedChips);
    if (this.destroyed) return;

    // Only 1 player left -> uncontested win!
    if (willEndUncontested) {
      await this.resolveShowdownAuthoritative(true);
      return;
    }

    // Check if betting round is complete
    if (this.isBettingRoundComplete()) {
      if (this.state.phase === 'river') {
        await this.resolveShowdownAuthoritative(false);
      } else if (this.shouldAutoRunout()) {
        await this.runOutBoardAuthoritative();
      } else {
        await this.advanceStreetAuthoritative();
      }
      return;
    }

    this.state.currentTurn = nextTurnSeat;
    if (this.state.currentTurn === -1) {
      if (this.state.phase === 'river') {
        await this.resolveShowdownAuthoritative(false);
      } else {
        await this.runOutBoardAuthoritative();
      }
      return;
    }

    this.promptCurrentTurn();
  }

  async animateActionFeedback(seat, action, label, addedChips) {
    const tone =
      action === 'fold'
        ? 'neutral'
        : this.state.allIn[seat]
        ? 'crimson'
        : action === 'raise'
        ? 'gold'
        : 'emerald';

    if (action === 'fold') sound.playFold();
    else if (action === 'check') sound.playCheck();
    else if (this.state.allIn[seat]) sound.playAllIn();
    else sound.playChip();

    if (seat !== this.state.mySeat) {
      this.ui.showSeatBubble(seat, label, tone, 2100);
    }

    if (addedChips > 0) {
      const fromRect = this.ui.getSeatTargetRect(seat, this.state.mySeat);
      const toRect = getRelativeRect(this.ui.dom.pokerPotPill, this.ui.dom.fxLayer);
      flyChip({ fxLayer: this.ui.dom.fxLayer, fromRect, toRect, duration: 320 });
    }

    this.updateHudAndPlates();
    this.renderHands();
    await wait(240);
  }

  async advanceStreetAuthoritative() {
    if (this.destroyed) return;
    const nextMap = { preflop: 'flop', flop: 'turn', turn: 'river' };
    const nextPhase = nextMap[this.state.phase];
    if (!nextPhase) {
      await this.resolveShowdownAuthoritative(false);
      return;
    }

    // Burn 1 card & deal community cards
    this.state.deck.shift();
    const dealCount = nextPhase === 'flop' ? 3 : 1;
    const newCards = [];
    for (let i = 0; i < dealCount; i++) {
      const card = this.state.deck.shift();
      if (card) {
        this.state.communityCards.push(card);
        newCards.push(card);
      }
    }

    this.state.phase = nextPhase;
    this.state.streetBets = Array(this.playerCount()).fill(0);
    this.state.actedThisStreet = Array(this.playerCount()).fill(false);
    this.state.currentBet = 0;
    this.state.minRaiseIncrement = this.state.bigBlind;

    const activeSeats = this.getActiveSeatIndices();
    const blindSeats = getBlindSeats(activeSeats, this.state.dealerSeat);
    let firstSeat = blindSeats.postflopFirstSeat;
    if (this.state.folded[firstSeat] || this.state.allIn[firstSeat] || this.state.busted[firstSeat]) {
      firstSeat = this.findNextActingSeat(firstSeat);
    }
    this.state.currentTurn = firstSeat;

    if (this.state.mode === 'host') {
      this.network.broadcast({
        type: 'pk-street',
        phase: nextPhase,
        newCards,
        communityCards: this.state.communityCards,
        currentTurn: this.state.currentTurn,
      });
    }

    await this.animateBoardReveal(nextPhase, newCards);
    if (this.destroyed) return;

    if (this.state.currentTurn === -1 || this.shouldAutoRunout()) {
      if (nextPhase === 'river') {
        await this.resolveShowdownAuthoritative(false);
      } else {
        await this.runOutBoardAuthoritative();
      }
      return;
    }

    this.promptCurrentTurn();
  }

  async runOutBoardAuthoritative() {
    while (!this.destroyed && this.state.communityCards.length < 5) {
      await wait(520);
      const nextMap = { preflop: 'flop', flop: 'turn', turn: 'river' };
      const nextPhase = nextMap[this.state.phase];
      if (!nextPhase) break;
      this.state.deck.shift();
      const dealCount = nextPhase === 'flop' ? 3 : 1;
      const newCards = [];
      for (let i = 0; i < dealCount; i++) {
        const card = this.state.deck.shift();
        if (card) {
          this.state.communityCards.push(card);
          newCards.push(card);
        }
      }
      this.state.phase = nextPhase;
      this.state.streetBets = Array(this.playerCount()).fill(0);
      this.state.currentBet = 0;
      this.state.currentTurn = -1;

      if (this.state.mode === 'host') {
        this.network.broadcast({
          type: 'pk-street',
          phase: nextPhase,
          newCards,
          communityCards: this.state.communityCards,
          currentTurn: -1,
        });
      }
      await this.animateBoardReveal(nextPhase, newCards);
    }

    if (!this.destroyed) {
      await wait(450);
      await this.resolveShowdownAuthoritative(false);
    }
  }

  async animateBoardReveal(phase, newCards) {
    this.state.busy = true;
    this.ui.clearActionBar();
    this.ui.setStatus(
      phase === 'flop' ? 'Dealing the Flop…' : phase === 'turn' ? 'Dealing the Turn…' : 'Dealing the River…'
    );
    this.updateHudAndPlates();

    for (const card of newCards) {
      if (this.destroyed) return;
      sound.playFlip();
      await wait(140);
    }
    this.renderCommunityBoard();
    this.updateHudAndPlates();
    await wait(240);
    this.state.busy = false;
  }

  async resolveShowdownAuthoritative(uncontested = false) {
    if (this.destroyed) return;
    this.state.phase = 'showdown';
    this.state.currentTurn = -1;
    this.state.busy = true;
    this.ui.clearActionBar();

    const foldedSet = new Set();
    this.state.folded.forEach((f, idx) => {
      if (f) foldedSet.add(idx);
    });

    const result = resolveShowdown({
      contributions: this.state.handContribs,
      foldedSeats: foldedSet,
      holeCardsBySeat: this.state.holeCards,
      communityCards: this.state.communityCards,
      dealerIndex: this.state.dealerSeat,
    });

    for (let s = 0; s < this.playerCount(); s++) {
      this.state.chips[s] += result.payouts[s];
      if (this.state.chips[s] <= 0) {
        this.state.busted[s] = true;
      }
    }

    // Collect revealed hole cards for all non-folded players (unless uncontested win by fold)
    const revealedHoles = uncontested
      ? null
      : this.state.holeCards.map((h, s) => (this.state.folded[s] ? null : h));

    const winCardIds = [];
    if (!uncontested) {
      for (const w of result.winners) {
        const bestFive = result.evals[w]?.bestFive || [];
        for (const c of bestFive) winCardIds.push(c.id);
      }
    }

    const activeRemaining = this.getActiveSeatIndices();
    const matchWinner = activeRemaining.length === 1 ? activeRemaining[0] : null;

    if (this.state.mode === 'host') {
      this.network.broadcast({
        type: 'pk-showdown',
        uncontested,
        revealedHoles,
        payouts: result.payouts,
        potResults: result.potResults,
        evalNames: result.evals.map((e) => e?.name || ''),
        winners: result.winners,
        winCardIds,
        chips: this.state.chips,
        busted: this.state.busted,
        startingHandChips: this.state.startingHandChips,
        matchWinner,
      });
    }

    await this.presentShowdown({
      uncontested,
      revealedHoles,
      payouts: result.payouts,
      potResults: result.potResults,
      evalNames: result.evals.map((e) => e?.name || ''),
      winners: result.winners,
      winCardIds,
      matchWinner,
    });
  }

  async presentShowdown({
    uncontested,
    revealedHoles,
    payouts,
    potResults,
    evalNames,
    winners,
    winCardIds,
    matchWinner,
  }) {
    if (this.destroyed) return;
    this.state.phase = 'showdown';
    this.state.busy = true;
    this.state.winningCardIds = new Set(winCardIds || []);

    if (!uncontested && revealedHoles) {
      this.state.showdownRevealed = true;
      for (let s = 0; s < this.playerCount(); s++) {
        if (revealedHoles[s]) this.state.holeCards[s] = revealedHoles[s];
      }
      sound.playFlip();
    }

    this.renderCommunityBoard();
    this.renderHands();
    this.updateHudAndPlates();

    const mainPot = potResults[0];
    const winnerNames = winners.map((s) => this.state.roster[s]?.name || `Seat ${s + 1}`).join(' & ');
    const winHandLabel = uncontested ? 'Everyone else folded' : mainPot?.handName || '';

    this.ui.setStatus(
      uncontested
        ? `${winnerNames} takes the pot ($${mainPot?.amount || 0})!`
        : `${winnerNames} wins with ${winHandLabel}!`
    );

    if (winners.includes(this.state.mySeat)) {
      sound.playVictory();
    } else {
      sound.playChip();
    }

    await wait(uncontested ? 1100 : 2100);
    if (this.destroyed) return;

    this.state.phase = matchWinner !== null ? 'match-end' : 'hand-end';
    this.state.busy = false;

    const me = this.state.mySeat;
    const rows = this.state.roster.map((r, s) => {
      const won = payouts[s] || 0;
      const contrib = this.state.handContribs[s] || 0;
      const net = won - contrib;
      const badge = this.state.busted[s]
        ? 'Out'
        : this.state.folded[s]
        ? 'Folded'
        : !uncontested && evalNames[s]
        ? evalNames[s]
        : winners.includes(s)
        ? 'Winner'
        : '';
      return {
        name: r.name,
        isSelf: s === me,
        badge,
        deltaText: net === 0 ? '' : net > 0 ? `+$${net}` : `-$${Math.abs(net)}`,
        deltaTone: net > 0 ? 'pos' : net < 0 ? 'neg' : 'neutral',
        totalText: `$${this.state.chips[s]}`,
      };
    });

    const potBreakdownHtml =
      potResults.length > 1
        ? `<div class="summary-bury-box">${potResults
            .map((p, i) => {
              const wn = p.winners.map((s) => this.state.roster[s]?.name).join(' & ');
              return `<div class="pot-line"><strong>${i === 0 ? 'Main Pot' : `Side Pot ${i}`} ($${p.amount}):</strong> ${wn}</div>`;
            })
            .join('')}</div>`
        : '';

    this.ui.pushScoreHistoryRow({
      handNumber: this.state.handNumber,
      detail: `Pot $${this.totalPot()}`,
      cells: this.state.roster.map((_, s) => {
        const net = (payouts[s] || 0) - (this.state.handContribs[s] || 0);
        return {
          delta: net === 0 ? '0' : net > 0 ? `+$${net}` : `-$${Math.abs(net)}`,
          deltaTone: net > 0 ? 'pos' : net < 0 ? 'neg' : 'neutral',
          total: `$${this.state.chips[s]}`,
        };
      }),
    });

    this.ui.showSummary({
      kicker: matchWinner !== null ? 'TABLE CHAMPION' : `HAND #${this.state.handNumber} COMPLETE`,
      title:
        matchWinner !== null
          ? matchWinner === me
            ? 'You Won the Table!'
            : `${this.state.roster[matchWinner]?.name} Wins the Table!`
          : `${winnerNames} Wins`,
      desc: winHandLabel,
      extraHtml: potBreakdownHtml,
      rows,
      canAdvance: this.isAuthoritative(),
      nextLabel: matchWinner !== null ? 'New Table (Reset Chips)' : 'Deal Next Hand',
      showBackLobby: matchWinner !== null,
      waitText:
        matchWinner !== null
          ? 'Waiting for host to start a new table…'
          : 'Waiting for host to deal the next hand…',
      onNext: async () => {
        if (this.state.phase === 'match-end') {
          this.state.chips = Array(this.playerCount()).fill(this.state.config.startingChips);
          this.state.busted = Array(this.playerCount()).fill(false);
          this.state.smallBlind = this.state.config.smallBlind;
          this.state.bigBlind = this.state.config.bigBlind;
          this.state.handNumber = 0;
          this.ui.resetScoreHistory();
        }
        await this.startNewHandAuthoritative();
      },
    });
  }

  showMatchWinner(seat) {
    this.state.phase = 'match-end';
    const name = this.state.roster[seat]?.name || 'Winner';
    sound.playVictory();
    this.ui.showSummary({
      kicker: 'TABLE CHAMPION',
      title: seat === this.state.mySeat ? 'You Won the Table!' : `${name} Wins!`,
      desc: 'Last player standing with all the chips.',
      rows: this.state.roster.map((r, s) => ({
        name: r.name,
        isSelf: s === this.state.mySeat,
        badge: s === seat ? 'Champion' : 'Out',
        totalText: `$${this.state.chips[s]}`,
      })),
      canAdvance: this.isAuthoritative(),
      nextLabel: 'New Table (Reset Chips)',
      showBackLobby: true,
      onNext: async () => {
        this.state.chips = Array(this.playerCount()).fill(this.state.config.startingChips);
        this.state.busted = Array(this.playerCount()).fill(false);
        this.state.smallBlind = this.state.config.smallBlind;
        this.state.bigBlind = this.state.config.bigBlind;
        this.state.handNumber = 0;
        await this.startNewHandAuthoritative();
      },
    });
  }

  // ==========================================================================
  // Multiplayer Handlers
  // ==========================================================================

  async handleHostMessage(fromSeat, msg) {
    if (this.destroyed || !msg?.type) return;
    if (msg.type === 'pk-action') {
      await this.applyActionAuthoritative(fromSeat, msg);
    } else if (msg.type === '__reconnected') {
      this.network.sendToSeat(fromSeat, {
        type: 'pk-sync',
        state: {
          handNumber: this.state.handNumber,
          dealerSeat: this.state.dealerSeat,
          sbSeat: this.state.sbSeat,
          bbSeat: this.state.bbSeat,
          smallBlind: this.state.smallBlind,
          bigBlind: this.state.bigBlind,
          phase: this.state.phase,
          chips: this.state.chips,
          busted: this.state.busted,
          folded: this.state.folded,
          allIn: this.state.allIn,
          streetBets: this.state.streetBets,
          handContribs: this.state.handContribs,
          currentBet: this.state.currentBet,
          minRaiseIncrement: this.state.minRaiseIncrement,
          currentTurn: this.state.currentTurn,
          communityCards: this.state.communityCards,
          yourHole: this.state.holeCards[fromSeat],
          holeCounts: this.state.holeCards.map((h) => h.length),
        },
      });
    }
  }

  async handleGuestMessage(msg) {
    if (this.destroyed || !msg?.type) return;
    const count = this.playerCount();

    if (msg.type === 'pk-deal') {
      this.state.handNumber = msg.handNumber;
      this.state.dealerSeat = msg.dealerSeat;
      this.state.sbSeat = msg.sbSeat;
      this.state.bbSeat = msg.bbSeat;
      this.state.smallBlind = msg.smallBlind;
      this.state.bigBlind = msg.bigBlind;
      this.state.chips = msg.chips;
      this.state.busted = msg.busted;
      this.state.folded = msg.folded;
      this.state.allIn = msg.allIn;
      this.state.streetBets = msg.streetBets;
      this.state.handContribs = msg.handContribs;
      this.state.currentBet = msg.currentBet;
      this.state.minRaiseIncrement = msg.minRaiseIncrement;
      this.state.currentTurn = msg.currentTurn;
      this.state.communityCards = [];
      this.state.showdownRevealed = false;
      this.state.winningCardIds = new Set();
      this.state.holeCards = Array.from({ length: count }, (_, s) =>
        s === this.state.mySeat
          ? msg.yourHole || []
          : msg.activeSeats.includes(s)
          ? [null, null]
          : []
      );

      await this.animateHoleDeal(msg.activeSeats);
      if (this.destroyed) return;
      this.state.phase = 'preflop';
      this.promptCurrentTurn();
    } else if (msg.type === 'pk-acted') {
      this.state.chips = msg.chips;
      this.state.folded = msg.folded;
      this.state.allIn = msg.allIn;
      this.state.streetBets = msg.streetBets;
      this.state.handContribs = msg.handContribs;
      this.state.currentBet = msg.currentBet;
      this.state.minRaiseIncrement = msg.minRaiseIncrement;
      this.state.busy = false;
      await this.animateActionFeedback(msg.seat, msg.action, msg.label, msg.addedChips);
      if (this.destroyed) return;
      this.state.currentTurn = typeof msg.nextTurn === 'number' ? msg.nextTurn : -1;
      if (this.state.currentTurn !== -1) {
        this.promptCurrentTurn();
      } else {
        this.ui.clearActionBar();
        this.updateHudAndPlates();
      }
    } else if (msg.type === 'pk-street') {
      this.state.phase = msg.phase;
      this.state.communityCards = msg.communityCards;
      this.state.streetBets = Array(count).fill(0);
      this.state.currentBet = 0;
      this.state.currentTurn = msg.currentTurn;
      await this.animateBoardReveal(msg.phase, msg.newCards);
      if (this.destroyed) return;
      if (this.state.currentTurn !== -1) {
        this.promptCurrentTurn();
      }
    } else if (msg.type === 'pk-showdown') {
      this.state.chips = msg.chips;
      this.state.busted = msg.busted;
      this.state.startingHandChips = msg.startingHandChips;
      await this.presentShowdown(msg);
    } else if (msg.type === 'pk-sync') {
      const s = msg.state;
      this.state.handNumber = s.handNumber;
      this.state.dealerSeat = s.dealerSeat;
      this.state.sbSeat = s.sbSeat;
      this.state.bbSeat = s.bbSeat;
      this.state.smallBlind = s.smallBlind;
      this.state.bigBlind = s.bigBlind;
      this.state.phase = s.phase;
      this.state.chips = s.chips;
      this.state.busted = s.busted;
      this.state.folded = s.folded;
      this.state.allIn = s.allIn;
      this.state.streetBets = s.streetBets;
      this.state.handContribs = s.handContribs;
      this.state.currentBet = s.currentBet;
      this.state.minRaiseIncrement = s.minRaiseIncrement;
      this.state.currentTurn = s.currentTurn;
      this.state.communityCards = s.communityCards;
      this.state.holeCards = s.holeCounts.map((len, seat) =>
        seat === this.state.mySeat ? s.yourHole || [] : Array.from({ length: len }, () => null)
      );
      this.state.busy = false;
      this.renderCommunityBoard();
      this.renderHands();
      this.promptCurrentTurn();
    }
  }
}
