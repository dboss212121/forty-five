import {
  SUIT_META,
  createSheepsheadDeck,
  shuffleDeck,
  getDealLayout,
  getCardPoints,
  sumCardPoints,
  isTrump,
  getEffectiveSuit,
  getCallablePartners,
  getLegalPlays,
  determineTrickWinner,
  sortHand,
  getTrumpHierarchyLabels,
  scoreSheepsheadHand,
  cardLabel,
} from './rules.js';
import {
  chooseAiPick,
  chooseAiBury,
  chooseAiPartnerCall,
  chooseAiCard,
} from './ai.js';
import { getSheepsheadAdvice } from './assist.js';
import { createCardElement } from '../../core/cards.js';
import { flyCard, getRelativeRect, wait } from '../../core/animator.js';
import { sound } from '../../core/audio.js';

export class SheepsheadController {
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
        playerCount: 5,
        partnerMode: 'called-ace',
        noPickerMode: 'leaster',
        doubleOnBump: true,
        spitz: false,
      },
      scores: [], // running zero-sum game points per seat
      dealerIndex: 0,
      handNumber: 0,
      multiplier: 1, // >1 after Doublers

      phase: 'idle', // 'idle' | 'dealing' | 'picking' | 'burying' | 'calling' | 'playing' | 'resolving' | 'hand-end'
      hands: [],
      blind: [],
      buried: [],
      pickTurnOffset: 0, // 0..playerCount-1 clockwise from left of dealer
      currentTurn: 0,

      pickerIndex: null,
      partnerIndex: null, // Authoritative on host; on guest, only populated once known (either if I am partner or revealed)
      partnerCardId: null, // e.g. 'AS' or 'JD'
      calledSuit: null, // 'C' | 'S' | 'H' | null
      calledSuitLed: false,
      partnerRevealed: false,
      isLeaster: false,
      wentAlone: false,

      selectedBuryIds: [],
      trick: [],
      tricksWon: [],
      cardPointsWon: [],
      tricksCompleted: 0,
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

  destroy() {
    this.destroyed = true;
    this.ui.clearTable();
    this.ui.hideSummary();
  }

  isTrumpEmbossEnabled() {
    return Boolean(this.state.config.visualFlair && this.state.config.trumpEmboss);
  }

  updateLiveConfig(cfg) {
    if (!cfg) return;
    if (typeof cfg.visualFlair === 'boolean') {
      this.state.config.visualFlair = cfg.visualFlair;
    }
    if (typeof cfg.trumpEmboss === 'boolean') {
      this.state.config.trumpEmboss = cfg.trumpEmboss;
    }
    if (typeof cfg.scoreHistoryInHand === 'boolean') {
      this.state.config.scoreHistoryInHand = cfg.scoreHistoryInHand;
      this.ui.setAllowScoreHistoryInHand(cfg.scoreHistoryInHand);
    }
    this.ui.setTrumpEmboss('D', { enabled: this.isTrumpEmbossEnabled() });
  }

  async startMatch({ mode, mySeat, roster, config, roomCode = null }) {
    this.state.mode = mode;
    this.state.mySeat = mySeat;
    this.state.roster = roster;
    this.state.config = {
      playerCount: roster.length,
      partnerMode: config.partnerMode || 'called-ace',
      noPickerMode: config.noPickerMode || 'leaster',
      doubleOnBump: config.doubleOnBump !== false,
      spitz: Boolean(config.spitz),
      scoreHistoryInHand: config.scoreHistoryInHand !== false,
      visualFlair: config.visualFlair !== false,
      trumpEmboss: config.trumpEmboss !== false,
    };
    this.state.scores = Array(roster.length).fill(0);
    this.state.dealerIndex = 0;
    this.state.handNumber = 0;
    this.state.multiplier = 1;

    const pTag = `${roster.length}P • ${this.state.config.partnerMode === 'jack-diamonds' && roster.length === 5 ? 'J♦' : roster.length === 5 ? 'Call Ace' : 'Cut-Throat'}`;
    this.ui.setGameHeader({
      title: this.gameMeta.shortTitle,
      suitIcon: this.gameMeta.suitIcon,
      modeText: mode === 'solo' ? `Solo • ${pTag}` : `Table ${roomCode} • ${pTag}`,
      arenaMode: 'trick',
      backLabel: this.gameMeta.backLabel,
      rulesHtml: this.gameMeta.rulesHtml,
    });

    this.ui.buildSeats({
      seatCount: roster.length,
      mySeat,
      names: roster.map((r) => r.name),
      isPoker: false,
    });

    this.ui.configureScoreHistory({
      columns: roster.map((r) => r.name),
      allowInHand: this.state.config.scoreHistoryInHand,
    });

    this.ui.dom.trumpPedestal.classList.remove('hidden');
    this.ui.hideSummary();
    this.renderTrumpCheatSheet();
    this.updateHudAndPlates();

    if (this.isAuthoritative()) {
      await this.startNewHandAuthoritative();
    }
  }

  renderTrumpCheatSheet() {
    const spitz = this.state.config.spitz;
    this.ui.setTrumpEmboss('D', { enabled: this.isTrumpEmbossEnabled() });
    this.ui.renderTrumpOrderStrip({
      heading: spitz ? 'TRUMP (SPITZ ON)' : '14 TRUMPS',
      labels: getTrumpHierarchyLabels({ spitz }),
      footnote: 'Pts: A=11 • 10=10 • K=4 • Q=3 • J=2',
      topHighlightCount: 4,
    });
  }

  formatSigned(n) {
    return n > 0 ? `+${n}` : String(n);
  }

  updateHudAndPlates() {
    const me = this.state.mySeat;
    const count = this.playerCount();
    const myScore = this.state.scores[me] || 0;

    let centerInfo = `Hand #${this.state.handNumber || 1}`;
    if (this.state.isLeaster) {
      centerInfo = 'LEASTER';
    } else if (this.state.pickerIndex !== null) {
      const pName = this.state.roster[this.state.pickerIndex]?.name || 'Picker';
      if (this.state.wentAlone) {
        centerInfo = `${pName} Alone`;
      } else if (this.state.partnerCardId) {
        const suit = this.state.partnerCardId.slice(-1);
        const rank = this.state.partnerCardId.slice(0, -1);
        centerInfo = `Call ${rank}${SUIT_META[suit].symbol}`;
      } else {
        centerInfo = `Picker: ${pName}`;
      }
    }

    const multBadge = this.state.multiplier > 1 ? ` • ${this.state.multiplier}×` : '';

    this.ui.setScoreboardHtml(`
      <div class="score-side score-self">
        <span class="score-name">Score</span>
        <span class="score-value">${this.formatSigned(myScore)}</span>
      </div>
      <div class="score-divider">
        <span class="score-target">${centerInfo}${multBadge}</span>
        <span class="score-tricks">Tricks ${this.state.tricksWon[me] || 0} • ${this.state.cardPointsWon[me] || 0} pts</span>
      </div>
    `);

    const showDealer = this.state.phase !== 'idle';
    for (let s = 0; s < count; s++) {
      const isTurn =
        (this.state.phase === 'picking' ||
          this.state.phase === 'burying' ||
          this.state.phase === 'calling' ||
          this.state.phase === 'playing') &&
        this.state.currentTurn === s;

      let roleText = '';
      let roleTone = 'gold';
      if (this.state.isLeaster) {
        roleText = '';
      } else if (this.state.pickerIndex === s) {
        roleText = this.state.wentAlone ? 'ALONE' : 'PICKER';
        roleTone = 'gold';
      } else if (
        this.state.partnerIndex === s &&
        (this.state.partnerRevealed || s === me)
      ) {
        roleText = this.state.partnerRevealed ? 'PARTNER' : 'SECRET';
        roleTone = 'emerald';
      }

      const t = this.state.tricksWon[s] || 0;
      const pts = this.state.cardPointsWon[s] || 0;
      this.ui.updateSeatPlate({
        seatIndex: s,
        mySeat: me,
        name: this.state.roster[s]?.name || `Seat ${s + 1}`,
        subText: `${t}T • ${pts}p`,
        scoreText: this.formatSigned(this.state.scores[s] || 0),
        isDealer: showDealer && this.state.dealerIndex === s,
        isActiveTurn: isTurn,
        roleText,
        roleTone,
      });
    }

    // Subtle self helper if secret partner
    if (!this.state.isLeaster && this.state.partnerIndex === me && !this.state.partnerRevealed && this.state.phase === 'playing') {
      const pName = this.state.roster[this.state.pickerIndex]?.name || 'Picker';
      this.ui.setSelfHelper(`Secret Partner with ${pName} — Help win 61+ pts!`);
    } else if (this.state.isLeaster && this.state.phase === 'playing') {
      this.ui.setSelfHelper('Leaster: Take the fewest card points (must win ≥1 trick)');
    } else {
      this.ui.setSelfHelper('');
    }
  }

  renderBlindPedestal() {
    this.ui.dom.trumpCardSlot.innerHTML = '';
    const blindCount = this.state.blind.length || this.state.buried.length;
    if (blindCount > 0) {
      const el = createCardElement(null, { faceUp: false });
      this.ui.dom.trumpCardSlot.appendChild(el);
    }

    if (this.state.isLeaster) {
      this.ui.dom.trumpBadgeLabel.textContent = 'BLIND';
      this.ui.dom.trumpBadgeSuit.textContent = 'LAST';
      this.ui.dom.trumpBadgeSuit.classList.remove('is-red');
      this.ui.dom.trumpBadge.classList.remove('hidden');
    } else if (this.state.buried.length > 0) {
      this.ui.dom.trumpBadgeLabel.textContent = 'BURIED';
      this.ui.dom.trumpBadgeSuit.textContent = String(this.state.buried.length);
      this.ui.dom.trumpBadgeSuit.classList.remove('is-red');
      this.ui.dom.trumpBadge.classList.remove('hidden');
    } else if (this.state.blind.length > 0) {
      this.ui.dom.trumpBadgeLabel.textContent = 'BLIND';
      this.ui.dom.trumpBadgeSuit.textContent = String(this.state.blind.length);
      this.ui.dom.trumpBadgeSuit.classList.remove('is-red');
      this.ui.dom.trumpBadge.classList.remove('hidden');
    } else {
      this.ui.dom.trumpBadge.classList.add('hidden');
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

    // Opponent hands (face-down)
    for (let s = 0; s < count; s++) {
      if (s === me) continue;
      this.ui.renderOpponentCards(s, this.state.hands[s] || [], { faceUp: false });
    }

    // Self hand
    const myCards = this.state.hands[me] || [];
    const leadCard = this.state.trick.length > 0 ? this.state.trick[0].card : null;
    const isMyPlay = this.state.phase === 'playing' && this.state.currentTurn === me && !this.state.busy;
    const isMyBury = this.state.phase === 'burying' && this.state.currentTurn === me && !this.state.busy;

    const legalIds = new Set(
      isMyPlay
        ? getLegalPlays(myCards, leadCard, {
            calledCardId: this.state.partnerCardId,
            calledSuit: this.state.calledSuit,
            calledSuitLed: this.state.calledSuitLed,
            isPicker: this.state.pickerIndex === me,
            isPartner: this.state.partnerIndex === me,
          }).map((c) => c.id)
        : []
    );

    const selfHand = this.ui.dom.selfHand;
    selfHand.innerHTML = '';
    selfHand.dataset.cardCount = String(myCards.length);
    selfHand.dataset.selecting = isMyBury ? 'true' : 'false';

    const fanSpread = myCards.length >= 9 ? 2.4 : myCards.length >= 7 ? 3.2 : 4.2;

    myCards.forEach((card, idx) => {
      const cardTrump = isTrump(card);
      const pts = getCardPoints(card);
      const el = createCardElement(card, {
        faceUp: true,
        isTrump: cardTrump,
        trumpTitle: `Trump${pts ? ` • ${pts} pts` : ''}`,
      });
      const mid = (myCards.length - 1) / 2;
      const offset = idx - mid;
      el.style.setProperty('--card-idx', String(idx));
      el.style.setProperty('--fan-rot', `${offset * fanSpread}deg`);
      el.style.setProperty('--fan-y', `${Math.abs(offset) * 3.5}px`);

      if (isMyPlay) {
        if (legalIds.has(card.id)) {
          el.classList.add('is-playable');
          el.addEventListener('click', () => this.handleSelfCardClick(card, el));
        } else {
          el.classList.add('is-unplayable');
        }
      } else if (isMyBury) {
        el.classList.add('is-playable');
        if (this.state.selectedBuryIds.includes(card.id)) {
          el.classList.add('is-selected-rob');
          const chk = document.createElement('span');
          chk.className = 'select-check-tag';
          chk.textContent = '✓';
          el.appendChild(chk);
        }
        el.addEventListener('click', () => this.toggleBuryCard(card.id));
      }

      selfHand.appendChild(el);
    });
    this.refreshAssist();
  }

  refreshAssist() {
    if (this.destroyed || !this.ui.assistEnabled) {
      this.ui.clearAssist();
      return;
    }
    const me = this.state.mySeat;
    const isMyTurn =
      !this.state.busy &&
      this.state.currentTurn === me &&
      ['picking', 'burying', 'calling', 'playing'].includes(this.state.phase);

    if (!isMyTurn) {
      this.ui.clearAssist();
      return;
    }

    const advice = getSheepsheadAdvice({
      phase: this.state.phase,
      hand: this.state.hands[me],
      trick: this.state.trick,
      mySeat: me,
      pickerIndex: this.state.pickerIndex,
      partnerIndex: this.state.partnerIndex,
      partnerRevealed: this.state.partnerRevealed,
      partnerCardId: this.state.partnerCardId,
      calledSuit: this.state.calledSuit,
      calledSuitLed: this.state.calledSuitLed,
      isLeaster: this.state.isLeaster,
      pickTurnOffset: this.state.pickTurnOffset,
      playerCount: this.playerCount(),
      partnerMode: this.state.config.partnerMode,
      noPickerMode: this.state.config.noPickerMode,
      spitz: this.state.config.spitz,
      isMyTurn,
    });
    this.ui.renderAssist(advice);
  }

  renderTrickSlots(winnerSeat = null) {
    for (let s = 0; s < this.playerCount(); s++) {
      const slot = this.ui.getTrickSlotEl(s);
      slot.innerHTML = '';
      slot.classList.remove('is-winner');
    }

    for (const play of this.state.trick) {
      const slot = this.ui.getTrickSlotEl(play.playerIndex);
      const el = createCardElement(play.card, {
        faceUp: true,
        isTrump: isTrump(play.card),
      });
      slot.appendChild(el);
      if (winnerSeat !== null && play.playerIndex === winnerSeat) {
        slot.classList.add('is-winner');
      }
    }
  }

  // ==========================================================================
  // Hand Lifecycle (Authoritative)
  // ==========================================================================

  async startNewHandAuthoritative({ keepDealer = false, keepMultiplier = false } = {}) {
    if (this.destroyed) return;
    const count = this.playerCount();
    if (!keepDealer) {
      this.state.handNumber += 1;
      if (this.state.handNumber > 1) {
        this.state.dealerIndex = (this.state.dealerIndex + 1) % count;
      }
    }
    if (!keepMultiplier) {
      this.state.multiplier = 1;
    }

    const deck = shuffleDeck(createSheepsheadDeck());
    const { handSize, blindSize } = getDealLayout(count);
    const dealt = Array.from({ length: count }, () => []);
    const blind = [];

    let cursor = 0;
    const startSeat = (this.state.dealerIndex + 1) % count;
    // Deal first half, blind in middle, second half
    const firstPacket = Math.ceil(handSize / 2);
    const secondPacket = handSize - firstPacket;
    for (let offset = 0; offset < count; offset++) {
      const s = (startSeat + offset) % count;
      for (let i = 0; i < firstPacket; i++) dealt[s].push(deck[cursor++]);
    }
    for (let i = 0; i < blindSize; i++) blind.push(deck[cursor++]);
    for (let offset = 0; offset < count; offset++) {
      const s = (startSeat + offset) % count;
      for (let i = 0; i < secondPacket; i++) dealt[s].push(deck[cursor++]);
    }

    for (let s = 0; s < count; s++) {
      dealt[s] = sortHand(dealt[s], { spitz: this.state.config.spitz });
    }

    if (this.state.mode === 'host') {
      for (let s = 1; s < count; s++) {
        if (this.isSeatBot(s)) continue;
        this.network.sendToSeat(s, {
          type: 'sh-deal',
          handNumber: this.state.handNumber,
          dealerIndex: this.state.dealerIndex,
          multiplier: this.state.multiplier,
          scores: this.state.scores,
          yourHand: dealt[s],
          handSize,
          blindSize,
        });
      }
    }

    await this.runDealSequence({
      hands: dealt,
      blind,
      handSize,
      blindSize,
    });
  }

  async runDealSequence({ hands, blind, handSize, blindSize }) {
    if (this.destroyed) return;
    const count = this.playerCount();
    this.state.busy = true;
    this.state.phase = 'dealing';
    this.state.hands = Array.from({ length: count }, () => []);
    this.state.blind = [];
    this.state.buried = [];
    this.state.pickerIndex = null;
    this.state.partnerIndex = null;
    this.state.partnerCardId = null;
    this.state.calledSuit = null;
    this.state.calledSuitLed = false;
    this.state.partnerRevealed = false;
    this.state.isLeaster = false;
    this.state.wentAlone = false;
    this.state.selectedBuryIds = [];
    this.state.trick = [];
    this.state.tricksWon = Array(count).fill(0);
    this.state.cardPointsWon = Array(count).fill(0);
    this.state.tricksCompleted = 0;

    this.ui.hideSummary();
    this.ui.clearTable();
    this.renderTrumpCheatSheet();
    this.updateHudAndPlates();
    this.ui.setStatus(
      this.state.multiplier > 1
        ? `Doubler (${this.state.multiplier}×) — Dealing Hand #${this.state.handNumber}…`
        : `Dealing Hand #${this.state.handNumber}…`
    );

    const deckRect = getRelativeRect(this.ui.dom.deckStack, this.ui.dom.fxLayer);
    const blindRect = getRelativeRect(this.ui.dom.trumpCardSlot, this.ui.dom.fxLayer);
    const startSeat = (this.state.dealerIndex + 1) % count;

    // Fast, crisp 2-round dealing animation keeping cards at exact deck size
    const rounds = [Math.ceil(handSize / 2), Math.floor(handSize / 2)];
    const dealtCounts = Array(count).fill(0);

    for (let r = 0; r < rounds.length; r++) {
      const pktSize = rounds[r];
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
        for (let k = 0; k < pktSize; k++) {
          const card = hands[seat][dealtCounts[seat]++] || null;
          this.state.hands[seat].push(card);
        }
        if (isMe) {
          this.state.hands[seat] = sortHand(this.state.hands[seat], { spitz: this.state.config.spitz });
        }
        this.renderHands();
      }

      if (r === 0) {
        sound.playDeal();
        await flyCard({
          fxLayer: this.ui.dom.fxLayer,
          card: null,
          fromRect: deckRect,
          toRect: blindRect,
          startFaceUp: false,
          endFaceUp: false,
          duration: 260,
          arcLift: 18,
          cardWidth: deckRect.width,
          cardHeight: deckRect.height,
          keepScale: true,
        });
        if (this.destroyed) return;
        this.state.blind = blind.slice(0, blindSize);
        this.renderBlindPedestal();
      }
    }

    await wait(200);
    if (this.destroyed) return;

    this.state.busy = false;
    this.state.phase = 'picking';
    this.state.pickTurnOffset = 0;
    this.state.currentTurn = (this.state.dealerIndex + 1) % count;
    this.enterPickingTurn();
  }

  // ==========================================================================
  // Picking Phase
  // ==========================================================================

  enterPickingTurn() {
    if (this.destroyed) return;
    const seat = this.state.currentTurn;
    const count = this.playerCount();
    const isLastSeat = this.state.pickTurnOffset === count - 1;
    const forced = isLastSeat && this.state.config.noPickerMode === 'forced-pick';

    this.updateHudAndPlates();
    this.renderHands();

    if (seat === this.state.mySeat) {
      const blindSize = this.state.blind.length;
      this.ui.setStatus(
        forced
          ? `Everyone passed — Dealer must pick the ${blindSize}-card blind!`
          : `Pick up the ${blindSize}-card blind or Pass?`
      );
      const wrap = document.createElement('div');
      wrap.className = 'rob-bar';
      wrap.innerHTML = `
        <span class="rob-prompt">${forced ? 'Forced Pick — Take the Blind' : `Take the ${blindSize}-card blind?`}</span>
        <div class="rob-actions">
          <button class="btn btn-gold btn-sm" id="sh-btn-pick" data-assist-action="pick" type="button">Pick Blind</button>
          ${forced ? '' : '<button class="btn btn-ghost btn-sm" id="sh-btn-pass" data-assist-action="pass" type="button">Pass</button>'}
        </div>
      `;
      wrap.querySelector('#sh-btn-pick').addEventListener('click', () => this.submitPickDecision(true));
      const passBtn = wrap.querySelector('#sh-btn-pass');
      if (passBtn) passBtn.addEventListener('click', () => this.submitPickDecision(false));
      this.ui.setActionBar(wrap);
      this.refreshAssist();
    } else {
      this.ui.clearActionBar();
      const name = this.state.roster[seat]?.name || `Seat ${seat + 1}`;
      this.ui.setStatus(`Waiting for ${name} to Pick or Pass…`);

      if (this.isAuthoritative() && this.isSeatBot(seat)) {
        setTimeout(async () => {
          if (this.destroyed || this.state.phase !== 'picking' || this.state.currentTurn !== seat) return;
          const shouldPick =
            forced ||
            chooseAiPick(this.state.hands[seat], {
              seatOffsetFromLeft: this.state.pickTurnOffset,
              playerCount: count,
              spitz: this.state.config.spitz,
            });
          await this.resolvePickAuthoritative(seat, shouldPick);
        }, 620);
      }
    }
  }

  async submitPickDecision(pick) {
    if (this.state.busy || this.state.phase !== 'picking' || this.state.currentTurn !== this.state.mySeat) {
      return;
    }
    this.ui.clearActionBar();
    if (this.isAuthoritative()) {
      await this.resolvePickAuthoritative(this.state.mySeat, pick);
    } else {
      this.state.busy = true;
      this.network.sendToHost({ type: 'sh-pick', pick });
    }
  }

  async resolvePickAuthoritative(seat, pick) {
    if (this.destroyed || this.state.phase !== 'picking' || this.state.currentTurn !== seat) return;

    if (pick) {
      const pickedBlind = this.state.blind.slice();
      this.state.pickerIndex = seat;
      this.state.hands[seat] = sortHand([...this.state.hands[seat], ...pickedBlind], {
        spitz: this.state.config.spitz,
      });
      this.state.blind = [];

      if (this.state.mode === 'host') {
        for (let s = 1; s < this.playerCount(); s++) {
          if (this.isSeatBot(s)) continue;
          this.network.sendToSeat(s, {
            type: 'sh-picked',
            pickerIndex: seat,
            yourNewHand: s === seat ? this.state.hands[seat] : null,
            blindCount: pickedBlind.length,
          });
        }
      }

      await this.animatePickedBlind(seat, pickedBlind.length);
      if (this.destroyed) return;
      this.enterBuryPhase();
    } else {
      if (this.state.mode === 'host') {
        this.network.broadcast({ type: 'sh-passed', seat });
      }
      await this.handlePassEvent(seat);
    }
  }

  async handlePassEvent(seat) {
    if (this.destroyed) return;
    const pName = this.state.roster[seat]?.name || `Seat ${seat + 1}`;
    if (seat !== this.state.mySeat) {
      this.ui.showSeatBubble(seat, 'Pass', 'neutral', 1800);
    }
    this.ui.setStatus(`${pName} passed.`);
    sound.playFold();
    await wait(360);
    if (this.destroyed) return;

    this.state.pickTurnOffset += 1;
    const count = this.playerCount();

    if (this.state.pickTurnOffset >= count) {
      // Everyone passed!
      if (this.state.config.noPickerMode === 'doubler') {
        this.ui.setStatus('Everyone passed — Doubler! Redealing at 2× stakes…');
        await wait(1100);
        if (this.destroyed) return;
        if (this.isAuthoritative()) {
          this.state.multiplier *= 2;
          await this.startNewHandAuthoritative({ keepDealer: true, keepMultiplier: true });
        }
        return;
      }

      // Default: Leaster!
      this.state.isLeaster = true;
      this.ui.setStatus('Everyone passed — Leaster! Lowest points (with ≥1 trick) wins.');
      this.renderBlindPedestal();
      await wait(950);
      if (this.destroyed) return;
      this.beginPlayingPhase();
      return;
    }

    this.state.currentTurn = (this.state.currentTurn + 1) % count;
    this.enterPickingTurn();
  }

  async animatePickedBlind(pickerSeat, blindCount) {
    this.state.busy = true;
    const pName = this.state.roster[pickerSeat]?.name || 'Picker';
    this.ui.setStatus(`${pName} picked up the blind!`);
    if (pickerSeat !== this.state.mySeat) {
      this.ui.showSeatBubble(pickerSeat, 'Picked!', 'gold', 2400);
    }
    sound.playRob();

    const blindRect = getRelativeRect(this.ui.dom.trumpCardSlot, this.ui.dom.fxLayer);
    const targetRect = this.ui.getSeatTargetRect(pickerSeat, this.state.mySeat);
    this.renderBlindPedestal();

    for (let i = 0; i < blindCount; i++) {
      flyCard({
        fxLayer: this.ui.dom.fxLayer,
        card: null,
        fromRect: blindRect,
        toRect: targetRect,
        startFaceUp: false,
        endFaceUp: false,
        duration: 320,
        arcLift: 20,
        cardWidth: blindRect.width,
        cardHeight: blindRect.height,
        keepScale: true,
      });
      await wait(90);
    }
    await wait(240);
    if (this.destroyed) return;
    this.renderHands();
    this.state.busy = false;
  }

  // ==========================================================================
  // Bury Phase & Partner Selection
  // ==========================================================================

  enterBuryPhase() {
    if (this.destroyed) return;
    const picker = this.state.pickerIndex;
    const { blindSize } = getDealLayout(this.playerCount());

    this.state.phase = 'burying';
    this.state.currentTurn = picker;
    this.state.selectedBuryIds = [];
    this.updateHudAndPlates();
    this.renderHands();

    if (picker === this.state.mySeat) {
      this.ui.setStatus(`Select ${blindSize} cards to bury face-down (their points count for you!).`);
      this.renderBuryBar();
    } else {
      const pName = this.state.roster[picker]?.name || 'Picker';
      this.ui.setStatus(`${pName} is choosing ${blindSize} cards to bury…`);
      if (this.isAuthoritative() && this.isSeatBot(picker)) {
        setTimeout(async () => {
          if (this.destroyed || this.state.phase !== 'burying') return;
          const buriedCards = chooseAiBury(this.state.hands[picker], {
            buryCount: blindSize,
            partnerMode: this.state.config.partnerMode,
            playerCount: this.playerCount(),
            spitz: this.state.config.spitz,
          });
          await this.resolveBuryAuthoritative(picker, buriedCards.map((c) => c.id));
        }, 850);
      }
    }
  }

  toggleBuryCard(cardId) {
    const { blindSize } = getDealLayout(this.playerCount());
    const idx = this.state.selectedBuryIds.indexOf(cardId);
    if (idx !== -1) {
      this.state.selectedBuryIds.splice(idx, 1);
    } else if (this.state.selectedBuryIds.length < blindSize) {
      this.state.selectedBuryIds.push(cardId);
    }
    this.renderHands();
    this.renderBuryBar();
  }

  renderBuryBar() {
    const { blindSize } = getDealLayout(this.playerCount());
    const selCount = this.state.selectedBuryIds.length;
    const selCards = this.state.hands[this.state.mySeat].filter((c) =>
      this.state.selectedBuryIds.includes(c.id)
    );
    const pts = sumCardPoints(selCards);

    const wrap = document.createElement('div');
    wrap.className = 'rob-bar';
    wrap.innerHTML = `
      <span class="rob-prompt">Bury ${selCount}/${blindSize} cards${selCount > 0 ? ` (${pts} pts)` : ''}</span>
      <div class="rob-actions">
        <button class="btn btn-gold btn-sm" id="sh-confirm-bury" type="button" ${selCount === blindSize ? '' : 'disabled'}>
          Bury ${blindSize} Cards
        </button>
      </div>
    `;
    wrap.querySelector('#sh-confirm-bury').addEventListener('click', () => this.submitBury());
    this.ui.setActionBar(wrap);
  }

  async submitBury() {
    const { blindSize } = getDealLayout(this.playerCount());
    if (this.state.busy || this.state.selectedBuryIds.length !== blindSize) return;
    const buryIds = this.state.selectedBuryIds.slice();
    this.state.selectedBuryIds = [];
    this.ui.clearActionBar();

    if (this.isAuthoritative()) {
      await this.resolveBuryAuthoritative(this.state.mySeat, buryIds);
    } else {
      this.state.busy = true;
      this.network.sendToHost({ type: 'sh-bury', cardIds: buryIds });
    }
  }

  async resolveBuryAuthoritative(seat, cardIds) {
    if (this.destroyed || this.state.phase !== 'burying' || seat !== this.state.pickerIndex) return;
    const { blindSize } = getDealLayout(this.playerCount());
    if (!Array.isArray(cardIds) || cardIds.length !== blindSize) return;

    const hand = this.state.hands[seat];
    const buried = [];
    for (const id of cardIds) {
      const idx = hand.findIndex((c) => c.id === id);
      if (idx === -1) return;
      buried.push(hand.splice(idx, 1)[0]);
    }
    this.state.buried = buried;
    this.state.hands[seat] = sortHand(hand, { spitz: this.state.config.spitz });

    if (this.state.mode === 'host') {
      for (let s = 1; s < this.playerCount(); s++) {
        if (this.isSeatBot(s)) continue;
        this.network.sendToSeat(s, {
          type: 'sh-buried',
          pickerIndex: seat,
          buryCount: buried.length,
          yourNewHand: s === seat ? this.state.hands[seat] : null,
        });
      }
    }

    await this.animateBury(seat, buried.length);
    if (this.destroyed) return;

    // Partner setup!
    if (this.playerCount() === 5) {
      if (this.state.config.partnerMode === 'jack-diamonds') {
        // Automatic secret partner: whoever holds J♦ (or picker goes alone if holding J♦)
        let partnerSeat = null;
        for (let s = 0; s < 5; s++) {
          if (this.state.hands[s].some((c) => c.id === 'JD')) {
            partnerSeat = s;
            break;
          }
        }
        const wentAlone = partnerSeat === null || partnerSeat === seat;
        await this.finalizePartnerAuthoritative({
          partnerSeat: wentAlone ? null : partnerSeat,
          partnerCardId: wentAlone ? null : 'JD',
          calledSuit: null,
          wentAlone,
          announcement: wentAlone
            ? `${this.state.roster[seat]?.name} holds J♦ and goes ALONE!`
            : `Jack of ♦ (J♦) is the secret partner!`,
        });
      } else {
        this.enterCallPartnerPhase();
      }
    } else {
      // 3-handed or 4-handed cut-throat
      await this.finalizePartnerAuthoritative({
        partnerSeat: null,
        partnerCardId: null,
        calledSuit: null,
        wentAlone: true,
        announcement: `${this.state.roster[seat]?.name} plays against the table!`,
      });
    }
  }

  async animateBury(pickerSeat, buryCount) {
    this.state.busy = true;
    const fromRect = this.ui.getSeatTargetRect(pickerSeat, this.state.mySeat);
    const blindRect = getRelativeRect(this.ui.dom.trumpCardSlot, this.ui.dom.fxLayer);
    sound.playCard();

    for (let i = 0; i < buryCount; i++) {
      flyCard({
        fxLayer: this.ui.dom.fxLayer,
        card: null,
        fromRect,
        toRect: blindRect,
        startFaceUp: false,
        endFaceUp: false,
        duration: 300,
        arcLift: 18,
        cardWidth: blindRect.width,
        cardHeight: blindRect.height,
        keepScale: true,
      });
      await wait(80);
    }
    await wait(200);
    if (this.destroyed) return;
    if (!this.isAuthoritative()) {
      this.state.buried = Array.from({ length: buryCount }, () => null);
    }
    this.renderBlindPedestal();
    this.renderHands();
    this.state.busy = false;
  }

  enterCallPartnerPhase() {
    if (this.destroyed) return;
    const picker = this.state.pickerIndex;
    this.state.phase = 'calling';
    this.state.currentTurn = picker;
    this.updateHudAndPlates();
    this.renderHands();

    if (picker === this.state.mySeat) {
      const options = getCallablePartners(this.state.hands[picker]);
      this.ui.setStatus('Call a fail Ace for your secret partner, or Go Alone!');
      const wrap = document.createElement('div');
      wrap.className = 'rob-bar call-partner-bar';
      wrap.innerHTML = `
        <span class="rob-prompt">Call Partner:</span>
        <div class="rob-actions call-actions">
          ${options
            .map(
              (o, i) => `
            <button class="btn ${o.type === 'alone' ? 'btn-ghost' : 'btn-gold'} btn-sm" data-opt-idx="${i}" data-assist-action="${o.type === 'alone' ? 'alone' : o.cardId}" type="button">
              ${o.type === 'alone' ? 'Go Alone' : `${o.rank}${SUIT_META[o.suit].symbol}`}
            </button>
          `
            )
            .join('')}
        </div>
      `;
      wrap.querySelectorAll('button').forEach((btn) => {
        btn.addEventListener('click', () => {
          const opt = options[Number(btn.dataset.optIdx)];
          this.submitPartnerCall(opt);
        });
      });
      this.ui.setActionBar(wrap);
      this.refreshAssist();
    } else {
      const pName = this.state.roster[picker]?.name || 'Picker';
      this.ui.setStatus(`${pName} is calling a partner…`);
      if (this.isAuthoritative() && this.isSeatBot(picker)) {
        setTimeout(async () => {
          if (this.destroyed || this.state.phase !== 'calling') return;
          const opt = chooseAiPartnerCall(this.state.hands[picker], { spitz: this.state.config.spitz });
          await this.resolvePartnerCallAuthoritative(picker, opt);
        }, 700);
      }
    }
  }

  async submitPartnerCall(opt) {
    if (this.state.busy) return;
    this.ui.clearActionBar();
    if (this.isAuthoritative()) {
      await this.resolvePartnerCallAuthoritative(this.state.mySeat, opt);
    } else {
      this.state.busy = true;
      this.network.sendToHost({ type: 'sh-call', option: opt });
    }
  }

  async resolvePartnerCallAuthoritative(pickerSeat, opt) {
    if (this.destroyed || this.state.phase !== 'calling' || pickerSeat !== this.state.pickerIndex) return;
    const pName = this.state.roster[pickerSeat]?.name || 'Picker';

    if (!opt || opt.type === 'alone') {
      await this.finalizePartnerAuthoritative({
        partnerSeat: null,
        partnerCardId: null,
        calledSuit: null,
        wentAlone: true,
        announcement: `${pName} is GOING ALONE (1 vs 4)!`,
      });
      return;
    }

    let partnerSeat = null;
    for (let s = 0; s < this.playerCount(); s++) {
      if (this.state.hands[s].some((c) => c.id === opt.cardId)) {
        partnerSeat = s;
        break;
      }
    }
    const sym = SUIT_META[opt.suit].symbol;
    await this.finalizePartnerAuthoritative({
      partnerSeat: partnerSeat === pickerSeat ? null : partnerSeat,
      partnerCardId: opt.cardId,
      calledSuit: opt.suit,
      wentAlone: partnerSeat === pickerSeat,
      announcement: `${pName} called ${opt.rank}${sym} (${SUIT_META[opt.suit].name})!`,
    });
  }

  async finalizePartnerAuthoritative({ partnerSeat, partnerCardId, calledSuit, wentAlone, announcement }) {
    this.state.partnerIndex = partnerSeat;
    this.state.partnerCardId = partnerCardId;
    this.state.calledSuit = calledSuit;
    this.state.wentAlone = wentAlone;
    this.state.partnerRevealed = false;

    if (this.state.mode === 'host') {
      // Only tell each guest whether THEY personally are the secret partner!
      for (let s = 1; s < this.playerCount(); s++) {
        if (this.isSeatBot(s)) continue;
        this.network.sendToSeat(s, {
          type: 'sh-partner-set',
          partnerCardId,
          calledSuit,
          wentAlone,
          youArePartner: partnerSeat === s,
          announcement,
        });
      }
    }

    this.ui.setStatus(announcement);
    if (this.state.pickerIndex !== this.state.mySeat) {
      const tag = wentAlone
        ? 'Going Alone!'
        : partnerCardId
        ? `Call ${partnerCardId.slice(0, -1)}${SUIT_META[partnerCardId.slice(-1)].symbol}`
        : 'Picked!';
      this.ui.showSeatBubble(this.state.pickerIndex, tag, 'gold', 2600);
    }
    sound.playFlip();
    await wait(900);
    if (this.destroyed) return;
    this.beginPlayingPhase();
  }

  // ==========================================================================
  // Trick Play Phase
  // ==========================================================================

  beginPlayingPhase() {
    if (this.destroyed) return;
    this.state.phase = 'playing';
    this.state.currentTurn = (this.state.dealerIndex + 1) % this.playerCount();
    this.state.busy = false;
    this.ui.clearActionBar();
    this.updateHudAndPlates();
    this.renderHands();
    this.promptCurrentPlayTurn();
  }

  promptCurrentPlayTurn() {
    if (this.destroyed) return;
    const seat = this.state.currentTurn;
    this.updateHudAndPlates();
    this.renderHands();

    if (seat === this.state.mySeat) {
      this.ui.setStatus(this.state.trick.length === 0 ? 'Your lead! Play any card.' : 'Your turn — follow suit if able.');
    } else {
      const name = this.state.roster[seat]?.name || `Seat ${seat + 1}`;
      this.ui.setStatus(`Waiting for ${name}…`);
      if (this.isAuthoritative() && this.isSeatBot(seat)) {
        setTimeout(async () => {
          if (this.destroyed || this.state.phase !== 'playing' || this.state.currentTurn !== seat) return;
          const card = chooseAiCard(this.state.hands[seat], this.state.trick, {
            seatIndex: seat,
            pickerIndex: this.state.pickerIndex,
            partnerIndex: this.state.partnerIndex,
            partnerRevealed: this.state.partnerRevealed,
            isLeaster: this.state.isLeaster,
            calledCardId: this.state.partnerCardId,
            calledSuit: this.state.calledSuit,
            calledSuitLed: this.state.calledSuitLed,
            isPicker: seat === this.state.pickerIndex,
            isPartner: seat === this.state.partnerIndex,
            spitz: this.state.config.spitz,
            playerCount: this.playerCount(),
          });
          if (card) {
            await this.executeCardPlayAuthoritative(seat, card.id);
          }
        }, 560);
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
      this.network.sendToHost({ type: 'sh-play', cardId: card.id });
    }
  }

  async executeCardPlayAuthoritative(seat, cardId, customFromRect = null) {
    if (this.destroyed || this.state.phase !== 'playing' || this.state.currentTurn !== seat) return;

    const hand = this.state.hands[seat];
    const idx = hand.findIndex((c) => c.id === cardId);
    if (idx === -1) return;

    const card = hand[idx];
    const leadCard = this.state.trick.length > 0 ? this.state.trick[0].card : null;
    const legal = getLegalPlays(hand, leadCard, {
      calledCardId: this.state.partnerCardId,
      calledSuit: this.state.calledSuit,
      calledSuitLed: this.state.calledSuitLed,
      isPicker: seat === this.state.pickerIndex,
      isPartner: seat === this.state.partnerIndex,
    });
    if (!legal.some((c) => c.id === card.id)) return;

    hand.splice(idx, 1);

    // Check if secret partner just revealed themselves!
    let justRevealedPartner = false;
    if (
      !this.state.isLeaster &&
      !this.state.partnerRevealed &&
      this.state.partnerCardId &&
      card.id === this.state.partnerCardId
    ) {
      this.state.partnerRevealed = true;
      this.state.partnerIndex = seat;
      justRevealedPartner = true;
    }

    if (this.state.mode === 'host') {
      this.network.broadcast({
        type: 'sh-played',
        playerIndex: seat,
        card,
        justRevealedPartner,
        partnerIndex: justRevealedPartner ? seat : null,
      });
    }

    await this.animateCardPlayed(seat, card, customFromRect, justRevealedPartner);
    if (this.destroyed) return;

    if (this.state.trick.length === this.playerCount()) {
      await this.resolveTrickAuthoritative();
    } else {
      this.state.currentTurn = (seat + 1) % this.playerCount();
      this.promptCurrentPlayTurn();
    }
  }

  async animateCardPlayed(seat, card, customFromRect = null, justRevealedPartner = false) {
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
      duration: 330,
      arcLift: 20,
      isTrump: isTrump(card),
      cardWidth: toRect.width,
      cardHeight: toRect.height,
    });

    if (this.destroyed) return;
    this.state.trick.push({ playerIndex: seat, card });
    this.renderTrickSlots();

    if (justRevealedPartner) {
      const pName = this.state.roster[seat]?.name || 'Partner';
      sound.playRob();
      this.ui.setStatus(`${pName} played ${cardLabel(card)} — Partner Revealed!`);
      if (!isMe) this.ui.showSeatBubble(seat, 'Partner!', 'emerald', 2600);
      this.updateHudAndPlates();
      await wait(450);
    }

    this.state.busy = false;
  }

  async resolveTrickAuthoritative() {
    this.state.phase = 'resolving';
    this.state.busy = true;

    const leadCard = this.state.trick[0]?.card;
    if (this.state.calledSuit && leadCard && getEffectiveSuit(leadCard) === this.state.calledSuit) {
      this.state.calledSuitLed = true;
    }

    const winnerSeat = determineTrickWinner(this.state.trick, { spitz: this.state.config.spitz });
    const trickPts = sumCardPoints(this.state.trick.map((t) => t.card));
    this.state.tricksWon[winnerSeat] += 1;
    this.state.cardPointsWon[winnerSeat] += trickPts;
    this.state.tricksCompleted += 1;

    const { handSize } = getDealLayout(this.playerCount());
    const isHandOver = this.state.tricksCompleted >= handSize;

    // In Leaster, the untouched blind goes to the winner of the last trick
    let blindForLastTrick = [];
    if (isHandOver && this.state.isLeaster && this.state.blind.length > 0) {
      blindForLastTrick = this.state.blind.slice();
      this.state.cardPointsWon[winnerSeat] += sumCardPoints(blindForLastTrick);
    }

    let handSummary = null;
    if (isHandOver) {
      const buryPoints = sumCardPoints(this.state.buried);
      handSummary = scoreSheepsheadHand({
        playerCount: this.playerCount(),
        pickerIndex: this.state.pickerIndex,
        partnerIndex: this.state.partnerIndex,
        cardPointsBySeat: this.state.cardPointsWon,
        buryPoints,
        tricksWonBySeat: this.state.tricksWon,
        isLeaster: this.state.isLeaster,
        doubleOnBump: this.state.config.doubleOnBump,
        multiplier: this.state.multiplier,
      });

      for (let s = 0; s < this.playerCount(); s++) {
        this.state.scores[s] += handSummary.deltas[s];
      }
    }

    if (this.state.mode === 'host') {
      this.network.broadcast({
        type: 'sh-trick-resolved',
        winnerSeat,
        trickPts,
        calledSuitLed: this.state.calledSuitLed,
        tricksWon: this.state.tricksWon,
        cardPointsWon: this.state.cardPointsWon,
        scores: this.state.scores,
        handSummary,
        buriedCards: isHandOver ? (this.state.isLeaster ? blindForLastTrick : this.state.buried) : null,
        partnerIndex: isHandOver ? this.state.partnerIndex : null,
      });
    }

    await this.animateTrickSweep(winnerSeat, trickPts);
    if (this.destroyed) return;

    if (isHandOver) {
      this.showHandSummary(
        handSummary,
        this.state.isLeaster ? blindForLastTrick : this.state.buried
      );
    } else {
      this.state.phase = 'playing';
      this.state.currentTurn = winnerSeat;
      this.state.busy = false;
      this.promptCurrentPlayTurn();
    }
  }

  async animateTrickSweep(winnerSeat, trickPts) {
    this.state.busy = true;
    this.renderTrickSlots(winnerSeat);
    sound.playWinTrick(winnerSeat === this.state.mySeat);

    const wName = this.state.roster[winnerSeat]?.name || 'Player';
    this.ui.setStatus(
      winnerSeat === this.state.mySeat
        ? `You won the trick (+${trickPts} card pts)!`
        : `${wName} won the trick (+${trickPts} card pts)`
    );

    await wait(820);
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

  showHandSummary(summary, revealedBlindCards = []) {
    this.state.phase = 'hand-end';
    this.state.busy = false;
    this.updateHudAndPlates();

    const me = this.state.mySeat;
    if ((summary.deltas[me] || 0) > 0) sound.playVictory();

    const buryPts = sumCardPoints(revealedBlindCards);
    const extraHtml =
      revealedBlindCards && revealedBlindCards.length > 0
        ? `
        <div class="summary-bury-box">
          <span class="summary-bury-label">${this.state.isLeaster ? 'Blind (Last Trick)' : 'Buried Cards'} (${buryPts} pts):</span>
          <div class="summary-bury-chips">
            ${revealedBlindCards
              .map((c) => {
                const isRed = SUIT_META[c.suit].color === 'red';
                return `<span class="bury-chip${isRed ? ' is-red' : ''}">${cardLabel(c)}</span>`;
              })
              .join('')}
          </div>
        </div>
      `
        : '';

    const rows = this.state.roster.map((r, s) => {
      const delta = summary.deltas[s] || 0;
      let role = '';
      if (this.state.isLeaster) {
        role = `${this.state.cardPointsWon[s]}p`;
      } else if (s === this.state.pickerIndex) {
        role = 'Picker';
      } else if (s === this.state.partnerIndex) {
        role = 'Partner';
      } else {
        role = 'Defender';
      }
      return {
        name: r.name,
        isSelf: s === me,
        badge: role,
        deltaText: delta === 0 ? '0' : this.formatSigned(delta),
        deltaTone: delta > 0 ? 'pos' : delta < 0 ? 'neg' : 'neutral',
        totalText: this.formatSigned(this.state.scores[s]),
      };
    });

    const title = summary.isLeaster
      ? summary.winnerSeat !== null
        ? `${this.state.roster[summary.winnerSeat]?.name} Wins Leaster!`
        : 'Leaster Wash'
      : summary.pickerWon
      ? `Picker Team Wins (${summary.pickerPoints}–${summary.defenderPoints})`
      : `Defenders Win (${summary.defenderPoints}–${summary.pickerPoints})`;

    this.ui.pushScoreHistoryRow({
      handNumber: this.state.handNumber,
      detail: summary.isLeaster
        ? 'Leaster'
        : `${summary.pickerPoints}–${summary.defenderPoints}`,
      cells: this.state.roster.map((_, s) => {
        const d = summary.deltas[s] || 0;
        return {
          delta: d === 0 ? '0' : this.formatSigned(d),
          deltaTone: d > 0 ? 'pos' : d < 0 ? 'neg' : 'neutral',
          total: this.formatSigned(this.state.scores[s]),
        };
      }),
    });

    this.ui.showSummary({
      kicker: `HAND #${this.state.handNumber} • ${summary.grade.toUpperCase()}`,
      title,
      desc: summary.reason,
      extraHtml,
      rows,
      canAdvance: this.isAuthoritative(),
      nextLabel: 'Deal Next Hand',
      showBackLobby: false,
      waitText: 'Waiting for host to deal the next hand…',
      onNext: async () => {
        await this.startNewHandAuthoritative();
      },
    });
  }

  // ==========================================================================
  // Multiplayer Message Handlers
  // ==========================================================================

  async handleHostMessage(fromSeat, msg) {
    if (this.destroyed || !msg?.type) return;
    if (msg.type === 'sh-pick') {
      await this.resolvePickAuthoritative(fromSeat, Boolean(msg.pick));
    } else if (msg.type === 'sh-bury') {
      await this.resolveBuryAuthoritative(fromSeat, msg.cardIds);
    } else if (msg.type === 'sh-call') {
      await this.resolvePartnerCallAuthoritative(fromSeat, msg.option);
    } else if (msg.type === 'sh-play') {
      await this.executeCardPlayAuthoritative(fromSeat, msg.cardId);
    } else if (msg.type === '__reconnected') {
      this.network.sendToSeat(fromSeat, {
        type: 'sh-sync',
        state: {
          handNumber: this.state.handNumber,
          dealerIndex: this.state.dealerIndex,
          multiplier: this.state.multiplier,
          scores: this.state.scores,
          phase: this.state.phase,
          yourHand: this.state.hands[fromSeat],
          handCounts: this.state.hands.map((h) => h.length),
          blindCount: this.state.blind.length,
          buryCount: this.state.buried.length,
          pickTurnOffset: this.state.pickTurnOffset,
          currentTurn: this.state.currentTurn,
          pickerIndex: this.state.pickerIndex,
          partnerIndex:
            this.state.partnerRevealed || this.state.partnerIndex === fromSeat
              ? this.state.partnerIndex
              : null,
          partnerCardId: this.state.partnerCardId,
          calledSuit: this.state.calledSuit,
          calledSuitLed: this.state.calledSuitLed,
          partnerRevealed: this.state.partnerRevealed,
          isLeaster: this.state.isLeaster,
          wentAlone: this.state.wentAlone,
          trick: this.state.trick,
          tricksWon: this.state.tricksWon,
          cardPointsWon: this.state.cardPointsWon,
        },
      });
    }
  }

  async handleGuestMessage(msg) {
    if (this.destroyed || !msg?.type) return;
    const count = this.playerCount();

    if (msg.type === 'sh-deal') {
      this.state.handNumber = msg.handNumber;
      this.state.dealerIndex = msg.dealerIndex;
      this.state.multiplier = msg.multiplier;
      this.state.scores = msg.scores;
      const hands = Array.from({ length: count }, (_, s) =>
        s === this.state.mySeat ? msg.yourHand : Array.from({ length: msg.handSize }, () => null)
      );
      const blind = Array.from({ length: msg.blindSize }, () => null);
      await this.runDealSequence({ hands, blind, handSize: msg.handSize, blindSize: msg.blindSize });
    } else if (msg.type === 'sh-passed') {
      await this.handlePassEvent(msg.seat);
    } else if (msg.type === 'sh-picked') {
      this.state.pickerIndex = msg.pickerIndex;
      this.state.blind = [];
      if (msg.yourNewHand) {
        this.state.hands[this.state.mySeat] = msg.yourNewHand;
      } else {
        for (let i = 0; i < msg.blindCount; i++) this.state.hands[msg.pickerIndex].push(null);
      }
      await this.animatePickedBlind(msg.pickerIndex, msg.blindCount);
      this.enterBuryPhase();
    } else if (msg.type === 'sh-buried') {
      if (msg.yourNewHand) {
        this.state.hands[this.state.mySeat] = msg.yourNewHand;
      } else {
        for (let i = 0; i < msg.buryCount; i++) this.state.hands[msg.pickerIndex].pop();
      }
      await this.animateBury(msg.pickerIndex, msg.buryCount);
      if (this.playerCount() === 5 && this.state.config.partnerMode === 'called-ace') {
        this.enterCallPartnerPhase();
      }
    } else if (msg.type === 'sh-partner-set') {
      this.state.partnerCardId = msg.partnerCardId;
      this.state.calledSuit = msg.calledSuit;
      this.state.wentAlone = msg.wentAlone;
      this.state.partnerIndex = msg.youArePartner ? this.state.mySeat : null;
      this.state.partnerRevealed = false;
      this.ui.setStatus(msg.announcement);
      sound.playFlip();
      await wait(850);
      if (!this.destroyed) this.beginPlayingPhase();
    } else if (msg.type === 'sh-played') {
      if (msg.playerIndex === this.state.mySeat) {
        const idx = this.state.hands[this.state.mySeat].findIndex((c) => c.id === msg.card.id);
        if (idx !== -1) this.state.hands[this.state.mySeat].splice(idx, 1);
      } else {
        this.state.hands[msg.playerIndex].pop();
      }
      if (msg.justRevealedPartner) {
        this.state.partnerRevealed = true;
        this.state.partnerIndex = msg.partnerIndex;
      }
      await this.animateCardPlayed(msg.playerIndex, msg.card, null, msg.justRevealedPartner);
      if (this.state.trick.length < count) {
        this.state.currentTurn = (msg.playerIndex + 1) % count;
        this.promptCurrentPlayTurn();
      }
    } else if (msg.type === 'sh-trick-resolved') {
      this.state.calledSuitLed = msg.calledSuitLed;
      this.state.tricksWon = msg.tricksWon;
      this.state.cardPointsWon = msg.cardPointsWon;
      this.state.scores = msg.scores;
      if (msg.partnerIndex !== null && msg.partnerIndex !== undefined) {
        this.state.partnerIndex = msg.partnerIndex;
      }
      await this.animateTrickSweep(msg.winnerSeat, msg.trickPts);
      if (msg.handSummary) {
        this.showHandSummary(msg.handSummary, msg.buriedCards || []);
      } else {
        this.state.phase = 'playing';
        this.state.currentTurn = msg.winnerSeat;
        this.state.busy = false;
        this.promptCurrentPlayTurn();
      }
    } else if (msg.type === 'sh-sync') {
      const s = msg.state;
      this.state.handNumber = s.handNumber;
      this.state.dealerIndex = s.dealerIndex;
      this.state.multiplier = s.multiplier;
      this.state.scores = s.scores;
      this.state.phase = s.phase;
      this.state.hands = s.handCounts.map((len, seat) =>
        seat === this.state.mySeat ? s.yourHand : Array.from({ length: len }, () => null)
      );
      this.state.blind = Array.from({ length: s.blindCount }, () => null);
      this.state.buried = Array.from({ length: s.buryCount }, () => null);
      this.state.pickTurnOffset = s.pickTurnOffset;
      this.state.currentTurn = s.currentTurn;
      this.state.pickerIndex = s.pickerIndex;
      this.state.partnerIndex = s.partnerIndex;
      this.state.partnerCardId = s.partnerCardId;
      this.state.calledSuit = s.calledSuit;
      this.state.calledSuitLed = s.calledSuitLed;
      this.state.partnerRevealed = s.partnerRevealed;
      this.state.isLeaster = s.isLeaster;
      this.state.wentAlone = s.wentAlone;
      this.state.trick = s.trick;
      this.state.tricksWon = s.tricksWon;
      this.state.cardPointsWon = s.cardPointsWon;
      this.state.busy = false;

      this.renderBlindPedestal();
      this.renderTrickSlots();
      this.renderTrickPiles();
      this.updateHudAndPlates();
      this.renderHands();
      if (s.phase === 'picking') this.enterPickingTurn();
      else if (s.phase === 'burying') this.enterBuryPhase();
      else if (s.phase === 'calling') this.enterCallPartnerPhase();
      else if (s.phase === 'playing') this.promptCurrentPlayTurn();
    }
  }
}
